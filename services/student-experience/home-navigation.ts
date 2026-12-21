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
