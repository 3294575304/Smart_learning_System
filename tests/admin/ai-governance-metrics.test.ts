import assert from "node:assert/strict";
import test from "node:test";
import { governanceMetrics } from "@/services/ai/governance-metrics";
import {
  buildUsageOverview,
  type MetricRow,
} from "@/services/super-admin/usage-overview-model";
import {
  schoolActivity,
  identifyIssues,
} from "@/services/super-admin/usage-issues";
import {
  getUsageRange,
  recentDays,
  beijingDay,
} from "@/services/super-admin/usage-range";

const range = getUsageRange(
  recentDays(beijingDay(new Date("2026-12-31T19:00:00Z")), 7),
);
const sample: MetricRow = {
  schoolId: "a",
  allSchools: false,
  capability: "question_generation",
  returned: 90,
  failed: 10,
  rejected: 5,
  quotaHits: 5,
  tokens: 1000000,
  unmetered: 3,
  avgLatencyMs: 3000,
  p95Ms: 5000,
};
function matched(row: MetricRow) {
  return buildUsageOverview({
    ...range,
    schools: [
      { id: "a", name: "示范工程学院" },
      { id: "b", name: "示范信息学院" },
    ],
    metrics: [
      row,
      { ...row, capability: null },
      { ...row, allSchools: true, schoolId: null },
      { ...row, allSchools: true, schoolId: null, capability: null },
    ],
    activity: [
      { schoolId: "b", reports: 1, drafted: 1, fallback: 0, activeUsers: 0 },
      { schoolId: null, reports: 0, drafted: 0, fallback: 0, activeUsers: 3 },
    ],
    buckets: [],
    costPerMillion: 2,
    quotaMode: "enforce",
  });
}
test("治理与统计共用北京时间自然日和已发送分母，跨年、拦截及未关联学校口径一致", () => {
  assert.equal(range.start.toISOString(), "2026-12-25T16:00:00.000Z");
  assert.equal(range.end.toISOString(), "2027-01-01T16:00:00.000Z");
  const data = matched(sample),
    r = governanceMetrics(data, 7),
    t = r.totals;
  assert.equal(t.calls, 100);
  assert.equal(t.returnedCalls, 90);
  assert.equal(t.failedCalls, 10);
  assert.equal(t.rejectedCalls, 5);
  assert.equal(t.successRate, 90);
  assert.equal(t.totalTokens, 1000000);
  assert.equal(t.estimatedCostCny, 2);
  assert.equal(t.avgLatencyMs, 3000);
  assert.equal(t.quotaThresholdHits, 5);
  assert.equal(r.byCapability[0].label, "AI 智能出题");
  assert.equal(r.byCapability[0].successRate, 90);
  assert.equal(r.bySchool[0].schoolName, "示范工程学院");
  assert.deepEqual(schoolActivity(data.schools), {
    total: 2,
    active: 2,
    usingAI: 1,
  });
  assert.equal(r.issueCount, identifyIssues(data.schools).length);
  assert.equal(r.issueCount, 3);
});
test("仅拦截时无返回率，全部缺失用量时不记作免费", () => {
  const none = matched({
    ...sample,
    returned: 0,
    failed: 0,
    tokens: 0,
    unmetered: 0,
    avgLatencyMs: null,
    p95Ms: null,
  });
  const empty = governanceMetrics(none, 7).totals;
  assert.equal(empty.successRate, null);
  assert.equal(empty.calls, 0);
  assert.equal(empty.avgLatencyMs, null);
  assert.deepEqual(schoolActivity(none.schools), {
    total: 2,
    active: 1,
    usingAI: 0,
  });
  const all = governanceMetrics(
    matched({ ...sample, unmetered: 100, tokens: 0 }),
    7,
  ).totals;
  assert.equal(all.estimatedCostCny, null);
  assert.equal(all.unmetered, 100);
});
