import type { UsageSchool } from "./usage-overview-types";

export function schoolActivity(schools: UsageSchool[]) {
  const registered = schools.filter((s) => s.schoolId !== null);
  return {
    total: registered.length,
    active: registered.filter(
      (s) => s.activeUsers > 0 || s.reports > 0 || s.calls > 0,
    ).length,
    usingAI: registered.filter((s) => s.calls > 0).length,
  };
}
export type Issue = {
  school: UsageSchool;
  label: string;
  detail: string;
  feature?: string;
  tab: number;
  count: number;
  level: number;
};

export function identifyIssues(schools: UsageSchool[]) {
  const issues: Issue[] = [];
  for (const school of schools) {
    for (const item of school.features) {
      if (item.calls >= 100 && item.failed * 20 > item.calls)
        issues.push({
          school,
          tab: 1,
          level: 2,
          feature: item.capability,
          label: item.label + "失败率偏高",
          detail: item.failed + " / " + item.calls + " 次失败",
          count: item.failed,
        });
    }
    if (school.drafted >= 20 && school.fallback * 100 > school.drafted * 15)
      issues.push({
        school,
        tab: 2,
        feature: "fallback",
        level: 2,
        label: "报告规则回退占比偏高",
        detail: school.fallback + " / " + school.drafted + " 份回退",
        count: school.fallback,
      });
    if (school.quotaHits)
      issues.push({
        school,
        tab: 1,
        level: 1,
        label: "额度预警或拦截",
        detail:
          school.quotaHits + " 次涉及额度，含 " + school.rejected + " 次拦截",
        count: school.quotaHits,
      });
    if (school.unmetered)
      issues.push({
        school,
        tab: 3,
        level: 0,
        label: "用量记录不完整",
        detail: school.unmetered + " 次未计入费用",
        count: school.unmetered,
      });
  }
  return issues.sort((a, b) => b.level - a.level || b.count - a.count);
}
