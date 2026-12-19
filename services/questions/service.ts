import "server-only";

import {
  AuditAction,
  AuditTargetType,
  Prisma,
  QuestionStatus,
  QuestionOrigin,
  QuestionType,
  QuestionVisibility,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { orderedCourseConceptOptions } from "@/services/questions/course-concept-options";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { QuestionOperationError } from "@/services/questions/errors";
import { teacherQuestionAccessWhere } from "@/services/questions/access";
import {
  listQuestionCourseCategories,
  requireActiveQuestionCourseCategory,
} from "@/services/question-course-categories/service";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import { storedPublishableSyllabusStructureSchema } from "@/services/syllabus-parsing/schemas";
import type { AuditRequestContext } from "@/services/audit/types";
import type {
  DeleteQuestionResult,
  KnowledgePointOption,
  QuestionAnswer,
  QuestionDetail,
  QuestionListItem,
  QuestionListResult,
  QuestionReferenceCounts,
} from "@/services/questions/types";
import type {
  QuestionListQuery,
  QuestionUpsertData,
} from "@/services/questions/schemas";

const questionInclude = {
  creator: {
    select: {
      id: true,
      email: true,
      profile: { select: { displayName: true } },
    },
  },
  options: { orderBy: { sortOrder: "asc" as const } },
  knowledgePointLinks: {
    orderBy: { knowledgePoint: { name: "asc" as const } },
    select: {
      weight: true,
      knowledgePoint: { select: { id: true, code: true, name: true } },
    },
  },
  _count: { select: { assignmentQuestions: true } },
  questionCategory: { select: { name: true } },
} satisfies Prisma.QuestionInclude;

type QuestionRecord = Prisma.QuestionGetPayload<{
  include: typeof questionInclude;
}>;

function answerFromRecord(question: QuestionRecord): QuestionAnswer {
  if (question.type === QuestionType.PYTHON_PROGRAMMING) {
    return { kind: "PROGRAMMING" };
  }
  if (
    question.type === QuestionType.SINGLE_CHOICE ||
    question.type === QuestionType.MULTIPLE_CHOICE
  ) {
    return {
      kind: "CHOICE",
      correctOptionLabels: question.options
        .filter((option) => option.isCorrect)
        .map((option) => option.label),
    };
  }
  if (question.type === QuestionType.TRUE_FALSE) {
    if (question.correctBoolean === null) {
      throw new QuestionOperationError("判断题标准答案缺失");
    }
    return { kind: "BOOLEAN", value: question.correctBoolean };
  }
  if (question.type === QuestionType.FILL_BLANK) {
    return {
      kind: "TEXT",
      acceptableAnswers: question.acceptableAnswers,
      caseSensitive: question.isCaseSensitive,
    };
  }
  if (!question.referenceAnswer) {
    throw new QuestionOperationError("简答题参考答案缺失");
  }
  return { kind: "REFERENCE", value: question.referenceAnswer };
}

function listItemFromRecord(
  _teacherId: string,
  question: QuestionRecord,
): QuestionListItem {
  return {
    id: question.id,
    title: question.title,
    content: question.content,
    type: question.type,
    origin: question.origin,
    defaultObjectiveKind: question.defaultObjectiveKind,
    status: question.status,
    questionCategoryId: question.questionCategoryId,
    questionCategoryName: question.questionCategory?.name ?? null,
    revision: question.revision,
    tags: question.tags,
    creator: {
      id: question.creator.id,
      displayName:
        question.creator.profile?.displayName ?? question.creator.email,
    },
    knowledgePoints: question.knowledgePointLinks.map(
      ({ knowledgePoint }) => knowledgePoint,
    ),
    assignmentReferenceCount: question._count.assignmentQuestions,
    canEdit: true,
    canDelete: true,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
  };
}

function detailFromRecord(
  teacherId: string,
  question: QuestionRecord,
): QuestionDetail {
  return {
    ...listItemFromRecord(teacherId, question),
    explanation: question.explanation,
    options: question.options.map((option) => ({
      id: option.id,
      label: option.label,
      content: option.content,
      sortOrder: option.sortOrder,
    })),
    answer: answerFromRecord(question),
  };
}

function persistenceFields(input: QuestionUpsertData) {
  const base = {
    questionCategoryId: input.questionCategoryId,
    title: input.title,
    content: input.content,
    type: input.type,
    ...(input.defaultObjectiveKind !== undefined
      ? { defaultObjectiveKind: input.defaultObjectiveKind }
      : {}),
    visibility: QuestionVisibility.PUBLIC,
    status: QuestionStatus.ACTIVE,
    isAssignmentOnly: false,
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
  if (input.answer.kind === "PROGRAMMING") {
    return {
      ...base,
      gradingConfig: {
        mode: "ASYNC_PROGRAMMING",
        configStoredSeparately: true,
      },
    };
  }
  return base;
}

function optionCreateData(input: QuestionUpsertData) {
  if (input.answer.kind !== "CHOICE") {
    return [];
  }
  const correctLabels = new Set(input.answer.correctOptionLabels);
  return input.options.map((option) => ({
    label: option.label,
    content: option.content,
    sortOrder: option.sortOrder,
    isCorrect: correctLabels.has(option.label),
  }));
}

async function assertKnowledgePointsExist(
  transaction: Prisma.TransactionClient,
  knowledgePointIds: string[],
): Promise<void> {
  const count = await transaction.knowledgePoint.count({
    where: { id: { in: knowledgePointIds }, isActive: true },
  });
  if (count !== knowledgePointIds.length) {
    throw new QuestionOperationError("部分知识点不存在或已停用");
  }
}

async function findQuestionRecord(
  teacherId: string,
  questionId: string,
): Promise<QuestionRecord | null> {
  return prisma.question.findFirst({
    where: {
      id: questionId,
      ...teacherQuestionAccessWhere(teacherId),
      deletedAt: null,
      status: { in: [QuestionStatus.ACTIVE, QuestionStatus.DRAFT] },
      isAssignmentOnly: false,
    },
    include: questionInclude,
  });
}

export async function listKnowledgePointOptions(): Promise<
  KnowledgePointOption[]
> {
  return prisma.knowledgePoint.findMany({
    where: { isActive: true },
    orderBy: [{ name: "asc" }, { code: "asc" }],
    select: { id: true, code: true, name: true },
  });
}

export async function listTeacherQuestionCategoryOptions(teacherId: string) {
  return (await listQuestionCourseCategories(teacherId, true)).map(
    ({ id, name }) => ({ id, name }),
  );
}

export async function listTeacherQuestionCourseOptions(
  teacherId: string,
  selectedCourseId?: string,
) {
  const courses = await prisma.course.findMany({
    where: {
      teacherId,
      status: { not: "ARCHIVED" },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      questionCategoryId: true,
      templateId: true,
      name: true,
      courseNo: true,
      term: true,
      classrooms: { orderBy: { name: "asc" }, select: { name: true } },
    },
  });
  const groups = new Map<
    string,
    {
      id: string;
      courseIds: string[];
      questionCategoryId: string;
      name: string;
      courseNo: string;
      term: string;
      classrooms: string[];
      concepts: Map<
        string,
        ReturnType<typeof orderedCourseConceptOptions>[number]
      >;
      objectives: Array<{ code: string; title: string }>;
    }
  >();
  for (const course of courses) {
    const key = [
      course.questionCategoryId,
      course.templateId,
      course.courseNo,
      course.name,
      course.term,
    ].join("\u0000");
    let group = groups.get(key);
    if (!group) {
      group = {
        id: course.id,
        courseIds: [],
        questionCategoryId: course.questionCategoryId,
        name: course.name,
        courseNo: course.courseNo,
        term: course.term,
        classrooms: [],
        concepts: new Map(),
        objectives: [],
      };
      groups.set(key, group);
    }
    group.courseIds.push(course.id);
    group.classrooms.push(
      ...course.classrooms.map((classroom) => classroom.name),
    );
    groups.set(key, group);
  }
  const selectedGroup = [...groups.values()].find((group) =>
    group.courseIds.some((id) => id === selectedCourseId),
  );
  if (selectedGroup) {
    const scopedCourses = await prisma.course.findMany({
      where: {
        id: { in: selectedGroup.courseIds },
        teacherId,
        status: { not: "ARCHIVED" },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        currentPublishedKnowledgeGraphVersion: {
          select: {
            nodes: {
              where: { nodeType: { in: ["CHAPTER", "KNOWLEDGE_POINT"] } },
              orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
              select: {
                id: true,
                conceptId: true,
                code: true,
                name: true,
                nodeType: true,
                sortOrder: true,
              },
            },
            edges: {
              where: { relationType: "CONTAINS" },
              select: { fromNodeId: true, toNodeId: true },
            },
          },
        },
        currentPublishedSyllabusStructure: { select: { structureJson: true } },
      },
    });
    const selected = scopedCourses.find(
      (course) => course.id === selectedCourseId,
    );
    const syllabus = storedPublishableSyllabusStructureSchema.safeParse(
      selected?.currentPublishedSyllabusStructure?.structureJson,
    );
    if (syllabus.success) {
      selectedGroup.objectives = syllabus.data.objectives.map(
        ({ code, title }) => ({
          code,
          title,
        }),
      );
    }
    for (const course of scopedCourses) {
      const graph = course.currentPublishedKnowledgeGraphVersion;
      if (!graph) continue;
      for (const concept of orderedCourseConceptOptions(
        graph.nodes,
        graph.edges,
      )) {
        if (!selectedGroup.concepts.has(concept.code))
          selectedGroup.concepts.set(concept.code, {
            ...concept,
            conceptId: `CODE:${concept.code}`,
          });
      }
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    courseIds: [...group.courseIds],
    classrooms: [...group.classrooms],
    concepts: [...group.concepts.values()].sort(
      (a, b) =>
        a.chapterOrder - b.chapterOrder ||
        a.sortOrder - b.sortOrder ||
        a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
    ),
  }));
}

async function objectiveOverview(
  teacherId: string,
  where: Prisma.QuestionWhereInput,
) {
  const courses = await prisma.course.findMany({
    where: {
      teacherId,
      status: { not: "ARCHIVED" },
      currentPublishedSyllabusStructureId: { not: null },
    },
    select: {
      id: true,
      name: true,
      courseNo: true,
      term: true,
      questionCategoryId: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedSyllabusStructure: { select: { structureJson: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
  });
  const active = courses.flatMap((course) => {
    const parsed = storedPublishableSyllabusStructureSchema.safeParse(
      course.currentPublishedSyllabusStructure?.structureJson,
    );
    if (
      !parsed.success ||
      !course.currentPublishedSyllabusStructureId ||
      !parsed.data.objectives.length
    )
      return [];
    return [
      {
        id: course.id,
        label: [course.name, course.courseNo, course.term]
          .filter(Boolean)
          .join(" · "),
        categoryId: course.questionCategoryId,
        structureId: course.currentPublishedSyllabusStructureId,
        objectives: parsed.data.objectives,
      },
    ];
  });
  if (!active.length) return [];
  const counts = await prisma.questionCourseObjective.groupBy({
    by: ["courseId", "objectiveCode"],
    where: {
      question: where,
      OR: active.map((c) => ({
        courseId: c.id,
        syllabusStructureId: c.structureId,
        question: { questionCategoryId: c.categoryId },
      })),
    },
    _count: { _all: true },
  });
  const totals = new Map(
    counts.map((row) => [
      row.courseId + "/" + row.objectiveCode,
      row._count._all,
    ]),
  );
  return active.map((c) => ({
    id: c.id,
    label: c.label,
    objectives: c.objectives.map(({ code, title }) => ({
      code,
      title,
      count: totals.get(c.id + "/" + code) ?? 0,
    })),
  }));
}

export async function listTeacherQuestions(
  teacherId: string,
  query: QuestionListQuery,
  includeObjectiveCounts = false,
): Promise<QuestionListResult> {
  let courseGraphConceptIds: string[] | undefined;
  let courseIds: string[] = [];
  let courseQuestionCategoryId: string | undefined;
  let syllabusStructureId: string | null = null;
  let syllabusObjectives: Array<{ code: string; title: string }> = [];
  if (query.courseId) {
    const selectedCourse = await prisma.course.findFirst({
      where: {
        id: query.courseId,
        teacherId,
        status: { not: "ARCHIVED" },
      },
      select: {
        templateId: true,
        questionCategoryId: true,
        courseNo: true,
        name: true,
        term: true,
        currentPublishedSyllabusStructureId: true,
        currentPublishedSyllabusStructure: { select: { structureJson: true } },
      },
    });
    if (!selectedCourse)
      throw new ResourceNotFoundError("课程不存在或无权访问");
    courseQuestionCategoryId = selectedCourse.questionCategoryId;
    syllabusStructureId = selectedCourse.currentPublishedSyllabusStructureId;
    const parsedSyllabus = storedPublishableSyllabusStructureSchema.safeParse(
      selectedCourse.currentPublishedSyllabusStructure?.structureJson,
    );
    syllabusObjectives = parsedSyllabus.success
      ? parsedSyllabus.data.objectives.map(({ code, title }) => ({
          code,
          title,
        }))
      : [];
    if (
      query.objectiveCode &&
      !syllabusObjectives.some(({ code }) => code === query.objectiveCode)
    )
      throw new ResourceNotFoundError("课程目标不存在");
    if (query.categoryId && query.categoryId !== courseQuestionCategoryId) {
      throw new ResourceNotFoundError("所选课程与课程分类不匹配");
    }
    const courseGroup = await prisma.course.findMany({
      where: {
        teacherId,
        templateId: selectedCourse.templateId,
        questionCategoryId: selectedCourse.questionCategoryId,
        courseNo: selectedCourse.courseNo,
        name: selectedCourse.name,
        term: selectedCourse.term,
        status: { not: "ARCHIVED" },
      },
      select: {
        id: true,
        currentPublishedKnowledgeGraphVersion: {
          select: {
            nodes: {
              where: { nodeType: "KNOWLEDGE_POINT" },
              select: { conceptId: true, code: true },
            },
          },
        },
      },
    });
    courseIds = courseGroup.map((item) => item.id);
    const concepts = courseGroup.flatMap(
      (item) => item.currentPublishedKnowledgeGraphVersion?.nodes ?? [],
    );
    courseGraphConceptIds = concepts.map((node) => node.conceptId);
    if (query.courseConceptId?.startsWith("CODE:")) {
      const code = query.courseConceptId.slice("CODE:".length);
      const selectedConceptIds = concepts
        .filter((concept) => concept.code === code)
        .map((concept) => concept.conceptId);
      if (!selectedConceptIds.length)
        throw new ResourceNotFoundError("课程知识点不存在");
      courseGraphConceptIds = selectedConceptIds;
    } else if (
      query.courseConceptId &&
      !courseGraphConceptIds.includes(query.courseConceptId)
    ) {
      throw new ResourceNotFoundError("课程知识点不存在");
    } else if (query.courseConceptId) {
      courseGraphConceptIds = [query.courseConceptId];
    }
  } else if (query.courseConceptId) {
    throw new ResourceNotFoundError("请选择课程后再筛选课程知识点");
  }
  if (query.objectiveCode && !query.courseId)
    throw new ResourceNotFoundError("请选择课程后再筛选课程目标");
  const whereWithoutType: Prisma.QuestionWhereInput = {
    ...teacherQuestionAccessWhere(teacherId),
    deletedAt: null,
    ...(query.origin
      ? {
          origin:
            query.origin === "AI"
              ? {
                  in: [QuestionOrigin.AI_GENERATED, QuestionOrigin.AI_ASSISTED],
                }
              : QuestionOrigin.MANUAL,
        }
      : {}),
    status: query.status
      ? query.status
      : { in: [QuestionStatus.ACTIVE, QuestionStatus.DRAFT] },
    isAssignmentOnly: false,
    ...((courseQuestionCategoryId ?? query.categoryId)
      ? { questionCategoryId: courseQuestionCategoryId ?? query.categoryId }
      : {}),
    ...(query.keyword
      ? {
          OR: [
            { title: { contains: query.keyword, mode: "insensitive" } },
            { content: { contains: query.keyword, mode: "insensitive" } },
            { tags: { has: query.keyword } },
          ],
        }
      : {}),
    ...(!syllabusStructureId && query.defaultObjectiveKind
      ? { defaultObjectiveKind: query.defaultObjectiveKind }
      : {}),
    ...(query.objectiveCode && syllabusStructureId
      ? {
          courseObjectiveMappings: {
            some: {
              courseId: query.courseId,
              syllabusStructureId,
              objectiveCode: query.objectiveCode,
            },
          },
        }
      : {}),
    ...(query.knowledgePointId
      ? {
          knowledgePointLinks: {
            some: { knowledgePointId: query.knowledgePointId },
          },
        }
      : {}),
    ...(query.courseId && query.courseConceptId
      ? {
          graphBindings: {
            some: {
              courseId: { in: courseIds },
              conceptId: { in: courseGraphConceptIds },
            },
          },
        }
      : {}),
  };
  const where: Prisma.QuestionWhereInput = {
    ...whereWithoutType,
    ...(query.type ? { type: query.type } : {}),
  };
  const [
    total,
    groupedTypes,
    groupedOrigins,
    objectiveCourses,
    initialRecords,
  ] = await Promise.all([
    prisma.question.count({ where }),
    prisma.question.groupBy({
      by: ["type"],
      where: whereWithoutType,
      _count: { _all: true },
    }),
    prisma.question.groupBy({
      by: ["origin"],
      where,
      _count: { _all: true },
    }),
    includeObjectiveCounts ? objectiveOverview(teacherId, where) : [],
    prisma.question.findMany({
      where,
      include: questionInclude,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  const typeCounts: Partial<Record<QuestionType, number>> = {};
  for (const row of groupedTypes) {
    typeCounts[row.type] = row._count._all;
  }
  const originCounts: Partial<Record<QuestionOrigin, number>> = {};
  for (const row of groupedOrigins) {
    originCounts[row.origin] = row._count._all;
  }
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const page = Math.min(query.page, totalPages);
  const records =
    page === query.page
      ? initialRecords
      : await prisma.question.findMany({
          where,
          include: questionInclude,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * query.pageSize,
          take: query.pageSize,
        });

  const recordIds = records.map((question) => question.id);
  const [courseBindings, objectiveMappings] = await Promise.all([
    query.courseId && recordIds.length > 0
      ? prisma.questionKnowledgeGraphBinding.findMany({
          where: {
            courseId: { in: courseIds },
            ...(query.courseConceptId
              ? { conceptId: { in: courseGraphConceptIds } }
              : {}),
            questionId: { in: recordIds },
          },
          select: {
            questionId: true,
            conceptId: true,
            sourceNode: { select: { code: true, name: true } },
          },
        })
      : Promise.resolve([]),
    query.courseId && syllabusStructureId && recordIds.length > 0
      ? prisma.questionCourseObjective.findMany({
          where: {
            courseId: query.courseId,
            syllabusStructureId,
            questionId: { in: recordIds },
          },
          select: { questionId: true, objectiveCode: true },
        })
      : Promise.resolve([]),
  ]);
  const conceptsByQuestion = new Map<string, typeof courseBindings>();
  const objectiveByQuestion = new Map<
    string,
    Array<{ code: string; title: string }>
  >();
  if (query.courseId && syllabusStructureId) {
    for (const { questionId, objectiveCode } of objectiveMappings) {
      const title =
        syllabusObjectives.find(({ code }) => code === objectiveCode)?.title ??
        objectiveCode;
      const rows = objectiveByQuestion.get(questionId) ?? [];
      rows.push({ code: objectiveCode, title });
      objectiveByQuestion.set(questionId, rows);
    }
  } else if (!query.courseId && records.length > 0) {
    // 「全部课程」视图下同步加载本人活跃课程当前正式大纲的课程目标，避免退回显示过时的通用目标。
    const teacherCourses = await prisma.course.findMany({
      where: {
        teacherId,
        status: { not: "ARCHIVED" },
        currentPublishedSyllabusStructureId: { not: null },
      },
      select: {
        id: true,
        currentPublishedSyllabusStructureId: true,
        currentPublishedSyllabusStructure: { select: { structureJson: true } },
      },
    });
    if (teacherCourses.length > 0) {
      const titleByCourseAndCode = new Map<string, string>();
      const scopeFilters: Array<{
        courseId: string;
        syllabusStructureId: string;
      }> = [];
      for (const item of teacherCourses) {
        if (!item.currentPublishedSyllabusStructureId) continue;
        scopeFilters.push({
          courseId: item.id,
          syllabusStructureId: item.currentPublishedSyllabusStructureId,
        });
        const parsed = storedPublishableSyllabusStructureSchema.safeParse(
          item.currentPublishedSyllabusStructure?.structureJson,
        );
        if (parsed.success) {
          for (const objective of parsed.data.objectives) {
            titleByCourseAndCode.set(
              `${item.id}:${objective.code}`,
              objective.title,
            );
          }
        }
      }
      if (scopeFilters.length > 0) {
        const allMappings = await prisma.questionCourseObjective.findMany({
          where: {
            questionId: { in: records.map(({ id }) => id) },
            OR: scopeFilters,
          },
          select: {
            questionId: true,
            courseId: true,
            objectiveCode: true,
          },
        });
        for (const { questionId, courseId, objectiveCode } of allMappings) {
          const title =
            titleByCourseAndCode.get(`${courseId}:${objectiveCode}`) ??
            objectiveCode;
          const rows = objectiveByQuestion.get(questionId) ?? [];
          if (!rows.some((entry) => entry.code === objectiveCode)) {
            rows.push({ code: objectiveCode, title });
            objectiveByQuestion.set(questionId, rows);
          }
        }
      }
    }
  }
  for (const binding of courseBindings) {
    const current = conceptsByQuestion.get(binding.questionId) ?? [];
    current.push(binding);
    conceptsByQuestion.set(binding.questionId, current);
  }

  return {
    typeCounts,
    originCounts,
    ...(includeObjectiveCounts ? { objectiveCourses } : {}),
    items: records.map((question) => ({
      ...listItemFromRecord(teacherId, question),
      ...(query.courseId && syllabusStructureId
        ? {
            courseObjectives: (objectiveByQuestion.get(question.id) ?? []).sort(
              (a, b) => a.code.localeCompare(b.code),
            ),
          }
        : (objectiveByQuestion.get(question.id)?.length ?? 0) > 0
          ? {
              courseObjectives: (
                objectiveByQuestion.get(question.id) ?? []
              ).sort((a, b) => a.code.localeCompare(b.code)),
            }
          : {}),
      ...(query.courseId
        ? {
            courseGraphConcepts: [
              ...new Map(
                (conceptsByQuestion.get(question.id) ?? []).map(
                  ({ sourceNode }) => [
                    `${sourceNode.code}\u0000${sourceNode.name}`,
                    {
                      id: `CODE:${sourceNode.code}`,
                      code: sourceNode.code,
                      name: sourceNode.name,
                    },
                  ],
                ),
              ).values(),
            ],
          }
        : {}),
    })),
    pagination: {
      page,
      pageSize: query.pageSize,
      total,
      totalPages,
    },
  };
}

export async function getTeacherQuestion(
  teacherId: string,
  questionId: string,
): Promise<QuestionDetail> {
  const question = await findQuestionRecord(teacherId, questionId);
  if (!question) throw new ResourceNotFoundError("题目不存在");
  const detail = detailFromRecord(teacherId, question);
  if (question.origin === QuestionOrigin.MANUAL) return detail;
  const candidate = await prisma.aIQuestionGenerationCandidate.findUnique({
    where: { confirmedQuestionId: questionId },
    select: {
      status: true,
      batch: { select: { promptVersion: true } },
    },
  });
  return candidate?.status === "CONFIRMED"
    ? { ...detail, aiSource: candidate.batch }
    : detail;
}

export async function createQuestion(
  teacherId: string,
  input: QuestionUpsertData,
): Promise<QuestionDetail> {
  const questionId = await prisma.$transaction(async (transaction) => {
    return createQuestionInTransaction(transaction, teacherId, input);
  });
  return getTeacherQuestion(teacherId, questionId);
}

export async function createQuestionInTransaction(
  transaction: Prisma.TransactionClient,
  teacherId: string,
  input: QuestionUpsertData,
  options?: { status?: QuestionStatus; origin?: QuestionOrigin },
): Promise<string> {
  const questionCategory = await requireActiveQuestionCourseCategory(
    input.questionCategoryId,
    teacherId,
    transaction,
  );
  await assertKnowledgePointsExist(transaction, input.knowledgePointIds);
  const question = await transaction.question.create({
    data: {
      creatorId: teacherId,
      ...persistenceFields(input),
      questionCategoryId: questionCategory.id,
      ...(options?.status ? { status: options.status } : {}),
      ...(options?.origin ? { origin: options.origin } : {}),
      options: { create: optionCreateData(input) },
      knowledgePointLinks: {
        create: input.knowledgePointIds.map((knowledgePointId) => ({
          knowledgePointId,
          weight: 1,
        })),
      },
    },
    select: { id: true },
  });
  return question.id;
}

export async function createQuestionsInBulk(
  teacherId: string,
  questions: QuestionUpsertData[],
): Promise<string[]> {
  return prisma.$transaction(async (transaction) => {
    const ids: string[] = [];
    for (const input of questions) {
      const questionCategory = await requireActiveQuestionCourseCategory(
        input.questionCategoryId,
        teacherId,
        transaction,
      );
      await assertKnowledgePointsExist(transaction, input.knowledgePointIds);
      const created = await transaction.question.create({
        data: {
          creatorId: teacherId,
          ...persistenceFields(input),
          questionCategoryId: questionCategory.id,
          options: { create: optionCreateData(input) },
          knowledgePointLinks: {
            create: input.knowledgePointIds.map((knowledgePointId) => ({
              knowledgePointId,
              weight: 1,
            })),
          },
        },
        select: { id: true },
      });
      ids.push(created.id);
    }
    return ids;
  });
}

export async function updateQuestion(
  teacherId: string,
  questionId: string,
  input: QuestionUpsertData,
  context: AuditRequestContext,
): Promise<QuestionDetail> {
  if (!input.revision) {
    throw new QuestionOperationError("缺少题目修订号，请刷新后重试", 409);
  }
  await prisma.$transaction(async (transaction) => {
    const before = await transaction.question.findFirst({
      where: {
        id: questionId,
        ...teacherQuestionAccessWhere(teacherId),
        deletedAt: null,
        status: { in: [QuestionStatus.ACTIVE, QuestionStatus.DRAFT] },
        isAssignmentOnly: false,
      },
      select: {
        id: true,
        title: true,
        status: true,
        questionCategoryId: true,
        revision: true,
      },
    });
    if (!before) throw new ResourceNotFoundError("题目不存在");
    if (before.revision !== input.revision) {
      throw new QuestionOperationError(
        "题目已被其他教师修改，请刷新后重试",
        409,
      );
    }
    const questionCategory = await requireActiveQuestionCourseCategory(
      input.questionCategoryId,
      teacherId,
      transaction,
    );
    await assertKnowledgePointsExist(transaction, input.knowledgePointIds);
    const updated = await transaction.question.updateMany({
      where: {
        id: questionId,
        revision: input.revision,
        deletedAt: null,
        status: { in: [QuestionStatus.ACTIVE, QuestionStatus.DRAFT] },
      },
      data: {
        ...persistenceFields(input),
        questionCategoryId: questionCategory.id,
        status: before.status,
        revision: { increment: 1 },
      },
    });
    if (updated.count !== 1) {
      throw new QuestionOperationError(
        "题目已被其他教师修改，请刷新后重试",
        409,
      );
    }
    await transaction.questionOption.deleteMany({ where: { questionId } });
    await transaction.questionKnowledgePoint.deleteMany({
      where: { questionId },
    });
    await transaction.questionOption.createMany({
      data: optionCreateData(input).map((option) => ({
        ...option,
        questionId,
      })),
    });
    await transaction.questionKnowledgePoint.createMany({
      data: input.knowledgePointIds.map((knowledgePointId) => ({
        questionId,
        knowledgePointId,
        weight: 1,
      })),
    });
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.QUESTION_UPDATED,
      targetType: AuditTargetType.QUESTION,
      targetId: questionId,
      summary: `编辑共享题目：${input.title}`,
      beforeData: {
        title: before.title,
        status: before.status,
        questionCategoryId: before.questionCategoryId,
        revision: before.revision,
      },
      afterData: {
        title: input.title,
        status: before.status,
        questionCategoryId: input.questionCategoryId,
        revision: input.revision + 1,
      },
      context,
    });
  });
  return getTeacherQuestion(teacherId, questionId);
}

async function referenceCounts(
  transaction: Prisma.TransactionClient,
  questionId: string,
): Promise<QuestionReferenceCounts> {
  const [assignments, recommendations, tutoringRecords] = await Promise.all([
    transaction.assignmentQuestion.count({ where: { questionId } }),
    transaction.personalizedRecommendation.count({ where: { questionId } }),
    transaction.aITutoringRecord.count({ where: { questionId } }),
  ]);
  return { assignments, recommendations, tutoringRecords };
}

export async function deleteQuestion(
  teacherId: string,
  questionId: string,
  context: AuditRequestContext,
): Promise<DeleteQuestionResult> {
  return prisma.$transaction(async (transaction) => {
    const before = await transaction.question.findFirst({
      where: {
        id: questionId,
        ...teacherQuestionAccessWhere(teacherId),
        deletedAt: null,
        status: { not: QuestionStatus.ARCHIVED },
        isAssignmentOnly: false,
      },
      select: {
        title: true,
        status: true,
        questionCategoryId: true,
        revision: true,
      },
    });
    if (!before) throw new ResourceNotFoundError("题目不存在");
    const archived = await transaction.question.updateMany({
      where: { id: questionId, revision: before.revision, deletedAt: null },
      data: {
        status: QuestionStatus.ARCHIVED,
        archivedFromStatus: before.status,
        revision: { increment: 1 },
      },
    });
    if (archived.count !== 1) {
      throw new QuestionOperationError("题目状态已变化，请刷新后重试", 409);
    }
    const references = await referenceCounts(transaction, questionId);
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.QUESTION_ARCHIVED,
      targetType: AuditTargetType.QUESTION,
      targetId: questionId,
      summary: `归档共享题目：${before.title}`,
      beforeData: {
        title: before.title,
        status: before.status,
        questionCategoryId: before.questionCategoryId,
        revision: before.revision,
      },
      afterData: {
        title: before.title,
        status: QuestionStatus.ARCHIVED,
        references: Object.values(references).reduce(
          (sum, count) => sum + count,
          0,
        ),
        revision: before.revision + 1,
      },
      context,
    });
    return { questionId, mode: "ARCHIVED", references };
  });
}
