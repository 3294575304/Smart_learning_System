import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getPilotAIProvider, aiAttemptErrorCode } from "@/services/ai/gateway";
import {
  completeBackgroundJob,
  failBackgroundJob,
} from "@/services/background-jobs/repository";
import { appendAssessmentLearningEventsAndProjectEvidence } from "@/services/learning-events/assessment";
import { gradingAccess, touchAssignmentLifecycle } from "./lifecycle-lock";
import { recomputeSubmission } from "./submission-grading";
import { SHORT_ANSWER_JOB } from "./short-answer-jobs";
import {
  shortAnswerInput,
  scoreShortAnswer,
  SHORT_ANSWER_PROMPT_VERSION,
  SHORT_ANSWER_RULE_VERSION,
} from "./short-answer-grading";

const jobSchema = z.object({ answerId: z.string().cuid() }).strict();

export async function executeShortAnswerJob(
  jobId: string,
  leaseId: string,
  raw: unknown,
) {
  const { answerId } = jobSchema.parse(raw);
  const answer = await prisma.studentAnswer.findFirst({
    where: {
      id: answerId,
      gradingStatus: "MANUAL_REVIEW_REQUIRED",
      graderId: null,
      assignmentQuestion: { typeSnapshot: "SHORT_ANSWER" },
      submission: {
        status: "PENDING_REVIEW",
        assignment: {
          deletedAt: null,
          status: { in: ["PUBLISHED", "CLOSED"] },
          allowPaperReview: { not: null },
          OR: [
            { examSessionId: null },
            { examSession: { type: "REGULAR", cancelledAt: null } },
          ],
        },
      },
    },
    select: {
      assignmentQuestionId: true,
      textAnswer: true,
      maxScore: true,
      assignmentQuestion: {
        select: {
          titleSnapshot: true,
          contentSnapshot: true,
          referenceAnswerSnapshot: true,
          assignmentId: true,
        },
      },
      submission: {
        select: {
          id: true,
          assignmentId: true,
          studentId: true,
          student: {
            select: {
              email: true,
              profile: {
                select: { displayName: true, studentNo: true, phone: true },
              },
            },
          },
          assignment: { select: { teacherId: true } },
        },
      },
    },
  });
  if (
    !answer?.textAnswer?.trim() ||
    !answer.assignmentQuestion.referenceAnswerSnapshot?.trim() ||
    answer.assignmentQuestion.assignmentId !== answer.submission.assignmentId
  ) {
    await completeBackgroundJob(jobId, {
      leaseId,
      result: { skipped: true },
      resourceUsage: {},
    });
    return;
  }
  const { submission, assignmentQuestion } = answer;
  const { profile, email } = submission.student;
  const input = shortAnswerInput(assignmentQuestion, answer.textAnswer, [
    email ?? "",
    profile?.studentNo ?? "",
    profile?.displayName ?? "",
    profile?.phone ?? "",
  ]);
  const { provider, errorCode } = await getPilotAIProvider({
    capability: "short_answer_grading",
    actorId: submission.assignment.teacherId,
    requestId: jobId,
  });
  if (!provider?.gradeShortAnswer) {
    await failBackgroundJob(jobId, {
      leaseId,
      errorCode: errorCode ?? "SHORT_ANSWER_UNSUPPORTED",
      retryable: false,
    });
    return;
  }
  let result: ReturnType<typeof scoreShortAnswer>;
  try {
    result = scoreShortAnswer(
      await provider.gradeShortAnswer(input, {
        signal: AbortSignal.timeout(60000),
      }),
      answer.maxScore,
    );
  } catch (error) {
    await failBackgroundJob(jobId, {
      leaseId,
      errorCode:
        error instanceof z.ZodError
          ? "INVALID_RUBRIC"
          : aiAttemptErrorCode(error),
      retryable: true,
    });
    return;
  }
  const { score, confidence, criteria } = result;
  const requiresReview = confidence < 0.6;
  await completeBackgroundJob(
    jobId,
    {
      leaseId,
      result: {
        provider: provider.name,
        model: provider.model,
        promptVersion: SHORT_ANSWER_PROMPT_VERSION,
        ruleVersion: SHORT_ANSWER_RULE_VERSION,
        source: answer.assignmentQuestionId,
        confidence,
        criteria,
        score: score.toNumber(),
        requiresReview,
      },
      resourceUsage: {},
    },
    async (tx, job) => {
      if (
        job.type !== SHORT_ANSWER_JOB ||
        jobSchema.parse(job.input).answerId !== answerId
      )
        throw new Error("SHORT_ANSWER_JOB_MISMATCH");
      if (requiresReview) return;
      const access = await gradingAccess(
        tx,
        submission.assignmentId,
        submission.studentId,
        submission.assignment.teacherId,
      );
      if (access.reason || access.assignment.allowPaperReview === null) return;
      // The teacher can take over while a request is in flight. Never overwrite a human grade.
      const updated = await tx.studentAnswer.updateMany({
        where: {
          id: answerId,
          submissionId: submission.id,
          gradingStatus: "MANUAL_REVIEW_REQUIRED",
          graderId: null,
          submission: {
            status: "PENDING_REVIEW",
            assignment: {
              OR: [
                { examSessionId: null },
                { examSession: { type: "REGULAR", cancelledAt: null } },
              ],
            },
          },
        },
        data: {
          gradingStatus: "AUTO_GRADED",
          score,
          isCorrect: score.equals(answer.maxScore),
          gradedAt: new Date(),
          assessmentRevisionKey: job.id,
        },
      });
      if (!updated.count) return;
      await touchAssignmentLifecycle(tx, submission.assignmentId);
      if (score.lt(answer.maxScore)) {
        await tx.wrongQuestion.upsert({
          where: { studentAnswerId: answerId },
          update: { isResolved: false, resolvedAt: null },
          create: {
            studentId: submission.studentId,
            studentAnswerId: answerId,
            assignmentQuestionId: answer.assignmentQuestionId,
          },
        });
      }
      await recomputeSubmission(tx, submission.id, new Date());
      await appendAssessmentLearningEventsAndProjectEvidence(tx, [answerId]);
    },
  );
}
