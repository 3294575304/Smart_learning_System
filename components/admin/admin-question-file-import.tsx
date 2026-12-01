"use client";

import {
  QuestionFileImport,
  type QuestionFileImportProps,
} from "@/components/questions/import/question-file-import";
import type {
  QuestionImportCourseOption,
  QuestionImportObjectiveCourse,
} from "@/services/question-import/types";

export { QuestionFileImport };
export type { QuestionFileImportProps };

export function AdminQuestionFileImport({
  courses,
  returnHref,
}: {
  courses: QuestionImportCourseOption[];
  returnHref?: string;
}) {
  return (
    <QuestionFileImport
      courses={courses}
      mode="ADMIN"
      returnHref={returnHref}
    />
  );
}

export function TeacherQuestionFileImport({
  courses,
  returnHref,
  objectiveCourses = [],
}: {
  courses: QuestionImportCourseOption[];
  returnHref?: string;
  objectiveCourses?: QuestionImportObjectiveCourse[];
}) {
  return (
    <QuestionFileImport
      courses={courses}
      mode="TEACHER"
      returnHref={returnHref}
      objectiveCourses={objectiveCourses}
    />
  );
}
