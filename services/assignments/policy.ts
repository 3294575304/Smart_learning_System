import { AssignmentRevokedError } from "./errors";
import {
  AssignmentStatus,
  ClassroomStatus,
  CourseStatus,
  MembershipStatus,
  QuestionStatus,
} from "@prisma/client";

import {
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { AssignmentOperationError } from "@/services/assignments/errors";

export function assertTeacherOwnsClassroom(
  teacherId: string,
  classroom: {
    teacherId: string;
    status: ClassroomStatus;
    course?: { status?: CourseStatus } | null;
  } | null,
): void {
  if (!classroom || classroom.teacherId !== teacherId) {
    throw new ResourceNotFoundError("班级不存在");
  }
  if (classroom.status !== ClassroomStatus.ACTIVE) {
    throw new AssignmentOperationError("只能向有效班级发布作业");
  }
  if (classroom.course?.status === CourseStatus.ARCHIVED) {
    throw new AssignmentOperationError(
      "所属课程已归档，不能向该班级创建或发布作业",
    );
  }
}

export function canTeacherUseQuestion(question: {
  status: QuestionStatus;
  deletedAt: Date | null;
}): boolean {
  return (
    question.status === QuestionStatus.ACTIVE && question.deletedAt === null
  );
}

export function assertActiveMembership(
  membership: { status: MembershipStatus } | null,
): void {
  if (!membership || membership.status !== MembershipStatus.ACTIVE) {
    throw new ResourceNotFoundError("作业不存在");
  }
}

export function assertAssignmentIsVisible(
  assignment: {
    status: AssignmentStatus;
    publishedAt: Date | null;
  },
  now: Date,
  allowHistory = false,
): void {
  if (assignment.status === AssignmentStatus.REVOKED)
    throw new AssignmentRevokedError();
  if (
    !(
      assignment.status === AssignmentStatus.PUBLISHED ||
      (allowHistory &&
        (assignment.status === AssignmentStatus.CLOSED ||
          assignment.status === AssignmentStatus.ARCHIVED))
    ) ||
    !assignment.publishedAt ||
    assignment.publishedAt > now
  ) {
    throw new ResourceNotFoundError("作业不存在");
  }
}

export function assertAssignmentAcceptsWork(
  assignment: {
    status: AssignmentStatus;
    publishedAt: Date | null;
    dueAt: Date | null;
    classroom?: {
      status: ClassroomStatus;
      course?: { status?: CourseStatus } | null;
    };
  },
  now: Date,
): void {
  if (
    assignment.classroom &&
    assignment.classroom.status !== ClassroomStatus.ACTIVE
  ) {
    throw new AssignmentOperationError(
      "班级已结课或已关闭，不能继续作答；已提交记录和成绩仍可查看",
    );
  }
  if (assignment.classroom?.course?.status === CourseStatus.ARCHIVED) {
    throw new AssignmentOperationError(
      "原关联课程已归档，不能继续作答；已提交记录和成绩仍可查看",
    );
  }
  assertAssignmentIsVisible(assignment, now);
  if (!assignment.dueAt || assignment.dueAt <= now) {
    throw new AssignmentOperationError("作业已截止，不能继续保存或提交");
  }
}

export function assertCanStartAttempt(
  allowResubmission: boolean,
  submittedAttemptCount: number,
): void {
  if (!allowResubmission && submittedAttemptCount > 0) {
    throw new AssignmentOperationError("该作业不允许重复提交");
  }
}

export function assertDraftAssignment(
  teacherId: string,
  assignment: { teacherId: string; status: AssignmentStatus } | null,
): void {
  if (!assignment || assignment.teacherId !== teacherId) {
    throw new ResourceNotFoundError("作业不存在");
  }
  if (assignment.status !== AssignmentStatus.DRAFT) {
    throw new AuthorizationError("已发布作业已冻结，不能修改");
  }
}
