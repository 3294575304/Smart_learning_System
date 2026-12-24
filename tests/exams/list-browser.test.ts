import { ExamOverview } from "@/components/exams/exam-overview";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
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

test("考试类型分别配色，已结束使用灰色", () => {
  for (const [type, color] of [
    ["MIDTERM", "amber"],
    ["REGULAR", "sky"],
    ["FINAL", "violet"],
  ] as const) {
    const html = renderToStaticMarkup(
      React.createElement(ExamTypeBadge, { type }),
    );
    assert.ok(html.includes(`bg-${color}-50`));
  }
  assert.match(render(), /bg-muted text-muted-foreground[^>]*><svg[^]*?<span>已结束<\/span>/);
});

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
  scope: { keyword?: string; classroomId?: string } = {},
  page = "",
  initialOverview = false,
) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(ExamListBrowser, {
        initialOverview,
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
  assert.match(html, />课程A · B班</u);
  assert.doesNotMatch(html, /A班/u);
  assert.match(html, /\/teacher\/exams\/new\?classroomId=class-b/u);
});

test("empty exam lists retain course and classroom filtering when courses exist", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(ExamListBrowser, {
        initialScope: {},
        initialPage: "",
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

test("考试工作台使用完整线框图标，列表独立保留筛选和考务入口", () => {
  const home = renderToStaticMarkup(
    React.createElement(ExamOverview, { exams, now, drafts: 2 }),
  );
  for (const type of ["REGULAR", "MIDTERM", "FINAL"])
    assert.ok(home.includes("type=" + type));
  assert.equal(
    home.match(
      /<svg[^>]+fill="none"[^>]+class="lucide lucide-(timer|calendar-days|graduation-cap)"/g,
    )?.length,
    3,
  );
  assert.ok(home.includes("status=ENDED"));
  assert.ok(home.includes("/teacher/exams?page=1"));
  assert.ok(home.includes("100.0%"));
  assert.doesNotMatch(home, /场次标题/);
  assert.match(render(), /考务与成绩/);
  assert.doesNotMatch(
    renderToStaticMarkup(
      React.createElement(ExamOverview, { exams: [], now, drafts: 0 }),
    ),
    /NaN|Infinity/,
  );
});

test("考试工作台和场次列表复用目录，期末考试可返回工作台", () => {
  const overview = render({}, "", true);
  assert.match(overview, /href="\/teacher\/exams\?type=FINAL"/u);
  assert.doesNotMatch(overview, /返回考试工作台/u);
  assert.match(overview, /暂无即将开始的考试/u);
  assert.match(overview, /考试类型与数量对比/u);
  assert.doesNotMatch(overview, /查看安排/u);
  const future = renderToStaticMarkup(
    React.createElement(ExamOverview, { exams, now: now - 5000, drafts: 0 }),
  );
  assert.match(future, /from-brand-strong to-brand/u);
  assert.match(future, /查看安排/u);
  assert.match(render(), /返回考试工作台/u);
});
