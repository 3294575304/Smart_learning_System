import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PrismaClient, type Role } from "@prisma/client";
import { SESSION_COOKIE_NAME } from "@/services/auth/constants";
import {
  verifyStandaloneSyllabusReference,
  STANDALONE_SYLLABUS_JOB_TYPE,
} from "@/services/quality-reports/standalone-syllabus";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";
import type { readAccreditation } from "@/services/accreditation/service";

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const db = new PrismaClient();
const port = Number(process.env.ACCREDITATION_HTTP_TEST_PORT ?? 13491);
const origin = "http://127.0.0.1:" + port;
const api = "/api/accreditation";
type Payload = Awaited<ReturnType<typeof readAccreditation>>;

async function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.authSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 300000),
    },
  });
  return SESSION_COOKIE_NAME + "=" + token;
}

async function request<T = { id: string }>(
  cookie: string,
  body?: unknown,
  status = 200,
  path = api,
): Promise<T> {
  const response = await fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, origin, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  assert.equal(
    response.status,
    status,
    path + " " + (result.error ?? "unexpected response"),
  );
  assert.equal(result.success, status === 200);
  return result.data;
}

async function createResultSource(
  teacherId: string,
  courseId: string,
  studentId: string,
) {
  const common = {
    courseId,
    structureJson: {},
    sourceFingerprint: "a".repeat(64),
  };
  const draft = await db.assessmentSchemeDraft.create({
    data: { ...common, createdById: teacherId },
  });
  const review = await db.assessmentSchemeReviewRevision.create({
    data: {
      ...common,
      draftId: draft.id,
      editedById: teacherId,
      revisionNumber: 1,
    },
  });
  const scheme = await db.publishedAssessmentScheme.create({
    data: {
      ...common,
      reviewRevisionId: review.id,
      publishedById: teacherId,
      versionNumber: 1,
      calculationRuleVersion: "test",
    },
  });
  const schemeId = scheme.id;
  const outcome = await db.publishedCourseOutcome.create({
    data: {
      schemeId,
      code: "CO1",
      title: "目标一",
      description: "测试",
      attainmentThreshold: 60,
      sortOrder: 1,
      sourceJson: {},
    },
  });
  const room = await db.classroom.create({
    data: { teacherId, courseId, name: "汇总班", joinCode: randomUUID() },
  });
  const book = await db.courseGradebook.create({
    data: { courseId, schemeId, classroomId: room.id, createdById: teacherId },
  });
  const gradebookId = book.id;
  const state = await db.studentCourseGradeState.create({
    data: { gradebookId, studentId },
  });
  const revision = await db.studentCourseGradeRevision.create({
    data: {
      stateId: state.id,
      gradebookId,
      schemeId,
      studentId,
      revisionNumber: 1,
      inputFingerprint: "b".repeat(64),
      calculationRuleVersion: "test",
      status: "COMPLETE",
      effectiveStatus: "SCORED",
      effectiveScore: 75,
      calculatedById: teacherId,
      componentResultsJson: {},
      inputSnapshotJson: {},
    },
  });
  async function publish(versionNumber: number) {
    const publication = await db.gradebookPublication.create({
      data: {
        gradebookId,
        versionNumber,
        inputFingerprint: String(versionNumber).repeat(64),
        publishedById: teacherId,
      },
    });
    await db.courseGradebook.update({
      where: { id: gradebookId },
      data: { currentPublicationId: publication.id },
    });
    return publication.id;
  }
  async function calculate(
    gradebookPublicationId: string,
    versionNumber: number,
    value: number,
  ) {
    return db.courseOutcomeAttainmentRun.create({
      data: {
        gradebookId,
        courseId,
        schemeId,
        classroomId: room.id,
        gradebookPublicationId,
        versionNumber,
        inputFingerprint: String(versionNumber).repeat(64),
        calculationRuleVersion: "test",
        inputSnapshotJson: {},
        generatedById: teacherId,
        results: {
          create: {
            outcomeId: outcome.id,
            outcomeCode: "CO1",
            outcomeTitle: "目标一",
            threshold: 60,
            attainmentIndex: value,
            meanScore: value * 100,
            attained: value >= 0.6,
            participantCount: 1,
            excludedCount: 0,
            students: {
              create: {
                studentId,
                gradeRevisionId: revision.id,
                status: "INCLUDED",
                score: value * 100,
                attained: value >= 0.6,
                evidenceJson: {},
              },
            },
          },
        },
      },
    });
  }
  return { gradebookId, publish, calculate };
}

async function exercise() {
  const [admin, teacher, student] = await Promise.all(
    ["admin", "teacher", "student"].map((name) =>
      db.user.findUniqueOrThrow({ where: { email: name + "@example.com" } }),
    ),
  );
  assert.ok(admin.schoolId && admin.schoolId === teacher.schoolId);
  const other = await db.school.create({
    data: { name: "外校", key: randomUUID() },
  });
  const staff = (role: Role = "TEACHER", schoolId = admin.schoolId) =>
    db.user.create({
      data: { role, schoolId, passwordHash: teacher.passwordHash },
    });
  const [college, major, outsider, external] = await Promise.all([
    staff(),
    staff(),
    staff("ADMIN", other.id),
    staff("TEACHER", other.id),
  ]);
  const [a, t, s, c, m, o] = await Promise.all(
    [admin, teacher, student, college, major, outsider].map((user) =>
      session(user.id),
    ),
  );
  await request("", undefined, 401);
  await request(s, undefined, 403);
  await request(t, undefined, 403);
  await request(a, { action: "college", name: "", managerIds: [] }, 422);
  await request(
    a,
    { action: "college", name: "学院", managerIds: [external.id] },
    422,
  );
  assert.equal(
    (
      await fetch(origin + api, {
        method: "POST",
        headers: { cookie: a, origin: "https://example.invalid" },
        body: "{}",
      })
    ).status,
    403,
  );
  const collegeInput = {
    action: "college",
    name: "工程学院",
    managerIds: [college.id],
  };
  const { id: collegeId } = await request(a, collegeInput);
  await request(a, collegeInput, 409);
  const create = { action: "workspace", name: "计算机", collegeId };
  const { id: workspaceId } = await request(c, create);
  await request(c, create, 409);
  const reason = "专项测试";
  const cycleId = "2026";
  const scoped = { workspaceId, cycleId, reason };
  const grant = {
    ...scoped,
    action: "managers",
    revision: 0,
    userIds: [major.id],
  };
  await request(c, grant, 403);
  await request(a, {
    action: "roster",
    collegeId,
    userIds: [major.id, teacher.id],
    reason,
  });
  await request(c, { ...grant, expires: "2000-01-01" }, 422);
  await request(c, grant);
  await request(m, { ...grant, revision: 1 }, 403);
  await request(o, undefined, 404, api + "?workspaceId=" + workspaceId);
  await request(o, { ...grant, revision: 1 }, 404);
  const initial = await request<Payload>(m);
  assert.equal(initial.workspace?.state.points.length, 31);
  assert.equal(initial.workspace?.state.courses.length, 55);
  assert.equal(initial.workspace?.report.ready, false);
  const landing = await fetch(origin + "/teacher", {
    headers: { cookie: m },
    redirect: "manual",
  });
  const location = landing.headers.get("location");
  if (location)
    assert.equal(new URL(location, origin).pathname, "/teacher/accreditation");
  else {
    const html = await landing.text();
    assert.ok(
      html.includes("NEXT_REDIRECT;replace;/teacher/accreditation;") ||
        html.includes("url=/teacher/accreditation"),
      "纯管理账号应跳转至专业评价",
    );
  }
  const page = await fetch(origin + "/teacher/accreditation/overview", {
    headers: { cookie: m },
  });
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes("毕业要求达成度"));
  const course = await db.course.findFirstOrThrow({
    where: { teacherId: teacher.id, courseNo: "PYTHON-2026" },
  });
  const courseApi = "/api/teacher/courses/" + course.id + "/accreditation";
  const plan = {
    name: "计算机",
    version: "v1",
    source: "测试方案",
    threshold: 0.6,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      {
        name: "程序设计",
        teacherId: teacher.id,
        sourceCourseId: course.id,
        goals: [{ id: "G1", name: "程序设计基础" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "应用",
        supports: [
          { course: "程序设计", weight: 1, goals: [{ id: "G1", weight: 1 }] },
        ],
      },
    ],
  };
  await request(m, { ...scoped, action: "plan", plan, revision: 1 });
  await request(m, undefined, 404, courseApi);
  await request(s, undefined, 403, courseApi);
  await request("", undefined, 401, courseApi);
  await request(
    t,
    undefined,
    404,
    "/api/teacher/courses/missing/accreditation",
  );
  const tasks = await request<{ items: unknown[] }>(
    t,
    undefined,
    200,
    courseApi,
  );
  assert.equal(tasks.items.length, 1);
  assert.doesNotMatch(
    JSON.stringify(tasks),
    /requirements|report|managerIds|studentId/,
  );
  const manual = {
    ...scoped,
    action: "manual",
    targetCourse: "程序设计",
    scores: { G1: 0 },
    revision: 2,
  };
  await request(t, manual, 403);
  await request(t, { ...manual, scores: { G1: null } }, 422, courseApi);
  await request(t, manual, 200, courseApi);
  await request(t, manual, 409, courseApi);
  assert.equal((await request<Payload>(m)).workspace?.report.minimum, 0);
  // 兼任另一专业管理员不赋予当前专业管理权限。
  const second = await request(c, { ...create, name: "电子" });
  await request(c, { ...grant, workspaceId: second.id, userIds: [teacher.id] });
  await request(t, { ...manual, revision: 3 }, 404);
  await request(t, undefined, 404, api + "?workspaceId=" + workspaceId);
  await request(m, undefined, 404, api + "?workspaceId=" + second.id);
  const source = await createResultSource(teacher.id, course.id, student.id);
  const binding = {
    ...scoped,
    action: "binding",
    targetCourse: "程序设计",
    goalMap: { G1: "CO1" },
    gradebookIds: [source.gradebookId],
    revision: 3,
  };
  await request(m, binding);
  await request(t, { ...manual, revision: 4 }, 409, courseApi);
  const archive = { ...scoped, action: "archive", revision: 4 };
  await request(m, archive, 409);
  await source.calculate(await source.publish(1), 1, 0.75);
  const current = await request<Payload>(m);
  assert.equal(current.workspace?.report.minimum, 0.75);
  assert.ok(!JSON.stringify(current).includes(student.id));
  const next = await source.publish(2);
  const stale = await request<Payload>(m);
  assert.equal(stale.workspace?.report.ready, false);
  assert.equal(stale.workspace?.report.minimum, null);
  assert.equal(stale.workspace?.sourceProblems.length, 1);
  await request(m, archive, 409);
  await source.calculate(next, 2, 0.85);
  const decision = {
    ...scoped,
    action: "decision",
    approve: true,
    revision: 4,
  };
  await request(m, decision, 403);
  await request(c, decision);
  const review = {
    ...scoped,
    action: "review",
    approve: true,
    courses: ["程序设计"],
    revision: 5,
  };
  await request(m, review, 403);
  await request(c, review);
  await request(m, {
    ...scoped,
    action: "workflow",
    step: "submit",
    revision: 6,
  });
  await request(
    m,
    { ...scoped, action: "workflow", step: "publish", revision: 7 },
    403,
  );
  await request(c, {
    ...scoped,
    action: "workflow",
    step: "publish",
    revision: 7,
  });
  await request(c, { ...archive, revision: 8 });
  await source.publish(3);
  const locked = await request<Payload>(m);
  assert.equal(locked.workspace?.report.minimum, 0.85);
  assert.equal(locked.workspace?.state.cycles[0].locked, true);
  await request(m, { ...manual, revision: 9 }, 409);
  await request(m, { ...scoped, action: "plan", plan, revision: 9 }, 409);
  const exported = await request<{ report: { minimum: number } }>(m, {
    ...scoped,
    action: "export",
    revision: 9,
  });
  assert.equal(exported.report.minimum, 0.85);
  assert.equal(
    await db.accreditationEvent.count({
      where: { workspaceId, action: "archive" },
    }),
    1,
  );
  await request(c, { ...grant, userIds: [], revision: 10 }, 409);
  await request(c, { ...grant, userIds: [teacher.id], revision: 10 });
  await request(m, undefined, 403);
  const sec = await request(c, { ...create, name: "信息安全" });
  const secData = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + sec.id,
  );
  assert.equal(secData.workspace?.state.courses.length, 54);
  assert.equal(
    secData.workspace?.state.points.flatMap((p) => p.supports).length,
    110,
  );
  const object = { ...scoped, workspaceId: second.id, revision: 1 };
  await request(c, {
    ...object,
    action: "plan",
    plan: { ...plan, name: "电子" },
  });
  await request(c, {
    ...object,
    revision: 2,
    action: "remind",
    targetCourse: "程序设计",
  });
  await request(c, {
    ...object,
    revision: 3,
    action: "task",
    targetCourse: "程序设计",
    due: "2030-01-01",
  });
  const changes = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + second.id,
  );
  const taskId = changes.workspace?.state.cycles[0].tasks?.[0].id;
  assert.ok(taskId);
  await request(
    t,
    {
      ...object,
      revision: 4,
      action: "feedback",
      targetCourse: "程序设计",
      taskId,
    },
    200,
    courseApi,
  );
  await request(c, {
    ...object,
    revision: 5,
    action: "accept",
    targetCourse: "程序设计",
    taskId,
  });
  await request(
    c,
    {
      ...object,
      revision: 6,
      action: "importScores",
      rows: [{ course: "程序设计", scores: { bad: 0.5 } }],
    },
    422,
  );
  await request(c, {
    ...object,
    revision: 6,
    action: "importScores",
    rows: [{ course: "程序设计", scores: { G1: 0.5 } }],
  });
  const reviewImport = {
    ...object,
    revision: 7,
    action: "review",
    approve: false,
    courses: ["程序设计"],
  };
  await request(c, reviewImport, 403);
  await request(a, reviewImport);
  const returned = await request<{
    items: { workspaceId: string; status: string; review: string }[];
  }>(t, undefined, 200, courseApi);
  const entry = returned.items.find((x) => x.workspaceId === second.id);
  assert.equal(entry?.status, "退回");
  assert.equal(entry?.review, reason);
  await request(
    t,
    { ...manual, workspaceId: second.id, revision: 8 },
    200,
    courseApi,
  );
  const corrected = await request<Payload>(
    c,
    undefined,
    200,
    api + "?workspaceId=" + second.id,
  );
  assert.equal(corrected.workspace?.statuses["程序设计"], "待复核");
  assert.ok(
    await db.notification.count({
      where: { recipientId: teacher.id, title: "专业评价 · 课程报送提醒" },
    }),
  );
  const file = { fileVersionId: course.id, checksumSha256: "d".repeat(64) };
  const job = await db.backgroundJob.create({
    data: {
      type: STANDALONE_SYLLABUS_JOB_TYPE,
      status: "SUCCEEDED",
      requestedById: teacher.id,
      idempotencyKey: randomUUID(),
      inputFingerprint: "a".repeat(64),
      input: {},
      result: { ...file, provider: "mock" },
    },
  });
  await assert.rejects(
    verifyStandaloneSyllabusReference(teacher.id, { ...file, jobId: job.id }),
    /测试解析结果/,
  );
  await db.backgroundJob.update({
    where: { id: job.id },
    data: { result: { ...file, provider: "openai-compatible" } },
  });
  assert.equal(
    (
      await verifyStandaloneSyllabusReference(teacher.id, {
        ...file,
        jobId: job.id,
      })
    ).provider,
    "openai-compatible",
  );
  console.log(
    "Accreditation HTTP passed: permissions, course reporting, published revisions, archive, export and mock exclusion.",
  );
}

async function main() {
  const server = spawn(
    process.execPath,
    [
      resolve("node_modules/next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    { windowsHide: true, stdio: "inherit" },
  );
  try {
    for (let i = 0; i < 60; i++) {
      if (server.exitCode !== null) throw new Error("Test server stopped");
      const ready = await fetch(origin + "/login").catch(() => null);
      if (ready?.ok) return await exercise();
      await new Promise((done) => setTimeout(done, 250));
    }
    throw new Error("Test server not ready");
  } finally {
    server.kill();
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
