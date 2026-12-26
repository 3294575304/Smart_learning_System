import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuestionAnswerEditor } from "@/components/questions/shared/question-answer-editor";
import { parseQuestionImportText } from "@/services/question-import/parser";

Object.assign(globalThis, { React });

test("多题预览中，相同选项数的单选题各自成组", () => {
  const html = renderToStaticMarkup(
    React.createElement(
      "div",
      null,
      ...["D", "B"].map((correct) =>
        React.createElement(QuestionAnswerEditor, {
          key: correct,
          type: "SINGLE_CHOICE",
          options: Array.from("ABCD", (label, index) => ({
            label,
            content: label,
            sortOrder: index + 1,
          })),
          answer: { kind: "CHOICE", correctOptionLabels: [correct] },
          onChange: () => {},
        }),
      ),
    ),
  );
  const groups = Array.from(html.matchAll(/name="([^"]+)"/gu), (m) => m[1]);
  assert.equal(groups.length, 8);
  assert.equal(new Set(groups.slice(0, 4)).size, 1);
  assert.equal(new Set(groups.slice(4)).size, 1);
  assert.notEqual(groups[0], groups[4]);
});

test("无效的编程题判题配置保留原文供教师修订", () => {
  const programmingConfig = { language: "PYTHON", timeLimitMs: -1 };
  const [q] = parseQuestionImportText(
    JSON.stringify([
      {
        type: "PYTHON_PROGRAMMING",
        title: "测试题目",
        content: "计算一个整数的平方",
        programmingConfig,
      },
    ]),
    "JSON",
    "test.json",
  );
  assert.equal(q.answer, null);
  assert.equal(q.programmingConfig, undefined);
  assert.deepEqual(JSON.parse(q.programmingConfigText!), programmingConfig);
});
