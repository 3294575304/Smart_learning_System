import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CandidateReview,
  type Candidate,
} from "@/components/questions/ai/candidate-review";
import type { ProgrammingConfigRevisionInput } from "@/services/programming-questions/schemas";

Object.assign(globalThis, { React });

const config: ProgrammingConfigRevisionInput = {
  standardCode: "for n in range(2):\n    print(n < 1)",
  starterCode: "# 请补充代码",
  totalPoints: 5,
  limits: {
    cpuTimeMs: 1000,
    wallTimeMs: 2000,
    memoryBytes: 67108864,
    outputBytes: 16384,
    processCount: 2,
  },
  testCases: [
    {
      visibility: "HIDDEN",
      name: "边界情况",
      stdin: "2\n",
      expectedOutput: "True\nFalse\n",
      points: 3,
      sortOrder: 2,
    },
    {
      visibility: "PUBLIC",
      name: "默认值",
      stdin: "",
      expectedOutput: "True\nFalse\n",
      points: 2,
      sortOrder: 1,
    },
  ],
};

function renderCandidate(programmingConfig: Candidate["programmingConfig"]) {
  return renderToStaticMarkup(
    React.createElement(CandidateReview, {
      candidate: {
        id: "candidate",
        ordinal: 1,
        revision: 1,
        status: "REVIEW",
        primaryConceptId: null,
        confirmedQuestionId: null,
        sourceRefs: [],
        qualityFlags: [],
        reviewHistory: [],
        questionJson: {
          title: "比较大小",
          content: "逐行输出比较结果",
          explanation: "使用循环进行比较",
          type: programmingConfig ? "PYTHON_PROGRAMMING" : "SHORT_ANSWER",
          answer: programmingConfig
            ? { kind: "PROGRAMMING" }
            : { kind: "REFERENCE", value: "简答题答案" },
          tags: ["比较"],
          options: [],
          knowledgePointIds: [],
          questionCategoryId: "category",
        },
        programmingConfig,
      },
      batchId: "batch",
      graphNodes: [],
      objectives: [],
      hasSyllabus: false,
      selectedConceptId: "",
      onChange() {},
      onError() {},
      onConceptChange() {},
      onEditingChange() {},
    }),
  );
}

test("教师展开编程候选题可对照用例和参考代码，按判题顺序展示并保留原文格式", () => {
  const html = renderCandidate(config);
  assert.match(html, /测试用例与参考答案[\s\S]*2 组 · 5 分 · 限时 2000 ms/u);
  assert.match(
    html,
    /公开样例[\s\S]*默认值[\s\S]*2 分[\s\S]*隐藏用例[\s\S]*边界情况[\s\S]*3 分/u,
  );
  assert.match(
    html,
    /标准输入[\s\S]*（空）[\s\S]*期望输出[\s\S]*True\nFalse\n/u,
  );
  assert.match(html, /参考答案（仅教师可见）[\s\S]*Python 3/u);
  assert.ok(
    html.includes("<code>for n in range(2):\n    print(n &lt; 1)</code>"),
  );
  assert.ok(html.includes("<code># 请补充代码</code>"));
  assert.doesNotMatch(html, /standardCode|expectedOutput/u);
  assert.equal(config.testCases[0].sortOrder, 2);
});

test("没有参考代码时不把初始代码当作答案，普通题仍显示原答案", () => {
  const html = renderCandidate({ ...config, standardCode: "  " });
  assert.match(html, /<code>暂无参考答案<\/code>/u);
  const shortAnswer = renderCandidate(null);
  assert.match(shortAnswer, /简答题答案/u);
  assert.doesNotMatch(shortAnswer, /测试用例与参考答案/u);
});
