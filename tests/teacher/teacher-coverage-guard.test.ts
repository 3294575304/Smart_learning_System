import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function collectFiles(dir: string, targetName: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, targetName));
    } else if (entry.name === targetName) {
      results.push(full);
    }
  }
  return results.sort();
}

test("教师端页面全量守卫：Layout 强制 Role.TEACHER，且全部 62+ 教师页面均位于受保护目录内", () => {
  const layoutPath = path.join(ROOT, "app/(protected)/teacher/layout.tsx");
  assert.ok(fs.existsSync(layoutPath), "缺少教师端受保护 Layout");
  const layoutSource = fs.readFileSync(layoutPath, "utf8");
  assert.match(layoutSource, /requirePageRole\(\s*Role\.TEACHER\s*\)/u);

  const protectedPages = collectFiles(
    path.join(ROOT, "app/(protected)/teacher"),
    "page.tsx",
  );
  assert.ok(
    protectedPages.length >= 60,
    `期望至少 60 个教师端页面，实际仅发现 ${protectedPages.length} 个`,
  );

  // 确保不存在脱离 (protected) 布局的裸露 app/teacher 页面
  const unprotectedPages = collectFiles(
    path.join(ROOT, "app/teacher"),
    "page.tsx",
  );
  assert.equal(
    unprotectedPages.length,
    0,
    `发现未受 (protected) Layout 保护的教师端页面：${unprotectedPages.join(", ")}`,
  );
});

test("教师端 API 全量守卫：100% 的 app/api/teacher/**/route.ts 均执行认证与教师角色校验", () => {
  const apiRoutes = collectFiles(
    path.join(ROOT, "app/api/teacher"),
    "route.ts",
  );
  assert.ok(
    apiRoutes.length >= 150,
    `期望至少 150 个教师端 API 路由，实际仅发现 ${apiRoutes.length} 个`,
  );

  const missingAuth: string[] = [];
  const missingRoleTeacher: string[] = [];

  for (const file of apiRoutes) {
    const src = fs.readFileSync(file, "utf8");
    const rel = path.relative(ROOT, file).replace(/\\/gu, "/");
    if (!src.includes("requireAuthenticatedUser")) {
      missingAuth.push(rel);
    }
    if (!/Role\.TEACHER|"TEACHER"|'TEACHER'/u.test(src)) {
      missingRoleTeacher.push(rel);
    }
  }

  assert.deepEqual(
    missingAuth,
    [],
    `以下教师端 API 缺少 requireAuthenticatedUser：${missingAuth.join(", ")}`,
  );
  assert.deepEqual(
    missingRoleTeacher,
    [],
    `以下教师端 API 未显式限定 Role.TEACHER：${missingRoleTeacher.join(", ")}`,
  );
});

test("教师端 12 个核心文件上传接口：均具备鉴权、文件参数校验与统一错误映射", () => {
  const uploadRoutes = [
    "app/api/teacher/courses/[courseId]/syllabus/route.ts",
    "app/api/teacher/courses/[courseId]/files/student-roster/route.ts",
    "app/api/teacher/classrooms/[classroomId]/files/student-roster/route.ts",
    "app/api/teacher/questions/import/preview/route.ts",
    "app/api/teacher/ai-question-batches/route.ts",
    "app/api/teacher/assignment-resources/route.ts",
    "app/api/teacher/exams/drafts/route.ts",
    "app/api/teacher/gradebooks/[gradebookId]/imports/route.ts",
    "app/api/teacher/courses/[courseId]/quality-report-templates/route.ts",
    "app/api/teacher/quality-reports/standalone/templates/route.ts",
    "app/api/teacher/quality-reports/standalone/preview/route.ts",
    "app/api/teacher/quality-reports/standalone/syllabus/route.ts",
  ];

  for (const rel of uploadRoutes) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `上传接口文件不存在：${rel}`);
    const src = fs.readFileSync(abs, "utf8");

    assert.match(
      src,
      /requireAuthenticatedUser\(\[\s*Role\.TEACHER\s*\]\)/u,
      `${rel} 缺少严格 Role.TEACHER 鉴权`,
    );
    assert.match(
      src,
      /formData|readAssignmentFormData/u,
      `${rel} 未通过 FormData 读取上传文件`,
    );
    assert.match(
      src,
      /apiError|ApiError|aiQuestionErrorResponse/u,
      `${rel} 缺少统一错误处理返回`,
    );
  }
});

test("教师端关键上传业务防线：隐私确认、幂等键、前置长度拦截、FormData 容错与频控均在位", () => {
  const examDraftRoute = fs.readFileSync(
    path.join(ROOT, "app/api/teacher/exams/drafts/route.ts"),
    "utf8",
  );
  assert.match(examDraftRoute, /confirmedBlank/u, "试卷上传缺少不含学生隐私确认校验");
  assert.match(examDraftRoute, /content-length/u, "试卷上传缺少前置 content-length 拦截");
  assert.match(examDraftRoute, /enforceTeacherRateLimit/u, "试卷上传缺少教师频控");

  const questionPreviewRoute = fs.readFileSync(
    path.join(ROOT, "app/api/teacher/questions/import/preview/route.ts"),
    "utf8",
  );
  assert.match(questionPreviewRoute, /content-length/u, "题库导入缺少前置 content-length 拦截");
  assert.match(questionPreviewRoute, /enforceTeacherRateLimit/u, "题库导入缺少教师频控");

  const syllabusRoute = fs.readFileSync(
    path.join(ROOT, "app/api/teacher/courses/[courseId]/syllabus/route.ts"),
    "utf8",
  );
  assert.match(syllabusRoute, /content-length/u, "大纲上传缺少前置 content-length 拦截");

  for (const rosterRel of [
    "app/api/teacher/courses/[courseId]/files/student-roster/route.ts",
    "app/api/teacher/classrooms/[classroomId]/files/student-roster/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rosterRel), "utf8");
    assert.match(src, /content-length/u, `${rosterRel} 缺少前置 content-length 拦截`);
  }

  for (const tplRel of [
    "app/api/teacher/courses/[courseId]/quality-report-templates/route.ts",
    "app/api/teacher/quality-reports/standalone/templates/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(ROOT, tplRel), "utf8");
    assert.match(src, /formData\(\)\.catch/u, `${tplRel} 缺少 formData 异常兜底`);
  }

  const gradeImportRoute = fs.readFileSync(
    path.join(ROOT, "app/api/teacher/gradebooks/[gradebookId]/imports/route.ts"),
    "utf8",
  );
  assert.match(gradeImportRoute, /idempotencyKey/u, "成绩导入缺少幂等键传递");

  const aiBatchRoute = fs.readFileSync(
    path.join(ROOT, "app/api/teacher/ai-question-batches/route.ts"),
    "utf8",
  );
  assert.match(aiBatchRoute, /enforceTeacherRateLimit/u, "AI 出题缺少教师频控");
});
