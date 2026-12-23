import { schoolQuestionAccessWhere } from "@/services/questions/access";
import "server-only";

import {
  AIQuestionMappingBatchStatus,
  AuditAction,
  AuditTargetType,
  KnowledgeGraphNodeType,
  Prisma,
  QuestionGraphBindingType,
  QuestionStatus,
} from "@prisma/client";

import { formatChapterTitle } from "@/lib/chapter-label";
import { prisma } from "@/lib/prisma";
import { createAIProvider } from "@/services/ai/provider-factory";
import {
  AIProviderRequestError,
  type AIProvider,
} from "@/services/ai/provider";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  completeBackgroundJob,
  createBackgroundJob,
  failBackgroundJob,
  heartbeatBackgroundJob,
} from "@/services/background-jobs/repository";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { refreshDerivedConceptObjectiveLinksBestEffort } from "@/services/learner-profiles/concept-objectives";
import { learnerProfileFingerprint } from "@/services/learner-profiles/fingerprint";
import { QuestionGraphBindingError } from "@/services/question-graph-bindings/errors";
import { localQuestionConceptCandidates } from "@/services/question-mapping/candidates";
import {
  buildMappingQuestionCatalog,
  type MappingCatalogConceptMeta,
} from "@/services/question-mapping/question-catalog";
import { coverageQuestionWhere } from "@/services/question-graph-bindings/question-scope";
import {
  QUESTION_MAPPING_MODEL,
  QUESTION_MAPPING_JOB_TYPE,
  QUESTION_MAPPING_PROMPT_VERSION,
  QUESTION_MAPPING_RULE_VERSION,
  createQuestionMappingBatchSchema,
  questionMappingAIOutputSchema,
  type QuestionMappingAIInput,
  type ConfirmQuestionMappingBatchData,
} from "@/services/question-mapping/schemas";

interface GeneratedCandidate {
  conceptId: string;
  publishedNodeId: string;
  confidence: number;
  reason: string;
}

function questionMappingTimeoutMs() {
  const value = Number(process.env.AI_TIMEOUT_MS);
  return Number.isInteger(value) && value >= 1_000
    ? Math.min(value, 60_000)
    : 15_000;
}

function safeGenerationFailure(error: unknown) {
  if (error instanceof AIProviderRequestError) {
    return {
      code: error.code,
      summary: "外部 AI 候选生成失败，已使用本地降级候选",
    };
  }
  return {
    code: "AI_MAPPING_OUTPUT_INVALID",
    summary: "外部 AI 返回无效候选，已使用本地降级候选",
  };
}

async function generateCandidates(
  provider: AIProvider | null,
  input: QuestionMappingAIInput,
  nodes: Array<{
    id: string;
    conceptId: string;
    code: string;
    name: string;
    description: string | null;
  }>,
) {
  const local = new Map<string, GeneratedCandidate[]>(
    input.questions.map((question) => [
      question.id,
      localQuestionConceptCandidates(
        {
          title: question.title,
          content: question.content,
          tags: question.tags,
        },
        nodes,
      ),
    ]),
  );
  if (!provider?.mapQuestionsToConcepts) {
    return {
      candidates: local,
      provider: "local-fallback",
      model: QUESTION_MAPPING_MODEL,
      failure: {
        code: "AI_MAPPING_PROVIDER_UNAVAILABLE",
        summary: "外部 AI 未配置，已使用本地降级候选",
      },
    };
  }

  let validationError: string | undefined;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const raw = await provider.mapQuestionsToConcepts(input, {
        signal: AbortSignal.timeout(questionMappingTimeoutMs()),
        validationError,
      });
      const parsed = questionMappingAIOutputSchema.safeParse(raw);
      if (!parsed.success) {
        validationError = parsed.error.issues
          .slice(0, 5)
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ");
        continue;
      }
      const questionIds = new Set(input.questions.map((item) => item.id));
      const nodeByConcept = new Map(
        nodes.map((node) => [node.conceptId, node]),
      );
      const invalidId = parsed.data.mappings.some(
        (mapping) =>
          !questionIds.has(mapping.questionId) ||
          mapping.candidates.some(
            (candidate) => !nodeByConcept.has(candidate.conceptId),
          ),
      );
      if (invalidId) {
        validationError = "输出包含输入范围之外的 questionId 或 conceptId";
        continue;
      }
      const candidates = new Map<string, GeneratedCandidate[]>();
      for (const question of input.questions) candidates.set(question.id, []);
      for (const mapping of parsed.data.mappings) {
        candidates.set(
          mapping.questionId,
          mapping.candidates.map((candidate) => ({
            conceptId: candidate.conceptId,
            publishedNodeId: nodeByConcept.get(candidate.conceptId)!.id,
            confidence: candidate.confidence,
            reason: candidate.reason,
          })),
        );
      }
      return {
        candidates,
        provider: provider.name,
        model: provider.model,
        failure: null,
      };
    }
    throw new Error("AI mapping output validation failed");
  } catch (error) {
    return {
      candidates: local,
      provider: "local-fallback",
      model: QUESTION_MAPPING_MODEL,
      failure: safeGenerationFailure(error),
    };
  }
}

async function findOwnedCourse(teacherId: string, courseId: string) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      questionCategoryId: true,
      name: true,
      currentPublishedKnowledgeGraphVersionId: true,
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在");
  return course;
}

async function ownedCourse(teacherId: string, courseId: string) {
  const course = await findOwnedCourse(teacherId, courseId);
  if (!course.currentPublishedKnowledgeGraphVersionId) {
    throw new QuestionGraphBindingError("该课程尚未发布正式知识图谱", 409);
  }
  return course;
}

async function mappingSource(
  teacherId: string,
  courseId: string,
  questionIds: string[],
  graphVersionId: string,
) {
  const course = await ownedCourse(teacherId, courseId);
  const [questions, graphVersion] = await Promise.all([
    prisma.question.findMany({
      where: {
        ...schoolQuestionAccessWhere(teacherId),
        id: { in: questionIds },
        questionCategoryId: course.questionCategoryId,
        deletedAt: null,
        status: QuestionStatus.ACTIVE,
        isAssignmentOnly: false,
        graphBindingSets: { none: { courseId } },
      },
      orderBy: { id: "asc" },
      select: {
        id: true,
        title: true,
        content: true,
        tags: true,
        type: true,
        updatedAt: true,
      },
    }),
    prisma.publishedKnowledgeGraphVersion.findUniqueOrThrow({
      where: { id: graphVersionId },
      select: {
        id: true,
        versionNumber: true,
        nodes: {
          where: { nodeType: "KNOWLEDGE_POINT" },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: {
            id: true,
            conceptId: true,
            code: true,
            name: true,
            description: true,
          },
        },
      },
    }),
  ]);
  if (!questions.length)
    throw new QuestionGraphBindingError(
      "所选题目不存在，或都已有人工确认绑定",
      409,
    );
  if (!graphVersion.nodes.length)
    throw new QuestionGraphBindingError("正式知识图谱没有可绑定节点", 409);
  return { questions, graphVersion };
}

function configuredMappingProvider(teacherId: string, jobId?: string) {
  let provider: AIProvider | null = null;
  let providerName = "unavailable";
  let model = "unavailable";
  try {
    provider = createAIProvider({
      capability: "question_mapping",
      actorId: teacherId,
      requestId: jobId,
    });
    providerName = provider.name;
    model = provider.model;
  } catch {
    // The worker can still generate deterministic local fallback candidates.
  }
  return { provider, providerName, model };
}

export async function generateCandidatesForCourse(
  provider: AIProvider | null,
  input: QuestionMappingAIInput,
  nodes: Array<{
    id: string;
    conceptId: string;
    code: string;
    name: string;
    description: string | null;
  }>,
  onChunkComplete?: (
    completedQuestions: number,
    totalQuestions: number,
  ) => Promise<void>,
) {
  const candidates = new Map<string, GeneratedCandidate[]>();
  let providerName = QUESTION_MAPPING_MODEL;
  let modelName = QUESTION_MAPPING_MODEL;
  let failure: { code: string; summary: string } | undefined;

  for (let index = 0; index < input.questions.length; index += 50) {
    const chunk = input.questions.slice(index, index + 50);
    const result = await generateCandidates(
      provider,
      { ...input, questions: chunk },
      nodes,
    );
    providerName = result.provider;
    modelName = result.model;
    if (!failure && result.failure) failure = result.failure;
    for (const [questionId, options] of result.candidates)
      candidates.set(questionId, options);
    await onChunkComplete?.(
      Math.min(index + chunk.length, input.questions.length),
      input.questions.length,
    );
  }

  return {
    candidates,
    provider: providerName,
    model: modelName,
    failure,
  };
}

export async function queueQuestionMappingBatch(
  teacherId: string,
  courseId: string,
  rawInput: unknown,
  context: AuditRequestContext,
) {
  const input = createQuestionMappingBatchSchema.parse(rawInput);
  const course = await ownedCourse(teacherId, courseId);
  const graphVersionId = course.currentPublishedKnowledgeGraphVersionId!;
  const { questions } = await mappingSource(
    teacherId,
    courseId,
    input.questionIds,
    graphVersionId,
  );
  const configured = configuredMappingProvider(teacherId);
  const inputFingerprint = learnerProfileFingerprint({
    idempotencyKey: input.idempotencyKey,
    promptVersion: QUESTION_MAPPING_PROMPT_VERSION,
    ruleVersion: QUESTION_MAPPING_RULE_VERSION,
    provider: configured.providerName,
    model: configured.model,
    graphVersionId,
    questions: questions.map((question) => ({
      id: question.id,
      updatedAt: question.updatedAt.toISOString(),
      title: question.title,
      content: question.content,
      tags: question.tags,
    })),
  });
  const existing = await prisma.aIQuestionMappingBatch.findUnique({
    where: {
      createdById_courseId_inputFingerprint: {
        createdById: teacherId,
        courseId,
        inputFingerprint,
      },
    },
  });
  if (existing) return getQuestionMappingBatch(teacherId, existing.id);

  const batch = await prisma.$transaction(async (transaction) => {
    const created = await transaction.aIQuestionMappingBatch.create({
      data: {
        courseId,
        graphVersionId,
        createdById: teacherId,
        status: AIQuestionMappingBatchStatus.PENDING,
        inputFingerprint,
        provider: configured.providerName,
        model: configured.model,
        promptVersion: QUESTION_MAPPING_PROMPT_VERSION,
        ruleVersion: QUESTION_MAPPING_RULE_VERSION,
      },
    });
    const job = await createBackgroundJob(
      {
        type: QUESTION_MAPPING_JOB_TYPE,
        requestedById: teacherId,
        courseId,
        idempotencyKey: created.id,
        input: {
          batchId: created.id,
          teacherId,
          courseId,
          questionIds: questions.map((question) => question.id),
          context,
        },
        maxAttempts: 3,
      },
      transaction,
    );
    return transaction.aIQuestionMappingBatch.update({
      where: { id: created.id },
      data: { backgroundJobId: job.id },
    });
  });
  return getQuestionMappingBatch(teacherId, batch.id);
}

export async function executeClaimedQuestionMappingJob(
  jobId: string,
  leaseId: string,
  input: {
    batchId: string;
    teacherId: string;
    courseId: string;
    questionIds: string[];
    context: AuditRequestContext;
  },
) {
  const batch = await prisma.aIQuestionMappingBatch.findFirst({
    where: { id: input.batchId, backgroundJobId: jobId },
  });
  if (!batch) throw new ResourceNotFoundError("候选批次任务不存在");
  if (
    batch.status === AIQuestionMappingBatchStatus.READY ||
    batch.status === AIQuestionMappingBatchStatus.CONFIRMED
  ) {
    await completeBackgroundJob(jobId, {
      leaseId,
      result: { batchId: batch.id },
      resourceUsage: {},
    });
    return getQuestionMappingBatch(input.teacherId, batch.id);
  }
  try {
    await prisma.aIQuestionMappingBatch.update({
      where: { id: batch.id },
      data: {
        status: AIQuestionMappingBatchStatus.PROCESSING,
        failureCode: null,
        failureSummary: null,
      },
    });
    const { questions, graphVersion } = await mappingSource(
      input.teacherId,
      input.courseId,
      input.questionIds,
      batch.graphVersionId,
    );
    const configured = configuredMappingProvider(input.teacherId, jobId);
    const aiInput: QuestionMappingAIInput = {
      questions: questions.map((question) => ({
        id: question.id,
        title: question.title,
        content: question.content,
        type: question.type,
        tags: question.tags,
      })),
      concepts: graphVersion.nodes.map((node) => ({
        id: node.conceptId,
        code: node.code,
        name: node.name,
        description: node.description,
      })),
    };
    await heartbeatBackgroundJob(jobId, {
      leaseId,
      progress: 1,
      leaseDurationMs: 120_000,
    });
    const generation = await generateCandidatesForCourse(
      configured.provider,
      aiInput,
      graphVersion.nodes,
      async (completedQuestions, totalQuestions) => {
        await heartbeatBackgroundJob(jobId, {
          leaseId,
          progress: Math.max(
            1,
            Math.min(
              95,
              Math.floor((completedQuestions / totalQuestions) * 95),
            ),
          ),
          leaseDurationMs: 120_000,
        });
      },
    );
    await completeBackgroundJob(
      jobId,
      {
        leaseId,
        result: { batchId: batch.id },
        resourceUsage: {},
      },
      async (transaction) => {
        await transaction.aIQuestionMappingCandidate.deleteMany({
          where: { batchId: batch.id },
        });
        for (const question of questions) {
          const candidates = generation.candidates.get(question.id) ?? [];
          await transaction.aIQuestionMappingCandidate.createMany({
            data: candidates.map((candidate, index) => ({
              batchId: batch.id,
              questionId: question.id,
              conceptId: candidate.conceptId,
              publishedNodeId: candidate.publishedNodeId,
              confidence: new Prisma.Decimal(candidate.confidence),
              reason: candidate.reason,
              rank: index + 1,
            })),
          });
        }
        await transaction.aIQuestionMappingBatch.update({
          where: { id: batch.id },
          data: {
            status: AIQuestionMappingBatchStatus.READY,
            provider: generation.provider,
            model: generation.model,
            failureCode: generation.failure?.code ?? null,
            failureSummary: generation.failure?.summary ?? null,
          },
        });
        await writeGovernanceAuditLog(transaction, {
          actorId: input.teacherId,
          action: AuditAction.AI_QUESTION_MAPPING_BATCH_CREATED,
          targetType: AuditTargetType.COURSE,
          targetId: input.courseId,
          summary: "生成题目 Concept 候选批次",
          beforeData: null,
          afterData: {
            batchId: batch.id,
            graphVersionId: graphVersion.id,
            questionCount: questions.length,
            provider: generation.provider,
            model: generation.model,
            fallbackUsed: Boolean(generation.failure),
          },
          context: input.context,
        });
      },
    );
    return getQuestionMappingBatch(input.teacherId, batch.id);
  } catch (error) {
    await failBackgroundJob(
      jobId,
      {
        leaseId,
        errorCode: "QUESTION_MAPPING_GENERATION_FAILED",
        retryable: true,
        resourceUsage: {},
      },
      async (transaction, _job, willRetry) =>
        transaction.aIQuestionMappingBatch.update({
          where: { id: batch.id },
          data: {
            status: willRetry
              ? AIQuestionMappingBatchStatus.PENDING
              : AIQuestionMappingBatchStatus.FAILED,
            failureCode: "QUESTION_MAPPING_GENERATION_FAILED",
            failureSummary: willRetry
              ? "候选生成暂时失败，后台任务将自动重试"
              : "候选生成失败，请重新发起",
          },
        }),
    );
    throw error;
  }
}

export async function createQuestionMappingBatch(
  teacherId: string,
  courseId: string,
  rawInput: unknown,
  context: AuditRequestContext,
) {
  const input = createQuestionMappingBatchSchema.parse(rawInput);
  const course = await ownedCourse(teacherId, courseId);
  const graphVersionId = course.currentPublishedKnowledgeGraphVersionId;
  if (!graphVersionId) {
    throw new QuestionGraphBindingError("该课程尚未发布正式知识图谱", 409);
  }
  const [questions, graphVersion] = await Promise.all([
    prisma.question.findMany({
      where: {
        ...schoolQuestionAccessWhere(teacherId),
        id: { in: input.questionIds },
        questionCategoryId: course.questionCategoryId,
        deletedAt: null,
        status: QuestionStatus.ACTIVE,
        isAssignmentOnly: false,
        graphBindingSets: { none: { courseId } },
      },
      orderBy: { id: "asc" },
      select: {
        id: true,
        title: true,
        content: true,
        tags: true,
        type: true,
        updatedAt: true,
      },
    }),
    prisma.publishedKnowledgeGraphVersion.findUniqueOrThrow({
      where: { id: graphVersionId },
      select: {
        id: true,
        versionNumber: true,
        nodes: {
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: {
            id: true,
            conceptId: true,
            code: true,
            name: true,
            description: true,
          },
        },
      },
    }),
  ]);
  if (!questions.length) {
    throw new QuestionGraphBindingError(
      "所选题目不存在，或都已有人工确认绑定",
      409,
    );
  }
  if (!graphVersion.nodes.length) {
    throw new QuestionGraphBindingError("正式知识图谱没有可绑定节点", 409);
  }
  let provider: AIProvider | null = null;
  let configuredProvider = "unavailable";
  let configuredModel = "unavailable";
  try {
    provider = createAIProvider({
      capability: "question_mapping",
      actorId: teacherId,
    });
    configuredProvider = provider.name;
    configuredModel = provider.model;
  } catch {
    // Candidate generation remains available through the local fallback.
  }
  const inputFingerprint = learnerProfileFingerprint({
    idempotencyKey: input.idempotencyKey,
    promptVersion: QUESTION_MAPPING_PROMPT_VERSION,
    ruleVersion: QUESTION_MAPPING_RULE_VERSION,
    provider: configuredProvider,
    model: configuredModel,
    graphVersionId: graphVersion.id,
    questions: questions.map((question) => ({
      id: question.id,
      updatedAt: question.updatedAt.toISOString(),
      title: question.title,
      content: question.content,
      tags: question.tags,
    })),
  });
  const existing = await prisma.aIQuestionMappingBatch.findUnique({
    where: {
      createdById_courseId_inputFingerprint: {
        createdById: teacherId,
        courseId,
        inputFingerprint,
      },
    },
    select: { id: true },
  });
  if (existing) return getQuestionMappingBatch(teacherId, existing.id);

  const aiInput: QuestionMappingAIInput = {
    questions: questions.map((question) => ({
      id: question.id,
      title: question.title,
      content: question.content,
      type: question.type,
      tags: question.tags,
    })),
    concepts: graphVersion.nodes.map((node) => ({
      id: node.conceptId,
      code: node.code,
      name: node.name,
      description: node.description,
    })),
  };
  const generation = await generateCandidatesForCourse(
    provider,
    aiInput,
    graphVersion.nodes,
  );

  const created = await prisma.$transaction(async (transaction) => {
    const batch = await transaction.aIQuestionMappingBatch.create({
      data: {
        courseId,
        graphVersionId: graphVersion.id,
        createdById: teacherId,
        status: AIQuestionMappingBatchStatus.READY,
        inputFingerprint,
        provider: generation.provider,
        model: generation.model,
        promptVersion: QUESTION_MAPPING_PROMPT_VERSION,
        ruleVersion: QUESTION_MAPPING_RULE_VERSION,
        failureCode: generation.failure?.code ?? null,
        failureSummary: generation.failure?.summary ?? null,
      },
    });
    for (const question of questions) {
      const candidates = generation.candidates.get(question.id) ?? [];
      await transaction.aIQuestionMappingCandidate.createMany({
        data: candidates.map((candidate, index) => ({
          batchId: batch.id,
          questionId: question.id,
          conceptId: candidate.conceptId,
          publishedNodeId: candidate.publishedNodeId,
          confidence: new Prisma.Decimal(candidate.confidence),
          reason: candidate.reason,
          rank: index + 1,
        })),
      });
    }
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.AI_QUESTION_MAPPING_BATCH_CREATED,
      targetType: AuditTargetType.COURSE,
      targetId: courseId,
      summary: "生成题目 Concept 候选批次",
      beforeData: null,
      afterData: {
        batchId: batch.id,
        graphVersionId: graphVersion.id,
        questionCount: questions.length,
        provider: generation.provider,
        model: generation.model,
        fallbackUsed: Boolean(generation.failure),
      },
      context,
    });
    return batch;
  });
  return getQuestionMappingBatch(teacherId, created.id);
}

export async function dismissQuestionMappingBatch(
  teacherId: string,
  batchId: string,
) {
  const updated = await prisma.aIQuestionMappingBatch.updateMany({
    where: {
      id: batchId,
      createdById: teacherId,
      status: AIQuestionMappingBatchStatus.READY,
    },
    data: {
      status: AIQuestionMappingBatchStatus.FAILED,
      failureCode: "TEACHER_DISMISSED",
      failureSummary: "教师已放弃该待确认批次",
    },
  });
  if (updated.count === 0) {
    throw new ResourceNotFoundError("待确认候选批次不存在或状态已变更");
  }
  return { id: batchId, dismissed: true };
}

export async function getLatestActiveQuestionMappingBatch(
  teacherId: string,
  courseId: string,
) {
  const course = await findOwnedCourse(teacherId, courseId);
  if (!course.currentPublishedKnowledgeGraphVersionId) return null;
  const latest = await prisma.aIQuestionMappingBatch.findFirst({
    where: {
      courseId,
      createdById: teacherId,
      graphVersionId: course.currentPublishedKnowledgeGraphVersionId,
      status: {
        in: [
          AIQuestionMappingBatchStatus.PENDING,
          AIQuestionMappingBatchStatus.PROCESSING,
          AIQuestionMappingBatchStatus.READY,
        ],
      },
    },
    orderBy: [{ createdAt: "desc" }],
    select: { id: true },
  });
  if (!latest) return null;
  return getQuestionMappingBatch(teacherId, latest.id);
}

export async function getQuestionMappingBatch(
  teacherId: string,
  batchId: string,
) {
  const batch = await prisma.aIQuestionMappingBatch.findFirst({
    where: { id: batchId, createdById: teacherId },
    include: {
      backgroundJob: {
        select: {
          status: true,
          progress: true,
          attemptCount: true,
          maxAttempts: true,
          errorCode: true,
          nextAttemptAt: true,
        },
      },
      course: { select: { id: true, name: true } },
      graphVersion: { select: { versionNumber: true } },
      candidates: {
        orderBy: [{ questionId: "asc" }, { rank: "asc" }],
        include: {
          question: {
            select: { id: true, title: true, content: true, type: true },
          },
          publishedNode: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });
  if (!batch) throw new ResourceNotFoundError("候选批次不存在");
  return {
    ...batch,
    status:
      (batch.status === AIQuestionMappingBatchStatus.PENDING ||
        batch.status === AIQuestionMappingBatchStatus.PROCESSING) &&
      batch.backgroundJob?.status === "FAILED"
        ? AIQuestionMappingBatchStatus.FAILED
        : batch.status,
    failureCode:
      batch.failureCode ??
      (batch.backgroundJob?.status === "FAILED"
        ? batch.backgroundJob.errorCode
        : null),
    failureSummary:
      batch.failureSummary ??
      (batch.backgroundJob?.status === "FAILED"
        ? `后台任务已失败（${batch.backgroundJob.attemptCount}/${batch.backgroundJob.maxAttempts} 次尝试），请重新发起候选生成。`
        : null),
    candidates: batch.candidates.map((candidate) => ({
      ...candidate,
      confidence: candidate.confidence.toNumber(),
    })),
  };
}

export async function confirmQuestionMappingBatch(
  teacherId: string,
  batchId: string,
  input: ConfirmQuestionMappingBatchData,
  context: AuditRequestContext,
) {
  const result = await prisma.$transaction(async (transaction) => {
    const batch = await transaction.aIQuestionMappingBatch.findFirst({
      where: {
        id: batchId,
        createdById: teacherId,
        status: AIQuestionMappingBatchStatus.READY,
      },
      include: {
        course: { select: { currentPublishedKnowledgeGraphVersionId: true } },
        candidates: {
          select: { questionId: true, conceptId: true, publishedNodeId: true },
        },
      },
    });
    if (!batch) throw new ResourceNotFoundError("待确认候选批次不存在");
    if (
      batch.course.currentPublishedKnowledgeGraphVersionId !==
      batch.graphVersionId
    ) {
      throw new QuestionGraphBindingError(
        "图谱版本已更新，请重新生成候选",
        409,
      );
    }
    const batchQuestionIds = new Set(
      batch.candidates.map((item) => item.questionId),
    );
    const candidateKeys = new Set(
      batch.candidates.map(
        (item) =>
          `${item.questionId}:${item.conceptId}:${item.publishedNodeId}`,
      ),
    );
    if (
      input.selections.some(
        (item) =>
          !batchQuestionIds.has(item.questionId) ||
          !candidateKeys.has(
            `${item.questionId}:${item.conceptId}:${item.publishedNodeId}`,
          ),
      )
    ) {
      throw new QuestionGraphBindingError(
        "选择中包含批次外题目或 AI 未推荐的绑定",
      );
    }
    const selectedIds = [
      ...new Set(input.selections.map((item) => item.questionId)),
    ];
    const allowedCount = await transaction.question.count({
      where: {
        id: { in: selectedIds },
        ...schoolQuestionAccessWhere(teacherId),
      },
    });
    if (allowedCount !== selectedIds.length)
      throw new ResourceNotFoundError("题目不存在");
    const grouped = new Map<string, typeof input.selections>();
    for (const selection of input.selections) {
      const values = grouped.get(selection.questionId) ?? [];
      values.push(selection);
      grouped.set(selection.questionId, values);
    }
    for (const values of grouped.values()) {
      if (
        values.filter((item) => item.type === QuestionGraphBindingType.PRIMARY)
          .length > 1
      ) {
        throw new QuestionGraphBindingError("每题最多选择一个主 Concept");
      }
      if (
        new Set(values.map((item) => item.conceptId)).size !== values.length
      ) {
        throw new QuestionGraphBindingError("同一题不能重复选择 Concept");
      }
    }
    const nodes = await transaction.publishedKnowledgeGraphNode.findMany({
      where: {
        graphVersionId: batch.graphVersionId,
        nodeType: "KNOWLEDGE_POINT",
        id: { in: input.selections.map((item) => item.publishedNodeId) },
      },
      select: { id: true, conceptId: true },
    });
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    if (
      input.selections.some(
        (item) =>
          nodeById.get(item.publishedNodeId)?.conceptId !== item.conceptId,
      )
    ) {
      throw new QuestionGraphBindingError("所选节点与 Concept 不匹配");
    }
    const existing =
      await transaction.questionKnowledgeGraphBindingSet.findMany({
        where: {
          courseId: batch.courseId,
          questionId: { in: [...grouped.keys()] },
        },
        select: { questionId: true },
      });
    const existingQuestionIds = new Set(
      existing.map((item) => item.questionId),
    );
    const newSelections = [...grouped.entries()].filter(
      ([questionId, selections]) =>
        !existingQuestionIds.has(questionId) && selections.length > 0,
    );
    if (newSelections.length) {
      const questionIds = newSelections.map(([questionId]) => questionId);
      await transaction.questionKnowledgeGraphBindingSet.createMany({
        data: questionIds.map((questionId) => ({
          questionId,
          courseId: batch.courseId,
        })),
      });
      const bindingSets =
        await transaction.questionKnowledgeGraphBindingSet.findMany({
          where: { courseId: batch.courseId, questionId: { in: questionIds } },
          select: { id: true, questionId: true },
        });
      const setIds = new Map(
        bindingSets.map((bindingSet) => [bindingSet.questionId, bindingSet.id]),
      );
      await transaction.questionKnowledgeGraphBinding.createMany({
        data: newSelections.flatMap(([questionId, selections]) => {
          const bindingSetId = setIds.get(questionId);
          if (!bindingSetId) return [];
          return selections.map((selection) => ({
            bindingSetId,
            questionId,
            courseId: batch.courseId,
            conceptId: selection.conceptId,
            sourceGraphVersionId: batch.graphVersionId,
            sourceNodeId: selection.publishedNodeId,
            bindingType: selection.type,
            createdById: teacherId,
          }));
        }),
      });
    }
    const confirmedQuestionCount = newSelections.length;
    await transaction.aIQuestionMappingBatch.update({
      where: { id: batch.id },
      data: {
        status: AIQuestionMappingBatchStatus.CONFIRMED,
        confirmedSelections: input.selections as Prisma.InputJsonValue,
        confirmedAt: new Date(),
      },
    });
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.AI_QUESTION_MAPPING_BATCH_CONFIRMED,
      targetType: AuditTargetType.COURSE,
      targetId: batch.courseId,
      summary: "确认题目 Concept 候选批次",
      beforeData: { batchId, status: batch.status },
      afterData: {
        confirmedQuestionCount,
        skippedExistingQuestionCount: existingQuestionIds.size,
      },
      context,
    });
    return {
      courseId: batch.courseId,
      confirmedQuestionCount,
      skippedExistingQuestionCount: existingQuestionIds.size,
    };
  });
  if (result.confirmedQuestionCount > 0) {
    await refreshDerivedConceptObjectiveLinksBestEffort(result.courseId);
  }
  return {
    confirmedQuestionCount: result.confirmedQuestionCount,
    skippedExistingQuestionCount: result.skippedExistingQuestionCount,
  };
}

export async function listUnboundTeacherQuestions(
  teacherId: string,
  courseId: string,
) {
  const course = await findOwnedCourse(teacherId, courseId);
  if (!course.currentPublishedKnowledgeGraphVersionId) {
    return { ready: false as const, course };
  }
  const where = {
    ...schoolQuestionAccessWhere(teacherId),
    questionCategoryId: course.questionCategoryId,
    deletedAt: null,
    status: QuestionStatus.ACTIVE,
    isAssignmentOnly: false,
  } satisfies Prisma.QuestionWhereInput;
  const [rows, graphVersion] = await Promise.all([
    prisma.question.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        title: true,
        type: true,
        origin: true,
        tags: true,
        content: true,
        correctBoolean: true,
        referenceAnswer: true,
        acceptableAnswers: true,
        isCaseSensitive: true,
        gradingConfig: true,
        options: { select: { label: true, content: true, isCorrect: true } },
        programmingConfigRevisions: {
          orderBy: { revisionNumber: "desc" },
          take: 1,
          select: { configurationHash: true },
        },
        graphBindingSets: {
          where: { courseId },
          select: {
            id: true,
            bindings: {
              select: {
                conceptId: true,
                bindingType: true,
              },
            },
          },
        },
      },
    }),
    prisma.publishedKnowledgeGraphVersion.findUnique({
      where: { id: course.currentPublishedKnowledgeGraphVersionId },
      select: {
        nodes: {
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
          select: {
            id: true,
            conceptId: true,
            nodeType: true,
            code: true,
            name: true,
            sortOrder: true,
          },
        },
        edges: {
          where: { relationType: "CONTAINS" },
          select: { fromNodeId: true, toNodeId: true },
        },
      },
    }),
  ]);

  const nodes = graphVersion?.nodes ?? [];
  const edges = graphVersion?.edges ?? [];
  const chapterNodes = nodes
    .filter((node) => node.nodeType === KnowledgeGraphNodeType.CHAPTER)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
    );
  const chapterByNodeId = new Map(
    chapterNodes.map((chapter, index) => [
      chapter.id,
      {
        key: chapter.id,
        title: formatChapterTitle(chapter.name, index),
        order: index,
      },
    ]),
  );
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const chapterByConceptId = new Map<
    string,
    { key: string; title: string; order: number }
  >();
  for (const edge of edges) {
    const ch = chapterByNodeId.get(edge.fromNodeId);
    const target = nodeById.get(edge.toNodeId);
    if (ch && target?.nodeType === KnowledgeGraphNodeType.KNOWLEDGE_POINT) {
      chapterByConceptId.set(target.conceptId, ch);
    }
  }
  const conceptNodes = nodes
    .filter((node) => node.nodeType === KnowledgeGraphNodeType.KNOWLEDGE_POINT)
    .sort(
      (a, b) =>
        (chapterByConceptId.get(a.conceptId)?.order ??
          Number.MAX_SAFE_INTEGER) -
          (chapterByConceptId.get(b.conceptId)?.order ??
            Number.MAX_SAFE_INTEGER) ||
        a.sortOrder - b.sortOrder ||
        a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
    );

  const conceptMetaById = new Map<string, MappingCatalogConceptMeta>();
  for (const node of conceptNodes) {
    const ch = chapterByConceptId.get(node.conceptId);
    conceptMetaById.set(node.conceptId, {
      conceptId: node.conceptId,
      name: node.name,
      chapterKey: ch?.key ?? "unassigned",
      chapterTitle: ch?.title ?? "未归章",
    });
  }

  const conceptIds = conceptNodes.map((node) => node.conceptId);
  const activeBindings = conceptIds.length
    ? await prisma.questionKnowledgeGraphBinding.findMany({
        where: {
          courseId,
          conceptId: { in: conceptIds },
          question: coverageQuestionWhere(course.questionCategoryId),
        },
        distinct: ["conceptId"],
        select: { conceptId: true },
      })
    : [];
  const coveredConceptIds = activeBindings.map((item) => item.conceptId);
  const coveredConceptSet = new Set(coveredConceptIds);
  const coveredChapterKeys = new Set(
    coveredConceptIds
      .map((id) => chapterByConceptId.get(id)?.key)
      .filter((key): key is string => Boolean(key)),
  );
  const totalConcepts = conceptNodes.length;
  const coveredConcepts = coveredConceptSet.size;
  const uncoveredConcepts = Math.max(0, totalConcepts - coveredConcepts);
  const coverageRate =
    totalConcepts > 0
      ? Math.round((coveredConcepts / totalConcepts) * 1000) / 10
      : 0;

  const catalog = buildMappingQuestionCatalog(rows, conceptMetaById);
  const unbound = catalog.filter((question) => !question.isBound);
  return {
    ready: true as const,
    course,
    questions: unbound.slice(0, 500),
    total: unbound.length,
    catalog,
    limit: 500,
    chapters: chapterNodes.map((chapter, index) => ({
      key: chapter.id,
      title: formatChapterTitle(chapter.name, index),
    })),
    concepts: [...conceptMetaById.values()],
    coverageSummary: {
      totalConcepts,
      coveredConcepts,
      uncoveredConcepts,
      coverageRate,
      totalChapters: chapterNodes.length,
      coveredChapters: coveredChapterKeys.size,
      coveredConceptIds,
    },
  };
}
