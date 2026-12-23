export const TEACHER_WORKBENCH_COURSE_COOKIE = "teacher-workbench-course";

const modules = new Set([
  "/teacher",
  "/teacher/questions",
  "/teacher/assignments",
  "/teacher/exams",
  "/teacher/results",
]);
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
  const params = new URLSearchParams({ courseId: current });
  if (href === "/teacher/questions") params.set("view", "workbench");
  return href + "?" + params.toString();
}
