import "server-only";

import { randomUUID } from "node:crypto";

import { BackgroundJobStatus, Role } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { AuditRequestContext } from "@/services/audit/types";
import {
  completeBackgroundJob,
  createBackgroundJob,
  failBackgroundJob,
  heartbeatBackgroundJob,
} from "@/services/background-jobs/repository";
import { QuestionImportError } from "@/services/question-import/errors";
import {
  QUESTION_IMPORT_JOB_TYPE,
  questionImportCommitSchema,
  questionImportJobInputSchema,
  type QuestionImportCommitData,
  type QuestionImportJobInput,
} from "@/services/question-import/schemas";
import {
  executeQuestionImportCommit,
  validateQuestionImportCommitPayload,
} from "@/services/question-import/service";
import { getStorageService } from "@/services/storage";

export interface QuestionImportJobSnapshot {
  jobId: string;
  status: BackgroundJobStatus;
  progress: number;
  totalCount: number;
  createdCount: number;
  skippedCount: number;
  errorCode: string | null;
  fileName: string;
  createdAt: string;
  finishedAt: string | null;
}

export async function enqueueQuestionImportJob(params: {
  actorId: string;
  role: "ADMIN" | "TEACHER";
  targetLabel: string;
  input: QuestionImportCommitData;
  context: AuditRequestContext;
}): Promise<QuestionImportJobSnapshot> {
  const { actorId, role, targetLabel, input, context } = params;
  await validateQuestionImportCommitPayload(actorId, input, role);

  const storageKey = `question-imports/${role.toLowerCase()}/${actorId}/${randomUUID()}.json`;
  const storage = getStorageService();
  await storage.save(storageKey, Buffer.from(JSON.stringify(input), "utf-8"));

  const jobInput: QuestionImportJobInput = {
    storageKey,
    actorId,
    role,
    targetLabel,
    fileName: input.source.fileName,
    checksum: input.source.checksum,
    categoryId: input.categoryId,
    totalCount: input.questions.length,
    context: {
      ipAddress: context.ipAddress ?? null,
      userAgent: context.userAgent ?? null,
    },
  };

  try {
    const job = await createBackgroundJob({
      type: QUESTION_IMPORT_JOB_TYPE,
      requestedById: actorId,
      courseId: input.objectiveScope?.courseId ?? null,
      idempotencyKey: `question-import:${actorId}:${input.source.checksum.slice(0, 20)}:${randomUUID().slice(0, 8)}`,
      input: jobInput,
      maxAttempts: 2,
    });
    return {
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      totalCount: input.questions.length,
      createdCount: 0,
      skippedCount: 0,
      errorCode: job.errorCode ?? null,
      fileName: input.source.fileName,
      createdAt: job.createdAt.toISOString(),
      finishedAt: null,
    };
  } catch (error) {
    await storage.delete(storageKey).catch(() => undefined);
    throw error;
  }
}

export async function getQuestionImportJobStatus(
  jobId: string,
  actorId: string,
  role: "ADMIN" | "TEACHER",
): Promise<QuestionImportJobSnapshot> {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: jobId },
  });
  if (
    !job ||
    job.type !== QUESTION_IMPORT_JOB_TYPE ||
    job.requestedById !== actorId
  ) {
    throw new QuestionImportError(
      "未找到对应的导入任务。",
      404,
      "JOB_NOT_FOUND",
    );
  }

  const parsedInput = questionImportJobInputSchema.safeParse(job.input);
  if (!parsedInput.success || parsedInput.data.role !== role) {
    throw new QuestionImportError("无权访问该导入任务。", 403, "JOB_FORBIDDEN");
  }

  const resultRecord =
    job.result && typeof job.result === "object"
      ? (job.result as Record<string, unknown>)
      : {};
  const createdCount =
    typeof resultRecord.createdCount === "number"
      ? resultRecord.createdCount
      : 0;
  const skippedCount =
    typeof resultRecord.skippedCount === "number"
      ? resultRecord.skippedCount
      : 0;

  return {
    jobId: job.id,
    status: job.status,
    progress: job.progress,
    totalCount: parsedInput.data.totalCount,
    createdCount,
    skippedCount,
    errorCode: job.errorCode ?? null,
    fileName: parsedInput.data.fileName,
    createdAt: job.createdAt.toISOString(),
    finishedAt:
      job.status === BackgroundJobStatus.SUCCEEDED ||
      job.status === BackgroundJobStatus.FAILED ||
      job.status === BackgroundJobStatus.CANCELLED
        ? job.updatedAt.toISOString()
        : null,
  };
}

export async function executeClaimedQuestionImportJob(
  jobId: string,
  leaseId: string,
  rawInput: QuestionImportJobInput,
  leaseDurationMs = 60_000,
) {
  const input = questionImportJobInputSchema.parse(rawInput);
  const storage = getStorageService();
  let shouldCleanupStorage = false;

  try {
    const rawBuffer = await storage.read(input.storageKey);
    const decoded: unknown = JSON.parse(rawBuffer.toString("utf-8"));
    const parsedPayload = questionImportCommitSchema.safeParse(decoded);
    if (!parsedPayload.success) {
      shouldCleanupStorage = true;
      await failBackgroundJob(jobId, {
        leaseId,
        errorCode: "QUESTION_IMPORT_PAYLOAD_INVALID",
        retryable: false,
        resourceUsage: {},
      });
      return;
    }

    const result = await executeQuestionImportCommit(
      input.actorId,
      parsedPayload.data,
      {
        ipAddress: input.context?.ipAddress ?? null,
        userAgent: input.context?.userAgent ?? "background-question-import",
      },
      {
        role: input.role === Role.ADMIN ? Role.ADMIN : Role.TEACHER,
        targetLabel: input.targetLabel,
        onProgress: async (processed, total) => {
          const progress = Math.min(
            99,
            Math.max(1, Math.round((processed / Math.max(1, total)) * 100)),
          );
          await heartbeatBackgroundJob(jobId, {
            leaseId,
            progress,
            leaseDurationMs,
          }).catch(() => undefined);
        },
      },
    );

    shouldCleanupStorage = true;
    await completeBackgroundJob(jobId, {
      leaseId,
      result: {
        totalCount: input.totalCount,
        createdCount: result.createdCount,
        skippedCount: result.skippedCount,
      },
      resourceUsage: { questionCount: input.totalCount },
    });
  } catch (error: unknown) {
    const isClientError =
      error instanceof QuestionImportError &&
      error.status >= 400 &&
      error.status < 500;
    if (isClientError) shouldCleanupStorage = true;
    await failBackgroundJob(jobId, {
      leaseId,
      errorCode:
        error instanceof QuestionImportError
          ? error.code
          : "QUESTION_IMPORT_JOB_FAILED",
      retryable: !isClientError,
      resourceUsage: {},
    });
  } finally {
    if (shouldCleanupStorage) {
      await storage.delete(input.storageKey).catch(() => undefined);
    }
  }
}
