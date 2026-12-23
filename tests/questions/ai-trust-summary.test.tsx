import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BatchTrustSummary,
  candidateNeedsAttention,
} from "@/components/questions/ai/batch-trust-summary";
import { CandidateEvidence } from "@/components/questions/ai/candidate-evidence";

test("BatchTrustSummary 汇总引用、沙箱验证与需重点复核数量并暴露筛选按钮", () => {
  const candidates = [
    {
      sourceRefs: [{ id: "r1", locator: "chapters.CH-1", text: "正文" }],
      qualityFlags: ["PROGRAMMING_VERIFIED"],
    },
    {
      sourceRefs: [],
      qualityFlags: ["UNVERIFIED_REFERENCE"],
    },
  ];
  assert.equal(candidateNeedsAttention(candidates[0]!), false);
  assert.equal(candidateNeedsAttention(candidates[1]!), true);

  const html = renderToStaticMarkup(
    React.createElement(BatchTrustSummary, {
      candidates,
      onlyAttention: false,
      onToggleAttention: () => {},
    }),
  );
  assert.match(html, /AI 生成可信度与审核摘要/u);
  assert.match(html, /1 \/ 2 题/u);
  assert.match(html, /仅看需重点复核 \(1\)/u);

  const cleanHtml = renderToStaticMarkup(
    React.createElement(CandidateEvidence, { candidate: candidates[0]! }),
  );
  assert.match(cleanHtml, /引用完整 · 沙箱已验/u);

  const warnHtml = renderToStaticMarkup(
    React.createElement(CandidateEvidence, { candidate: candidates[1]! }),
  );
  assert.match(warnHtml, /需重点复核/u);
});
