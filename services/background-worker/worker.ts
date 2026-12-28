import { createServer, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";

import { Prisma, type BackgroundJob } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { pruneAIProviderAttemptLogs } from "@/services/ai/governance";
import { SHORT_ANSWER_JOB } from "@/services/assignments/short-answer-jobs";
import { executeShortAnswerJob } from "@/services/assignments/short-answer-worker";
import { finalizeExpiredExams } from "@/services/exams/expiry";
import { publishDueExamResults } from "@/services/exams/result-management";
import { deliverMissingAssignmentGradeNotifications } from "@/services/notifications/events/assignment";
import {
  claimNextBackgroundJob,
  failBackgroundJob,
  heartbeatBackgroundJob,
  recoverExpiredBackgroundJobs,
} from "@/services/background-jobs/repository";
import type { LongTaskWorkerConfig } from "@/services/background-worker/config";
import {
  knowledgeGraphJobInputSchema,
  qualityReportJobInputSchema,
  questionMappingJobInputSchema,
  syllabusParseJobInputSchema,
} from "@/services/background-worker/contracts";
import {
  KNOWLEDGE_GRAPH_AI_ENHANCEMENT_JOB_TYPE,
  KNOWLEDGE_GRAPH_JOB_TYPE,
} from "@/services/knowledge-graph/constants";
import {
  executeClaimedKnowledgeGraphAiEnhancementJob,
  executeClaimedKnowledgeGraphJob,
} from "@/services/knowledge-graph/service";
import { QUALITY_REPORT_JOB_TYPE } from "@/services/quality-reports/constants";
import { deliverQualityReportNotifications } from "@/services/quality-reports/notifications";
import { executeClaimedQualityReportJob } from "@/services/quality-reports/service";
import {
  STANDALONE_SYLLABUS_JOB_TYPE,
  standaloneSyllabusJobInputSchema,
  executeClaimedStandaloneSyllabusParseJob,
} from "@/services/quality-reports/standalone-syllabus";
import { QUESTION_MAPPING_JOB_TYPE } from "@/services/question-mapping/schemas";
import { executeClaimedQuestionMappingJob } from "@/services/question-mapping/service";
import {
  AI_QUESTION_JOB_TYPE,
  questionGenerationJobInputSchema,
} from "@/services/ai-question-generation/schemas";
import { deleteExpiredQuestionSourceFiles } from "@/services/ai-question-generation/service";
import { executeClaimedAIQuestionGenerationJob } from "@/services/ai-question-generation/worker";
import {
  EXAM_PAPER_JOB_TYPE,
  examPaperJobInputSchema,
} from "@/services/exams/paper-ai";
import { executeClaimedExamPaperJob } from "@/services/exams/paper-worker";
import {
  QUESTION_OBJECTIVE_JOB_TYPE,
  questionObjectiveJobInputSchema,
} from "@/services/question-objectives/schemas";
import {
  enqueueMissingQuestionObjectiveJobs,
  executeClaimedQuestionObjectiveJob,
} from "@/services/question-objectives/worker";
import {
  QUESTION_IMPORT_JOB_TYPE,
  questionImportJobInputSchema,
} from "@/services/question-import/schemas";
import { executeClaimedQuestionImportJob } from "@/services/question-import/background-job";
import { SYLLABUS_PARSE_JOB_TYPE } from "@/services/syllabus-parsing/constants";
import { executeClaimedSyllabusParseJob } from "@/services/syllabus-parsing/service";

const WORKER_VERSION = "persistent-long-task-worker-v1";
const ACCEPTED_TYPES = [
  SHORT_ANSWER_JOB,
  QUALITY_REPORT_JOB_TYPE,
  KNOWLEDGE_GRAPH_JOB_TYPE,
  KNOWLEDGE_GRAPH_AI_ENHANCEMENT_JOB_TYPE,
  SYLLABUS_PARSE_JOB_TYPE,
  STANDALONE_SYLLABUS_JOB_TYPE,
  QUESTION_MAPPING_JOB_TYPE,
  AI_QUESTION_JOB_TYPE,
  EXAM_PAPER_JOB_TYPE,
  QUESTION_OBJECTIVE_JOB_TYPE,
  QUESTION_IMPORT_JOB_TYPE,
];

function authorized(value: string | undefined, expected: string) {
  const supplied = Buffer.from(value ?? "");
  const target = Buffer.from(`Bearer ${expected}`);
  return supplied.length === target.length && timingSafeEqual(supplied, target);
}

async function sweepQualityReportNotifications() {
  await deliverQualityReportNotifications().catch(() => {
    console.error(
      JSON.stringify({ event: "quality_report_notification_sweep_failed" }),
    );
  });
}

/**
 * 恢复任务跑在领取任务的循环里，任何一个卡住都会让整个 worker 停止出工：
 * 表现是进程活着、不报错、进度永远 0%。所以这里必须给每个任务设上限，
 * 超时就放弃并继续下一轮，宁可漏扫一次也不能堵住队列。
 */
const RECOVERY_TASK_TIMEOUT_MS = 60_000;

function withTimeout<T>(work: Promise<T>, ms: number, label: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`recovery_task_timeout:${label}`)),
      ms,
    );
    timer.unref?.();
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function runRecoveryTask(
  name: string,
  task: () => Promise<unknown>,
  timeoutMs = RECOVERY_TASK_TIMEOUT_MS,
) {
  const startedAt = Date.now();
  try {
    await withTimeout(task(), timeoutMs, name);
    console.log(
      JSON.stringify({
        event: "long_task_recovery_done",
        task: name,
        ms: Date.now() - startedAt,
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "long_task_recovery_failed",
        task: name,
        ms: Date.now() - startedAt,
        error: error instanceof Error ? error.message : "UnknownError",
      }),
    );
  }
}

export class PersistentLongTaskWorker {
  private stopping = false;
  private wakeResolver: (() => void) | null = null;
  private wakeServer: Server | null = null;
  private lastRecoveryAt = 0;
  private lastIdleLogAt = 0;

  constructor(private readonly config: LongTaskWorkerConfig) {}

  async runForever() {
    this.wakeServer = createServer((request, response) => {
      if (
        request.method !== "POST" ||
        request.url !== "/wake" ||
        !authorized(request.headers.authorization, this.config.workerSecret)
      ) {
        response.writeHead(401).end();
        return;
      }
      this.wakeResolver?.();
      response.writeHead(204).end();
    });
    await new Promise<void>((resolve, reject) => {
      this.wakeServer!.once("error", reject);
      this.wakeServer!.listen(this.config.wakePort, "127.0.0.1", resolve);
    });
    console.log(
      JSON.stringify({
        event: "long_task_worker_started",
        workerId: this.config.workerId,
        wakePort: this.config.wakePort,
        pollIntervalMs: this.config.pollIntervalMs,
        acceptedTypes: ACCEPTED_TYPES.length,
      }),
    );

    while (!this.stopping) {
      try {
        if (
          Date.now() - this.lastRecoveryAt >=
          this.config.recoveryIntervalMs
        ) {
          await runRecoveryTask(
            "expired_jobs",
            recoverExpiredBackgroundJobs,
            30_000,
          );
          await runRecoveryTask(
            "quality_report_notifications",
            deliverQualityReportNotifications,
            30_000,
          );
          await runRecoveryTask(
            "ai_provider_logs",
            pruneAIProviderAttemptLogs,
            30_000,
          );
          await runRecoveryTask(
            "question_source_files",
            deleteExpiredQuestionSourceFiles,
            180_000,
          );
          await runRecoveryTask("expired_exams", finalizeExpiredExams, 60_000);
          await runRecoveryTask("exam_results", publishDueExamResults, 60_000);
          await runRecoveryTask(
            "grade_notifications",
            deliverMissingAssignmentGradeNotifications,
            60_000,
          );
          await runRecoveryTask(
            "question_objectives",
            enqueueMissingQuestionObjectiveJobs,
            60_000,
          );
          this.lastRecoveryAt = Date.now();
        }
        const job = await claimNextBackgroundJob({
          workerId: this.config.workerId,
          executorVersion: WORKER_VERSION,
          acceptedTypes: ACCEPTED_TYPES,
          leaseDurationMs: this.config.leaseDurationMs,
        });
        if (job?.currentLeaseId) {
          console.log(
            JSON.stringify({
              event: "long_task_job_claimed",
              jobId: job.id,
              type: job.type,
            }),
          );
          await this.process(job);
          if (job.type === QUALITY_REPORT_JOB_TYPE)
            await sweepQualityReportNotifications();
        } else {
          // 空闲时每 60 秒留一条心跳，便于区分「worker 没在跑」和「跑了但领不到任务」。
          if (Date.now() - this.lastIdleLogAt >= 60_000) {
            console.log(JSON.stringify({ event: "long_task_worker_idle" }));
            this.lastIdleLogAt = Date.now();
          }
          await this.waitForWork();
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "long_task_worker_loop_error",
            error: error instanceof Error ? error.name : "UnknownError",
            code:
              error instanceof Prisma.PrismaClientKnownRequestError
                ? error.code
                : undefined,
            message:
              error instanceof Error
                ? error.message.replace(/\s+/gu, " ").slice(0, 1000)
                : undefined,
            meta:
              error instanceof Prisma.PrismaClientKnownRequestError
                ? JSON.stringify(error.meta ?? null).slice(0, 500)
                : undefined,
          }),
        );
        await this.waitForWork();
      }
    }
  }

  async stop() {
    this.stopping = true;
    this.wakeResolver?.();
    await new Promise<void>((resolve) => {
      if (!this.wakeServer) return resolve();
      this.wakeServer.close(() => resolve());
    });
    await prisma.$disconnect();
  }

  private waitForWork() {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, this.config.pollIntervalMs);
      this.wakeResolver = () => {
        clearTimeout(timer);
        this.wakeResolver = null;
        resolve();
      };
    });
  }

  private async process(job: BackgroundJob) {
    const leaseId = job.currentLeaseId!;
    let finished = false;
    const heartbeat = setInterval(
      () => {
        if (finished) return;
        void prisma.backgroundJob
          .findUnique({ where: { id: job.id }, select: { progress: true } })
          .then((current) =>
            heartbeatBackgroundJob(job.id, {
              leaseId,
              progress: Math.max(1, current?.progress ?? 0),
              leaseDurationMs: this.config.leaseDurationMs,
            }),
          )
          .catch(() => undefined);
      },
      Math.min(30_000, Math.floor(this.config.leaseDurationMs / 3)),
    );
    try {
      await this.dispatch(job, leaseId);
    } catch (error) {
      const stillOwned = await prisma.backgroundJob.findFirst({
        where: { id: job.id, status: "RUNNING", currentLeaseId: leaseId },
        select: { id: true },
      });
      if (stillOwned) {
        await failBackgroundJob(job.id, {
          leaseId,
          errorCode: "LONG_TASK_WORKER_ERROR",
          retryable: true,
          resourceUsage: {},
        }).catch(() => undefined);
      }
      console.error(
        JSON.stringify({
          event: "long_task_failed",
          jobId: job.id,
          jobType: job.type,
          error: error instanceof Error ? error.name : "UnknownError",
          // 只记 error.name 时失败原因完全不可见（模板字体缺失、Python 缺依赖都无痕迹），
          // 这里补上 message 与错误码，便于用 journalctl 直接定位。
          message:
            error instanceof Error
              ? error.message.slice(0, 600)
              : String(error),
          code: (error as NodeJS.ErrnoException)?.code ?? null,
        }),
      );
    } finally {
      finished = true;
      clearInterval(heartbeat);
    }
  }

  private async dispatch(job: BackgroundJob, leaseId: string) {
    if (job.type === SHORT_ANSWER_JOB)
      return executeShortAnswerJob(job.id, leaseId, job.input);
    if (job.type === QUALITY_REPORT_JOB_TYPE) {
      const input = qualityReportJobInputSchema.parse(job.input);
      await executeClaimedQualityReportJob(
        input.reportId,
        job.id,
        leaseId,
        input.context ?? { ipAddress: null, userAgent: null },
      );
      return;
    }
    if (
      job.type === KNOWLEDGE_GRAPH_JOB_TYPE ||
      job.type === KNOWLEDGE_GRAPH_AI_ENHANCEMENT_JOB_TYPE
    ) {
      const input = knowledgeGraphJobInputSchema.parse(job.input);
      const context = input.context ?? { ipAddress: null, userAgent: null };
      if (job.type === KNOWLEDGE_GRAPH_JOB_TYPE)
        await executeClaimedKnowledgeGraphJob(job.id, leaseId, input, context);
      else
        await executeClaimedKnowledgeGraphAiEnhancementJob(
          job.id,
          leaseId,
          input,
          context,
        );
      return;
    }
    if (job.type === SYLLABUS_PARSE_JOB_TYPE) {
      await executeClaimedSyllabusParseJob(
        job.id,
        leaseId,
        syllabusParseJobInputSchema.parse(job.input),
      );
      return;
    }
    if (job.type === STANDALONE_SYLLABUS_JOB_TYPE) {
      await executeClaimedStandaloneSyllabusParseJob(
        job.id,
        leaseId,
        standaloneSyllabusJobInputSchema.parse(job.input),
      );
      return;
    }
    if (job.type === QUESTION_MAPPING_JOB_TYPE) {
      await executeClaimedQuestionMappingJob(
        job.id,
        leaseId,
        questionMappingJobInputSchema.parse(job.input),
      );
      return;
    }
    if (job.type === AI_QUESTION_JOB_TYPE) {
      const input = questionGenerationJobInputSchema.parse(job.input);
      await executeClaimedAIQuestionGenerationJob(
        job.id,
        leaseId,
        input.batchId,
        input.generationRevision,
      );
      return;
    }
    if (job.type === EXAM_PAPER_JOB_TYPE) {
      await executeClaimedExamPaperJob(
        job.id,
        leaseId,
        examPaperJobInputSchema.parse(job.input),
      );
      return;
    }
    if (job.type === QUESTION_OBJECTIVE_JOB_TYPE) {
      await executeClaimedQuestionObjectiveJob(
        job.id,
        leaseId,
        questionObjectiveJobInputSchema.parse(job.input),
      );
      return;
    }
    if (job.type === QUESTION_IMPORT_JOB_TYPE) {
      await executeClaimedQuestionImportJob(
        job.id,
        leaseId,
        questionImportJobInputSchema.parse(job.input),
        this.config.leaseDurationMs,
      );
      return;
    }
    await failBackgroundJob(job.id, {
      leaseId,
      errorCode: "UNSUPPORTED_LONG_TASK",
      retryable: false,
      resourceUsage: {},
    });
  }
}
