import assert from "node:assert/strict";
import test from "node:test";
import { QuestionType } from "@prisma/client";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

import {
  getQuestionFilterHref,
  QuestionFilters,
} from "@/components/questions/question-filters";
import { QuestionForm } from "@/components/questions/question-form";
import {
  questionListQuerySchema,
  questionUpsertSchema,
} from "@/services/questions/schemas";
import type { QuestionDetail } from "@/services/questions/types";

Object.assign(globalThis, { React });
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};
function render(element: React.ReactNode) {
  return renderToStaticMarkup(
    React.createElement(AppRouterContext.Provider, { value: router }, element),
  );
}

test("course filters explain unavailable concepts and retain course selection", () => {
  const courseId = "ccourse00000000000000001";
  const linkedCourseId = "ccourse00000000000000002";
  const html = render(
    React.createElement(QuestionFilters, {
      query: questionListQuerySchema.parse({ courseId: linkedCourseId }),
      courses: [
        {
          id: courseId,
          courseIds: [courseId, linkedCourseId],
          name: "英语",
          term: "2026",
          courseNo: "EN",
          classrooms: [],
          concepts: [],
          objectives: [],
        },
      ],
    }),
  );
  assert.match(html, /暂无正式知识点/u);
  assert.match(html, /尚未发布正式知识图谱/u);
  assert.match(html, />重置<\/button>/u);
  assert.match(html, /value="ccourse00000000000000001" selected/u);
  assert.match(html, /disabled=""/u);
});

test("切换题库课程时清理课程专用条件，保留通用筛选和返回来源", () => {
  const first = "ccourse00000000000000001";
  const second = "ccourse00000000000000002";
  const category = "ccategory00000000000000001";
  const query = questionListQuerySchema.parse({
    courseId: first,
    categoryId: category,
    page: "3",
    pageSize: "20",
    type: "TRUE_FALSE",
    status: "ACTIVE",
    courseConceptId: "CODE:KP-1",
    objectiveCode: "O1",
    defaultObjectiveKind: "ABILITY",
  });
  const current = new URLSearchParams({
    view: "manage",
    from: "course",
    fromCourseId: first,
  });
  const paramsFor = (change?: Parameters<typeof getQuestionFilterHref>[2]) =>
    new URL(getQuestionFilterHref(query, current, change), "http://localhost")
      .searchParams;

  assert.deepEqual(
    Object.fromEntries(
      paramsFor({ name: "courseId", value: second, keyword: "  判断 " }),
    ),
    {
      view: "manage",
      pageSize: "20",
      keyword: "判断",
      type: "TRUE_FALSE",
      status: "ACTIVE",
      courseId: second,
      page: "1",
      from: "course",
      fromCourseId: first,
    },
  );
  const all = paramsFor({ name: "courseId", value: "", keyword: "" });
  assert.equal(all.has("courseId"), false);
  assert.equal(all.has("categoryId"), false);
  assert.equal(all.get("type"), "TRUE_FALSE");

  assert.deepEqual(
    Object.fromEntries(paramsFor()),
    Object.fromEntries(current),
  );
});

test("题库保留旧分类链接的范围提示，筛选栏只提供课程选择", () => {
  const categoryId = "ccategory00000000000000001";
  const query = questionListQuerySchema.parse({ categoryId });
  const current = new URLSearchParams();
  const html = render(
    React.createElement(QuestionFilters, {
      query,
      courses: [],
      legacyScopeLabel: "英语题库",
    }),
  );
  assert.match(html, /当前范围：英语题库/u);
  assert.match(html, /aria-label="课程"/u);
  assert.doesNotMatch(html, /aria-label="课程分类"|全部课程分类/u);
  assert.match(html, />重置<\/button>/u);
  assert.match(
    getQuestionFilterHref(query, current, {
      name: "type",
      value: "TRUE_FALSE",
      keyword: "",
    }),
    new RegExp(`categoryId=${categoryId}`, "u"),
  );
  assert.equal(
    getQuestionFilterHref(query, current),
    "/teacher/questions?view=manage",
  );
});
function question(type: QuestionType): QuestionDetail {
  return {
    id: "cquestion0000000000000001",
    title: "通用课程题目",
    content: "请给出解答过程。",
    type,
    origin: "MANUAL",
    status: "ACTIVE",
    questionCategoryId: "ccategory00000000000000001",
    questionCategoryName: "Python 程序设计",
    revision: 1,
    tags: [],
    creator: { id: "cteacher0000000000000001", displayName: "教师" },
    knowledgePoints: [],
    assignmentReferenceCount: 0,
    canEdit: true,
    canDelete: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    explanation: "参考解析",
    options: [],
    answer:
      type === QuestionType.PYTHON_PROGRAMMING
        ? { kind: "PROGRAMMING" }
        : { kind: "REFERENCE", value: "参考答案与步骤" },
  };
}

test("historical programming filters retain their value while displaying a course-neutral type", () => {
  const html = render(
    React.createElement(QuestionFilters, {
      query: questionListQuerySchema.parse({ type: "PYTHON_PROGRAMMING" }),
      courses: [],
    }),
  );
  assert.match(html, /role="tab" aria-selected="true"[^>]*>编程<\/button>/u);
  assert.match(html, /role="tablist"/u);
  assert.doesNotMatch(html, /Python 编程题|C 编程题|Java 编程题/u);
});

test("subjective question editing supports mathematics, English and code analysis with the existing answer contract", () => {
  const detail = question(QuestionType.SHORT_ANSWER);
  const html = render(
    React.createElement(QuestionForm, {
      mode: "edit",
      knowledgePoints: [],
      categories: [
        { id: "ccategory00000000000000001", name: "Python 程序设计" },
      ],
      question: detail,
    }),
  );
  assert.match(html, /数学推导、英语写作或代码分析/u);
  assert.match(html, /教师人工批改/u);
  assert.match(html, /填写参考答案或得分要点/u);
  for (const title of ["高等数学：极限推导", "英语：写作", "Java：代码分析"]) {
    assert.ok(
      questionUpsertSchema.safeParse({
        title,
        content: detail.content,
        type: detail.type,
        options: [],
        answer: detail.answer,
        explanation: detail.explanation,
        knowledgePointIds: ["cknowledge00000000000001"],
        tags: [],
        questionCategoryId: detail.questionCategoryId,
        revision: detail.revision,
      }).success,
    );
  }
});

test("programming creation uses a generic type but clearly states the supported execution language", () => {
  const html = render(
    React.createElement(QuestionForm, {
      mode: "edit",
      knowledgePoints: [],
      categories: [
        { id: "ccategory00000000000000001", name: "Python 程序设计" },
      ],
      question: question(QuestionType.PYTHON_PROGRAMMING),
    }),
  );
  assert.match(html, /aria-pressed="true"[^>]*><span[^>]*>编程题/u);
  assert.match(html, /Python \/ C \/ C\+\+ 沙箱判题/u);
  assert.doesNotMatch(
    html,
    /<option[^>]*>C<\/option>|<option[^>]*>Java<\/option>/u,
  );
});

test("六种题型入口可见，选中状态明确，编程创建提供下一步", () => {
  const html = render(
    React.createElement(QuestionForm, {
      mode: "create",
      knowledgePoints: [],
      categories: [
        { id: "ccategory00000000000000001", name: "Python 程序设计" },
      ],
    }),
  );
  assert.equal((html.match(/aria-pressed=/gu) ?? []).length, 6);
  assert.match(html, /选择题型/u);
  assert.match(html, /切换题型会自动保留/u);
  assert.match(html, /支持 2–20 个选项/u);
  assert.doesNotMatch(html, /name="correct-option"[^>]* checked/u);
});

test("高级筛选默认折叠，已选知识点或课程目标时展开，筛选值不丢失", () => {
  const plain = render(
    React.createElement(QuestionFilters, {
      query: questionListQuerySchema.parse({}),
      courses: [],
    }),
  );
  assert.match(plain, /更多筛选/u);
  assert.match(plain, /aria-expanded="false"/u);
  assert.match(plain, /<div hidden="" id=/u);
  const selected = render(
    React.createElement(QuestionFilters, {
      query: questionListQuerySchema.parse({ defaultObjectiveKind: "ABILITY" }),
      courses: [],
    }),
  );
  assert.match(selected, /aria-expanded="true"/u);
  assert.doesNotMatch(selected, /<div hidden="" id=/u);
  assert.match(selected, /value="ABILITY" selected/u);
});

test("题目来源与题型组合筛选，清空来源后保留题型", () => {
  const query = questionListQuerySchema.parse({ origin: "AI", page: 3 });
  const params = new URL(
    getQuestionFilterHref(query, new URLSearchParams(), {
      name: "type",
      value: "SINGLE_CHOICE",
      keyword: "",
    }),
    "http://localhost",
  ).searchParams;
  assert.equal(params.get("origin"), "AI");
  assert.equal(params.get("page"), "1");
  const next = questionListQuerySchema.parse(Object.fromEntries(params));
  const cleared = new URL(
    getQuestionFilterHref(next, params, {
      name: "origin",
      value: "",
      keyword: "",
    }),
    "http://localhost",
  ).searchParams;
  assert.equal(cleared.get("type"), "SINGLE_CHOICE");
  assert.equal(cleared.has("origin"), false);
  assert.equal(
    questionListQuerySchema.safeParse({ origin: "UNKNOWN" }).success,
    false,
  );
});
