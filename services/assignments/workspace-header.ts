import "server-only";

import type {
  AssignmentCategory,
  AssignmentStatus,
  ClassroomStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherExamHeader } from "@/services/exams/analysis";

export type TeacherExamHeaderSummary = Awaited<
  ReturnType<typeof getTeacherExamHeader>
>;

export interface TeacherAssessmentHeaderSummary {
  assignmentId: string;
  title: string;
  status: AssignmentStatus;
  category: AssignmentCategory | null;
  totalPoints: number;
  isSubmissionTask: boolean;
  questionCount: number;
  publishedAt: Date | null;
  dueAt: Date | null;
  allowResubmission: boolean;
  classroomId: string;
  classroomName: string;
  classroomStatus: ClassroomStatus;
  examSessionId: string | null;
  exam: TeacherExamHeaderSummary | null;
}

/**
 * 作业详情 3 个 Tab 与考试班级详情 4 个 Tab 共享的轻量页头查询：
 * 保证所有 Tab 渲染完全一致的标题、徽标、元信息胶囊与考试班级切换栏，避免切换时高度跳动。
 */
export async function getTeacherAssessmentHeaderSummary(
  teacherId: string,
  assignmentId: string,
  examSessionId?: string | null,
): Promise<TeacherAssessmentHeaderSummary> {
  const assignment = await prisma.assignment.findFirst({
    where: { id: assignmentId, teacherId, deletedAt: null },
    select: {
      id: true,
      title: true,
      status: true,
      category: true,
      totalPoints: true,
      publishedAt: true,
      dueAt: true,
      allowResubmission: true,
      submissionTask: true,
      examSessionId: true,
      classroom: {
        select: {
          id: true,
          name: true,
          status: true,
        },
      },
      _count: {
        select: {
          questions: true,
        },
      },
    },
  });

  if (!assignment) {
    throw new ResourceNotFoundError("作业不存在");
  }

  const effectiveExamSessionId = examSessionId ?? assignment.examSessionId;
  const exam = effectiveExamSessionId
    ? await getTeacherExamHeader(teacherId, effectiveExamSessionId)
    : null;

  return {
    assignmentId: assignment.id,
    title: assignment.title,
    status: assignment.status,
    category: assignment.category,
    totalPoints: assignment.totalPoints.toNumber(),
    isSubmissionTask: Boolean(assignment.submissionTask),
    questionCount: assignment._count.questions,
    publishedAt: assignment.publishedAt,
    dueAt: assignment.dueAt,
    allowResubmission: assignment.allowResubmission,
    classroomId: assignment.classroom.id,
    classroomName: assignment.classroom.name,
    classroomStatus: assignment.classroom.status,
    examSessionId: effectiveExamSessionId,
    exam,
  };
}
