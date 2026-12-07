import "server-only";

import {
  AuditAction,
  AuditTargetType,
  Role,
  Prisma,
  QuestionStatus,
  QuestionType,
  QuestionVisibility,
} from "@prisma/client";

import { createProgrammingConfigInTransaction } from "@/services/programming-questions/service";
import { requireActiveQuestionCourseCategory } from "@/services/question-course-categories/service";
import { prisma } from "@/lib/prisma";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { extractQuestionFile } from "@/services/question-import/file-extractor";
import { QuestionImportError } from "@/services/question-import/errors";
import {
  parseQuestionImportText,
  QUESTION_IMPORT_MAX_QUESTIONS,
  validateImportDraft,
} from "@/services/question-import/parser";
import {
  QUESTION_IMPORT_ASYNC_THRESHOLD,
  QUESTION_IMPORT_CHUNK_SIZE,
  type QuestionImportCommitData,
} from "@/services/question-import/schemas";
import type { QuestionImportPreview } from "@/services/question-import/types";
import { listCourseObjectives } from "@/services/learner-profiles/concept-objectives";
import { matchImportObjectivePoint } from "@/services/question-objectives/mapping-scope";
import { loadConfirmedObjectiveScope } from "@/services/question-objectives/mapping-scope-repository";
import {
  questionUpsertSchema,
  type QuestionUpsertData,
} from "@/services/questions/schemas";

const IMPORT_RULE_VERSION = "question-file-import-v5";

export function persistenceFields(input: QuestionUpsertData) {
  const base = {
    questionCategoryId: input.questionCategoryId,
    title: input.title,
    content: input.content,
    type: input.type,
    defaultObjectiveKind: input.defaultObjectiveKind ?? null,
    visibility: QuestionVisibility.PUBLIC,
    status: QuestionStatus.ACTIVE,
    explanation: input.explanation,
    tags: input.tags,
    correctBoolean: null as boolean | null,
    referenceAnswer: null as string | null,
    acceptableAnswers: [] as string[],
    isCaseSensitive: false,
    gradingConfig: { mode: "EXACT_SET" } satisfies Prisma.InputJsonObject,
  };
  if (input.answer.kind === "BOOLEAN") {
    return {
      ...base,
      correctBoolean: input.answer.value,
      gradingConfig: { mode: "EXACT_BOOLEAN" },
    };
  }
  if (input.answer.kind === "TEXT") {
    return {
      ...base,
      acceptableAnswers: input.answer.acceptableAnswers,
      isCaseSensitive: input.answer.caseSensitive,
      gradingConfig: { mode: "EXACT_TEXT", trimWhitespace: true },
    };
  }
  if (input.answer.kind === "REFERENCE") {
    return {
      ...base,
      referenceAnswer: input.answer.value,
      gradingConfig: { mode: "MANUAL", manualReviewRequired: true },
    };
  }
  return base;
}

export function optionCreateData(input: QuestionUpsertData) {
  if (input.answer.kind !== "CHOICE") return [];
  const correct = new Set(input.answer.correctOptionLabels);
  return input.options.map((option) => ({
    label: option.label,
    content: option.content,
    sortOrder: option.sortOrder,
    isCorrect: correct.has(option.label),
  }));
}

async function previewQuestionImport(
  file: File,
): Promise<QuestionImportPreview> {
  const source = await extractQuestionFile(file);
  let questions;
  try {
    questions = parseQuestionImportText(
      source.text,
      source.format,
      source.fileName,
    );
  } catch (error: unknown) {
    throw new QuestionImportError(
      error instanceof Error
        ? `无法解析题目：${error.message}`
        : "无法解析题目。",
      400,
      "QUESTION_PARSE_FAILED",
    );
  }
  if (!questions.length) {
    throw new QuestionImportError(
      "文件中没有识别到题目，请检查题号、题型和答案标记。",
      400,
      "QUESTION_NOT_FOUND",
    );
  }
  const duplicates = questions.filter((item) => item.duplicate).length;
  const needsReview = questions.filter(
    (item) => validateImportDraft(item).length > 0 && !item.duplicate,
  ).length;
  const warnings = [
    ...(questions.some((item) => item.type === QuestionType.PYTHON_PROGRAMMING)
      ? [
          "编程题保持自动评分题型。JSON 文件或 Word 题块含有效判题配置时将一并保存参考代码、公开及隐藏用例；只含题干的文档保留为可编辑草稿，补齐配置后启用。章节标签不等于正式课程知识点绑定，请在题目编辑中确认。",
        ]
      : []),
    ...(source.format === "PDF"
      ? ["扫描版 PDF 无法提取文字；当前预览只支持文本型 PDF。"]
      : []),
    ...(questions.length >= QUESTION_IMPORT_MAX_QUESTIONS
      ? [
          `单次最多预览 ${QUESTION_IMPORT_MAX_QUESTIONS} 道题，超出部分请拆分文件后继续导入。`,
        ]
      : []),
    ...(questions.length > QUESTION_IMPORT_ASYNC_THRESHOLD
      ? [
          `本次识别到 ${questions.length} 道题（超过 ${QUESTION_IMPORT_ASYNC_THRESHOLD} 题），确认导入时将自动进入后台分批异步写入并展示实时进度。`,
        ]
      : []),
    ...(needsReview > 0
      ? [
          `有 ${needsReview} 道题需要核对题干、答案或选项，请查看逐题提示并修正后导入。`,
        ]
      : []),
    "题目分类由管理员维护，导入确认后所有教师均可共同维护。",
    ...(duplicates > 0
      ? [`检测到 ${duplicates} 道重复题，导入时会按独立题目保留。`]
      : []),
  ];
  return {
    source: {
      fileName: source.fileName,
      format: source.format,
      size: source.size,
      checksum: source.checksum,
    },
    questions,
    warnings,
    suggestedKnowledgePointIds: [],
    summary: {
      total: questions.length,
      ready: questions.length - needsReview,
      needsReview,
      duplicates,
    },
  };
}

export async function previewAdminQuestionImport(
  file: File,
): Promise<QuestionImportPreview> {
  return previewQuestionImport(file);
}

export async function previewTeacherQuestionImport(
  _teacherId: string,
  file: File,
): Promise<QuestionImportPreview> {
  return previewQuestionImport(file);
}

export interface ValidatedQuestionImportCommit {
  questions: QuestionUpsertData[];
}

async function validateImportedObjectiveBindings(
  actorId: string,
  input: QuestionImportCommitData,
  questions: QuestionImportCommitData["questions"],
  db: Prisma.TransactionClient = prisma,
) {
  const matched = questions.filter((item) => item.objectiveConceptId);
  if (!matched.length) return new Map<string, string>();
  const scope = input.objectiveScope;
  const course =
    scope?.graphVersionId &&
    (await db.course.findFirst({
      where: {
        id: scope.courseId,
        teacherId: actorId,
        status: { not: "ARCHIVED" },
        questionCategoryId: input.categoryId,
        currentPublishedSyllabusStructureId: scope.syllabusStructureId,
        currentPublishedKnowledgeGraphVersionId: scope.graphVersionId,
      },
      select: { id: true },
    }));
  if (!course || !scope?.graphVersionId)
    throw new QuestionImportError(
      "知识图谱或大纲已变化，请重新打开导入预览。",
      409,
      "OBJECTIVE_SCOPE_STALE",
    );
  const points = await loadConfirmedObjectiveScope(
    course.id,
    scope.syllabusStructureId,
    scope.graphVersionId,
    {},
    db,
  );
  const nodeIds = new Map<string, string>();
  for (const item of matched) {
    const point = matchImportObjectivePoint(
      [item.title, item.content].join("\n"),
      points,
    );
    if (
      !point ||
      point.conceptId !== item.objectiveConceptId ||
      !item.objectiveCodes?.length ||
      item.objectiveCodes.some((code) => !point.objectiveCodes.includes(code))
    )
      throw new QuestionImportError(
        `题目「${item.title}」的知识点或课程目标绑定已变化，请重新核对。`,
        409,
        "OBJECTIVE_BINDING_STALE",
      );
    nodeIds.set(point.conceptId, point.id);
  }
  return nodeIds;
}

export async function validateQuestionImportCommitPayload(
  actorId: string,
  input: QuestionImportCommitData,
  role: Role,
): Promise<ValidatedQuestionImportCommit> {
  const actor = await prisma.user.findFirst({
    where: {
      id: actorId,
      role,
    },
    select: { id: true },
  });
  if (!actor)
    throw new QuestionImportError("无权导入题目。", 403, "IMPORT_FORBIDDEN");
  const activeKnowledgePoints = await prisma.knowledgePoint.count({
    where: { id: { in: input.knowledgePointIds }, isActive: true },
  });
  if (activeKnowledgePoints !== input.knowledgePointIds.length) {
    throw new QuestionImportError(
      "所选兼容知识点不存在或已停用，请刷新后重试。",
      400,
      "KNOWLEDGE_POINT_INVALID",
    );
  }
  const questions: QuestionUpsertData[] = input.questions.map((item, index) => {
    const parsed = questionUpsertSchema.safeParse({
      ...item,
      knowledgePointIds: input.knowledgePointIds,
      tags: item.tags.length ? item.tags : ["题库导入"],
      questionCategoryId: input.categoryId,
    });
    if (!parsed.success) {
      throw new QuestionImportError(
        `第 ${index + 1} 道题未通过校验：${parsed.error.issues[0]?.message ?? "请检查题目内容"}`,
        400,
        "QUESTION_VALIDATION_FAILED",
      );
    }
    return parsed.data;
  });

  const questionCategory = await requireActiveQuestionCourseCategory(
    input.categoryId,
    actorId,
  );
  const scoped = input.objectiveScope;
  if (
    (input.questions.some(
      (item) => item.objectiveCodes?.length || item.objectiveConceptId,
    ) &&
      !scoped) ||
    (scoped && role !== Role.TEACHER)
  ) {
    throw new QuestionImportError(
      "导入课程目标须选择本人课程及正式大纲。",
      400,
      "OBJECTIVE_SCOPE_REQUIRED",
    );
  }
  if (scoped) {
    const course = await prisma.course.findFirst({
      where: {
        id: scoped.courseId,
        teacherId: actorId,
        status: { not: "ARCHIVED" },
        questionCategoryId: questionCategory.id,
        currentPublishedSyllabusStructureId: scoped.syllabusStructureId,
      },
      select: { id: true },
    });
    if (!course)
      throw new QuestionImportError(
        "课程范围或大纲版本已变化，请重新选择。",
        409,
        "OBJECTIVE_SCOPE_STALE",
      );
    const syllabus = await listCourseObjectives(course.id);
    const allowed = new Set(syllabus.objectives.map(({ code }) => code));
    if (syllabus.structureId !== scoped.syllabusStructureId)
      throw new QuestionImportError(
        "大纲版本已变化，请重新选择。",
        409,
        "OBJECTIVE_SCOPE_STALE",
      );
    const invalid = input.questions.findIndex((item) =>
      item.objectiveCodes?.some((code) => !allowed.has(code)),
    );
    if (invalid !== -1)
      throw new QuestionImportError(
        `第 ${invalid + 1} 道题的目标不属于当前正式大纲。`,
        400,
        "OBJECTIVE_CODE_INVALID",
      );
  }

  await validateImportedObjectiveBindings(actorId, input, input.questions);
  return { questions };
}

function normalizeDuplicateKey(type: QuestionType, content: string): string {
  return `${type}::${content.replace(/\s+/gu, " ").trim().toLowerCase()}`;
}

export async function executeQuestionImportCommit(
  actorId: string,
  input: QuestionImportCommitData,
  context: AuditRequestContext,
  options: {
    role: Role;
    targetLabel: string;
    onProgress?: (processed: number, total: number) => Promise<void> | void;
  },
): Promise<{
  createdCount: number;
  skippedCount: number;
  questionIds: string[];
}> {
  const { questions } = await validateQuestionImportCommitPayload(
    actorId,
    input,
    options.role,
  );
  const scoped = input.objectiveScope;
  const skipDuplicates = Boolean(input.skipDuplicates);

  const existingDuplicateKeys = new Set<string>();
  if (skipDuplicates) {
    const existing = await prisma.question.findMany({
      where: {
        questionCategoryId: input.categoryId,
        deletedAt: null,
      },
      select: { type: true, content: true },
    });
    for (const row of existing) {
      existingDuplicateKeys.add(normalizeDuplicateKey(row.type, row.content));
    }
  }

  const ids: string[] = [];
  let skippedCount = 0;
  let processed = 0;

  for (
    let offset = 0;
    offset < questions.length;
    offset += QUESTION_IMPORT_CHUNK_SIZE
  ) {
    const chunkEnd = Math.min(
      offset + QUESTION_IMPORT_CHUNK_SIZE,
      questions.length,
    );
    await prisma.$transaction(
      async (transaction) => {
        const questionCategory = await requireActiveQuestionCourseCategory(
          input.categoryId,
          actorId,
          transaction,
        );
        const graphNodes = await validateImportedObjectiveBindings(
          actorId,
          input,
          input.questions.slice(offset, chunkEnd),
          transaction,
        );
        for (let index = offset; index < chunkEnd; index += 1) {
          const question = questions[index];
          if (!question) continue;
          const dupKey = normalizeDuplicateKey(question.type, question.content);
          if (skipDuplicates && existingDuplicateKeys.has(dupKey)) {
            skippedCount += 1;
            continue;
          }
          const created = await transaction.question.create({
            data: {
              creatorId: actorId,
              ...persistenceFields(question),
              questionCategoryId: questionCategory.id,
              ...(question.type === QuestionType.PYTHON_PROGRAMMING
                ? {
                    status: QuestionStatus.DRAFT,
                    gradingConfig: {
                      mode: "ASYNC_PROGRAMMING",
                      manualReviewRequired: false,
                    },
                  }
                : {}),
              options: { create: optionCreateData(question) },
              knowledgePointLinks: {
                create: question.knowledgePointIds.map((knowledgePointId) => ({
                  knowledgePointId,
                  weight: 1,
                })),
              },
            },
            select: { id: true },
          });
          if (skipDuplicates) existingDuplicateKeys.add(dupKey);
          const config = input.questions[index]?.programmingConfig;
          const importItem = input.questions[index];
          const codes = importItem?.objectiveCodes ?? [];
          if (scoped && codes.length) {
            await transaction.questionCourseObjective.createMany({
              data: codes.map((objectiveCode) => ({
                questionId: created.id,
                courseId: scoped.courseId,
                syllabusStructureId: scoped.syllabusStructureId,
                objectiveCode,
                source: "TEACHER",
              })),
            });
          }
          const conceptId = importItem?.objectiveConceptId;
          const sourceNodeId = conceptId
            ? graphNodes.get(conceptId)
            : undefined;
          if (scoped?.graphVersionId && conceptId && sourceNodeId) {
            const set =
              await transaction.questionKnowledgeGraphBindingSet.create({
                data: { questionId: created.id, courseId: scoped.courseId },
              });
            await transaction.questionKnowledgeGraphBinding.create({
              data: {
                bindingSetId: set.id,
                questionId: created.id,
                courseId: scoped.courseId,
                conceptId,
                sourceGraphVersionId: scoped.graphVersionId,
                sourceNodeId,
                bindingType: "PRIMARY",
                createdById: actorId,
              },
            });
          }
          if (question.type === QuestionType.PYTHON_PROGRAMMING && config) {
            await createProgrammingConfigInTransaction(
              transaction,
              actorId,
              created.id,
              config,
              context,
            );
          }
          ids.push(created.id);
        }
      },
      { maxWait: 10_000, timeout: 60_000 },
    );

    processed = chunkEnd;
    if (options.onProgress) {
      await options.onProgress(processed, questions.length);
    }
  }

  await prisma.$transaction(async (transaction) => {
    await writeGovernanceAuditLog(transaction, {
      actorId,
      action: AuditAction.QUESTION_BULK_IMPORTED,
      targetType: AuditTargetType.QUESTION,
      targetId: `bulk:${input.source.checksum.slice(0, 24)}`,
      summary: `批量导入${options.targetLabel}：${input.source.fileName}，新增 ${ids.length} 道，跳过 ${skippedCount} 道`,
      beforeData: null,
      afterData: {
        fileName: input.source.fileName,
        checksum: input.source.checksum,
        requestedCount: questions.length,
        createdCount: ids.length,
        skippedCount,
        skipDuplicates,
        categoryId: input.categoryId,
        objectiveScope: scoped ?? null,
        objectiveTagCount: input.questions.reduce(
          (total, item) => total + (item.objectiveCodes?.length ?? 0),
          0,
        ),
        ruleVersion: IMPORT_RULE_VERSION,
      },
      context,
    });
  });

  return { createdCount: ids.length, skippedCount, questionIds: ids };
}

async function commitQuestionImport(
  actorId: string,
  input: QuestionImportCommitData,
  context: AuditRequestContext,
  options: { role: Role; targetLabel: string },
) {
  return executeQuestionImportCommit(actorId, input, context, options);
}

export async function commitAdminQuestionImport(
  actorId: string,
  input: QuestionImportCommitData,
  context: AuditRequestContext,
) {
  return commitQuestionImport(actorId, input, context, {
    role: Role.ADMIN,
    targetLabel: "共享题库",
  });
}

export async function commitTeacherQuestionImport(
  teacherId: string,
  input: QuestionImportCommitData,
  context: AuditRequestContext,
) {
  return commitQuestionImport(teacherId, input, context, {
    role: Role.TEACHER,
    targetLabel: "共享题库",
  });
}

// Repair the previous import classification without rewriting published assignment snapshots.
export async function restoreImportedProgrammingTypes(teacherId: string) {
  return prisma.$transaction(async (transaction) => {
    const records = await transaction.question.findMany({
      where: {
        creatorId: teacherId,
        type: QuestionType.SHORT_ANSWER,
        deletedAt: null,
        tags: { hasEvery: ["题库导入", "编程实践", "教师评分"] },
        assignmentQuestions: { none: {} },
      },
    });
    const ids: string[] = [];
    for (const question of records) {
      await transaction.question.update({
        where: { id: question.id },
        data: {
          type: QuestionType.PYTHON_PROGRAMMING,
          status: QuestionStatus.DRAFT,
          referenceAnswer: null,
          gradingConfig: { mode: "ASYNC_PROGRAMMING" },
          tags: question.tags.filter(
            (tag) => tag !== "编程实践" && tag !== "教师评分",
          ),
        },
      });
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.QUESTION_BULK_IMPORTED,
        targetType: AuditTargetType.QUESTION,
        targetId: question.id,
        summary: "纠正导入题型为编程题，保留题干与评分要点",
        beforeData: { type: question.type, status: question.status },
        afterData: { type: "PYTHON_PROGRAMMING", status: "DRAFT" },
        context: { ipAddress: null, userAgent: "programming-import-repair" },
      });
      ids.push(question.id);
    }
    return ids;
  });
}
