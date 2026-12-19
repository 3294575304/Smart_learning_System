"use client";

import { useSearchParams } from "next/navigation";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export function useExamCreationQuery() {
  const params = useSearchParams();
  if (params?.get("from") !== "course") return "";
  const query = new URLSearchParams();
  for (const key of [
    "from",
    "fromCourseId",
    "fromClassroomId",
    "courseId",
    "classroomId",
  ]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  return "?" + query.toString();
}

export function ExamCreationBackLink() {
  const query = useExamCreationQuery();
  const origin = resolveTeacherReturnOrigin(
    Object.fromEntries(new URLSearchParams(query)),
  );
  return (
    <TeacherBackLink href={origin?.href ?? "/teacher/exams"}>
      {origin?.label ?? "返回考试管理"}
    </TeacherBackLink>
  );
}
