import "server-only";
import type { Prisma } from "@prisma/client";
import { createBackgroundJob } from "@/services/background-jobs/repository";

export const SHORT_ANSWER_JOB = "SHORT_ANSWER_GRADING";

export async function enqueueShortAnswerGrading(
  tx: Prisma.TransactionClient,
  answerId: string,
  studentId: string,
  courseId: string | null,
) {
  await createBackgroundJob(
    {
      type: SHORT_ANSWER_JOB,
      idempotencyKey: answerId,
      input: { answerId },
      requestedById: studentId,
      courseId,
      maxAttempts: 3,
    },
    tx,
  );
}
