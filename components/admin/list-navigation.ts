export type ListSearch = Record<string, string | string[] | undefined>;

function scopedHref(path: string, params: ListSearch) {
  const scope = new URLSearchParams();
  for (const key of ["cycleName", "collegeId"]) {
    const value = params[key];
    if (typeof value === "string" && value) scope.set(key, value);
  }
  return path + (scope.size ? "?" + scope : "");
}

export function complianceHref(params: ListSearch) {
  return scopedHref("/admin/governance/compliance", params);
}

export function governanceBack(
  page: "organization" | "grants" | "compliance",
  params: ListSearch,
) {
  if (params.from === "cockpit") {
    return { href: scopedHref("/admin", params), label: "返回校级驾驶舱" };
  }
  if (page === "organization" && params.from === "grants") {
    return { href: "/admin/governance/grants", label: "返回角色与分级授权" };
  }
  if (page === "grants" && params.from === "compliance") {
    return { href: complianceHref(params), label: "返回评价合规检查" };
  }
  return undefined;
}

// Only pass list state to details and forms. The return path is fixed by each page.
export function listSuffix(params: ListSearch) {
  const query = new URLSearchParams();
  for (const key of [
    "page",
    "pageSize",
    "sortBy",
    "sortOrder",
    "keyword",
    "status",
    "role",
    "type",
    "knowledgePointId",
    "categoryId",
    "creatorId",
  ]) {
    const value = params[key];
    if (typeof value === "string" && value) query.set(key, value);
  }
  return query.size ? "?" + query : "";
}
