import { Suspense } from "react";
import { teacherEvaluationAssistantEnabled } from "@/services/course-analytics/evaluation-assistant";
import {
  getTeacherAssistantAlerts,
  listTeacherAssistantCourses,
} from "@/services/course-analytics/evaluation-state";
import { TeacherAssistantLauncher } from "./teacher-assistant-launcher";

export async function TeacherAssistantSurface({
  teacherId,
}: {
  teacherId: string;
}) {
  if (!teacherEvaluationAssistantEnabled()) return null;
  const [courses, alerts] = await Promise.all([
    listTeacherAssistantCourses(teacherId),
    getTeacherAssistantAlerts(teacherId).catch(() => []),
  ]);
  return (
    <Suspense>
      <TeacherAssistantLauncher
        alerts={alerts}
        courses={courses}
        teacherId={teacherId}
      />
    </Suspense>
  );
}
