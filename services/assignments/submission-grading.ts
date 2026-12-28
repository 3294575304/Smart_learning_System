import "server-only";
import { Prisma } from "@prisma/client";
import { submissionGradeStatus } from "./grading";
import { recalculateStudentCourseConceptMastery } from "@/services/concept-mastery/service";
import { notifyAssignmentGradesPublished } from "@/services/notifications/events/assignment";

export async function recomputeSubmission(
  transaction: Prisma.TransactionClient,
  submissionId: string,
  gradedAt: Date,
) {
  const submission = await transaction.submission.findUniqueOrThrow({
    where: { id: submissionId },
    include: {
      assignment: {
        select: {
          title: true,
          totalPoints: true,
          examSession: { select: { type: true } },
          allowPaperReview: true,
          autoPublishOnGraded: true,
          classroom: { select: { courseId: true } },
          questions: { select: { typeSnapshot: true } },
        },
      },
      answers: { select: { score: true, gradingStatus: true } },
    },
  });
  const earned = submission.answers.reduce(
    (sum, answer) => sum.add(answer.score ?? 0),
    new Prisma.Decimal(0),
  );
  const status = submissionGradeStatus(
    submission.assignment,
    submission.answers,
  );
  const shouldAutoPublish = status === "PUBLISHED";
  const maxScore = submission.assignment.totalPoints;
  await transaction.submission.update({
    where: { id: submissionId },
    data: {
      status,
      score: earned,
      maxScore,
      percentage: maxScore.gt(0)
        ? earned.div(maxScore).mul(100).toDecimalPlaces(2)
        : 0,
      gradedAt: status === "PENDING_REVIEW" ? null : gradedAt,
      publishedAt: shouldAutoPublish ? gradedAt : null,
    },
  });
  if (shouldAutoPublish && submission.status !== "PUBLISHED") {
    await notifyAssignmentGradesPublished(
      [
        {
          recipientId: submission.studentId,
          submissionId,
          assignmentTitle: submission.assignment.title,
          isExam: !!submission.assignment.examSession,
        },
      ],
      transaction,
    );
    if (submission.assignment.classroom.courseId) {
      await recalculateStudentCourseConceptMastery(
        transaction,
        submission.studentId,
        submission.assignment.classroom.courseId,
      );
    }
  }
}
