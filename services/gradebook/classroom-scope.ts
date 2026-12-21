import type { ClassroomStatus } from "@prisma/client";

// 结课班仍需完成成绩核对与报告，关闭和归档班仅保留历史记录。
export const evaluationStatuses: ClassroomStatus[] = ["ACTIVE", "COMPLETED"];
export function evaluationClassroom(teacherId: string, courseId?: string) {
  return {
    teacherId,
    ...(courseId ? { courseId } : {}),
    status: { in: evaluationStatuses },
  };
}
