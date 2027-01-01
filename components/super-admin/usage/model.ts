import type { UsageSchool } from "@/services/super-admin/usage-overview-types";
export interface Destination {
  tab: number;
  schoolId?: string;
  feature?: string;
}
export const initialTable = {
  mode: "summary",
  term: "",
  status: "all",
  sort: "calls",
  page: 0,
  size: 10,
};
export type TableQuery = typeof initialTable;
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

export function visibleSchools(
  schools: UsageSchool[],
  issues: Issue[],
  query: TableQuery,
) {
  const marked = new Set(issues.map((i) => i.school.schoolId));
  const key = query.term.trim().normalize("NFKC").toLowerCase();
  const score = (s: UsageSchool) => {
    switch (query.sort) {
      case "failure":
        return s.calls ? s.failed / s.calls : -1;
      case "cost":
        return s.cost ?? -1;
      case "reports":
        return s.reports;
      case "active":
        return s.activeUsers;
      default:
        return s.calls;
    }
  };
  return schools
    .filter(
      (s) =>
        s.name.normalize("NFKC").toLowerCase().includes(key) &&
        (query.status === "all" ||
          (query.status === "alerts" && marked.has(s.schoolId)) ||
          (query.status === "idle" && !s.calls) ||
          (query.status === "used" && s.calls > 0)),
    )
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        b.calls - a.calls ||
        a.name.localeCompare(b.name, "zh-CN"),
    );
}
