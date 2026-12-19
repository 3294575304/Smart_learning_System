import assert from "node:assert/strict";
import { test } from "node:test";
import { examCreateSchema, examScheduleSchema } from "@/services/exams/schemas";

const schedule = {
  courseId: "ck12345678901234567890123",
  classroomIds: ["ck12345678901234567890124"],
  type: "MIDTERM",
  title: "期中考试",
  startsAt: "2099-12-12T18:00:00+08:00",
  endsAt: "2099-12-12T20:00:00+08:00",
  allowedSwitches: 2,
  allowedAttempts: 1,
  autoSubmitOnExit: true,
};

test("考试安排可独立校验，无需提前选题或创建发布请求", () => {
  assert.equal(examScheduleSchema.safeParse(schedule).success, true);
  assert.equal(examCreateSchema.safeParse(schedule).success, false);
});

test("考试安排阻止缺少必填项、重复班级和非法考试规则", () => {
  for (const invalid of [
    { title: "" },
    { courseId: "invalid" },
    { classroomIds: [] },
    { classroomIds: [...schedule.classroomIds, ...schedule.classroomIds] },
    { endsAt: schedule.startsAt },
    { startsAt: "invalid" },
    { allowedSwitches: -1 },
    { allowedAttempts: 0 },
    { autoSubmitOnExit: "yes" },
  ])
    assert.equal(
      examScheduleSchema.safeParse({ ...schedule, ...invalid }).success,
      false,
    );
});

test("分步校验复用发布规则，最终发布仍要求有效题目", () => {
  const request = {
    ...schedule,
    requestId: "10b7b923-a16d-43c0-ae9a-eaf45671c005",
    questions: [{ questionId: "ck12345678901234567890125", points: 100 }],
  };
  assert.equal(examCreateSchema.safeParse(request).success, true);
  assert.equal(
    examCreateSchema.safeParse({ ...request, questions: [] }).success,
    false,
  );
  assert.equal(
    examCreateSchema.safeParse({
      ...request,
      questions: [{ ...request.questions[0], points: 0 }],
    }).success,
    false,
  );
  assert.equal(
    examCreateSchema.safeParse({
      ...request,
      questions: [...request.questions, ...request.questions],
    }).success,
    false,
  );
});

// 服务端首屏也只呈现当前路由对应步骤，避免刷新后回到长表单。
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ExamCreationBackLink } from "@/components/exams/exam-creation-navigation";
import {
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { ExamForm } from "@/components/exams/exam-form";
Object.assign(globalThis, { React });
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
function renderStep(path: string) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(
        PathnameContext.Provider,
        { value: path },
        React.createElement(ExamForm, {
          courses: [],
          classrooms: [],
          conceptGroups: [],
          assemblyChapters: {},
          courseObjectives: [],
        }),
      ),
    ),
  );
}
test("三个考试创建路由各自只显示对应页面内容", () => {
  const schedule = renderStep("/teacher/exams/new");
  assert.match(schedule, /id="exam-schedule"/);
  assert.doesNotMatch(
    schedule,
    /id="exam-questions"|id="exam-field-questions"|id="exam-review-title"/,
  );
  const questions = renderStep("/teacher/exams/new/questions");
  assert.match(questions, /id="exam-questions"/);
  assert.match(questions, /id="exam-field-questions"/);
  assert.doesNotMatch(questions, /id="exam-schedule"|id="exam-review-title"/);
  const review = renderStep("/teacher/exams/new/review");
  assert.match(review, /id="exam-review-title"/);
  assert.doesNotMatch(
    review,
    /id="exam-schedule"|id="exam-questions"|id="exam-field-questions"/,
  );
  for (const html of [schedule, questions, review])
    assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1);
});

import {
  collectExamScheduleIssues,
  collectExamPublicationIssues,
} from "@/services/exams/publication-check";

test("考试安排的名称与班级错误使用中文，且与发布校验一致", () => {
  const input = { ...schedule, title: "", classroomIds: [] };
  const issues = collectExamScheduleIssues(input, schedule.classroomIds);
  assert.deepEqual(
    Object.fromEntries(issues.map(({ field, message }) => [field, message])),
    {
      classroomIds: "请选择 1 至 20 个不同的教学班。",
      title: "考试名称须为 2 至 120 个字符。",
    },
  );
  const publication = collectExamPublicationIssues(
    {
      ...input,
      requestId: "10b7b923-a16d-43c0-ae9a-eaf45671c005",
      questions: [{ questionId: "ck12345678901234567890125", points: 100 }],
    },
    schedule.classroomIds,
  );
  assert.deepEqual(publication, issues);
});

test("考试安排的非法字段、时间、规则和失效班级全部使用中文", () => {
  for (const invalid of [
    { title: "a" },
    { title: "a".repeat(121) },
    { courseId: "invalid" },
    { type: "INVALID" },
    { classroomIds: [...schedule.classroomIds, ...schedule.classroomIds] },
    { endsAt: schedule.startsAt },
    { startsAt: "invalid" },
    { endsAt: "invalid" },
    { allowedSwitches: -1 },
    { allowedSwitches: 1.5 },
    { allowedAttempts: 0 },
    { autoSubmitOnExit: "yes" },
  ]) {
    const issues = collectExamScheduleIssues(
      { ...schedule, ...invalid },
      schedule.classroomIds,
    );
    assert.ok(issues.length > 0);
    for (const issue of issues) assert.match(issue.message, /[\u4e00-\u9fff]/u);
  }
  assert.deepEqual(collectExamScheduleIssues(schedule, []), [
    { field: "classroomIds", message: "所选班级已不可用，请重新选择。" },
  ]);
  assert.deepEqual(
    collectExamScheduleIssues(
      schedule,
      schedule.classroomIds,
      new Date("2100-01-01"),
    ),
    [{ field: "endsAt", message: "考试截止时间须晚于当前时间。" }],
  );
});

test("新建考试按来源返回原课程和班级，直接进入仍返回考试管理", () => {
  function renderBack(query: string) {
    return renderToStaticMarkup(
      React.createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams(query) },
        React.createElement(ExamCreationBackLink),
      ),
    );
  }
  const origin = "from=course&fromCourseId=ccourse123456";
  const single = renderBack(origin + "&fromClassroomId=cclass123456");
  assert.match(single, /返回课程详情/u);
  assert.ok(
    single.includes(
      'href="/teacher/courses/ccourse123456?classroomId=cclass123456"',
    ),
  );
  assert.ok(
    renderBack(origin).includes('href="/teacher/courses/ccourse123456"'),
  );
  assert.match(renderBack(""), /返回考试管理/u);
  assert.ok(renderBack("").includes('href="/teacher/exams"'));
});
