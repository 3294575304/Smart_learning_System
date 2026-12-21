import type { Prisma } from "@prisma/client";

// 当前学习入口共用。成绩、已公开错题等历史记录单独按记录权限校验。
export function activeClassroom(studentId: string) {
  return {
    status: "ACTIVE",
    course: { is: { status: "ACTIVE" } },
    memberships: { some: { studentId, status: "ACTIVE" } },
  } satisfies Prisma.ClassroomWhereInput;
}
export function activeCourse(studentId: string) {
  return {
    status: "ACTIVE",
    classrooms: { some: activeClassroom(studentId) },
  } satisfies Prisma.CourseWhereInput;
}
export function activeMembership(studentId: string, courseId?: string) {
  return {
    studentId,
    status: "ACTIVE",
    classroom: {
      status: "ACTIVE",
      course: { is: { status: "ACTIVE" } },
      ...(courseId ? { courseId } : {}),
    },
  } satisfies Prisma.ClassMembershipWhereInput;
}
export function formatStudentTerm(term: string) {
  return term.trim().replace(/^(\d{4})-(\d{4})-([12])$/, "$1–$2 学年第$3学期");
}
