import {
  AIEnhancementStatus,
  AuditAction,
  AuditTargetType,
  KnowledgeGraphStatus,
  MembershipStatus,
  Prisma,
} from "@prisma/client";
import { randomUUID } from "node:crypto";

import { prisma } from "@/lib/prisma";
import { createAIProvider } from "@/services/ai/provider-factory";
import type { AIProvider } from "@/services/ai/provider";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import {
  completeBackgroundJob,
  createBackgroundJob,
  failBackgroundJob,
} from "@/services/background-jobs/repository";
import {
  propagatePublishedKnowledgeGraphToSameSchoolCourses,
  syncQuestionBindingsFromSharedGraph,
  upsertCategorySharedBaseline,
} from "@/services/courses/shared-baseline";
import { canonicalJsonContentEqual } from "@/services/courses/shared-baseline-helpers";
import {
  KNOWLEDGE_GRAPH_AI_ENHANCEMENT_JOB_TYPE,
  KNOWLEDGE_GRAPH_GENERATOR_VERSION,
  KNOWLEDGE_GRAPH_JOB_TYPE,
  KNOWLEDGE_GRAPH_PROMPT_VERSION,
  KNOWLEDGE_GRAPH_RULE_VERSION,
} from "@/services/knowledge-graph/constants";
import { KnowledgeGraphOperationError } from "@/services/knowledge-graph/errors";
import { refreshDerivedConceptObjectiveLinksBestEffort } from "@/services/learner-profiles/concept-objectives";
import {
  currentPublishedSyllabusOrThrow,
  getCurrentPublishedSyllabusForKnowledgeGraph,
  loadTeacherCourseForKnowledgeGraph,
} from "@/services/knowledge-graph/syllabus-source";
import { findOrCreateTeacherKnowledgeGraphDraft } from "@/services/knowledge-graph/task-repository";
import { runOptionalKnowledgeGraphAiEnhancement } from "@/services/knowledge-graph/ai-enhancement";
import {
  deterministicGraph,
  mergeRelated,
} from "@/services/knowledge-graph/generator";
import {
  knowledgeGraphStructureSchema,
  type KnowledgeGraphStructure,
} from "@/services/knowledge-graph/schemas";
import {
  KnowledgeGraphValidationError,
  validateKnowledgeGraph,
} from "@/services/knowledge-graph/validation";
import { publishableSyllabusStructureSchema } from "@/services/syllabus-parsing/schemas";

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
async function courseOrThrow(
  teacherId: string,
  courseId: string,
  client: typeof prisma | Prisma.TransactionClient = prisma,
) {
  const course = await client.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedKnowledgeGraphVersionId: true,
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  return course;
}
function parseGraph(value: unknown): KnowledgeGraphStructure {
  const parsed = knowledgeGraphStructureSchema.safeParse(value);
  if (!parsed.success)
    throw new KnowledgeGraphOperationError(
      "已保存的知识图谱结构无效。",
      500,
      "STORED_GRAPH_INVALID",
    );
  validateKnowledgeGraph(parsed.data);
  return parsed.data;
}

export async function generateTeacherKnowledgeGraph(
  teacherId: string,
  courseId: string,
  context: AuditRequestContext,
  dependencies: {
    jobId?: string;
    provider?: AIProvider;
    logger?: Pick<Console, "error">;
    failSuccessWriteForTest?: boolean;
  } = {},
) {
  const source = await getCurrentPublishedSyllabusForKnowledgeGraph(
    teacherId,
    courseId,
  );
  let draft = await prisma.knowledgeGraphDraft.findUnique({
    where: {
      sourceSyllabusStructureId_generatorVersion: {
        sourceSyllabusStructureId: source.id,
        generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
      },
    },
  });
  if (draft?.status === KnowledgeGraphStatus.SUCCEEDED)
    return {
      reused: true,
      draft: { ...draft, structure: parseGraph(draft.generatedStructureJson) },
    };
  if (draft?.status === KnowledgeGraphStatus.PROCESSING)
    return { reused: true, draft };
  draft =
    draft ??
    (await prisma.knowledgeGraphDraft.upsert({
      where: {
        sourceSyllabusStructureId_generatorVersion: {
          sourceSyllabusStructureId: source.id,
          generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
        },
      },
      create: {
        courseId,
        sourceSyllabusStructureId: source.id,
        requestedById: teacherId,
        generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
        promptVersion: KNOWLEDGE_GRAPH_PROMPT_VERSION,
        ruleVersion: KNOWLEDGE_GRAPH_RULE_VERSION,
      },
      update: {},
    }));
  const attemptId = randomUUID();
  const claimed = await prisma.knowledgeGraphDraft.updateMany({
    where: {
      id: draft.id,
      status: {
        in: [KnowledgeGraphStatus.PENDING, KnowledgeGraphStatus.FAILED],
      },
    },
    data: {
      status: KnowledgeGraphStatus.PROCESSING,
      requestedById: teacherId,
      sharedFromGraphVersionId: null,
      executionCount: { increment: 1 },
      progress: 10,
      errorCode: null,
      aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
      aiWarningCode: null,
      aiWarningMessage: null,
      aiAttemptCount: 0,
      aiFinishedAt: null,
      deterministicStructureJson: Prisma.JsonNull,
      aiInferenceJson: Prisma.JsonNull,
      generatedStructureJson: Prisma.JsonNull,
      startedAt: new Date(),
      completedAt: null,
      attemptId,
    },
  });
  if (claimed.count !== 1)
    return {
      reused: true,
      draft: await prisma.knowledgeGraphDraft.findUniqueOrThrow({
        where: { id: draft.id },
      }),
    };
  const logger = dependencies.logger ?? console;
  try {
    const syllabus = publishableSyllabusStructureSchema.parse(
      source.structureJson,
    );
    const base = deterministicGraph(courseId, syllabus);
    const baseSaved = await prisma.knowledgeGraphDraft.updateMany({
      where: {
        id: draft.id,
        attemptId,
        status: KnowledgeGraphStatus.PROCESSING,
      },
      data: { deterministicStructureJson: json(base), progress: 45 },
    });
    if (baseSaved.count !== 1)
      throw new KnowledgeGraphOperationError(
        "知识图谱任务已由新的执行接管。",
        409,
        "JOB_INTERRUPTED",
      );
    const ai = await runOptionalKnowledgeGraphAiEnhancement(
      base,
      () =>
        dependencies.provider ??
        createAIProvider({
          capability: "graph_enhance",
          actorId: teacherId,
          requestId: dependencies.jobId,
        }),
    );
    const structure = mergeRelated(base, ai.inference);
    const saved = await prisma.$transaction(async (tx) => {
      if (dependencies.failSuccessWriteForTest)
        throw new Error("Simulated knowledge graph persistence failure");
      const persistedWrite = await tx.knowledgeGraphDraft.updateMany({
        where: {
          id: draft.id,
          attemptId,
          status: KnowledgeGraphStatus.PROCESSING,
        },
        data: {
          status: KnowledgeGraphStatus.SUCCEEDED,
          provider: ai.provider?.name ?? null,
          model: ai.provider?.model ?? null,
          retryCount: Math.max(0, ai.attemptCount - 1),
          aiEnhancementStatus: ai.status,
          aiWarningCode: ai.warningCode,
          aiWarningMessage: ai.warningMessage,
          aiAttemptCount: ai.attemptCount,
          aiFinishedAt: new Date(),
          aiInferenceJson: json(ai.inference),
          generatedStructureJson: json(structure),
          progress: 100,
          successCount: structure.nodes.length + structure.edges.length,
          failureCount: ai.status === AIEnhancementStatus.FAILED ? 1 : 0,
          errorCode: null,
          completedAt: new Date(),
        },
      });
      if (persistedWrite.count !== 1)
        throw new KnowledgeGraphOperationError(
          "知识图谱任务已由新的执行接管。",
          409,
          "JOB_INTERRUPTED",
        );
      const persisted = await tx.knowledgeGraphDraft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      await writeGovernanceAuditLog(tx, {
        actorId: teacherId,
        action: AuditAction.KNOWLEDGE_GRAPH_GENERATED,
        targetType: AuditTargetType.KNOWLEDGE_GRAPH_DRAFT,
        targetId: persisted.id,
        summary: "生成知识图谱草稿",
        beforeData: null,
        afterData: {
          courseId,
          sourceSyllabusStructureId: source.id,
          generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
          aiEnhancementStatus: ai.status,
          aiWarningCode: ai.warningCode,
        },
        context,
      });
      return persisted;
    });
    return { reused: false, draft: { ...saved, structure } };
  } catch (error) {
    await prisma.knowledgeGraphDraft.updateMany({
      where: {
        id: draft.id,
        attemptId,
        status: KnowledgeGraphStatus.PROCESSING,
      },
      data: {
        status: KnowledgeGraphStatus.FAILED,
        progress: 100,
        failureCount: 1,
        generatedStructureJson: Prisma.JsonNull,
        errorCode:
          error instanceof KnowledgeGraphOperationError ||
          error instanceof KnowledgeGraphValidationError
            ? error.code
            : "GRAPH_GENERATION_FAILED",
        completedAt: new Date(),
      },
    });
    logger.error("[knowledge-graph-generation-failed]", {
      courseId,
      draftId: draft.id,
      errorCode:
        error instanceof KnowledgeGraphOperationError ||
        error instanceof KnowledgeGraphValidationError
          ? error.code
          : "GRAPH_GENERATION_FAILED",
      errorClass: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  }
}

export async function queueTeacherKnowledgeGraph(
  teacherId: string,
  courseId: string,
  context: AuditRequestContext = { ipAddress: null, userAgent: null },
  regenerateDraftId: string | null = null,
) {
  let draft = await findOrCreateTeacherKnowledgeGraphDraft(teacherId, courseId);
  if (regenerateDraftId !== null && regenerateDraftId !== draft.id)
    throw new KnowledgeGraphOperationError(
      "正式大纲已变化，请刷新后重新生成。",
      409,
      "GRAPH_SOURCE_CONTEXT_CONFLICT",
    );
  const regenerate =
    regenerateDraftId === draft.id &&
    draft.status === KnowledgeGraphStatus.SUCCEEDED;
  if (
    regenerate ||
    draft.status === KnowledgeGraphStatus.FAILED ||
    draft.status === KnowledgeGraphStatus.PENDING
  ) {
    draft = await prisma.$transaction(async (transaction) => {
      if (regenerate || draft.status === KnowledgeGraphStatus.FAILED) {
        const claim = await transaction.knowledgeGraphDraft.updateMany({
          where: {
            id: draft.id,
            status: draft.status,
            updatedAt: draft.updatedAt,
            aiEnhancementStatus: { not: AIEnhancementStatus.PROCESSING },
          },
          data: {
            status: KnowledgeGraphStatus.PENDING,
            progress: 0,
            errorCode: null,
            aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
            aiWarningCode: null,
            aiWarningMessage: null,
            aiAttemptCount: 0,
            aiFinishedAt: null,
            deterministicStructureJson: Prisma.JsonNull,
            aiInferenceJson: Prisma.JsonNull,
            generatedStructureJson: Prisma.JsonNull,
            completedAt: null,
          },
        });
        if (!claim.count)
          throw new KnowledgeGraphOperationError(
            "图谱正在更新，请刷新后再试。",
            409,
            "GRAPH_REVISION_CONFLICT",
          );
      }
      const job = await createBackgroundJob(
        {
          type: KNOWLEDGE_GRAPH_JOB_TYPE,
          requestedById: teacherId,
          courseId,
          idempotencyKey: `${draft.id}:base:${draft.executionCount}`,
          input: {
            draftId: draft.id,
            teacherId,
            courseId,
            context,
          },
          maxAttempts: 3,
        },
        transaction,
      );
      return transaction.knowledgeGraphDraft.update({
        where: { id: draft.id },
        data: { backgroundJobId: job.id },
      });
    });
  }
  return {
    reused:
      draft.status === KnowledgeGraphStatus.SUCCEEDED ||
      draft.status === KnowledgeGraphStatus.PROCESSING,
    shouldExecute: draft.status === KnowledgeGraphStatus.PENDING,
    draft,
  };
}

export async function executeClaimedKnowledgeGraphJob(
  jobId: string,
  leaseId: string,
  input: { draftId: string; teacherId: string; courseId: string },
  context: AuditRequestContext,
) {
  try {
    await prisma.knowledgeGraphDraft.updateMany({
      where: {
        id: input.draftId,
        backgroundJobId: jobId,
        status: KnowledgeGraphStatus.PROCESSING,
      },
      data: { status: KnowledgeGraphStatus.PENDING },
    });
    const generated = await generateTeacherKnowledgeGraph(
      input.teacherId,
      input.courseId,
      context,
      { jobId },
    );
    await completeBackgroundJob(jobId, {
      leaseId,
      result: { draftId: input.draftId },
      resourceUsage: {},
    });
    return generated;
  } catch (error) {
    await failBackgroundJob(
      jobId,
      {
        leaseId,
        errorCode: "KNOWLEDGE_GRAPH_GENERATION_FAILED",
        retryable: true,
        resourceUsage: {},
      },
      async (transaction, _job, willRetry) =>
        transaction.knowledgeGraphDraft.updateMany({
          where: { id: input.draftId, backgroundJobId: jobId },
          data: {
            status: willRetry
              ? KnowledgeGraphStatus.PENDING
              : KnowledgeGraphStatus.FAILED,
          },
        }),
    );
    throw error;
  }
}

export async function queueTeacherKnowledgeGraphAiEnhancement(
  teacherId: string,
  courseId: string,
  draftId: string,
  context: AuditRequestContext = { ipAddress: null, userAgent: null },
) {
  const currentSource = await getCurrentPublishedSyllabusForKnowledgeGraph(
    teacherId,
    courseId,
  );
  const draft = await prisma.knowledgeGraphDraft.findFirst({
    where: { id: draftId, courseId },
  });
  if (!draft) throw new ResourceNotFoundError("知识图谱草稿不存在。");
  if (
    draft.status !== KnowledgeGraphStatus.SUCCEEDED ||
    !draft.deterministicStructureJson ||
    !draft.generatedStructureJson
  )
    throw new KnowledgeGraphOperationError(
      "基础知识图谱草稿尚未生成成功。",
      409,
      "GRAPH_BASE_NOT_READY",
    );
  if (draft.sourceSyllabusStructureId !== currentSource.id)
    throw new KnowledgeGraphOperationError(
      "该图谱草稿来自旧正式大纲，请重新生成。",
      409,
      "GRAPH_SOURCE_SYLLABUS_STALE",
    );
  if (draft.aiEnhancementStatus === AIEnhancementStatus.PROCESSING)
    return { reused: true, shouldExecute: false, draft };
  if (draft.aiEnhancementStatus !== AIEnhancementStatus.FAILED)
    throw new KnowledgeGraphOperationError(
      "只有 AI 增强失败的基础草稿需要重试。",
      409,
      "AI_ENHANCEMENT_RETRY_NOT_REQUIRED",
    );
  const claimed = await prisma.knowledgeGraphDraft.updateMany({
    where: {
      id: draft.id,
      aiEnhancementStatus: AIEnhancementStatus.FAILED,
    },
    data: {
      aiEnhancementStatus: AIEnhancementStatus.PROCESSING,
      aiWarningCode: null,
      aiWarningMessage: null,
      aiAttemptCount: 0,
      aiFinishedAt: null,
      executionCount: { increment: 1 },
    },
  });
  const queued = await prisma.knowledgeGraphDraft.findUniqueOrThrow({
    where: { id: draft.id },
  });
  let backgroundJobId = queued.backgroundJobId;
  if (claimed.count === 1) {
    backgroundJobId = await prisma.$transaction(async (transaction) => {
      const job = await createBackgroundJob(
        {
          type: KNOWLEDGE_GRAPH_AI_ENHANCEMENT_JOB_TYPE,
          requestedById: teacherId,
          courseId,
          idempotencyKey: `${draft.id}:ai:${queued.executionCount}`,
          input: { draftId: draft.id, teacherId, courseId, context },
          maxAttempts: 3,
        },
        transaction,
      );
      await transaction.knowledgeGraphDraft.update({
        where: { id: draft.id },
        data: { backgroundJobId: job.id },
      });
      return job.id;
    });
  }
  return {
    reused: claimed.count !== 1,
    shouldExecute: claimed.count === 1,
    draft: { ...queued, backgroundJobId },
  };
}

export async function executeClaimedKnowledgeGraphAiEnhancementJob(
  jobId: string,
  leaseId: string,
  input: { draftId: string; teacherId: string; courseId: string },
  context: AuditRequestContext,
) {
  try {
    await prisma.knowledgeGraphDraft.updateMany({
      where: {
        id: input.draftId,
        backgroundJobId: jobId,
        status: KnowledgeGraphStatus.SUCCEEDED,
      },
      data: {
        attemptId: leaseId,
        aiEnhancementStatus: AIEnhancementStatus.PROCESSING,
      },
    });
    const result = await executeTeacherKnowledgeGraphAiEnhancement(
      input.teacherId,
      input.courseId,
      input.draftId,
      context,
      { attemptId: leaseId, jobId },
    );
    await completeBackgroundJob(jobId, {
      leaseId,
      result: { draftId: input.draftId },
      resourceUsage: {},
    });
    return result;
  } catch (error) {
    await failBackgroundJob(
      jobId,
      {
        leaseId,
        errorCode: "KNOWLEDGE_GRAPH_AI_ENHANCEMENT_FAILED",
        retryable: true,
        resourceUsage: {},
      },
      async (transaction, _job, willRetry) =>
        transaction.knowledgeGraphDraft.updateMany({
          where: { id: input.draftId, backgroundJobId: jobId },
          data: {
            aiEnhancementStatus: AIEnhancementStatus.FAILED,
            aiWarningMessage: willRetry
              ? "AI 增强暂时失败，后台任务将自动重试。"
              : "AI 增强重试失败，基础草稿仍可审核和发布。",
          },
        }),
    );
    throw error;
  }
}

export async function executeTeacherKnowledgeGraphAiEnhancement(
  teacherId: string,
  courseId: string,
  draftId: string,
  context: AuditRequestContext,
  dependencies: {
    provider?: AIProvider;
    logger?: Pick<Console, "error">;
    attemptId?: string;
    jobId?: string;
  } = {},
) {
  const logger = dependencies.logger ?? console;
  try {
    const currentSource = await getCurrentPublishedSyllabusForKnowledgeGraph(
      teacherId,
      courseId,
    );
    const draft = await prisma.knowledgeGraphDraft.findFirst({
      where: {
        id: draftId,
        courseId,
        ...(dependencies.attemptId
          ? { attemptId: dependencies.attemptId }
          : {}),
      },
    });
    if (!draft) throw new ResourceNotFoundError("知识图谱草稿不存在。");
    if (
      draft.status !== KnowledgeGraphStatus.SUCCEEDED ||
      draft.aiEnhancementStatus !== AIEnhancementStatus.PROCESSING ||
      !draft.deterministicStructureJson ||
      !draft.generatedStructureJson
    )
      throw new KnowledgeGraphOperationError(
        "AI 增强重试任务状态无效。",
        409,
        "AI_ENHANCEMENT_RETRY_STATE_INVALID",
      );
    if (draft.sourceSyllabusStructureId !== currentSource.id)
      throw new KnowledgeGraphOperationError(
        "该图谱草稿来自旧正式大纲，请重新生成。",
        409,
        "GRAPH_SOURCE_SYLLABUS_STALE",
      );
    const base = parseGraph(draft.deterministicStructureJson);
    const ai = await runOptionalKnowledgeGraphAiEnhancement(
      base,
      () =>
        dependencies.provider ??
        createAIProvider({
          capability: "graph_enhance",
          actorId: teacherId,
          requestId: dependencies.jobId,
        }),
    );
    const structure = mergeRelated(base, ai.inference);
    const saved = await prisma.$transaction(async (tx) => {
      const persistedWrite = await tx.knowledgeGraphDraft.updateMany({
        where: {
          id: draft.id,
          ...(dependencies.attemptId
            ? { attemptId: dependencies.attemptId }
            : {}),
        },
        data: {
          provider: ai.provider?.name ?? null,
          model: ai.provider?.model ?? null,
          retryCount: Math.max(0, ai.attemptCount - 1),
          aiEnhancementStatus: ai.status,
          aiWarningCode: ai.warningCode,
          aiWarningMessage: ai.warningMessage,
          aiAttemptCount: ai.attemptCount,
          aiFinishedAt: new Date(),
          aiInferenceJson: json(ai.inference),
          generatedStructureJson: json(structure),
          failureCount: ai.status === AIEnhancementStatus.FAILED ? 1 : 0,
          successCount: structure.nodes.length + structure.edges.length,
        },
      });
      if (persistedWrite.count !== 1)
        throw new KnowledgeGraphOperationError(
          "AI 增强任务已由新的执行接管。",
          409,
          "JOB_INTERRUPTED",
        );
      const persisted = await tx.knowledgeGraphDraft.findUniqueOrThrow({
        where: { id: draft.id },
      });
      await writeGovernanceAuditLog(tx, {
        actorId: teacherId,
        action: AuditAction.KNOWLEDGE_GRAPH_GENERATED,
        targetType: AuditTargetType.KNOWLEDGE_GRAPH_DRAFT,
        targetId: persisted.id,
        summary: "重试知识图谱 AI RELATED 增强",
        beforeData: { aiEnhancementStatus: AIEnhancementStatus.FAILED },
        afterData: {
          courseId,
          aiEnhancementStatus: ai.status,
          aiWarningCode: ai.warningCode,
        },
        context,
      });
      return persisted;
    });
    return { ...saved, structure };
  } catch (error) {
    await prisma.knowledgeGraphDraft.updateMany({
      where: {
        id: draftId,
        courseId,
        ...(dependencies.attemptId
          ? { attemptId: dependencies.attemptId }
          : {}),
        aiEnhancementStatus: AIEnhancementStatus.PROCESSING,
      },
      data: {
        aiEnhancementStatus: AIEnhancementStatus.FAILED,
        aiWarningCode: "AI_ENHANCEMENT_RETRY_FAILED",
        aiWarningMessage: "AI 增强重试失败，基础草稿仍可审核和发布。",
        aiFinishedAt: new Date(),
        failureCount: 1,
      },
    });
    logger.error("[knowledge-graph-ai-enhancement-retry-failed]", {
      courseId,
      draftId,
      errorCode:
        error instanceof KnowledgeGraphOperationError
          ? error.code
          : "AI_ENHANCEMENT_RETRY_FAILED",
      errorClass: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  }
}

function protectedEvidence(
  graph: KnowledgeGraphStructure,
): Map<string, string> {
  return new Map<string, string>([
    ...graph.nodes.map(
      (n) =>
        [
          `node:${n.key}`,
          JSON.stringify({
            conceptKey: n.conceptKey,
            sourceType: n.sourceType,
            sourceRefs: n.sourceRefs,
            sourcePath: n.sourcePath,
          }),
        ] as const,
    ),
    ...graph.edges.map(
      (e) =>
        [
          `edge:${e.key}`,
          JSON.stringify({
            sourceType: e.sourceType,
            sourceRefs: e.sourceRefs,
          }),
        ] as const,
    ),
  ]);
}
function validateEvidence(
  next: KnowledgeGraphStructure,
  original: KnowledgeGraphStructure,
) {
  const allowed = protectedEvidence(original);
  for (const [key, value] of protectedEvidence(next)) {
    if (allowed.has(key) && allowed.get(key) !== value)
      throw new KnowledgeGraphOperationError(
        "大纲来源证据和来源类型不可修改。",
        400,
        "SOURCE_EVIDENCE_MODIFIED",
      );
    if (!allowed.has(key) && value.includes('"SYLLABUS"'))
      throw new KnowledgeGraphOperationError(
        "教师新增节点或关系不能声明为大纲来源。",
        400,
        "SOURCE_EVIDENCE_MODIFIED",
      );
  }
}

export async function saveTeacherKnowledgeGraphReview(
  teacherId: string,
  courseId: string,
  draftId: string,
  input: { expectedRevisionNumber: number; structure: KnowledgeGraphStructure },
  context: AuditRequestContext,
) {
  validateKnowledgeGraph(input.structure);
  return prisma.$transaction(async (tx) => {
    await courseOrThrow(teacherId, courseId, tx);
    const draft = await tx.knowledgeGraphDraft.findFirst({
      where: { id: draftId, courseId },
    });
    if (!draft) throw new ResourceNotFoundError("知识图谱草稿不存在。");
    if (draft.status !== KnowledgeGraphStatus.SUCCEEDED)
      throw new KnowledgeGraphOperationError(
        "只有生成成功的图谱才能审核。",
        409,
        "GRAPH_GENERATION_NOT_SUCCEEDED",
      );
    const original = parseGraph(draft.generatedStructureJson);
    validateEvidence(input.structure, original);
    const latest = await tx.knowledgeGraphReviewRevision.findFirst({
      where: { graphDraftId: draftId },
      orderBy: { revisionNumber: "desc" },
    });
    if ((latest?.revisionNumber ?? 0) !== input.expectedRevisionNumber)
      throw new KnowledgeGraphOperationError(
        "审核稿已被更新，请重新加载。",
        409,
        "GRAPH_REVISION_CONFLICT",
      );
    const saved = await tx.knowledgeGraphReviewRevision.create({
      data: {
        courseId,
        graphDraftId: draftId,
        sourceSyllabusStructureId: draft.sourceSyllabusStructureId,
        editedById: teacherId,
        revisionNumber: (latest?.revisionNumber ?? 0) + 1,
        structureJson: json(input.structure),
      },
    });
    await writeGovernanceAuditLog(tx, {
      actorId: teacherId,
      action: AuditAction.KNOWLEDGE_GRAPH_REVIEW_SAVED,
      targetType: AuditTargetType.KNOWLEDGE_GRAPH_REVIEW,
      targetId: saved.id,
      summary: `保存知识图谱审核修订 ${saved.revisionNumber}`,
      beforeData: latest ? { revisionNumber: latest.revisionNumber } : null,
      afterData: {
        courseId,
        graphDraftId: draftId,
        revisionNumber: saved.revisionNumber,
      },
      context,
    });
    return { ...saved, structure: input.structure };
  });
}

export async function getTeacherKnowledgeGraph(
  teacherId: string,
  courseId: string,
) {
  const course = await loadTeacherCourseForKnowledgeGraph(teacherId, courseId);
  const currentSource = course.currentPublishedSyllabusStructure;
  const isCurrentSourceUsable = Boolean(
    currentSource &&
    course.syllabi[0] &&
    currentSource.syllabusId === course.syllabi[0].id,
  );
  const currentSourceId =
    isCurrentSourceUsable && currentSource ? currentSource.id : null;
  const [draft, published] = await Promise.all([
    currentSourceId
      ? prisma.knowledgeGraphDraft.findUnique({
          where: {
            sourceSyllabusStructureId_generatorVersion: {
              sourceSyllabusStructureId: currentSourceId,
              generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
            },
          },
        })
      : null,
    prisma.publishedKnowledgeGraphVersion.findMany({
      where: { courseId },
      orderBy: { versionNumber: "desc" },
    }),
  ]);
  let review =
    draft?.status === KnowledgeGraphStatus.SUCCEEDED
      ? await prisma.knowledgeGraphReviewRevision.findFirst({
          where: {
            graphDraftId: draft.id,
          },
          orderBy: { revisionNumber: "desc" },
        })
      : null;
  // Revision numbers span all attempts, but edits belong to one generation.
  const latestReviewRevisionNumber = review?.revisionNumber ?? 0;
  if (review && draft?.startedAt && review.createdAt < draft.startedAt)
    review = null;
  if (
    review &&
    draft?.aiEnhancementStatus === AIEnhancementStatus.SUCCEEDED &&
    draft.aiFinishedAt &&
    review.createdAt < draft.aiFinishedAt
  )
    review = null;
  const hasPersistedDraft = Boolean(draft?.generatedStructureJson);
  if (draft?.status === KnowledgeGraphStatus.SUCCEEDED && !hasPersistedDraft)
    console.error("[knowledge-graph-succeeded-without-draft]", {
      courseId,
      draftId: draft.id,
      errorCode: "GRAPH_DRAFT_MISSING",
    });
  const mapDraft = draft
    ? {
        ...draft,
        errorMessage:
          draft.status === KnowledgeGraphStatus.FAILED
            ? knowledgeGraphGenerationErrorMessage(draft.errorCode)
            : draft.status === KnowledgeGraphStatus.SUCCEEDED &&
                !hasPersistedDraft
              ? knowledgeGraphGenerationErrorMessage("GRAPH_DRAFT_MISSING")
              : null,
        structure:
          draft.status === KnowledgeGraphStatus.SUCCEEDED &&
          draft.generatedStructureJson
            ? parseGraph(draft.generatedStructureJson)
            : null,
      }
    : null;
  const sourceRelations = (
    currentSource?.structureJson as { prerequisites?: unknown } | null
  )?.prerequisites;
  const ignoredPrerequisites =
    mapDraft?.structure &&
    !draft?.sharedFromGraphVersionId &&
    Array.isArray(sourceRelations)
      ? Math.max(
          0,
          sourceRelations.length -
            mapDraft.structure.edges.filter((e) => e.type === "PREREQUISITE")
              .length,
        )
      : 0;
  const history = published.map((item) => ({
    ...item,
    structure: parseGraph(item.structureJson),
    isSourceCurrent: item.sourceSyllabusStructureId === currentSourceId,
  }));
  return {
    sourceSyllabusStructureId: currentSourceId,
    isSyllabusSourceStale: Boolean(
      course.currentPublishedSyllabusStructureId && !isCurrentSourceUsable,
    ),
    draft: mapDraft,
    ignoredPrerequisites,
    latestReviewRevisionNumber,
    review: review
      ? { ...review, structure: parseGraph(review.structureJson) }
      : null,
    published: {
      current:
        history.find(
          (x) => x.id === course.currentPublishedKnowledgeGraphVersionId,
        ) ?? null,
      history,
    },
  };
}

export async function getStudentPublishedKnowledgeGraph(
  studentId: string,
  courseId: string,
) {
  const course = await prisma.course.findFirst({
    where: {
      id: courseId,
      classrooms: {
        some: {
          memberships: {
            some: { studentId, status: MembershipStatus.ACTIVE },
          },
        },
      },
    },
    select: {
      id: true,
      name: true,
      currentPublishedKnowledgeGraphVersion: {
        select: {
          id: true,
          versionNumber: true,
          publishedAt: true,
          structureJson: true,
          nodes: {
            select: {
              conceptId: true,
              concept: { select: { stableKey: true } },
            },
          },
        },
      },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在");
  const version = course.currentPublishedKnowledgeGraphVersion;
  return {
    course: { id: course.id, name: course.name },
    published: version
      ? {
          id: version.id,
          versionNumber: version.versionNumber,
          publishedAt: version.publishedAt,
          structure: parseGraph(version.structureJson),
          concepts: version.nodes.map((node) => ({
            conceptId: node.conceptId,
            stableKey: node.concept.stableKey,
          })),
        }
      : null,
  };
}

export function knowledgeGraphGenerationErrorMessage(code: string | null) {
  switch (code) {
    case "PROVIDER_NOT_CONFIGURED":
      return "AI 服务尚未正确配置。";
    case "PROVIDER_UNAUTHORIZED":
      return "AI 服务鉴权失败。";
    case "PROVIDER_FORBIDDEN":
      return "AI 服务拒绝了当前请求。";
    case "PROVIDER_MODEL_NOT_FOUND":
      return "AI 模型不存在或接口地址不正确。";
    case "PROVIDER_RATE_LIMITED":
    case "PROVIDER_LOCAL_QUOTA_EXCEEDED":
      return "AI 服务请求过于频繁。";
    case "PROVIDER_TIMEOUT":
      return "AI 服务响应超时，请稍后重试。";
    case "PROVIDER_HTTP_ERROR":
      return "AI 服务返回了 HTTP 错误，请联系管理员检查上游状态。";
    case "PROVIDER_EMPTY_RESPONSE":
      return "AI 服务返回了空响应，请稍后重试。";
    case "PROVIDER_UNREADABLE_RESPONSE":
      return "AI 服务响应无法读取，请联系管理员检查接口类型。";
    case "PROVIDER_UNSUPPORTED":
      return "当前 AI 服务不支持知识图谱生成。";
    case "PROVIDER_BAD_RESPONSE":
      return "AI 服务返回了无法读取的响应。";
    case "PROVIDER_SCHEMA_INVALID":
      return "AI 服务返回的数据格式无效，请重试或联系管理员。";
    case "PROVIDER_UNAVAILABLE":
      return "AI 服务暂时不可用，请稍后重试。";
    case "GRAPH_STRUCTURE_INVALID":
      return "大纲中的图谱结构无效，请检查知识点编码及先修关系是否存在循环或缺失。";
    case "GRAPH_DRAFT_MISSING":
      return "生成任务已结束，但未找到有效草稿，请重试。";
    default:
      return "知识图谱生成失败，请稍后重试。";
  }
}

async function publishKnowledgeGraphTransaction(
  teacherId: string,
  courseId: string,
  draftId: string,
  input: {
    reviewRevisionId: string;
    expectedRevisionNumber: number;
    publishedSyllabusStructureId: string;
  },
  context: AuditRequestContext,
) {
  return prisma.$transaction(
    async (tx) => {
      let course = await courseOrThrow(teacherId, courseId, tx);
      let draft = await tx.knowledgeGraphDraft.findFirst({
        where: { id: draftId, courseId },
      });
      if (!draft) throw new ResourceNotFoundError("知识图谱草稿不存在。");
      assertPublishableGraphDraft(draft);
      let review = await tx.knowledgeGraphReviewRevision.findFirst({
        where: {
          id: input.reviewRevisionId,
          graphDraftId: draftId,
          courseId,
        },
      });
      if (!review) throw new ResourceNotFoundError("知识图谱审核修订不存在。");
      if (review.revisionNumber !== input.expectedRevisionNumber)
        throw new KnowledgeGraphOperationError(
          "审核修订号与发布请求不一致，请重新加载。",
          409,
          "GRAPH_REVISION_CONFLICT",
        );
      const existing = await tx.publishedKnowledgeGraphVersion.findFirst({
        where: {
          reviewRevisionId: input.reviewRevisionId,
          courseId,
          graphDraftId: draftId,
        },
      });
      if (existing)
        return {
          view: { ...existing, structure: parseGraph(existing.structureJson) },
          shouldPropagateShared: false,
        };
      await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
      course = await courseOrThrow(teacherId, courseId, tx);
      const currentSyllabusStructure = currentPublishedSyllabusOrThrow(
        await loadTeacherCourseForKnowledgeGraph(teacherId, courseId, tx),
      );
      if (currentSyllabusStructure.id !== input.publishedSyllabusStructureId)
        throw new KnowledgeGraphOperationError(
          "正式教学大纲版本已变化，请重新加载图谱。",
          409,
          "GRAPH_SOURCE_CONTEXT_CONFLICT",
        );
      draft = await tx.knowledgeGraphDraft.findFirst({
        where: { id: draftId, courseId },
      });
      if (!draft) throw new ResourceNotFoundError("知识图谱草稿不存在。");
      assertPublishableGraphDraft(draft);
      if (draft.sourceSyllabusStructureId !== currentSyllabusStructure.id)
        throw new KnowledgeGraphOperationError(
          "该图谱草稿来自旧正式大纲，请重新生成。",
          409,
          "GRAPH_SOURCE_SYLLABUS_STALE",
        );
      review = await tx.knowledgeGraphReviewRevision.findFirst({
        where: {
          id: input.reviewRevisionId,
          graphDraftId: draftId,
          courseId,
          sourceSyllabusStructureId: currentSyllabusStructure.id,
        },
      });
      if (!review) throw new ResourceNotFoundError("知识图谱审核修订不存在。");
      const latest = await tx.knowledgeGraphReviewRevision.findFirst({
        where: { graphDraftId: draftId },
        orderBy: { revisionNumber: "desc" },
        select: { id: true, revisionNumber: true },
      });
      if (
        review.revisionNumber !== input.expectedRevisionNumber ||
        (draft.startedAt && review.createdAt < draft.startedAt) ||
        latest?.id !== review.id ||
        latest.revisionNumber !== input.expectedRevisionNumber
      )
        throw new KnowledgeGraphOperationError(
          "审核稿已被更新，请重新加载后发布。",
          409,
          "GRAPH_REVISION_CONFLICT",
        );
      const structure = parseGraph(review.structureJson);
      const previous = await tx.publishedKnowledgeGraphVersion.findFirst({
        where: { courseId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const sharedSource = draft.sharedFromGraphVersionId
        ? await tx.publishedKnowledgeGraphVersion.findUnique({
            where: { id: draft.sharedFromGraphVersionId },
            select: { id: true, structureJson: true },
          })
        : null;
      const isUnchangedSharedConfirmation = Boolean(
        sharedSource &&
        canonicalJsonContentEqual(structure, sharedSource.structureJson),
      );
      const version = await tx.publishedKnowledgeGraphVersion.create({
        data: {
          courseId,
          sourceSyllabusStructureId: draft.sourceSyllabusStructureId,
          graphDraftId: draft.id,
          reviewRevisionId: review.id,
          publishedById: teacherId,
          sharedFromGraphVersionId: draft.sharedFromGraphVersionId,
          versionNumber: (previous?.versionNumber ?? 0) + 1,
          structureJson: json(structure),
        },
      });
      const nodeIds = new Map<string, string>();
      for (const node of structure.nodes) {
        const concept = await tx.knowledgeGraphConcept.upsert({
          where: {
            courseId_stableKey: { courseId, stableKey: node.conceptKey },
          },
          create: { courseId, stableKey: node.conceptKey },
          update: {},
        });
        const saved = await tx.publishedKnowledgeGraphNode.create({
          data: {
            graphVersionId: version.id,
            conceptId: concept.id,
            nodeType: node.type,
            code: node.code,
            name: node.name,
            description: node.description,
            importance: node.importance,
            isKeyTopic: node.isKeyTopic,
            isDifficultTopic: node.isDifficultTopic,
            objectiveMappings: json(node.objectiveMappings),
            assessmentMappings: json(node.assessmentMappings),
            sourceType: node.sourceType,
            sourceRefs: json(node.sourceRefs),
            confidence: node.confidence,
            sourcePath: node.sourcePath,
            sortOrder: node.sortOrder,
          },
        });
        nodeIds.set(node.key, saved.id);
      }
      for (const edge of structure.edges)
        await tx.publishedKnowledgeGraphEdge.create({
          data: {
            graphVersionId: version.id,
            fromNodeId: publishedNodeId(nodeIds, edge.from),
            toNodeId: publishedNodeId(nodeIds, edge.to),
            relationType: edge.type,
            description: edge.description,
            sourceType: edge.sourceType,
            sourceRefs: json(edge.sourceRefs),
            confidence: edge.confidence,
          },
        });
      await tx.course.update({
        where: { id: courseId },
        data: { currentPublishedKnowledgeGraphVersionId: version.id },
      });
      let syncedBindings = {
        syncedQuestionCount: 0,
        syncedBindingCount: 0,
        syncedObjectiveCount: 0,
      };
      if (draft.sharedFromGraphVersionId) {
        syncedBindings = await syncQuestionBindingsFromSharedGraph(tx, {
          sourceGraphVersionId: draft.sharedFromGraphVersionId,
          targetCourseId: courseId,
          targetGraphVersionId: version.id,
          targetSyllabusStructureId: draft.sourceSyllabusStructureId,
          actorId: teacherId,
        });
      }
      if (!isUnchangedSharedConfirmation) {
        await upsertCategorySharedBaseline(tx, {
          courseId,
          actorId: teacherId,
          assetType: "graph",
          assetId: version.id,
          updatedAt: version.publishedAt,
        });
      }
      await writeGovernanceAuditLog(tx, {
        actorId: teacherId,
        action: AuditAction.KNOWLEDGE_GRAPH_PUBLISHED,
        targetType: AuditTargetType.KNOWLEDGE_GRAPH_VERSION,
        targetId: version.id,
        summary: `发布知识图谱版本 ${version.versionNumber}`,
        beforeData: course.currentPublishedKnowledgeGraphVersionId
          ? {
              currentPublishedKnowledgeGraphVersionId:
                course.currentPublishedKnowledgeGraphVersionId,
            }
          : null,
        afterData: {
          courseId,
          versionNumber: version.versionNumber,
          sourceSyllabusStructureId: draft.sourceSyllabusStructureId,
          sharedFromGraphVersionId: draft.sharedFromGraphVersionId,
          syncedQuestionCount: syncedBindings.syncedQuestionCount,
          syncedBindingCount: syncedBindings.syncedBindingCount,
        },
        context,
      });
      return {
        view: {
          ...version,
          structure,
          syncedBindings,
        },
        shouldPropagateShared: !isUnchangedSharedConfirmation,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

function assertPublishableGraphDraft(draft: {
  status: KnowledgeGraphStatus;
  generatedStructureJson: Prisma.JsonValue | null;
}) {
  if (
    draft.status !== KnowledgeGraphStatus.SUCCEEDED ||
    !draft.generatedStructureJson
  )
    throw new KnowledgeGraphOperationError(
      "基础知识图谱草稿尚未生成成功，不能发布。",
      409,
      "GRAPH_BASE_NOT_READY",
    );
}

function publishedNodeId(nodeIds: Map<string, string>, key: string) {
  const id = nodeIds.get(key);
  if (!id)
    throw new KnowledgeGraphOperationError(
      "图谱关系引用了不存在的节点。",
      400,
      "GRAPH_STRUCTURE_INVALID",
    );
  return id;
}

export async function publishTeacherKnowledgeGraph(
  teacherId: string,
  courseId: string,
  draftId: string,
  input: {
    reviewRevisionId: string;
    expectedRevisionNumber: number;
    publishedSyllabusStructureId: string;
  },
  context: AuditRequestContext,
) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const result = await publishKnowledgeGraphTransaction(
        teacherId,
        courseId,
        draftId,
        input,
        context,
      );
      if (result.shouldPropagateShared) {
        try {
          await propagatePublishedKnowledgeGraphToSameSchoolCourses({
            sourceCourseId: courseId,
            sourceGraphVersionId: result.view.id,
            actorId: teacherId,
            context,
          });
        } catch (error) {
          console.error("[shared-graph-propagate-failed]", error);
        }
      }
      await refreshDerivedConceptObjectiveLinksBestEffort(courseId);
      return result.view;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2034" || error.code === "P2002")
      ) {
        const existing = await prisma.publishedKnowledgeGraphVersion.findFirst({
          where: {
            reviewRevisionId: input.reviewRevisionId,
            courseId,
            graphDraftId: draftId,
          },
        });
        if (existing)
          return { ...existing, structure: parseGraph(existing.structureJson) };
        if (attempt === 0) continue;
        throw new KnowledgeGraphOperationError(
          "发布发生并发冲突，请重新加载后重试。",
          409,
          "GRAPH_PUBLISH_CONFLICT",
        );
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2003" || error.code === "P2025")
      )
        throw new KnowledgeGraphOperationError(
          "图谱引用的正式数据已变化，请重新加载后重试。",
          409,
          "GRAPH_REFERENCE_CONFLICT",
        );
      if (error instanceof KnowledgeGraphOperationError) throw error;
      if (error instanceof ResourceNotFoundError) throw error;
      console.error("[knowledge-graph-publish-failed]", {
        courseId,
        draftId,
        errorClass: error instanceof Error ? error.name : "UnknownError",
        prismaCode:
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error.code
            : null,
      });
      throw error;
    }
  }
  throw new KnowledgeGraphOperationError(
    "发布发生并发冲突，请重试。",
    409,
    "GRAPH_PUBLISH_CONFLICT",
  );
}

export function diffKnowledgeGraphs(
  from: KnowledgeGraphStructure,
  to: KnowledgeGraphStructure,
) {
  const compare = <T extends { conceptKey?: string; key: string }>(
    left: T[],
    right: T[],
    identity: (x: T) => string,
  ) => {
    const a = new Map(left.map((x) => [identity(x), x]));
    const b = new Map(right.map((x) => [identity(x), x]));
    return {
      added: [...b].filter(([k]) => !a.has(k)).map(([, v]) => v),
      removed: [...a].filter(([k]) => !b.has(k)).map(([, v]) => v),
      modified: [...b]
        .filter(
          ([k, v]) =>
            a.has(k) && JSON.stringify(a.get(k)) !== JSON.stringify(v),
        )
        .map(([k, v]) => ({ before: a.get(k), after: v })),
    };
  };
  return {
    nodes: compare(from.nodes, to.nodes, (x) => x.conceptKey),
    edges: compare(from.edges, to.edges, (x) => `${x.type}:${x.from}:${x.to}`),
  };
}

export async function getTeacherKnowledgeGraphDiff(
  teacherId: string,
  courseId: string,
  fromId: string,
  toId: string,
) {
  await courseOrThrow(teacherId, courseId);
  const records = await prisma.publishedKnowledgeGraphVersion.findMany({
    where: { courseId, id: { in: [fromId, toId] } },
  });
  if (records.length !== 2)
    throw new ResourceNotFoundError("知识图谱版本不存在。");
  const byId = new Map(records.map((x) => [x.id, parseGraph(x.structureJson)]));
  return diffKnowledgeGraphs(byId.get(fromId)!, byId.get(toId)!);
}
