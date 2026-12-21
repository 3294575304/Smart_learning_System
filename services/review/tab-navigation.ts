import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { withStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";

export function reviewTabHref(search: string, view: "wrong" | "favorites") {
  const source = new URLSearchParams(search);
  const params = new URLSearchParams({ view });
  for (const key of ["backCourseId", "backClassroomId"]) {
    const value = source.get(key);
    if (value) params.set(key, value);
  }
  const home = readHomeReturn(source.get("returnTo"));
  if (home) params.set("returnTo", home);
  const courseId = source.get("courseId");
  if (courseId && !["LEGACY", "GENERAL"].includes(courseId)) {
    params.set("courseId", courseId);
    const chapter = source.get("chapterId");
    if (chapter) params.set("chapterId", chapter);
  }
  return withStudentAnalysisReturn(
    `/student/wrong-questions?${params}`,
    source.get("analysisReturn"),
  );
}
