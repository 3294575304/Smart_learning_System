import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = (file: string) => readFileSync(file, "utf8");

test("学生端子页面提供返回入口或使用带返回入口的工作区", () => {
  const root = "app/(protected)/student";
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    const path = file.replaceAll("\\", "/");
    if (!path.endsWith("/page.tsx")) continue;
    const page = source(join(root, file));
    if (
      [
        "course-grades/page.tsx",
        "courses/[courseId]/profile/page.tsx",
      ].includes(path)
    ) {
      assert.match(page, /redirect\(/, path);
      continue;
    }
    assert.match(
      page,
      /<(Student(HomeBack|BackLink|CourseReturnLink|ExamDetailHeader)|RecommendationPracticeSet|AnswerSheet)\b/,
      path,
    );
  }
});

test("作答区把安全退出操作放在答题卡右侧", () => {
  const view = source("components/assignments/student-answer-workspace.tsx");
  assert.match(
    view,
    /justify-end gap-2">\s*\{header.actions\}[\s\S]*?答题卡[\s\S]*?\{header.exitAction\}\s*<\/div>/,
  );
  assert.match(
    source("components/assignments/answer-sheet.tsx"),
    /exitAction:[\s\S]*?onClick=\{requestExit\}/,
  );
  assert.match(
    source("components/recommendations/recommendation-practice-set.tsx"),
    /exitAction:[\s\S]*?draft.saveAndExit/,
  );
  assert.match(
    source("components/exams/exam-monitor.tsx"),
    /tab === "blocked" && \(\s*<div className="flex justify-end">\s*<StudentBackLink/,
  );
});

test("最新出分进入真实考试记录路由，作业、考试、出勤保留任务来源", () => {
  const insights = source("services/student-experience/task-insights.ts");
  assert.match(insights, /\/record\?/);
  assert.match(
    source("app/(protected)/student/tasks/page.tsx"),
    /recentFeed\.map[\s\S]*?withAssignmentTaskReturn\(\s*studentTaskHref\(item.href, query\),\s*returnTo/,
  );
  for (const route of [
    "exams/[examId]/record",
    "submissions/[submissionId]/result",
    "attendance",
  ]) {
    const page = source(join("app/(protected)/student", route, "page.tsx"));
    assert.match(page, /assignmentTaskReturn\(/);
    assert.match(page, /返回学习任务/);
  }
});
