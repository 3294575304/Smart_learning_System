import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { QuestionList } from "@/components/questions/question-list";
import { QuestionReviewContent } from "@/components/questions/question-review-content";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionListItem } from "@/services/questions/types";

Object.assign(globalThis, { React });

test("题目解析直接显示，并仅高亮已标记的正确选项", () => {
  const html = renderToStaticMarkup(
    React.createElement(QuestionReviewContent, {
      content: "阅读题干",
      options: [
        { id: "a", label: "A", content: "相同选项文本", isCorrect: true },
        { id: "b", label: "B", content: "相同选项文本", isCorrect: false },
        { id: "c", label: "C", content: "另一正确选项", isCorrect: true },
      ],
      heading: "h3",
      explanation: "核对答案依据。",
    }),
  );
  assert.equal((html.match(/正确答案/g) ?? []).length, 2);
  assert.equal((html.match(/bg-green-50/g) ?? []).length, 2);
  assert.match(html, /<h3[^>]*>答案解析/);
  assert.match(html, /核对答案依据。/);
  assert.doesNotMatch(html, /<details/);
});
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
const base: QuestionListItem = {
  id: "question-card",
  title: "函数定义",
  content: "选择正确的函数定义。",
  type: "SINGLE_CHOICE",
  origin: "AI_GENERATED",
  status: "ACTIVE",
  questionCategoryId: "python-category",
  questionCategoryName: "Python 程序设计",
  revision: 1,
  tags: ["函数"],
  creator: { id: "teacher", displayName: "示例教师" },
  knowledgePoints: [],
  courseGraphConcepts: [{ id: "concept", code: "C01", name: "函数定义" }],
  courseObjectives: [
    { code: "1", title: "知识" },
    { code: "2", title: "能力" },
  ],
  assignmentReferenceCount: 3,
  canEdit: true,
  canDelete: true,
  createdAt: new Date("2026-11-15T00:00:00Z"),
  updatedAt: new Date("2026-11-15T00:00:00Z"),
};
function render(
  items: QuestionListItem[],
  hasFilters = false,
  returnQuery?: string,
) {
  return renderToStaticMarkup(
    React.createElement(
      AppRouterContext.Provider,
      { value: router },
      React.createElement(QuestionList, {
        items,
        courseId: "course",
        hasFilters,
        returnQuery,
      }),
    ),
  );
}

test("六种题型保留明确文字和独立类型标识，并保留详情与管理入口", () => {
  for (const type of Object.keys(
    QUESTION_TYPE_LABELS,
  ) as QuestionListItem["type"][]) {
    const html = render([{ ...base, type }]);
    assert.ok(html.includes(QUESTION_TYPE_LABELS[type]));
    assert.ok(html.includes(`data-question-type="${type}"`));
    assert.match(html, /href="\/teacher\/questions\/question-card"/u);
    assert.match(html, /aria-label="编辑题目"/u);
    assert.match(html, /aria-label="归档题目"/u);
    assert.match(html, /AI 生成题目 · 已审核/u);
    assert.match(html, /bg-violet-100/u);
    assert.match(html, /C01 · 函数定义/u);
    assert.match(html, /引用 3 次/u);
  }
});

test("人工题目不显示 AI 标识", () => {
  const html = render([{ ...base, origin: "MANUAL" }]);
  assert.doesNotMatch(html, /AI 生成题目 · 已审核/u);
});

test("课程目标未分类与未绑定课程知识点不会伪装成全局分类", () => {
  const unbound = render([
    {
      ...base,
      courseObjectives: [],
      defaultObjectiveKind: "KNOWLEDGE",
      courseGraphConcepts: [],
    },
  ]);
  assert.match(unbound, /待分类/u);
  assert.match(unbound, /未绑定课程知识点/u);
  assert.doesNotMatch(unbound, />1 · 知识</u);
  const noCourse = render([{ ...base, courseGraphConcepts: undefined }]);
  assert.doesNotMatch(noCourse, /选择课程后查看该课程的知识点分类/u);
});

test("题库卡片显示同题的全部课程目标", () => {
  assert.match(render([base]), />1 · 知识 \/ 2 · 能力</u);
});

test("草稿、题干核对与空结果继续保留，卡片不增加不存在的作答预览", () => {
  const html = render([
    {
      ...base,
      status: "DRAFT",
      content: "题干\n参考答案：示例",
      assignmentReferenceCount: 0,
    },
  ]);
  assert.match(html, />草稿</u);
  assert.match(html, /待核对题干/u);
  assert.doesNotMatch(html, /预览题目/u);
  assert.match(render([]), /暂无题目/u);
  assert.match(render([], true), /没有符合条件的题目/u);
});

test("详情链接完整保留课程、中文检索词、题型和分页", () => {
  const query = new URLSearchParams({
    view: "manage",
    courseId: "course",
    keyword: "循环 & 判断？".repeat(12),
    type: "SINGLE_CHOICE",
    page: "3",
  }).toString();
  const markup = render([base], true, query);
  const href = markup.match(
    /href="(\/teacher\/questions\/question-card\?returnQuery=[^"]+)"/u,
  )?.[1];
  assert.ok(href);
  assert.equal(
    new URL(href, "http://local").searchParams.get("returnQuery"),
    query,
  );
});
