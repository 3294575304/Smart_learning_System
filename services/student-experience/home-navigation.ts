import { readStudentAnalysisReturn } from "./analysis-navigation";
import { studentTaskHref, studentTaskScopeSchema } from "./task-scope";

export function readHomeReturn(value: unknown) {
  if (value === "/student") return value;
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    !value.startsWith("/student?") ||
    value.includes("#")
  )
    return;
  const params = new URLSearchParams(value.slice("/student?".length));
  const scope = studentTaskScopeSchema
    .strict()
    .safeParse(Object.fromEntries(params));
  if (!scope.success || params.size !== Object.keys(scope.data).length) return;
  return studentTaskHref("/student", scope.data);
}

export function withHomeReturn(href: string, home?: string) {
  if (!home || (!href.startsWith("/student/") && href !== "/notifications"))
    return href;
  const url = new URL(href, "https://localhost");
  url.searchParams.set("returnTo", home);
  return url.pathname + url.search + url.hash;
}

export function courseOriginParams(query: {
  returnTo?: unknown;
  analysisReturn?: unknown;
}) {
  const home = readHomeReturn(query.returnTo);
  const analysis = readStudentAnalysisReturn(query.analysisReturn);
  const params = new URLSearchParams();
  if (home) params.set("returnTo", home);
  else if (analysis) params.set("analysisReturn", analysis);
  return params;
}
