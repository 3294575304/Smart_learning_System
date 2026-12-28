export const TEACHER_WORKBENCH_COURSE_COOKIE = "teacher-workbench-course";

const modules = new Set([
  "/teacher",
  "/teacher/questions",
  "/teacher/assignments",
  "/teacher/exams",
  "/teacher/results",
]);

export function courseQuestionWorkbenchHref(courseId: string) {
  const params = new URLSearchParams({ courseId, view: "workbench" });
  return `/teacher/questions?${params}`;
}

export function teacherModuleHref(
  href: string,
  pathname: string,
  courseId: string | null,
) {
  if (!modules.has(href)) return href;
  const current =
    pathname.match(/^\/teacher\/courses\/([a-zA-Z0-9_-]+)/)?.[1] ??
    (modules.has(pathname) ? courseId : null);
  if (!current) return href;
  if (href === "/teacher/questions")
    return courseQuestionWorkbenchHref(current);
  return href + "?" + new URLSearchParams({ courseId: current });
}
