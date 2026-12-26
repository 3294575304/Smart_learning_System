import type { ClassroomStatus, CourseStatus, ExamType } from "@prisma/client";
import type { TeacherExamListScope } from "./schemas";

export interface ExamListItem {
  id: string;
  title: string;
  type: ExamType;
  courseId: string;
  course: { name: string; status?: CourseStatus };
  startsAt: Date;
  endsAt: Date;
  cancelledAt: Date | null;
  pendingWorkCount?: number;
  assignments: Array<{
    id: string;
    classroom: { id: string; name: string; status?: ClassroomStatus };
  }>;
}

export interface ExamDraftListItem {
  id: string;
  courseId: string;
  classroomIds: string[];
  title: string | null;
  sourceFileName: string;
  status: string;
  _count: { questions: number };
}

export function isHistoricalExam(
  exam: Pick<ExamListItem, "cancelledAt" | "course" | "assignments">,
): boolean {
  if (exam.cancelledAt) return true;
  if (exam.course.status === "ARCHIVED") return true;
  if (
    exam.assignments.length > 0 &&
    exam.assignments.every(
      (assignment) =>
        assignment.classroom.status !== undefined &&
        assignment.classroom.status !== "ACTIVE",
    )
  ) {
    return true;
  }
  return false;
}

export function examHistorySource(
  exam: Pick<ExamListItem, "cancelledAt">,
): "ARCHIVED_CLASS" | "CANCELLED" {
  return exam.cancelledAt ? "CANCELLED" : "ARCHIVED_CLASS";
}

export function examListStatus(
  exam: Pick<ExamListItem, "startsAt" | "endsAt" | "cancelledAt">,
  now: number,
): NonNullable<TeacherExamListScope["status"]> {
  if (exam.cancelledAt) return "CANCELLED";
  if (exam.startsAt.getTime() > now) return "UPCOMING";
  return exam.endsAt.getTime() > now ? "IN_PROGRESS" : "ENDED";
}

export function filterExamItems<T extends ExamListItem>(
  exams: T[],
  scope: TeacherExamListScope,
  now: number,
): T[] {
  const keyword = scope.keyword?.toLocaleLowerCase();
  return exams.filter((exam) => {
    if (scope.section === "CURRENT" && isHistoricalExam(exam)) return false;
    if (scope.section === "HISTORY" && !isHistoricalExam(exam)) return false;
    if (
      scope.section === "HISTORY" &&
      scope.historySource &&
      examHistorySource(exam) !== scope.historySource
    ) {
      return false;
    }
    return (
      (!scope.courseId || exam.courseId === scope.courseId) &&
      (!scope.classroomId ||
        exam.assignments.some(
          (assignment) => assignment.classroom.id === scope.classroomId,
        )) &&
      (!keyword || exam.title.toLocaleLowerCase().includes(keyword)) &&
      (!scope.type || exam.type === scope.type) &&
      (!scope.status || examListStatus(exam, now) === scope.status) &&
      (!scope.pendingOnly || (exam.pendingWorkCount ?? 0) > 0)
    );
  });
}

// Drafts follow the selected course and class. Exam state/type filters apply to published sessions.
export function filterExamDrafts<T extends ExamDraftListItem>(
  drafts: T[],
  scope: TeacherExamListScope,
): T[] {
  if (scope.section === "HISTORY") return [];
  return drafts.filter(
    (draft) =>
      (!scope.courseId || draft.courseId === scope.courseId) &&
      (!scope.classroomId || draft.classroomIds.includes(scope.classroomId)),
  );
}
