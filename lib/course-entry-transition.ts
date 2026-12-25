export type CourseEntryKind = "ready" | "onboarding";

const ENTRY_KEY_PREFIX = "zhixue.course-entry-kind.";
const GRADUATED_KEY_PREFIX = "zhixue.course-graduated.";

export function rememberCourseEntryKind(
  courseId: string,
  kind: CourseEntryKind,
) {
  if (typeof window === "undefined" || !courseId) return;
  try {
    window.sessionStorage.setItem(`${ENTRY_KEY_PREFIX}${courseId}`, kind);
  } catch {
    // Ignore storage quota or privacy mode errors.
  }
}

export function readCourseEntryKind(courseId: string): CourseEntryKind | null {
  if (typeof window === "undefined" || !courseId) return null;
  try {
    const value = window.sessionStorage.getItem(
      `${ENTRY_KEY_PREFIX}${courseId}`,
    );
    return value === "ready" || value === "onboarding" ? value : null;
  } catch {
    return null;
  }
}

export function markCourseJustGraduated(courseId: string) {
  if (typeof window === "undefined" || !courseId) return;
  try {
    window.sessionStorage.setItem(`${ENTRY_KEY_PREFIX}${courseId}`, "ready");
    window.sessionStorage.setItem(`${GRADUATED_KEY_PREFIX}${courseId}`, "1");
  } catch {
    // Ignore storage errors.
  }
}

export function consumeCourseJustGraduated(courseId: string): boolean {
  if (typeof window === "undefined" || !courseId) return false;
  try {
    const key = `${GRADUATED_KEY_PREFIX}${courseId}`;
    const hit = window.sessionStorage.getItem(key) === "1";
    if (hit) {
      window.sessionStorage.removeItem(key);
    }
    return hit;
  } catch {
    return false;
  }
}
