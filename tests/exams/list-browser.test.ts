import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ExamListBrowser } from "@/components/exams/exam-list-browser";
import type { ExamListItem } from "@/services/exams/list-filter";

Object.assign(globalThis, { React });
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
const now = Date.parse("2026-12-09T10:00:00Z");
const exams: ExamListItem[] = Array.from({ length: 16 }, (_, index) => ({
  id: `exam-${index}`,
  title: `场次标题 ${index}`,
  type: "FINAL",
  courseId: "course-a",
  course: { name: "课程A" },
  startsAt: new Date(now - 2000),
  endsAt: new Date(now - 1000),
  cancelledAt: null,
  assignments: [
    { id: `assignment-${index}`, classroom: { id: "class-a", name: "A班" } },
    { id: `other-${index}`, classroom: { id: "class-b", name: "B班" } },
  ],
}));
function render(
  scope: { type?: "FINAL"; keyword?: string; classroomId?: string } = {},
  page = "",
) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(ExamListBrowser, {
        initialScope: scope,
        initialPage: page,
        initialNow: now,
        allExams: exams,
        allDrafts: [],
        courses: [],
        returnOriginQuery: "from=classroom&fromClassroomId=class-a",
        returnLink: null,
        createdTitle: "",
      }),
    ),
  );
}
test("exam list renders page two from the complete catalog with accurate count and native pagination", () => {
  const html = render({}, "2");
  assert.match(html, /共 16 场考试/u);
  assert.match(html, />场次标题 15</u);
  assert.doesNotMatch(html, />场次标题 0</u);
  assert.match(html, /第 2 \/ 2 页/u);
  assert.doesNotMatch(html, /正在更新/u);
});
test("exam keyword filtering finds the last page item and retains context in detail links", () => {
  const html = render({ keyword: "场次标题 15" });
  assert.match(html, /筛选出 1 场考试/u);
  assert.match(html, /\/teacher\/exams\/exam-15\?keyword=/u);
  assert.doesNotMatch(html, /场次标题 14</u);
});
test("class filtering renders only that class in multi-class exam cards", () => {
  const html = render({ classroomId: "class-b" });
  assert.match(html, />B班</u);
  assert.doesNotMatch(html, /A班、B班/u);
  assert.match(html, /\/teacher\/exams\/new\?classroomId=class-b/u);
});

test("empty exam lists retain course and classroom filtering when courses exist", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(ExamListBrowser, {
        initialScope: {},
        initialPage: "1",
        initialNow: now,
        allExams: [],
        allDrafts: [],
        courses: [
          {
            id: "course-a",
            name: "课程A",
            term: "2026秋",
            courseNo: "A",
            classrooms: [{ id: "class-a", name: "A班" }],
          },
        ],
        returnOriginQuery: "",
        returnLink: null,
        createdTitle: "",
      }),
    ),
  );
  assert.match(html, /aria-label="筛选考试"/u);
  assert.match(html, /暂无考试场次/u);
  assert.match(html, /课程A/u);
  assert.match(html, /A班/u);
});

test("考试管理默认显示三类入口，进入期末考试后显示筛选及原列表", () => {
  const home = render();
  for (const type of ["REGULAR", "MIDTERM", "FINAL"])
    assert.ok(home.includes("type=" + type));
  assert.match(home, /考务状态一览/u);
  assert.match(home, /考务快捷操作/u);
  assert.match(home, /期末考试 100.0%/u);
  assert.match(home, /text-white!">发布前核对考试时段与班级名单/u);
  assert.doesNotMatch(home, /tt-split-b-side/u);
  for (const route of ["drafts", "import", "new"])
    assert.ok(home.includes("/teacher/exams/" + route));
  assert.doesNotMatch(home, /aria-label="筛选考试"|场次标题 0</u);
  const list = render({ type: "FINAL" });
  assert.match(list, /返回分类/u);
  assert.match(list, /aria-label="筛选考试"/u);
  assert.match(list, /场次标题 0</u);
});
