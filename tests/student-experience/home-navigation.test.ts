import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CourseOriginProvider,
  StudentHomeLinks,
  StudentPageLink,
} from "@/components/dashboard/student-page-link";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { PageHeader } from "@/components/dashboard/page-header";
import {
  courseOriginParams,
  readHomeReturn,
  withHomeReturn,
} from "@/services/student-experience/home-navigation";

const home =
  "/student?courseId=c123456789012345678901234&classroomId=c223456789012345678901234";
test("主页各入口往返保留班级、目标筛选和锚点", () => {
  for (const href of [
    "/notifications",
    "/student/courses",
    "/student/tasks",
    "/student/analytics",
    "/student/wrong-questions",
    "/student/attendance?classroomId=c323456789012345678901234",
    "/student/exams?focus=a#exam-a",
    "/student/assignments/a",
    "/student/surveys/s",
    "/student/submissions/d/answer",
    "/student/submissions/d/result",
    "/student/recommendations?view=generate&conceptId=x",
    "/student/courses/a/learning-center?tab=growth&section=profile#profile-concept-x",
  ]) {
    const target = new URL(withHomeReturn(href, home), "https://localhost");
    assert.equal(readHomeReturn(target.searchParams.get("returnTo")), home);
    target.searchParams.delete("returnTo");
    assert.equal(target.pathname + target.search + target.hash, href);
    assert.equal(withHomeReturn(href), href);
  }
});
test("拒绝站外、跨页面、重复参数、嵌套返回和错误班级", () => {
  for (const value of [
    "//example.com",
    "/student/tasks",
    ["/student"],
    home + "&courseId=c123456789012345678901234",
    home + "#test",
    "/student?returnTo=/student",
    "/student?classroomId=bad",
  ]) {
    assert.equal(readHomeReturn(value), undefined);
  }
  assert.equal(readHomeReturn("/student"), "/student");
});
test("主页链接带来源，其他页面不改写，返回操作在学生页头右上角", () => {
  const link = React.createElement(
    StudentPageLink,
    { href: "/student/tasks" },
    "查看全部",
  );
  const markup = renderToStaticMarkup(
    React.createElement(StudentHomeLinks, { home }, link),
  );
  assert.ok(markup.includes(encodeURIComponent(home)));
  assert.ok(!renderToStaticMarkup(link).includes("returnTo"));
  const header = renderToStaticMarkup(
    React.createElement(PageHeader, {
      variant: "student",
      title: "学习任务",
      description: "",
      actions: React.createElement(StudentHomeBack, { returnTo: home }),
    }),
  );
  assert.match(header, /items-start/);
  assert.match(header, /ml-auto justify-end/);
  assert.match(header, /返回学习主页/);
  assert.ok(header.includes(home.replace("&", "&amp;")));
});

test("直接打开或无效来源时安全返回学习主页", () => {
  for (const returnTo of [
    undefined,
    "",
    "/student/tasks",
    "//example.com",
    ["/student"],
  ]) {
    assert.match(
      renderToStaticMarkup(React.createElement(StudentHomeBack, { returnTo })),
      /href="\/student"/u,
    );
  }
});

test("课程内切换栏目、打开图谱保留有效来源，其他链接不受影响", () => {
  for (const [key, value] of [
    ["returnTo", home],
    ["analysisReturn", "/student/analytics"],
  ]) {
    const suffix = courseOriginParams({ [key]: value }).toString();
    for (const href of [
      "/student/courses/a/learning-center?tab=tasks",
      "/student/courses/a/knowledge-graph?classroomId=x",
      "/student/tasks",
    ]) {
      const content = renderToStaticMarkup(
        React.createElement(
          CourseOriginProvider,
          { suffix },
          React.createElement(StudentPageLink, { href }, "打开"),
        ),
      );
      assert.equal(
        content.includes(key + "=" + encodeURIComponent(value)),
        href !== "/student/tasks",
      );
    }
  }
  assert.equal(
    courseOriginParams({
      returnTo: "//example.com",
      analysisReturn: "/student/tasks",
    }).size,
    0,
  );
});
