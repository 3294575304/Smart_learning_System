import assert from "node:assert/strict";
import test from "node:test";

import { summarizeAIGovernanceLogs } from "@/services/ai/governance-metrics";

test("summarizeAIGovernanceLogs 正确汇总调用成功率、Token 成本、能力与学校分布", () => {
  const result = summarizeAIGovernanceLogs(
    [
      {
        schoolId: "s1",
        capability: "question_generation",
        outcome: "RETURNED",
        totalTokens: 500_000,
        latencyMs: 2000,
        wouldLimit: false,
      },
      {
        schoolId: "s1",
        capability: "question_generation",
        outcome: "REJECTED",
        totalTokens: null,
        latencyMs: 0,
        wouldLimit: true,
      },
      {
        schoolId: "s2",
        capability: "syllabus_parse",
        outcome: "RETURNED",
        totalTokens: 500_000,
        latencyMs: 4000,
        wouldLimit: false,
      },
    ],
    new Map([
      ["s1", "示范工程学院"],
      ["s2", "信息科学技术学院"],
    ]),
    {
      days: 7,
      quotaMode: "enforce",
      externalCallsDisabled: false,
      costPerMillionTokensCny: 2.0,
    },
  );

  assert.equal(result.totals.calls, 3);
  assert.equal(result.totals.returnedCalls, 2);
  assert.equal(result.totals.rejectedCalls, 1);
  assert.equal(result.totals.successRate, 66.7);
  assert.equal(result.totals.totalTokens, 1_000_000);
  assert.equal(result.totals.estimatedCostCny, 2.0);
  assert.equal(result.totals.avgLatencyMs, 2000);
  assert.equal(result.totals.quotaThresholdHits, 1);
  assert.equal(result.byCapability[0]?.label, "AI 智能出题");
  assert.equal(result.bySchool[0]?.schoolName, "示范工程学院");
  assert.equal(result.bySchool[0]?.quotaThresholdHits, 1);
});
