// Return links carry only navigation state. Paths always come from the current
// role's menu, never from a URL supplied by the caller.
type Role = "major" | "college" | "school";
type Query = Pick<URLSearchParams, "get" | "getAll">;
type Target = { href: string; label: string };
export const schoolInspectionTabs: [string, string][] = [
  ["home", "单专业概览"],
  ["approval", "五步评价核查"],
  ["plan", "培养方案与大纲"],
  ["points", "指标点管理"],
  ["instances", "历届评价档案"],
  ["courses", "课程目标达成数据"],
  ["overview", "毕业要求达成度"],
  ["improvement", "历届对比与持续改进"],
];

const locationKeys = [
  "workspaceId",
  "cycleId",
  "view",
  "subTab",
  "step",
  "from",
  "scopeCollege",
  "scopeBatch",
  "scopeTab",
  "scopeFilter",
  "scopeQuery",
  "auditFilters",
  "review",
  "course",
  "issue",
  "reviewVersion",
  "pointId",
] as const;

function pick(query: Query, keys: readonly string[]) {
  const next = new URLSearchParams();
  for (const key of keys) {
    const value = query.get(key);
    if (value) next.set(key, value);
  }
  return next;
}

function path(base: string, params: URLSearchParams) {
  return params.size ? base + "?" + params : base;
}

// Each entry is independent so repeated trips between two views don't
// recursively encode the entire previous URL.
export function rememberSection(
  query: URLSearchParams,
  current: string,
  next: string,
  step?: string,
) {
  if (current === next) return;
  const trail = query.getAll("via");
  const existing = trail.findIndex(
    (entry) => new URLSearchParams(entry).get("section") === next,
  );
  const source = pick(query, locationKeys);
  source.set("section", current);
  if (step) source.set("step", step);
  if (current === "plan" && next === "wizard") source.set("subTab", "syllabus");
  const entries =
    existing < 0 ? [...trail, source.toString()] : trail.slice(0, existing);
  query.delete("via");
  for (const entry of entries.slice(-4)) query.append("via", entry);
}

// Keep the inspected batch for the way back without filtering the audit log to it.
export function schoolAuditHref(section: string, query: Query) {
  const origin = pick(query, [
    "workspaceId",
    "cycleId",
    "subTab",
    "step",
    "from",
    "scopeCollege",
    "scopeBatch",
  ]);
  if (origin.get("from") === "audit") origin.delete("from");
  origin.set("section", section);
  const filters = pick(query, ["workspaceId"]);
  filters.set("via", origin.toString());
  return path("/admin/audit-logs", filters);
}

function auditFilters(query: Query) {
  return pick(query, [
    "via",
    "collegeId",
    "workspaceId",
    "cycleId",
    "evalAction",
    "highRisk",
    "evalKeyword",
    "evalPage",
    "evalPageSize",
  ]);
}

export function accreditationBack(
  role: Role,
  section: string,
  tabs: readonly (readonly [string, string])[],
  query: Query,
  cycleName?: string,
): Target | null {
  const root =
    role === "school" ? "/admin/accreditation/" : "/teacher/accreditation/";
  const source = query.get("from");
  const trail = query.getAll("via").slice(-4);
  const context = pick(query, ["workspaceId", "cycleId"]);
  const titles = new Map(tabs);
  function target(id: string, params: URLSearchParams): Target {
    const step = params.get("step");
    const title =
      id === "wizard" && step && /^[1-5]$/.test(step)
        ? "评价第 " + step + " 步"
        : titles.get(id);
    return { href: path(root + id, params), label: "返回" + title };
  }
  while (trail.length) {
    const entry = new URLSearchParams(trail.pop());
    const previous = entry.get("section");
    if (!previous || previous === section || !titles.has(previous)) continue;
    const params = pick(entry, locationKeys);
    for (const parent of trail) params.append("via", parent);
    return target(previous, params);
  }
  if (source === "wizard" && section !== "wizard" && titles.has("wizard")) {
    context.set("step", query.get("step") || "1");
    return target("wizard", context);
  }
  if (
    source === "instances" &&
    section !== "instances" &&
    titles.has("instances")
  ) {
    return target("instances", context);
  }
  if (role === "school") {
    if (source === "audit") {
      const filters = auditFilters(
        new URLSearchParams(query.get("auditFilters") ?? ""),
      );
      return {
        href: path("/admin/audit-logs", filters),
        label: "返回评价追溯与审计",
      };
    }
    if (source === "organization") {
      return {
        href: "/admin/governance/organization",
        label: "返回学院与专业架构",
      };
    }
    if (source !== "cockpit" && source !== "compliance") return null;
    const scope = new URLSearchParams();
    const batch =
      query.get("scopeBatch") ?? (source === "cockpit" ? undefined : cycleName);
    if (batch) scope.set("cycleName", batch);
    const college = query.get("scopeCollege");
    if (college) scope.set("collegeId", college);
    for (const key of ["scopeTab", "scopeFilter", "scopeQuery"]) {
      const value=query.get(key);
      if(value)scope.set(key,value.slice(0,160));
    }
    return source === "compliance"
      ? {
          href: path("/admin/governance/compliance", scope),
          label: "返回评价合规检查",
        }
      : { href: path("/admin", scope), label: "返回校级驾驶舱" };
  }
  // Sidebar links carry a workspace and cohort, but do not have a parent page.
  return null;
}
