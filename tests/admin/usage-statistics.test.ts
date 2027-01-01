import assert from "node:assert/strict";
import test from "node:test";
import {
  NAVIGATION,
  getDashboardPageTitle,
  isNavigationItemActive,
} from "@/components/dashboard/navigation";
import {
  identifyIssues,
  initialTable,
  visibleSchools,
} from "@/components/super-admin/usage/model";
import {
  beijingDay,
  getUsageRange,
  validUsageRange,
  usageRangeSchema,
} from "@/services/super-admin/usage-range";
import type { UsageSchool } from "@/services/super-admin/usage-overview-types";

test("系统应用情况保留，使用统计是仅超管可见的独立相邻菜单", () => {
  const nav = NAVIGATION.SUPER_ADMIN.flatMap((group) => group.items);
  const index = nav.findIndex((i) => i.href === "/super-admin/showcase");
  assert.notEqual(index, -1);
  assert.equal(nav[index].label, "系统应用情况");
  const url = "/super-admin/usage";
  assert.equal(nav[index + 1].href, url);
  assert.equal(
    getDashboardPageTitle(url, NAVIGATION.SUPER_ADMIN),
    "使用与 AI 统计",
  );
  assert.deepEqual(
    nav.filter((item) => isNavigationItemActive(url, item)),
    [nav[index + 1]],
  );
  for (const role of ["ADMIN", "STUDENT", "TEACHER"] as const)
    assert(!NAVIGATION[role].some((g) => g.items.some((i) => i.href === url)));
});
test("统计覆盖北京时间完整自然日，拒绝不存在的日期、倒序、超长和未来范围", () => {
  const today = new Date("2026-12-31T16:00:00Z");
  assert.equal(beijingDay(today), "2027-01-01");
  const q = { from: "2026-12-02", to: "2027-01-01" };
  assert(validUsageRange(q, today));
  assert.equal(getUsageRange(q).end.toISOString(), "2027-01-01T16:00:00.000Z");
  for (const r of [
    { ...q, from: "2026-12-01" },
    { from: q.to, to: q.from },
    { from: q.to, to: "2027-01-02" },
  ])
    assert(!validUsageRange(r, today));
  for (const r of [
    { ...q, from: "2026-11-31" },
    { ...q, schoolId: " " },
    { ...q, teacherId: "t" },
  ])
    assert(!usageRangeSchema.safeParse(r).success);
});
test("百校对比先排序再分页，小样本与无调用行不产生高失败率预警", () => {
  const rows: UsageSchool[] = Array.from({ length: 126 }, (_, i) => {
    const failed = i === 100 ? 5 : i === 101 ? 6 : i === 7 ? 7 : 0;
    const base = {
      calls: i,
      failed,
      returned: i - failed,
      rejected: 0,
      quotaHits: 0,
      tokens: 0,
      unmetered: 0,
      cost: 0,
      p95Ms: null,
    };
    return {
      ...base,
      name: "测试学校" + i,
      schoolId: String(i),
      reports: 20,
      drafted: 20,
      fallback: i === 102 ? 4 : 3,
      activeUsers: 0,
      features: [
        { ...base, capability: "quality_report", label: "教学质量报告" },
      ],
    };
  });
  const alerts = identifyIssues(rows);
  assert.deepEqual(
    alerts.map((a) => [a.school.schoolId, a.tab, a.feature]),
    [
      ["101", 1, "quality_report"],
      ["102", 2, "fallback"],
    ],
  );
  assert.equal(visibleSchools(rows, alerts, initialTable)[0].calls, 125);
  assert.equal(
    visibleSchools(rows, alerts, { ...initialTable, status: "idle" }).length,
    1,
  );
  assert.equal(
    visibleSchools(rows, alerts, {
      ...initialTable,
      status: "alerts",
      term: "学校102",
    })[0].calls,
    102,
  );
  assert.equal(rows[0].calls, 0);
});
