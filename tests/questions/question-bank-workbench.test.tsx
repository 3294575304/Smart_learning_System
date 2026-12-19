import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { QuestionBankWorkbench } from "@/components/questions/question-bank-workbench";

test("题库工作台展示总数和全部题型，并保留创建编辑入口与返回来源", () => {
  const html = renderToStaticMarkup(
    React.createElement(QuestionBankWorkbench, {
      result: {
        items: [],
        pagination: { page: 1, pageSize: 20, total: 12, totalPages: 1 },
        typeCounts: { SINGLE_CHOICE: 7, SHORT_ANSWER: 5 },
        objectiveCourses: [
          {
            id: "course-a",
            label: "Python",
            objectives: ["知识", "能力", "素养", "实践"].map((title, i) => ({
              code: "OBJ-" + (i + 1),
              title,
              count: i === 0 ? 7 : 0,
            })),
          },
        ],
        originCounts: { AI_GENERATED: 4, AI_ASSISTED: 2, MANUAL: 6 },
      },
      returnOriginParams: { from: "course" },
    }),
  );

  assert.match(html, /当前题目数量/u);
  for (const origin of ["AI", "MANUAL"])
    assert.ok(html.includes("origin=" + origin));
  for (const code of ["OBJ-1", "OBJ-2", "OBJ-3", "OBJ-4"])
    assert.ok(html.includes("courseId=course-a&amp;objectiveCode=" + code));
  assert.match(html, /OBJ-1[\s\S]*知识[\s\S]*>7</u);
  assert.match(html, /AI 生成题目[\s\S]*?>6<[\s\S]*?题/u);
  assert.match(html, /非 AI 生成题目[\s\S]*?>6<[\s\S]*?题/u);
  assert.match(
    html,
    /想快速扩充题库？[\s\S]*按课程内容生成候选题，逐题审核后再入库。/u,
  );
  assert.match(
    html,
    /href="\/teacher\/questions\/ai"[^>]*>[\s\S]*?立即 AI 出题/u,
  );
  assert.match(html, /创建 \/ 编辑题目/u);
  assert.match(html, /题库分类数据汇总/u);
  assert.match(html, /view=manage&amp;from=course/u);
  for (const type of [
    "SINGLE_CHOICE",
    "MULTIPLE_CHOICE",
    "TRUE_FALSE",
    "FILL_BLANK",
    "SHORT_ANSWER",
    "PYTHON_PROGRAMMING",
  ]) {
    assert.match(html, new RegExp(`type=${type}`, "u"));
  }
  assert.match(html, /单选题/u);
  assert.match(html, /简答与解答题/u);
});
