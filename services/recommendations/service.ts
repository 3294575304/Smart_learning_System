import { judgeLanguage } from "@/services/programming-questions/constants";
import "server-only";
import {
  readPracticeManagement,
  assertPracticeGroupWritable,
} from "@/services/practice-sets/management";
import { runPracticeSerializable } from "@/services/recommendations/transactions";

import {
  Prisma,
  QuestionStatus,
  RecommendationSource,
  RecommendationStatus,
} from "@prisma/client";

import {
  enhanceRecommendationReasons,
  type RecommendationExplanationProvider,
} from "@/services/ai/recommender";
import { isAutoGradableQuestionType } from "@/services/assignments/grading";
import type { AuthenticatedUser } from "@/services/auth/types";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { recommendQuestions } from "@/services/recommendations/algorithm";
import { RecommendationOperationError } from "@/services/recommendations/errors";
import { assertCanAccessRecommendation } from "@/services/recommendations/policy";
import {
  studentAnswer,
  practiceAnswerFeedback,
  practiceResultFromRecord,
} from "@/services/recommendations/practice-presentation";
import {
  buildRecommendationRequest,
  createRecommendationCycleKey,
  expireStudentRecommendations,
  loadActiveRecommendationQuestionIds,
  loadEligibleRecommendationCandidates,
  loadRecommendationById,
  loadRecommendationPage,
  loadRecommendationsByCycle,
  loadRecommendationStudentContext,
  persistRecommendations,
  recommendationCursorBelongsToStudent,
  type RecommendationViewRecord,
} from "@/services/recommendations/repository";
import {
  recommendationGenerationApiSchema,
  recommendationIdSchema,
  recommendationListQuerySchema,
  recommendationRequestSchema,
  type RecommendationRequest,
} from "@/services/recommendations/schemas";
import type {
  PersonalizedRecommendationResult,
  RecommendationDetailView,
  RecommendationGenerationResult,
  RecommendationListItemView,
  RecommendationListResult,
} from "@/services/recommendations/types";
import { notifyRecommendationReady } from "@/services/notifications/events/recommendation";
import { logNotificationFailure } from "@/services/notifications/logging";

export interface RecommendationServiceOptions {
  now?: Date;
  explanationProvider?: RecommendationExplanationProvider;
  aiTimeoutMs?: number;
}

export async function createPersonalizedRecommendations(
  actor: AuthenticatedUser,
  rawRequest: unknown,
  options: RecommendationServiceOptions = {},
): Promise<PersonalizedRecommendationResult> {
  const request: RecommendationRequest =
    recommendationRequestSchema.parse(rawRequest);
  const now = options.now ?? new Date();
  const context = await loadRecommendationStudentContext(actor, request);
  const cycleKey = createRecommendationCycleKey(request, context.version, now);
  await expireStudentRecommendations(request.studentId, now);
  const activeRecommendationQuestionIds =
    await loadActiveRecommendationQuestionIds(request.studentId, cycleKey, now);
  const excludedQuestionIds = [
    ...new Set([
      ...context.recentCompletedQuestionIds,
      ...activeRecommendationQuestionIds,
    ]),
  ];
  const candidates = await loadEligibleRecommendationCandidates(
    request,
    context.teacherId,
    excludedQuestionIds,
  );

  const algorithmResult = recommendQuestions({
    studentId: request.studentId,
    weakKnowledgePoints: context.weakKnowledgePoints,
    knowledgeMasteries: context.knowledgeMasteries,
    recentCompletedQuestionIds: context.recentCompletedQuestionIds,
    activeRecommendationQuestionIds,
    recentErrorTypes: context.recentErrorTypes,
    consecutiveCorrect: context.consecutiveCorrect,
    consecutiveWrong: context.consecutiveWrong,
    teacherScope: {
      teacherId: context.teacherId,
      candidateQuestionIds: request.teacherScope.candidateQuestionIds,
      knowledgePointIds: request.teacherScope.knowledgePointIds,
      types: request.teacherScope.types,
      tags: request.teacherScope.tags,
    },
    candidates,
    limit: request.count,
  });

  const enhanced = options.explanationProvider
    ? await enhanceRecommendationReasons(
        options.explanationProvider,
        algorithmResult.items,
        options.aiTimeoutMs,
      )
    : {
        items: algorithmResult.items,
        enhanced: false,
        retryCount: 0,
        errorCode: null,
      };
  const source = enhanced.enhanced
    ? RecommendationSource.HYBRID
    : RecommendationSource.RULE;

  const persisted = await persistRecommendations({
    classroomId: request.classroomId,
    studentId: request.studentId,
    cycleKey,
    targetDifficulty: null,
    source,
    analysisId: context.analysisId,
    items: enhanced.items,
    now,
  });
  const stored = await loadRecommendationsByCycle(request.studentId, cycleKey);
  const persistedItems = stored.map(
    (record, index) =>
      enhanced.items.find((item) => item.questionId === record.question.id) ?? {
        rank: index + 1,
        questionId: record.question.id,
        title: record.question.title,
        type: record.question.type,
        score: 0,
        primaryKnowledgePointId: null,
        matchedKnowledgePoints: [],
        reasonCodes: [],
        reason: record.reason,
      },
  );
  const relaxedConstraints = [...algorithmResult.metadata.relaxedConstraints];
  if (persistedItems.length < enhanced.items.length) {
    relaxedConstraints.push("并发请求已推荐部分题目，本次结果已自动去重");
  }

  return {
    cycleKey,
    studentId: request.studentId,
    targetDifficulty: null,
    source,
    generatedAt: now,
    createdItemCount: persisted.createdCount,
    expiresAt: persisted.expiresAt,
    items: persistedItems,
    metadata: {
      ...algorithmResult.metadata,
      returnedCount: persistedItems.length,
      representedTypes: [...new Set(persistedItems.map((item) => item.type))],
      relaxedConstraints,
    },
  };
}

function listItemFromRecord(
  record: RecommendationViewRecord,
): RecommendationListItemView {
  return {
    id: record.id,
    questionId: record.question.id,
    title: record.question.title,
    content: record.question.content,
    type: record.question.type,
    knowledgePoints: record.conceptSnapshots.length
      ? record.conceptSnapshots.map((snapshot) => ({
          id: snapshot.conceptId,
          name: snapshot.resolvedNode.name,
        }))
      : record.question.knowledgePointLinks.map((link) => link.knowledgePoint),
    reason: record.reason,
    assignedPoints: record.assignedPoints?.toNumber() ?? null,
    scoringRuleVersion: record.scoringRuleVersion,
    status: record.status,
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt?.toISOString() ?? null,
  };
}

function detailFromRecord(
  record: RecommendationViewRecord,
): RecommendationDetailView {
  return {
    ...listItemFromRecord(record),
    readOnly:
      ![RecommendationStatus.PENDING, RecommendationStatus.STARTED].some(
        (status) => status === record.status,
      ) ||
      record.question.status !== QuestionStatus.ACTIVE ||
      record.question.deletedAt !== null,
    historyFeedback: !["PENDING", "STARTED"].includes(record.status)
      ? practiceAnswerFeedback(record)
      : null,
    savedAnswer: record.practiceAnswer
      ? studentAnswer(record)
      : (record.programmingAttempts[0]?.sourceCode ?? null),
    options: record.question.options.map((option) => ({
      id: option.id,
      label: option.label,
      content: option.content,
      sortOrder: option.sortOrder,
    })),
    startedAt: record.startedAt?.toISOString() ?? null,
    completedAt: record.completedAt?.toISOString() ?? null,
    practiceResult: practiceResultFromRecord(record),
    language: judgeLanguage(
      record.question.programmingConfigRevisions[0]?.executorRuleVersion ?? "",
    ),
    starterCode:
      record.question.type === "PYTHON_PROGRAMMING"
        ? (record.question.programmingConfigRevisions[0]?.starterCode ?? "")
        : "",
    programmingSamples:
      record.question.type === "PYTHON_PROGRAMMING"
        ? (record.question.programmingConfigRevisions[0]?.testCases ?? [])
        : [],
    programmingAttempt: record.programmingAttempts[0]
      ? {
          id: record.programmingAttempts[0].id,
          status: record.programmingAttempts[0].status,
          progress: record.programmingAttempts[0].backgroundJob?.progress ?? 0,
        }
      : null,
  };
}

/** Builds the server-owned practice scope before invoking the core service. */
export async function createOrGetPersonalizedRecommendations(
  actor: AuthenticatedUser,
  rawInput: unknown,
  options: RecommendationServiceOptions = {},
): Promise<RecommendationGenerationResult> {
  const input = recommendationGenerationApiSchema.parse(rawInput);
  const request = await buildRecommendationRequest(actor, input);
  let result: PersonalizedRecommendationResult;
  try {
    result = await createPersonalizedRecommendations(actor, request, options);
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new RecommendationOperationError(
        "推荐生成发生并发冲突，请稍后重试",
        409,
      );
    }
    throw error;
  }
  if (result.items.length === 0) {
    throw new RecommendationOperationError("当前无法生成有效推荐", 422);
  }

  const records = await loadRecommendationsByCycle(
    result.studentId,
    result.cycleKey,
  );
  if (records.length === 0) {
    throw new RecommendationOperationError("当前无法生成有效推荐", 422);
  }
  const items = records.map(listItemFromRecord);
  if (result.createdItemCount > 0) {
    try {
      await notifyRecommendationReady({
        recipientId: result.studentId,
        cycleKey: result.cycleKey,
        count: result.createdItemCount,
        expiresAt: result.expiresAt,
      });
    } catch {
      logNotificationFailure("recommendation_ready", result.cycleKey);
    }
  }
  return {
    cycleKey: result.cycleKey,
    studentId: result.studentId,
    targetDifficulty: result.targetDifficulty,
    source: result.source,
    generatedAt: result.generatedAt.toISOString(),
    scoringSummary: {
      totalPoints: records.every((record) => record.assignedPoints !== null)
        ? records.reduce(
            (sum, record) =>
              sum + Math.round((record.assignedPoints?.toNumber() ?? 0) * 100),
            0,
          ) / 100
        : null,
      actualCount: records.length,
      ruleVersion: records[0]?.scoringRuleVersion ?? null,
    },
    items,
    metadata: {
      ...result.metadata,
      returnedCount: items.length,
      representedTypes: [...new Set(items.map((item) => item.type))],
    },
  };
}

export async function listRecommendations(
  actor: AuthenticatedUser,
  rawQuery: unknown,
  now = new Date(),
): Promise<RecommendationListResult> {
  assertCanAccessRecommendation(actor, actor.id);
  const query = recommendationListQuerySchema.parse(rawQuery);
  await expireStudentRecommendations(actor.id, now);
  if (
    query.cursor &&
    !(await recommendationCursorBelongsToStudent(actor.id, query.cursor))
  ) {
    throw new RecommendationOperationError("分页游标无效", 400);
  }
  const records = await loadRecommendationPage(actor.id, query);
  const pageRecords = records.slice(0, query.limit);
  return {
    items: pageRecords.map(listItemFromRecord),
    pagination: {
      limit: query.limit,
      nextCursor:
        records.length > query.limit ? (pageRecords.at(-1)?.id ?? null) : null,
    },
  };
}

export async function getRecommendationDetail(
  actor: AuthenticatedUser,
  rawRecommendationId: unknown,
  now = new Date(),
): Promise<RecommendationDetailView> {
  const recommendationId = recommendationIdSchema.parse(rawRecommendationId);
  const record = await loadRecommendationById(recommendationId);
  if (!record) throw new ResourceNotFoundError("推荐记录不存在");
  assertCanAccessRecommendation(actor, record.studentId);
  await expireStudentRecommendations(record.studentId, now);
  const current = await loadRecommendationById(recommendationId);
  if (!current) throw new ResourceNotFoundError("推荐记录不存在");
  const detail = detailFromRecord(current);
  const management = await readPracticeManagement(actor.id, current.cycleKey);
  return {
    ...detail,
    management,
    readOnly:
      detail.readOnly || Boolean(management.endedAt || management.trashedAt),
  };
}

export async function startRecommendation(
  actor: AuthenticatedUser,
  rawRecommendationId: unknown,
  now = new Date(),
): Promise<RecommendationDetailView> {
  const recommendationId = recommendationIdSchema.parse(rawRecommendationId);
  const initial = await loadRecommendationById(recommendationId);
  if (!initial) throw new ResourceNotFoundError("推荐记录不存在");
  assertCanAccessRecommendation(actor, initial.studentId);
  await expireStudentRecommendations(initial.studentId, now);

  await runPracticeSerializable(async (tx) => {
    await assertPracticeGroupWritable(tx, actor.id, recommendationId);
    const current = await tx.personalizedRecommendation.findUnique({
      where: { id: recommendationId },
      select: {
        status: true,
        expiresAt: true,
        question: {
          select: {
            type: true,
            status: true,
            deletedAt: true,
            isAssignmentOnly: true,
          },
        },
      },
    });
    if (!current) throw new ResourceNotFoundError("推荐记录不存在");
    if (current.status === "STARTED") return;
    if (
      current.status !== "PENDING" ||
      (current.expiresAt && current.expiresAt <= now)
    )
      throw new RecommendationOperationError("当前推荐状态不能开始练习", 409);
    if (
      current.question.status !== "ACTIVE" ||
      current.question.deletedAt !== null ||
      current.question.isAssignmentOnly
    )
      throw new RecommendationOperationError("推荐题目当前不可用", 409);
    if (
      !isAutoGradableQuestionType(current.question.type) &&
      current.question.type !== "PYTHON_PROGRAMMING" &&
      current.question.type !== "SHORT_ANSWER"
    )
      throw new RecommendationOperationError("当前题型暂不支持推荐练习", 409);
    await tx.personalizedRecommendation.update({
      where: { id: recommendationId },
      data: { status: "STARTED", startedAt: now },
    });
  });
  return getRecommendationDetail(actor, recommendationId, now);
}
