import React from "react";
import test from "node:test";
import assert from "node:assert/strict";
import { renderWithRouter } from "../helpers/render-with-router";
import { WrongQuestionList } from "../../components/wrong-questions/wrong-question-list";
import { ReviewContent } from "../../components/wrong-questions/review-content";
import type { WrongQuestionListItem } from "../../services/wrong-questions/types";
Object.assign(globalThis, { React });
const sample: WrongQuestionListItem = {
  id: "c123456789",
  questionId: "c123456781",
  type: "FILL_BLANK",
  summary: "填写输出",
  title: "统计记录",
  knowledgePoints: [],
  wrongCount: 2,
  lastWrongAt: new Date("2026-12-12T10:00:00Z"),
  recentWrongAnswer: "隐藏答案",
  isMastered: false,
  masteredAt: null,
  sourceType: "ASSIGNMENT",
  sourceCategory: "exam",
  sourceLabel: "期末测验",
  sourceRecordId: "c123456782",
  sourceGroup: "a",
  course: null,
  classroom: null,
};
test("按来源只显示一次考试名，保留详情、重练和编程题原始记录", () => {
  const html = renderWithRouter(
    React.createElement(WrongQuestionList, {
      items: [
        sample,
        { ...sample, id: "c123456790", type: "PYTHON_PROGRAMMING" },
      ],
      hasFilters: false,
      query: { page: 1, pageSize: 12, group: "source" },
      returnTo: "/student/wrong-questions?group=source",
    }),
  );
  assert.equal(html.split("期末测验").length, 2);
  assert.match(html, /巩固本组（1）/);
  assert.match(html, /查看详情/);
  assert.match(html, /mode=retry/);
  assert.match(html, /查看原作答/);
  assert.doesNotMatch(html, /隐藏答案|查看与练习/);
});
test("代码块支持复制，保留缩进并转义用户内容", () => {
  const html = renderWithRouter(
    React.createElement(ReviewContent, {
      text: "题目\nfor i in range(5):\n    print('<script>')",
    }),
  );
  assert.match(html, /复制代码/);
  assert.match(html, /tok-keyword/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /    /);
});

test("来源模式首组展开，其余保留统计，按题浏览展示全部卡片", () => {
  for (const group of ["source", "question"] as const) {
    const html = renderWithRouter(
      React.createElement(WrongQuestionList, {
        items: [
          sample,
          {
            ...sample,
            id: "c123456794",
            sourceLabel: "阶段测验",
            sourceGroup: "b",
            title: "第二组题目",
          },
        ],
        hasFilters: false,
        query: { page: 1, pageSize: 12, group },
        returnTo: "/student/wrong-questions?group=" + group,
      }),
    );
    assert.match(html, /阶段测验/);
    assert.equal(html.includes("第二组题目"), group === "question");
    assert.equal(html.includes("展开全部"), group === "source");
    assert.equal(html.split("<article").length - 1, group === "source" ? 1 : 2);
    assert.match(html, /重新练习/);
  }
});
