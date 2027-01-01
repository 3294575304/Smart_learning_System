import type { Issue } from "@/services/super-admin/usage-issues";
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
export {
  identifyIssues,
  type Issue,
} from "@/services/super-admin/usage-issues";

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
        Number(a.schoolId === null) - Number(b.schoolId === null) ||
        score(b) - score(a) ||
        b.calls - a.calls ||
        a.name.localeCompare(b.name, "zh-CN"),
    );
}
