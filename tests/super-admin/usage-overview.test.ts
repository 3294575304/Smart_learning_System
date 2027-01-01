import assert from "node:assert/strict";
import test from "node:test";
import { prisma } from "@/lib/prisma";
import {
  AuthenticationError,
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { ProvisioningError } from "@/services/super-admin/provisioning-errors";
import { getUsageOverview } from "@/services/super-admin/usage-overview";
import {
  buildUsageOverview,
  type MetricRow,
} from "@/services/super-admin/usage-overview-model";
import { getUsageRange } from "@/services/super-admin/usage-range";

const query = { from: "2025-12-31", to: "2026-01-01" };
const initial: Parameters<typeof buildUsageOverview>[0] = {
  ...getUsageRange(query),
  schools: [
    { id: "a", name: "同名大学" },
    { id: "b", name: "同名大学" },
  ],
  metrics: [],
  buckets: [],
  activity: [],
  costPerMillion: 2,
  quotaMode: "shadow",
};

test("未登录不执行查询，无权账号和无效日期都不能读取统计", async (t) => {
  await assert.rejects(getUsageOverview("", query), AuthenticationError);
  const tx = {
    user: {
      findUnique: async ({
        where,
      }: {
        where: { id: string; role: string };
      }) => {
        assert.equal(where.role, "SUPER_ADMIN");
        return where.id === "root" ? { id: "root" } : null;
      },
    },
    school: { findMany: async () => [] },
  };
  // Prisma 通过代理提供方法，Node 的 mock.method 无法读取对应的属性描述符。
  const original = prisma.$transaction;
  t.after(() => {
    prisma.$transaction = original;
  });
  Object.assign(prisma, {
    $transaction: (fn: (arg: typeof tx) => Promise<unknown>) => fn(tx),
  });
  await assert.rejects(getUsageOverview("teacher", query), AuthorizationError);
  await assert.rejects(
    getUsageOverview("root", { ...query, to: "2026-03-01" }),
    ProvisioningError,
  );
  await assert.rejects(
    getUsageOverview("root", { ...query, schoolId: "stale" }),
    ResourceNotFoundError,
  );
});

test("空时段保留零调用学校、跨年北京日期及24个时段", () => {
  const result = buildUsageOverview(initial);
  assert.equal(result.schools.length, 2);
  assert.deepEqual(
    result.totals.daily.map((d) => d.date),
    ["2025-12-31", "2026-01-01"],
  );
  assert.equal(result.totals.hourly.length, 24);
  assert.equal(result.totals.p95Ms, null);
  assert.equal(result.totals.cost, 0);
  assert.deepEqual(result.features, []);
});

const sample: MetricRow = {
  allSchools: false,
  schoolId: "a",
  capability: "quality_report",
  returned: 3,
  failed: 1,
  rejected: 2,
  quotaHits: 2,
  tokens: 500_000,
  unmetered: 1,
  p95Ms: 567,
};

test("独立计算学校、功能与总计，失败分布排除拦截，学校同名仍按ID隔离", () => {
  const result = buildUsageOverview({
    ...initial,
    metrics: [
      sample,
      { ...sample, capability: null },
      { ...sample, schoolId: null, allSchools: true },
      { ...sample, schoolId: null, allSchools: true, capability: null },
    ],
    activity: [
      { schoolId: "a", activeUsers: 2, reports: 0, drafted: 0, fallback: 0 },
      { schoolId: "a", activeUsers: 0, reports: 3, drafted: 2, fallback: 1 },
    ],
    buckets: [
      {
        capability: "quality_report",
        dayIndex: 1,
        hour: null,
        code: null,
        calls: 4,
        failed: 1,
      },
      {
        capability: "quality_report",
        dayIndex: null,
        hour: 0,
        code: null,
        calls: 4,
        failed: 1,
      },
      {
        capability: "quality_report",
        dayIndex: null,
        hour: null,
        code: "PROVIDER_TIMEOUT",
        calls: 1,
        failed: 1,
      },
    ],
  });
  const [a, b] = result.schools;
  assert.equal(a.activeUsers, 2);
  assert.equal(a.reports, 3);
  assert.equal(a.drafted, 2);
  assert.equal(a.fallback, 1);
  assert.equal(a.features[0].label, "教学质量报告");
  assert.equal(a.features[0].cost, 1);
  assert.equal(b.calls, 0);
  assert.equal(b.reports, 0);
  assert.equal(result.schools.length, 2);
  for (const item of [result.features[0], result.totals]) {
    assert.equal(item.calls, 4);
    assert.equal(item.rejected, 2);
    assert.equal(item.cost, 1);
    assert.equal(item.hourly[0].failed, 1);
    assert.equal(item.daily[1].calls, 4);
    assert.equal(item.errors[0].label, "请求超时");
    assert.equal(item.errors[0].count, 1);
  }
});

test("历史无归属记录不冒充全校合计，缺失计量不显示为免费，未知异常不透传", () => {
  const row = { ...sample, schoolId: null, tokens: 0, unmetered: 4 };
  const result = buildUsageOverview({
    ...initial,
    metrics: [
      row,
      { ...row, capability: null },
      { ...row, allSchools: true },
      { ...row, allSchools: true, capability: null },
    ],
    buckets: [
      {
        capability: "quality_report",
        dayIndex: null,
        hour: null,
        code: "sensitive data",
        calls: 1,
        failed: 1,
      },
    ],
  });
  assert.equal(result.schools.length, 3);
  assert.equal(result.schools[2].schoolId, null);
  assert.equal(result.schools[2].calls, 4);
  assert.equal(result.totals.calls, 4);
  assert.equal(result.totals.cost, null);
  assert.equal(result.features[0].cost, null);
  assert.equal(result.totals.errors[0].code, "OTHER");
  assert(!JSON.stringify(result).includes("sensitive data"));
});
