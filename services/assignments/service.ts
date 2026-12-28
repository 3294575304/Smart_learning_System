import { judgeLanguage } from "@/services/programming-questions/constants";
import { schoolQuestionAccessWhere } from "@/services/questions/access";
import { lockAssignmentLifecycle } from "./lifecycle-lock";
import { groupKnowledgeChapters } from "@/services/knowledge-graph/chapter-groups";
import {
  assignmentEditorClassroomWhere,
  canCopyHistoricalAssignment,
} from "./creation-context";
import { canRevokeAssignment } from "./draft-action";
import { EFFECTIVE_SUBMISSION_STATUSES } from "./reporting";
import { publishedResultsWhere } from "./work-access";
import {
  assertStudentWorkAccess,
  readStudentWorkAccess,
  bindMakeupDraft,
} from "./work-access";
import { assertClassroomWorkAllowed } from "./classroom-work";
import {
  assignmentDisplayStatus,
  assignmentSectionWhere,
  assignmentStatusWhere,
} from "@/services/assignments/presentation";
import "server-only";
import type { ExamSubmissionReason } from "@prisma/client";
import { examAttemptAvailability } from "@/services/exams/attempt-policy";
import { countedExamSwitchKinds } from "@/services/exams/switch-policy";
import { createHash, randomUUID } from "node:crypto";
import {
  validateAssignmentResourceFiles,
  listAssignmentResourceFiles,
} from "@/services/assignments/resources";
import {
  assignmentTaskSchema,
  assignmentBatchSchema,
  type AssignmentBatchData,
} from "@/services/assignments/schemas";
import { buildEditorCourseOptions } from "@/services/assignments/editor-course-options";

import {
  AssignmentStatus,
  GradingStatus,
  MembershipStatus,
  Prisma,
  QuestionStatus,
  QuestionType,
  QuestionVisibility,
  Role,
  SubmissionStatus,
  UserStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { teacherCourseManagementWhere } from "@/services/courses/repository";
import {
  formatCorrectAnswer,
  formatStudentAnswer,
  hasRecordedStudentAnswer,
} from "@/services/assignments/answer-presentation";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  AssignmentOperationError,
  AssignmentRevokedError,
} from "@/services/assignments/errors";
import {
  usesIndividualGrading,
  gradeAnswer,
  savedAnswerInput,
} from "@/services/assignments/grading";
import { runAssignmentSerializable } from "@/services/assignments/transactions";
import { notifyWorkspace } from "@/services/dashboard/workspace-events";
import {
  assertActiveMembership,
  assertAssignmentIsVisible,
  assertCanStartAttempt,
  assertDraftAssignment,
  assertTeacherOwnsClassroom,
  canTeacherUseQuestion,
} from "@/services/assignments/policy";
import type {
  AssignmentListQuery,
  AssignmentUpsertData,
  AutosaveAnswersData,
  SavedAnswerInput,
} from "@/services/assignments/schemas";
import type {
  SubmissionResultView,
  TeacherAssignmentView,
} from "@/services/assignments/types";
import { freezeAssignmentQuestionConcepts } from "@/services/concept-mastery/assignment-snapshot";
import { freezeAssignmentProgrammingConfigs } from "@/services/programming-questions/assignment-snapshot";
import { createFormalProgrammingAttempt } from "@/services/programming-attempts/service";
import { appendAssessmentLearningEventsAndProjectEvidence } from "@/services/learning-events/assessment";
import { recomputeSubmission } from "./submission-grading";
import {
  enqueueShortAnswerGrading,
  SHORT_ANSWER_JOB,
} from "./short-answer-jobs";

import { notifyAssignmentPublished } from "@/services/notifications/events/assignment";

const teacherAssignmentInclude = {
  _count: {
    select: {
      gradeItems: true,
      sourceGradeRevisions: true,
      submissions: { where: publishedResultsWhere },
    },
  },
  classroom: { select: { id: true, name: true, status: true } },
  courseObjectives: {
    orderBy: { objectiveCode: "asc" as const },
    select: { objectiveCode: true },
  },
  questions: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      questionId: true,
      titleSnapshot: true,
      typeSnapshot: true,
      sortOrder: true,
      points: true,
    },
  },
} satisfies Prisma.AssignmentInclude;

const studentQuestionSelect = {
  id: true,
  titleSnapshot: true,
  contentSnapshot: true,
  typeSnapshot: true,
  sortOrder: true,
  points: true,
  // 展示全部 PUBLIC 检查点；隐藏用例不进前端。
  programmingConfigSnapshot: {
    select: {
      configRevision: {
        select: {
          executorRuleVersion: true,
          testCases: {
            where: { visibility: "PUBLIC" as const },
            take: 2,
            orderBy: { sortOrder: "asc" as const },
            select: { name: true, stdin: true, expectedOutput: true },
          },
        },
      },
    },
  },
  examImages: {
    orderBy: { sortOrder: "asc" as const },
    select: { id: true },
  },
  optionSnapshots: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      labelSnapshot: true,
      contentSnapshot: true,
      sortOrder: true,
    },
  },
} satisfies Prisma.AssignmentQuestionSelect;

function decimalNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : value.toNumber();
}

function teacherView(
  assignment: Prisma.AssignmentGetPayload<{
    include: typeof teacherAssignmentInclude;
  }>,
): TeacherAssignmentView {
  return {
    id: assignment.id,
    category: assignment.category,
    categoryNeedsReview: assignment.categoryNeedsReview,
    title: assignment.title,
    description: assignment.description ?? "",
    status: assignment.status,
    batchId: assignment.batchId ?? null,
    classroom: assignment.classroom,
    totalPoints: assignment.totalPoints.toNumber(),
    allowResubmission: assignment.allowResubmission,
    autoPublishOnGraded: assignment.autoPublishOnGraded,
    allowPaperReview: assignment.allowPaperReview ?? false,
    allowAttachments: assignment.allowAttachments,
    submissionTask:
      assignment.submissionTask as TeacherAssignmentView["submissionTask"],
    publishedAt: assignment.publishedAt,
    dueAt: assignment.dueAt,
    objectiveCodes: assignment.courseObjectives.map(
      (item) => item.objectiveCode,
    ),
    questions: assignment.questions.map((question) => ({
      id: question.id,
      questionId: question.questionId,
      title: question.titleSnapshot,
      type: question.typeSnapshot,
      sortOrder: question.sortOrder,
      points: question.points.toNumber(),
    })),
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
}

export async function assertAssignmentResources(
  transaction: Prisma.TransactionClient,
  teacherId: string,
  input: AssignmentUpsertData,
  assignmentId?: string,
  verifyStorage = false,
) {
  const classroom = await transaction.classroom.findUnique({
    where: { id: input.classroomId },
    select: {
      teacherId: true,
      status: true,
      courseId: true,
      course: { select: { questionCategoryId: true, status: true } },
    },
  });
  assertTeacherOwnsClassroom(teacherId, classroom);
  if (!classroom) {
    throw new AssignmentOperationError("班级不存在或无权访问", 400);
  }
  await validateAssignmentResourceFiles(
    transaction,
    teacherId,
    classroom.courseId,
    input.submissionTask?.resourceFileIds ?? [],
    verifyStorage,
  );

  const questionIds = input.questions.map((item) => item.questionId);
  const questions = await transaction.question.findMany({
    where: {
      ...schoolQuestionAccessWhere(teacherId),
      id: { in: questionIds },
      OR: [
        { isAssignmentOnly: false },
        ...(assignmentId
          ? [
              {
                isAssignmentOnly: true,
                assignmentQuestions: { some: { assignmentId } },
              },
            ]
          : []),
      ],
    },
    include: {
      options: { orderBy: { sortOrder: "asc" } },
      knowledgePointLinks: {
        include: { knowledgePoint: true },
      },
    },
  });
  if (
    questions.length !== questionIds.length ||
    questions.some(
      (question) =>
        !canTeacherUseQuestion(question) ||
        (classroom.course &&
          // Private task sources are scoped to this owned assignment by the query above.
          !(question.isAssignmentOnly && question.creatorId === teacherId) &&
          question.questionCategoryId !== classroom.course.questionCategoryId),
    )
  ) {
    throw new AssignmentOperationError("部分题目不存在、已停用或无权使用", 400);
  }
  return new Map(questions.map((question) => [question.id, question]));
}

async function replaceQuestionSnapshots(
  transaction: Prisma.TransactionClient,
  assignmentId: string,
  teacherId: string,
  input: AssignmentUpsertData,
): Promise<Prisma.Decimal> {
  if (input.submissionTask) {
    const task = input.submissionTask;
    const existing = await transaction.assignmentQuestion.findFirst({
      where: { assignmentId, sourceQuestion: { isAssignmentOnly: true } },
      select: { questionId: true },
    });
    const data = {
      creatorId: teacherId,
      title: input.title,
      content: task.prompt,
      type: QuestionType.SHORT_ANSWER,
      visibility: QuestionVisibility.PRIVATE,
      status: QuestionStatus.ACTIVE,
      explanation: "",
      referenceAnswer: task.referenceAnswer,
      isAssignmentOnly: true,
    };
    const source = existing
      ? await transaction.question.update({
          where: { id: existing.questionId },
          data,
        })
      : await transaction.question.create({ data });
    input = {
      ...input,
      questions: [{ questionId: source.id, sortOrder: 1, points: task.points }],
    };
    // A new private task is authorized by its creator before its first snapshot exists.
    if (!existing)
      await transaction.assignmentQuestion.create({
        data: {
          assignmentId,
          questionId: source.id,
          sortOrder: 1,
          points: task.points,
          titleSnapshot: source.title,
          contentSnapshot: source.content,
          typeSnapshot: source.type,
          difficultySnapshot: null,
          explanationSnapshot: "",
          referenceAnswerSnapshot: source.referenceAnswer,
          acceptableAnswersSnapshot: [],
          isCaseSensitiveSnapshot: false,
        },
      });
  }
  const questions = await assertAssignmentResources(
    transaction,
    teacherId,
    input,
    assignmentId,
  );
  await transaction.assignmentQuestion.deleteMany({
    where: { assignmentId },
  });

  let totalPoints = new Prisma.Decimal(0);
  for (const item of [...input.questions].sort(
    (left, right) => left.sortOrder - right.sortOrder,
  )) {
    const source = questions.get(item.questionId);
    if (!source) {
      throw new AssignmentOperationError("题目不存在", 400);
    }
    const points = new Prisma.Decimal(item.points);
    totalPoints = totalPoints.add(points);
    await transaction.assignmentQuestion.create({
      data: {
        assignmentId,
        questionId: source.id,
        sortOrder: item.sortOrder,
        points,
        titleSnapshot: source.title,
        contentSnapshot: source.content,
        typeSnapshot: source.type,
        difficultySnapshot: null,
        explanationSnapshot: source.explanation,
        correctBooleanSnapshot: source.correctBoolean,
        referenceAnswerSnapshot: source.referenceAnswer,
        acceptableAnswersSnapshot: source.acceptableAnswers,
        isCaseSensitiveSnapshot: source.isCaseSensitive,
        gradingConfigSnapshot:
          source.gradingConfig === null
            ? Prisma.JsonNull
            : source.gradingConfig,
        optionSnapshots: {
          create: source.options.map((option) => ({
            sourceOptionId: option.id,
            labelSnapshot: option.label,
            contentSnapshot: option.content,
            isCorrectSnapshot: option.isCorrect,
            sortOrder: option.sortOrder,
          })),
        },
        knowledgePointSnapshots: {
          create: source.knowledgePointLinks.map((link) => ({
            knowledgePointId: link.knowledgePointId,
            codeSnapshot: link.knowledgePoint.code,
            nameSnapshot: link.knowledgePoint.name,
            weightSnapshot: link.weight,
          })),
        },
      },
    });
  }
  return totalPoints;
}

function extractSyllabusObjectives(
  structureJson: Prisma.JsonValue | null | undefined,
): Array<{ code: string; title: string }> {
  if (
    !structureJson ||
    typeof structureJson !== "object" ||
    Array.isArray(structureJson)
  ) {
    return [];
  }
  const raw = (structureJson as Record<string, unknown>).objectives;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const rec = item as Record<string, unknown>;
    const code =
      typeof rec.code === "string" && rec.code.trim() ? rec.code.trim() : null;
    if (!code) return [];
    const title =
      typeof rec.title === "string" && rec.title.trim()
        ? rec.title.trim()
        : code;
    return [{ code, title }];
  });
}

async function replaceAssignmentCourseObjectives(
  transaction: Prisma.TransactionClient,
  assignmentId: string,
  classroomId: string,
  objectiveCodes: readonly string[] | undefined,
) {
  if (objectiveCodes === undefined) return;
  await transaction.assignmentCourseObjective.deleteMany({
    where: { assignmentId },
  });
  const normalized = [
    ...new Set(objectiveCodes.map((code) => code.trim()).filter(Boolean)),
  ];
  if (!normalized.length) return;

  const classroom = await transaction.classroom.findUnique({
    where: { id: classroomId },
    select: {
      courseId: true,
      course: {
        select: {
          id: true,
          currentPublishedSyllabusStructureId: true,
          currentPublishedSyllabusStructure: {
            select: { structureJson: true },
          },
          currentPublishedAssessmentScheme: {
            select: {
              outcomes: {
                orderBy: { sortOrder: "asc" },
                select: { code: true },
              },
            },
          },
        },
      },
    },
  });
  const course = classroom?.course;
  if (!course) return;

  const allowedCodes = new Set<string>([
    ...(course.currentPublishedAssessmentScheme?.outcomes.map((o) => o.code) ??
      []),
    ...extractSyllabusObjectives(
      course.currentPublishedSyllabusStructure?.structureJson,
    ).map((o) => o.code),
  ]);
  const validCodes = allowedCodes.size
    ? normalized.filter((code) => allowedCodes.has(code))
    : [];
  if (!validCodes.length) return;

  await transaction.assignmentCourseObjective.createMany({
    data: validCodes.map((objectiveCode) => ({
      assignmentId,
      courseId: course.id,
      syllabusStructureId: course.currentPublishedSyllabusStructureId ?? null,
      objectiveCode,
      weight: new Prisma.Decimal(1),
      source: "MANUAL",
    })),
    skipDuplicates: true,
  });
}

export async function getTeacherAssignmentEditorOptions(teacherId: string) {
  const [classrooms, questions, courses] = await Promise.all([
    prisma.classroom.findMany({
      where: assignmentEditorClassroomWhere(teacherId),
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        courseId: true,
        course: { select: { questionCategoryId: true } },
      },
    }),
    prisma.question.findMany({
      where: {
        ...schoolQuestionAccessWhere(teacherId),
        status: QuestionStatus.ACTIVE,
        isAssignmentOnly: false,
        deletedAt: null,
        questionCategoryId: { not: null },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        title: true,
        content: true,
        options: {
          orderBy: { sortOrder: "asc" },
          select: { label: true, content: true },
        },
        type: true,
        questionCategoryId: true,
        questionCategory: { select: { name: true } },
        graphBindings: {
          where: { course: { teacherId } },
          select: { courseId: true, conceptId: true },
        },
        courseObjectiveMappings: {
          where: { course: { teacherId } },
          select: { courseId: true, objectiveCode: true },
        },
        programmingConfigRevisions: {
          orderBy: [{ revisionNumber: "desc" }, { id: "desc" }],
          take: 1,
          select: { totalPoints: true },
        },
      },
    }),
    prisma.course.findMany({
      where: { teacherId, status: { not: "ARCHIVED" } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        templateId: true,
        name: true,
        term: true,
        courseNo: true,
        currentPublishedSyllabusStructure: {
          select: { structureJson: true },
        },
        currentPublishedAssessmentScheme: {
          select: {
            outcomes: {
              orderBy: { sortOrder: "asc" },
              select: { code: true, title: true },
            },
          },
        },
        conceptObjectiveLinks: {
          select: { conceptId: true, objectiveCode: true },
        },
        currentPublishedKnowledgeGraphVersion: {
          select: {
            nodes: {
              orderBy: { sortOrder: "asc" },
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
      },
    }),
  ]);
  const courseObjectivesByCourse: Record<
    string,
    Array<{ code: string; title: string }>
  > = {};
  const conceptObjectivesByCourse = new Map<string, Map<string, string[]>>();
  for (const course of courses) {
    const schemeOutcomes =
      course.currentPublishedAssessmentScheme?.outcomes ?? [];
    const syllabusOutcomes = extractSyllabusObjectives(
      course.currentPublishedSyllabusStructure?.structureJson,
    );
    const merged = new Map<string, { code: string; title: string }>();
    for (const item of schemeOutcomes) {
      merged.set(item.code, { code: item.code, title: item.title });
    }
    for (const item of syllabusOutcomes) {
      if (!merged.has(item.code)) {
        merged.set(item.code, item);
      }
    }
    courseObjectivesByCourse[course.id] = [...merged.values()];

    const byConcept = new Map<string, string[]>();
    for (const link of course.conceptObjectiveLinks) {
      const list = byConcept.get(link.conceptId) ?? [];
      if (!list.includes(link.objectiveCode)) list.push(link.objectiveCode);
      byConcept.set(link.conceptId, list);
    }
    conceptObjectivesByCourse.set(course.id, byConcept);
  }

  return {
    classrooms: classrooms.map(({ course, ...classroom }) => ({
      ...classroom,
      questionCategoryId: course?.questionCategoryId ?? null,
    })),
    courseObjectivesByCourse,
    assemblyChapters: Object.fromEntries(
      courses.flatMap((course) => {
        const graph = course.currentPublishedKnowledgeGraphVersion;
        return graph
          ? [
              [
                course.id,
                groupKnowledgeChapters(graph.nodes, graph.edges),
              ] as const,
            ]
          : [];
      }),
    ),
    publicationCourses: courses.map(({ id, name, term }) => ({
      id,
      name,
      term,
    })),
    courses: buildEditorCourseOptions(
      courses,
      new Set(
        questions.flatMap((question) =>
          question.graphBindings.map((binding) => binding.courseId),
        ),
      ),
    ),
    questions: questions.map(
      ({
        programmingConfigRevisions,
        courseObjectiveMappings,
        ...question
      }) => {
        const objectiveCodesByCourse: Record<string, string[]> = {};
        for (const mapping of courseObjectiveMappings) {
          const list = objectiveCodesByCourse[mapping.courseId] ?? [];
          if (!list.includes(mapping.objectiveCode)) {
            list.push(mapping.objectiveCode);
          }
          objectiveCodesByCourse[mapping.courseId] = list;
        }
        for (const binding of question.graphBindings) {
          const mapped =
            conceptObjectivesByCourse
              .get(binding.courseId)
              ?.get(binding.conceptId) ?? [];
          if (!mapped.length) continue;
          const list = objectiveCodesByCourse[binding.courseId] ?? [];
          for (const code of mapped) {
            if (!list.includes(code)) list.push(code);
          }
          objectiveCodesByCourse[binding.courseId] = list;
        }
        return {
          ...question,
          objectiveCodesByCourse,
          programmingTotalPoints:
            programmingConfigRevisions[0]?.totalPoints.toNumber() ?? null,
        };
      },
    ),
  };
}

export async function listTeacherAssignmentFilterOptions(teacherId: string) {
  const [classrooms, courses] = await Promise.all([
    prisma.classroom.findMany({
      where: { teacherId },
      select: { id: true, name: true, status: true, courseId: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.course.findMany({
      where: teacherCourseManagementWhere(teacherId),
      select: { id: true, name: true, term: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);
  return { classrooms, courses };
}

export async function listTeacherAssignmentOverview(teacherId: string) {
  const now = new Date();
  const assignments = await prisma.assignment.findMany({
    where: {
      teacherId,
      examSessionId: null,
      deletedAt: null,
      AND: [
        assignmentSectionWhere("CURRENT"),
        assignmentStatusWhere(undefined, now),
      ],
    },
    select: {
      id: true,
      category: true,
      status: true,
      publishedAt: true,
      dueAt: true,
    },
  });
  const pendingAssignmentIds = assignments.length
    ? new Set(
        (
          await prisma.submission.findMany({
            where: {
              assignmentId: { in: assignments.map((item) => item.id) },
              status: {
                in: [
                  SubmissionStatus.SUBMITTED,
                  SubmissionStatus.PENDING_REVIEW,
                ],
              },
            },
            distinct: ["assignmentId"],
            select: { assignmentId: true },
          })
        ).map((item) => item.assignmentId),
      )
    : new Set<string>();
  return assignments.map((assignment) => ({
    category: assignment.category ?? ("PRACTICE" as const),
    status: assignment.status,
    displayStatus: assignmentDisplayStatus(assignment, now),
    hasPendingSubmission: pendingAssignmentIds.has(assignment.id),
  }));
}

export async function listTeacherAssignments(
  teacherId: string,
  query: AssignmentListQuery,
  mode: "PAGE" | "CATALOG" = "PAGE",
) {
  if (query.courseId) {
    const course = await prisma.course.findFirst({
      where: { id: query.courseId, teacherId },
      select: { id: true },
    });
    if (!course) throw new ResourceNotFoundError("课程或班级不存在");
    if (query.classroomId) {
      const classroom = await prisma.classroom.findFirst({
        where: { id: query.classroomId, teacherId, courseId: query.courseId },
        select: { id: true },
      });
      if (!classroom) throw new ResourceNotFoundError("课程或班级不存在");
    }
  }
  // The catalog contains this teacher's entire section so browser filters include every page.
  if (mode === "CATALOG") {
    query = {
      section: query.section,
      page: 1,
      pageSize: query.pageSize,
      sort: "CREATED_DESC",
      pendingOnly: false,
    };
  }
  const where: Prisma.AssignmentWhereInput = {
    teacherId,
    examSessionId: null,
    deletedAt: null,
    ...(query.category ? { category: query.category } : {}),
    ...(query.courseId
      ? { classroom: { courseId: query.courseId, teacherId } }
      : {}),
    AND: [
      assignmentSectionWhere(query.section),
      query.status ? assignmentStatusWhere(query.status) : {},
    ],
    ...(query.classroomId ? { classroomId: query.classroomId } : {}),
    ...(query.pendingOnly
      ? {
          status: { notIn: [AssignmentStatus.DRAFT, AssignmentStatus.REVOKED] },
          submissions: {
            some: {
              status: {
                in: [
                  SubmissionStatus.SUBMITTED,
                  SubmissionStatus.PENDING_REVIEW,
                ],
              },
            },
          },
        }
      : {}),
    ...(query.keyword
      ? { title: { contains: query.keyword, mode: "insensitive" } }
      : {}),
  };
  const orderBy: Prisma.AssignmentOrderByWithRelationInput[] =
    query.sort === "PUBLISHED_DESC"
      ? [{ publishedAt: "desc" }, { id: "desc" }]
      : query.sort === "DUE_ASC"
        ? [{ dueAt: "asc" }, { id: "asc" }]
        : query.sort === "DUE_DESC"
          ? [{ dueAt: "desc" }, { id: "desc" }]
          : [{ createdAt: "desc" }, { id: "desc" }];
  const [total, assignments, historyStatuses, classroomGroups] =
    await prisma.$transaction([
      prisma.assignment.count({ where }),
      prisma.assignment.findMany({
        where,
        include: teacherAssignmentInclude,
        orderBy,
        skip:
          mode === "CATALOG" ? undefined : (query.page - 1) * query.pageSize,
        take: mode === "CATALOG" ? undefined : query.pageSize,
      }),
      prisma.assignment.groupBy({
        by: ["status"],
        orderBy: { status: "asc" },
        where: {
          teacherId,
          examSessionId: null,
          deletedAt: null,
          AND: [assignmentSectionWhere(query.section)],
          status: { in: ["CLOSED", "ARCHIVED", "REVOKED"] },
          ...(query.courseId
            ? { classroom: { courseId: query.courseId, teacherId } }
            : {}),
          ...(query.classroomId ? { classroomId: query.classroomId } : {}),
        },
      }),
      prisma.assignment.groupBy({
        by: ["classroomId"],
        orderBy: { classroomId: "asc" },
        where: {
          teacherId,
          examSessionId: null,
          deletedAt: null,
          AND: [assignmentSectionWhere(query.section)],
          ...(query.courseId
            ? { classroom: { courseId: query.courseId, teacherId } }
            : {}),
        },
      }),
    ]);
  const evaluatedAt = new Date();
  const assignmentIds = assignments.map((assignment) => assignment.id);
  const classroomIds = Array.from(
    new Set(assignments.map((assignment) => assignment.classroomId)),
  );
  const batchIds = Array.from(
    new Set(
      assignments
        .map((assignment) => assignment.batchId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [membershipCounts, effectiveSubmissions, batchCounts] =
    assignmentIds.length > 0
      ? await Promise.all([
          prisma.classMembership.groupBy({
            by: ["classroomId"],
            where: {
              classroomId: { in: classroomIds },
              status: MembershipStatus.ACTIVE,
            },
            _count: { _all: true },
          }),
          prisma.submission.findMany({
            where: {
              assignmentId: { in: assignmentIds },
              status: { in: EFFECTIVE_SUBMISSION_STATUSES },
            },
            select: {
              assignmentId: true,
              studentId: true,
              status: true,
            },
            orderBy: [
              { attemptNumber: "desc" },
              { submittedAt: "desc" },
              { id: "desc" },
            ],
          }),
          batchIds.length > 0
            ? prisma.assignment.groupBy({
                by: ["batchId"],
                where: {
                  teacherId,
                  deletedAt: null,
                  examSessionId: null,
                  batchId: { in: batchIds },
                },
                _count: { _all: true },
              })
            : Promise.resolve([]),
        ])
      : [[], [], []];

  const expectedByClassroom = new Map(
    membershipCounts.map((row) => [row.classroomId, row._count._all]),
  );
  const batchTotalById = new Map<string, number>();
  for (const row of batchCounts) {
    if (row.batchId) batchTotalById.set(row.batchId, row._count._all);
  }

  const pendingAssignmentIds = new Set(
    effectiveSubmissions
      .filter((submission) =>
        ["SUBMITTED", "PENDING_REVIEW"].includes(submission.status),
      )
      .map((submission) => submission.assignmentId),
  );
  const latestByAssignment = new Map<string, Map<string, SubmissionStatus>>();
  for (const submission of effectiveSubmissions) {
    let byStudent = latestByAssignment.get(submission.assignmentId);
    if (!byStudent) {
      byStudent = new Map<string, SubmissionStatus>();
      latestByAssignment.set(submission.assignmentId, byStudent);
    }
    if (!byStudent.has(submission.studentId)) {
      byStudent.set(submission.studentId, submission.status);
    }
  }

  return {
    items: assignments.map((assignment) => {
      const latestMap = latestByAssignment.get(assignment.id);
      let submittedCount = 0;
      let pendingGradingCount = 0;
      let gradedCount = 0;
      let publishedCount = 0;
      if (latestMap) {
        submittedCount = latestMap.size;
        for (const status of latestMap.values()) {
          if (
            status === SubmissionStatus.SUBMITTED ||
            status === SubmissionStatus.PENDING_REVIEW
          ) {
            pendingGradingCount += 1;
          } else if (status === SubmissionStatus.GRADED) {
            gradedCount += 1;
          } else if (status === SubmissionStatus.PUBLISHED) {
            publishedCount += 1;
          }
        }
      }
      return {
        ...teacherView(assignment),
        hasPendingSubmission: pendingAssignmentIds.has(assignment.id),
        revocableSubmissionCount:
          canRevokeAssignment(assignment, evaluatedAt) &&
          Object.values(assignment._count).every((count) => count === 0)
            ? submittedCount
            : undefined,
        batchTotalCount: assignment.batchId
          ? (batchTotalById.get(assignment.batchId) ?? 0)
          : 0,
        metrics: {
          expectedCount: expectedByClassroom.get(assignment.classroomId) ?? 0,
          submittedCount,
          pendingGradingCount,
          gradedCount,
          publishedCount,
        },
      };
    }),
    availableClassroomIds: classroomGroups.map((item) => item.classroomId),
    availableHistoryStatuses: historyStatuses.map((item) => item.status),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  };
}

export async function getTeacherAssignment(
  teacherId: string,
  assignmentId: string,
): Promise<TeacherAssignmentView> {
  const assignment = await prisma.assignment.findFirst({
    where: { id: assignmentId, teacherId, deletedAt: null },
    include: teacherAssignmentInclude,
  });
  if (!assignment) throw new ResourceNotFoundError("作业不存在");
  return {
    ...teacherView(assignment),
    resourceFiles: await listAssignmentResourceFiles(
      { id: teacherId, role: Role.TEACHER },
      assignmentId,
    ),
  };
}

export interface AssignmentBatchMember {
  id: string;
  classroomId: string;
  classroomName: string;
  classroomStatus: string;
  status: AssignmentStatus;
}

/**
 * 读取与指定作业同批的成员（含自身）。历史单班作业没有 batchId，返回空 members，
 * 编辑页据此决定是否提示「本次修改会同时保存到多个班级」。
 */
export async function getAssignmentBatchDrafts(
  teacherId: string,
  assignmentId: string,
): Promise<{
  batchId: string | null;
  members: AssignmentBatchMember[];
}> {
  const current = await prisma.assignment.findFirst({
    where: { id: assignmentId, teacherId, deletedAt: null },
    select: { batchId: true },
  });
  if (!current) throw new ResourceNotFoundError("作业不存在");
  if (!current.batchId) return { batchId: null, members: [] };
  const rows = await prisma.assignment.findMany({
    where: { teacherId, batchId: current.batchId, deletedAt: null },
    select: {
      id: true,
      classroomId: true,
      status: true,
      classroom: { select: { name: true, status: true } },
    },
    orderBy: [{ classroomId: "asc" }, { id: "asc" }],
  });
  return {
    batchId: current.batchId,
    members: rows.map((row) => ({
      id: row.id,
      classroomId: row.classroomId,
      classroomName: row.classroom.name,
      classroomStatus: row.classroom.status,
      status: row.status,
    })),
  };
}

export async function createDraftInTransaction(
  transaction: Prisma.TransactionClient,
  teacherId: string,
  input: AssignmentUpsertData,
  fixedId?: string,
  batchId?: string | null,
): Promise<string> {
  await assertAssignmentResources(transaction, teacherId, input);
  const assignment = await transaction.assignment.create({
    data: {
      ...(fixedId ? { id: fixedId } : {}),
      classroomId: input.classroomId,
      teacherId,
      ...(batchId ? { batchId } : {}),
      category: input.category ?? "PRACTICE",
      title: input.title,
      description: input.description || null,
      allowResubmission: input.allowResubmission,
      autoPublishOnGraded: true,
      allowPaperReview: input.allowPaperReview ?? false,
      allowAttachments: input.allowAttachments ?? false,
      submissionTask: input.submissionTask ?? Prisma.DbNull,
      publishedAt: input.publishedAt,
      dueAt: input.dueAt,
    },
    select: { id: true },
  });
  const totalPoints = await replaceQuestionSnapshots(
    transaction,
    assignment.id,
    teacherId,
    input,
  );
  await transaction.assignment.update({
    where: { id: assignment.id },
    data: { totalPoints },
  });
  await replaceAssignmentCourseObjectives(
    transaction,
    assignment.id,
    input.classroomId,
    input.objectiveCodes,
  );
  return assignment.id;
}

export async function copyHistoricalAssignment(
  teacherId: string,
  assignmentId: string,
  requestId: string,
  classroomId?: string,
  options?: { preserveTitle?: boolean },
) {
  const id =
    "c" +
    createHash("sha256")
      .update(`revoked-copy:${teacherId}:${assignmentId}:${requestId}`)
      .digest("hex")
      .slice(0, 24);
  await runAssignmentSerializable(async (tx) => {
    await lockAssignmentLifecycle(tx, assignmentId, teacherId);
    const source = await tx.assignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: teacherAssignmentInclude,
    });
    if (
      classroomId
        ? !canCopyHistoricalAssignment(source)
        : source.status !== "REVOKED" || source.classroom.status !== "ACTIVE"
    )
      throw new AssignmentOperationError(
        "仅可复制已开放且已截止或转入历史的作业",
      );
    const targetId = classroomId ?? source.classroomId;
    await tx.$queryRaw`SELECT id FROM "Classroom" WHERE id = ${targetId} AND "teacherId" = ${teacherId} FOR SHARE`;
    const target = await tx.classroom.findFirst({
      where: { ...assignmentEditorClassroomWhere(teacherId), id: targetId },
      select: { id: true },
    });
    if (!target) throw new ResourceNotFoundError("班级不存在");
    const existing = await tx.assignment.findUnique({
      where: { id },
      select: { status: true, deletedAt: true, classroomId: true },
    });
    if (existing) {
      if (
        existing.deletedAt ||
        existing.status !== "DRAFT" ||
        existing.classroomId !== targetId
      )
        throw new AssignmentOperationError("此复制请求已处理，请重新发起");
      return;
    }
    const task = source.submissionTask
      ? assignmentTaskSchema.parse(source.submissionTask)
      : undefined;
    await createDraftInTransaction(
      tx,
      teacherId,
      {
        category: source.category,
        classroomId: targetId,
        title: options?.preserveTitle
          ? source.title
          : `${source.title.slice(0, 116)}（副本）`,
        description: source.description ?? "",
        allowResubmission: source.allowResubmission,
        allowPaperReview: source.allowPaperReview ?? false,
        allowAttachments: source.allowAttachments,
        submissionTask: task,
        objectiveCodes: source.courseObjectives.map(
          (item) => item.objectiveCode,
        ),
        questions: task
          ? []
          : source.questions.map((question) => ({
              questionId: question.questionId,
              sortOrder: question.sortOrder,
              points: question.points.toNumber(),
            })),
      },
      id,
    );
  }, "复制请求发生冲突，请重试");
  return { assignmentId: id };
}

export async function copyRevokedAssignment(
  teacherId: string,
  assignmentId: string,
  requestId: string,
  options?: { preserveTitle?: boolean },
) {
  return {
    action: "COPY_REVOKED" as const,
    ...(await copyHistoricalAssignment(
      teacherId,
      assignmentId,
      requestId,
      undefined,
      options,
    )),
  };
}

export async function createDraftAssignment(
  teacherId: string,
  input: AssignmentUpsertData,
): Promise<TeacherAssignmentView> {
  const assignmentId = await prisma.$transaction((transaction) =>
    createDraftInTransaction(transaction, teacherId, input),
  );
  return getTeacherAssignment(teacherId, assignmentId);
}

export async function updateDraftAssignment(
  teacherId: string,
  assignmentId: string,
  input: AssignmentUpsertData,
): Promise<TeacherAssignmentView> {
  await runAssignmentSerializable(async (transaction) => {
    await lockAssignmentLifecycle(transaction, assignmentId, teacherId);
    const assignment = await transaction.assignment.findUnique({
      where: { id: assignmentId },
      select: { teacherId: true, status: true },
    });
    assertDraftAssignment(teacherId, assignment);
    const totalPoints = await replaceQuestionSnapshots(
      transaction,
      assignmentId,
      teacherId,
      input,
    );
    await transaction.assignment.update({
      where: { id: assignmentId },
      data: {
        classroomId: input.classroomId,
        ...(input.category ? { category: input.category } : {}),
        title: input.title,
        description: input.description || null,
        allowResubmission: input.allowResubmission,
        autoPublishOnGraded: true,
        allowPaperReview: input.allowPaperReview ?? false,
        allowAttachments: input.allowAttachments ?? false,
        submissionTask: input.submissionTask ?? Prisma.DbNull,
        publishedAt: input.publishedAt,
        dueAt: input.dueAt,
        totalPoints,
      },
    });
    await replaceAssignmentCourseObjectives(
      transaction,
      assignmentId,
      input.classroomId,
      input.objectiveCodes,
    );
  }, "作业已被其他操作更新，请刷新后重试");
  return getTeacherAssignment(teacherId, assignmentId);
}

/**
 * 一次编辑、一次提交，把同一份内容写入同批的全部草稿。
 * 单班作业（无 batchId）直接回退到原有单条更新，行为保持不变。
 */
export async function updateDraftAssignmentBatch(
  teacherId: string,
  assignmentId: string,
  input: AssignmentUpsertData,
  options: { applyToBatch?: boolean } = {},
): Promise<{ primary: TeacherAssignmentView; updatedIds: string[] }> {
  const applyToBatch = options.applyToBatch ?? true;
  const current = await prisma.assignment.findFirst({
    where: { id: assignmentId, teacherId, deletedAt: null },
    select: { batchId: true },
  });
  if (!applyToBatch || !current?.batchId) {
    const primary = await updateDraftAssignment(teacherId, assignmentId, input);
    return { primary, updatedIds: [assignmentId] };
  }
  const batchId = current.batchId;
  const updatedIds = await runAssignmentSerializable(async (transaction) => {
    await lockAssignmentLifecycle(transaction, assignmentId, teacherId);
    const targets = await transaction.assignment.findMany({
      where: {
        teacherId,
        batchId,
        status: AssignmentStatus.DRAFT,
        deletedAt: null,
      },
      select: { id: true, classroomId: true },
      orderBy: [{ id: "asc" }],
    });
    if (!targets.length)
      throw new AssignmentOperationError("同批作业都已发布，无法继续编辑", 409);
    for (const target of targets) {
      await lockAssignmentLifecycle(transaction, target.id, teacherId);
      const totalPoints = await replaceQuestionSnapshots(
        transaction,
        target.id,
        teacherId,
        { ...input, classroomId: target.classroomId },
      );
      await transaction.assignment.update({
        where: { id: target.id },
        data: {
          ...(input.category ? { category: input.category } : {}),
          title: input.title,
          description: input.description || null,
          allowResubmission: input.allowResubmission,
          autoPublishOnGraded: true,
          allowPaperReview: input.allowPaperReview ?? false,
          allowAttachments: input.allowAttachments ?? false,
          submissionTask: input.submissionTask ?? Prisma.DbNull,
          publishedAt: input.publishedAt,
          dueAt: input.dueAt,
          totalPoints,
        },
      });
      await replaceAssignmentCourseObjectives(
        transaction,
        target.id,
        target.classroomId,
        input.objectiveCodes,
      );
    }
    return targets.map((target) => target.id);
  }, "同批作业正在保存，请使用原请求重试");
  return {
    primary: await getTeacherAssignment(teacherId, assignmentId),
    updatedIds,
  };
}

export async function publishInTransaction(
  transaction: Prisma.TransactionClient,
  teacherId: string,
  assignmentId: string,
) {
  const now = new Date();

  const assignment = await transaction.assignment.findUnique({
    where: { id: assignmentId },
    include: {
      teacher: {
        select: {
          email: true,
          profile: { select: { displayName: true } },
        },
      },
      classroom: {
        select: {
          status: true,
          courseId: true,
          memberships: {
            where: {
              status: MembershipStatus.ACTIVE,
              student: {
                role: Role.STUDENT,
                status: UserStatus.ACTIVE,
              },
            },
            select: { studentId: true },
          },
        },
      },
      questions: {
        orderBy: { sortOrder: "asc" },
        select: { questionId: true, sortOrder: true, points: true },
      },
    },
  });
  if (
    !assignment ||
    assignment.teacherId !== teacherId ||
    assignment.deletedAt
  ) {
    throw new ResourceNotFoundError("作业不存在");
  }
  if (assignment.status === AssignmentStatus.PUBLISHED) return;
  assertDraftAssignment(teacherId, assignment);
  if (assignment.questions.length === 0) {
    throw new AssignmentOperationError("发布作业前至少需要选择一道题", 400);
  }
  if (!assignment.publishedAt || !assignment.dueAt) {
    throw new AssignmentOperationError("发布时间和截止时间不能为空", 400);
  }
  if (assignment.dueAt <= assignment.publishedAt || assignment.dueAt <= now) {
    throw new AssignmentOperationError(
      "截止时间必须晚于发布时间和当前时间",
      400,
    );
  }
  const task = assignment.submissionTask
    ? assignmentTaskSchema.parse(assignment.submissionTask)
    : undefined;
  await validateAssignmentResourceFiles(
    transaction,
    teacherId,
    assignment.classroom.courseId,
    task?.resourceFileIds ?? [],
  );
  const snapshotInput: AssignmentUpsertData = {
    category: assignment.category,
    title: assignment.title,
    description: assignment.description ?? "",
    classroomId: assignment.classroomId,
    publishedAt: assignment.publishedAt,
    dueAt: assignment.dueAt,
    allowResubmission: assignment.allowResubmission,
    questions: assignment.questions.map((question) => ({
      questionId: question.questionId,
      sortOrder: question.sortOrder,
      points: question.points.toNumber(),
    })),
  };
  const totalPoints = await replaceQuestionSnapshots(
    transaction,
    assignmentId,
    teacherId,
    snapshotInput,
  );
  await freezeAssignmentQuestionConcepts(
    transaction,
    assignmentId,
    assignment.classroom.courseId,
  );
  await freezeAssignmentProgrammingConfigs(transaction, assignmentId, {
    allowPointScaling: true,
  });
  await transaction.assignment.update({
    where: { id: assignmentId },
    data: {
      status: AssignmentStatus.PUBLISHED,
      totalPoints,
      ...(!assignment.examSessionId && {
        allowPaperReview: assignment.allowPaperReview ?? false,
        autoPublishOnGraded: true,
      }),
    },
  });
  await notifyAssignmentPublished(
    {
      assignmentId: assignment.id,
      assignmentTitle: assignment.title,
      publicationKey: randomUUID(),
      teacherName:
        assignment.teacher.profile?.displayName ??
        assignment.teacher.email ??
        "",
      dueAt: assignment.dueAt,
      recipientIds: assignment.classroom.memberships.map(
        (membership) => membership.studentId,
      ),
    },
    transaction,
  );
}

export async function publishAssignment(
  teacherId: string,
  assignmentId: string,
): Promise<TeacherAssignmentView> {
  await runAssignmentSerializable(async (transaction) => {
    await lockAssignmentLifecycle(transaction, assignmentId, teacherId);
    await publishInTransaction(transaction, teacherId, assignmentId);
  }, "作业发布状态已发生变化，请刷新后重试");
  return getTeacherAssignment(teacherId, assignmentId);
}

/**
 * 一次发布同批全部草稿。单班作业回退到原有发布流程。
 */
export async function publishAssignmentBatch(
  teacherId: string,
  assignmentId: string,
): Promise<{ primary: TeacherAssignmentView; publishedIds: string[] }> {
  const current = await prisma.assignment.findFirst({
    where: { id: assignmentId, teacherId, deletedAt: null },
    select: { batchId: true },
  });
  if (!current?.batchId) {
    const primary = await publishAssignment(teacherId, assignmentId);
    return { primary, publishedIds: [assignmentId] };
  }
  const batchId = current.batchId;
  const publishedIds = await runAssignmentSerializable(async (transaction) => {
    await lockAssignmentLifecycle(transaction, assignmentId, teacherId);
    const drafts = await transaction.assignment.findMany({
      where: {
        teacherId,
        batchId,
        status: AssignmentStatus.DRAFT,
        deletedAt: null,
      },
      select: { id: true },
      orderBy: [{ id: "asc" }],
    });
    if (!drafts.length)
      throw new AssignmentOperationError("同批作业已发布，请刷新后查看", 409);
    for (const draft of drafts)
      await publishInTransaction(transaction, teacherId, draft.id);
    return drafts.map((draft) => draft.id);
  }, "同批作业正在发布，请使用原请求重试");
  return {
    primary: await getTeacherAssignment(teacherId, assignmentId),
    publishedIds,
  };
}

export {
  listStudentAssignments,
  listStudentAssignmentPage,
  listStudentPendingAssignments,
  studentAssignmentActionContexts,
} from "./student-list";

async function requireStudentAssignment(
  studentId: string,
  assignmentId: string,
) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId, deletedAt: null },
    include: {
      classroom: {
        select: {
          status: true,
          name: true,
          memberships: {
            where: { studentId },
            select: { status: true },
          },
        },
      },
      questions: {
        orderBy: { sortOrder: "asc" },
        select: studentQuestionSelect,
      },
      submissions: {
        where: { studentId, status: { not: SubmissionStatus.WITHDRAWN } },
        orderBy: { attemptNumber: "desc" },
        // 详情页要展示「第几次 / 什么时候交 / 什么状态 / 多少分」，
        // 只给三个字段时那张卡只能渲染成"第 N 次提交 → 查看结果"的空壳。
        select: {
          id: true,
          status: true,
          attemptNumber: true,
          submittedAt: true,
          score: true,
          maxScore: true,
        },
      },
      /*
       * 考试同样是 Assignment，靠 examSessionId 关联 ExamSession。
       * 详情页需要知道"这是不是一场考试"，才能把「提交历史与成绩」换成考试信息，
       * 否则待开始的考试会显示一张永远为空的提交历史。
       */
      examSession: {
        select: {
          id: true,
          title: true,
          type: true,
          startsAt: true,
          endsAt: true,
          allowedSwitches: true,
          allowedAttempts: true,
          autoSubmitOnExit: true,
          cancelledAt: true,
        },
      },
    },
  });
  if (!assignment) throw new ResourceNotFoundError("作业不存在");
  assertActiveMembership(assignment.classroom.memberships[0] ?? null);
  assertAssignmentIsVisible(assignment, new Date(), true);
  return assignment;
}

export async function getStudentAssignment(
  studentId: string,
  assignmentId: string,
) {
  const assignment = await requireStudentAssignment(studentId, assignmentId);
  const work = await readStudentWorkAccess(assignmentId, studentId);
  const exam = assignment.examSession;
  const examAttempts = exam
    ? examAttemptAvailability(exam.allowedAttempts, assignment.submissions)
    : null;
  const examExhausted =
    examAttempts?.remainingAttempts === 0 && !examAttempts.hasInProgress;
  const paperHidden =
    assignment.allowPaperReview === false &&
    assignment.submissions.some((item) => item.status !== "IN_PROGRESS") &&
    !assignment.submissions.some((item) => item.status === "IN_PROGRESS");
  return {
    paperHidden,
    questionCount: assignment.questions.length,
    id: assignment.id,
    title: assignment.title,
    description: paperHidden ? "" : (assignment.description ?? ""),
    classroomName: assignment.classroom.name,
    totalPoints: assignment.totalPoints.toNumber(),
    publishedAt: assignment.publishedAt,
    dueAt: assignment.dueAt,
    allowResubmission: assignment.allowResubmission,
    isExpired: !work.canWrite,
    canWrite:
      work.canWrite &&
      (exam
        ? !exam.cancelledAt && !examExhausted
        : Boolean(work.grant) ||
          assignment.allowResubmission ||
          assignment.submissions.every(
            (item) => item.status === SubmissionStatus.IN_PROGRESS,
          )),
    writeBlockedReason: exam?.cancelledAt
      ? "本场考试已取消"
      : examExhausted
        ? "无剩余考试机会"
        : work.reason,
    effectiveDueAt: work.dueAt,
    makeupKind: work.grant?.kind ?? null,
    exam: assignment.examSession
      ? {
          id: assignment.examSession.id,
          title: assignment.examSession.title,
          type: assignment.examSession.type,
          startsAt: assignment.examSession.startsAt,
          endsAt: assignment.examSession.endsAt,
          allowedSwitches: assignment.examSession.allowedSwitches,
          allowedAttempts: assignment.examSession.allowedAttempts,
          autoSubmitOnExit: assignment.examSession.autoSubmitOnExit,
          remainingAttempts: examAttempts?.remainingAttempts ?? 0,
          cancelledAt: assignment.examSession.cancelledAt,
        }
      : null,
    questions: paperHidden
      ? []
      : assignment.questions.map((question) => ({
          id: question.id,
          title: question.titleSnapshot,
          content: question.contentSnapshot,
          type: question.typeSnapshot,
          sortOrder: question.sortOrder,
          points: question.points.toNumber(),
          images: question.examImages.map((image) => ({
            id: image.id,
            url: `/api/assignment-question-images/${image.id}`,
          })),
          options: question.optionSnapshots.map((option) => ({
            id: option.id,
            label: option.labelSnapshot,
            content: option.contentSnapshot,
            sortOrder: option.sortOrder,
          })),
        })),
    attempts: assignment.submissions.map((submission) => ({
      ...submission,
      score:
        submission.status === SubmissionStatus.PUBLISHED
          ? submission.score
          : null,
    })),
  };
}

async function createAttempt(
  studentId: string,
  assignmentId: string,
  idempotencyKey: string,
) {
  return runAssignmentSerializable(async (transaction) => {
    const keyed = await transaction.submission.findUnique({
      where: { idempotencyKey },
      select: { id: true, studentId: true, assignmentId: true },
    });
    const assignment = await transaction.assignment.findUnique({
      where: { id: assignmentId },
      include: {
        classroom: {
          select: {
            status: true,
            memberships: {
              where: { studentId },
              select: { status: true },
            },
          },
        },
        submissions: {
          where: { studentId, status: { not: SubmissionStatus.WITHDRAWN } },
          orderBy: { attemptNumber: "desc" },
          select: { id: true, status: true, attemptNumber: true },
        },
        examSession: { select: { cancelledAt: true, allowedAttempts: true } },
      },
    });
    if (!assignment) throw new ResourceNotFoundError("作业不存在");
    assertActiveMembership(assignment.classroom.memberships[0] ?? null);
    const work = await assertStudentWorkAccess(
      transaction,
      assignmentId,
      studentId,
    );
    await assertClassroomWorkAllowed(transaction, assignment.classroomId);
    if (keyed) {
      if (
        keyed.studentId !== studentId ||
        keyed.assignmentId !== assignmentId
      ) {
        throw new AssignmentOperationError("幂等键已被其他作答使用", 409);
      }
      return keyed.id;
    }

    const submittedCount = assignment.submissions.filter(
      (item) => item.status !== SubmissionStatus.IN_PROGRESS,
    ).length;
    if (!assignment.examSession && !work.grant)
      assertCanStartAttempt(assignment.allowResubmission, submittedCount);
    if (assignment.examSession?.cancelledAt)
      throw new AssignmentOperationError("本场考试已取消", 409);
    const inProgress = assignment.submissions.find(
      (item) => item.status === SubmissionStatus.IN_PROGRESS,
    );
    if (inProgress) {
      if (work.grant)
        await bindMakeupDraft(transaction, work.grant.id, inProgress.id);
      return inProgress.id;
    }
    if (
      assignment.examSession &&
      examAttemptAvailability(
        assignment.examSession.allowedAttempts,
        assignment.submissions,
      ).remainingAttempts === 0
    )
      throw new AssignmentOperationError("无剩余考试机会", 409);
    const sequence = await transaction.submission.aggregate({
      where: { assignmentId, studentId },
      _max: { attemptNumber: true },
    });
    const attemptNumber = (sequence._max.attemptNumber ?? 0) + 1;
    const submission = await transaction.submission.create({
      data: {
        assignmentId,
        studentId,
        attemptNumber,
        idempotencyKey,
      },
      select: { id: true },
    });
    if (work.grant)
      await bindMakeupDraft(transaction, work.grant.id, submission.id);
    return submission.id;
  }, "开始作答发生并发冲突，请重试");
}

export async function startOrResumeAttempt(
  studentId: string,
  assignmentId: string,
  idempotencyKey: string,
) {
  try {
    const submissionId = await createAttempt(
      studentId,
      assignmentId,
      idempotencyKey,
    );
    return getStudentSubmissionDraft(studentId, submissionId);
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    ) {
      const existing = await prisma.submission.findFirst({
        where: {
          assignmentId,
          studentId,
          OR: [{ idempotencyKey }, { status: SubmissionStatus.IN_PROGRESS }],
        },
        select: { id: true },
      });
      if (existing) return getStudentSubmissionDraft(studentId, existing.id);
    }
    throw error;
  }
}

const submissionDraftInclude = {
  assignment: {
    include: {
      classroom: {
        select: {
          status: true,
          courseId: true,
          memberships: {
            select: { studentId: true, status: true },
          },
        },
      },
      questions: {
        orderBy: { sortOrder: "asc" as const },
        select: studentQuestionSelect,
      },
    },
  },
  answers: {
    include: {
      selectedOptions: {
        select: { assignmentQuestionOptionId: true },
      },
    },
  },
} satisfies Prisma.SubmissionInclude;

export async function getStudentSubmissionDraft(
  studentId: string,
  submissionId: string,
) {
  const submission = await prisma.submission.findFirst({
    where: { id: submissionId, studentId, assignment: { deletedAt: null } },
    include: submissionDraftInclude,
  });
  if (!submission) throw new ResourceNotFoundError("作答记录不存在");
  const membership = submission.assignment.classroom.memberships.find(
    (item) => item.studentId === studentId,
  );
  assertActiveMembership(membership ?? null);
  if (submission.assignment.status === "REVOKED")
    throw new AssignmentRevokedError();
  assertAssignmentIsVisible(submission.assignment, new Date(), true);
  const work = await readStudentWorkAccess(
    submission.assignmentId,
    studentId,
    submission.id,
  );
  const hideDraft =
    submission.status !== "IN_PROGRESS" &&
    submission.assignment.allowPaperReview === false;
  return {
    id: submission.id,
    assignmentId: submission.assignmentId,
    assignmentTitle: submission.assignment.title,
    allowAttachments: submission.assignment.allowAttachments,
    attemptNumber: submission.attemptNumber,
    status: submission.status,
    version: submission.saveVersion,
    lastSavedAt: submission.lastSavedAt,
    examSessionId: submission.assignment.examSessionId,
    dueAt: work.dueAt,
    serverNow: new Date(),
    canWrite: submission.status === "IN_PROGRESS" && work.canWrite,
    writeBlockedReason: work.reason,
    makeupKind: work.grant?.kind ?? null,
    questions: hideDraft
      ? []
      : submission.assignment.questions.map((question) => ({
          id: question.id,
          title: question.titleSnapshot,
          content: question.contentSnapshot,
          type: question.typeSnapshot,
          sortOrder: question.sortOrder,
          points: question.points.toNumber(),
          programming: question.programmingConfigSnapshot?.configRevision
            .testCases.length
            ? {
                language: judgeLanguage(
                  question.programmingConfigSnapshot.configRevision
                    .executorRuleVersion,
                ),
                samples:
                  question.programmingConfigSnapshot.configRevision.testCases,
              }
            : null,
          images: question.examImages.map((image) => ({
            id: image.id,
            url: `/api/assignment-question-images/${image.id}`,
          })),
          options: question.optionSnapshots.map((option) => ({
            id: option.id,
            label: option.labelSnapshot,
            content: option.contentSnapshot,
            sortOrder: option.sortOrder,
          })),
        })),
    answers: hideDraft
      ? []
      : submission.answers.map((answer) => ({
          assignmentQuestionId: answer.assignmentQuestionId,
          textAnswer: answer.textAnswer,
          booleanAnswer: answer.booleanAnswer,
          optionIds: answer.selectedOptions.map(
            (selection) => selection.assignmentQuestionOptionId,
          ),
          responseTimeMs: answer.responseTimeMs,
        })),
  };
}

function validateAnswerShape(
  question: {
    id: string;
    typeSnapshot: QuestionType;
    optionSnapshots: Array<{ id: string }>;
  },
  answer: SavedAnswerInput,
): void {
  if (answer.kind === "EMPTY") return;
  const expectedKind =
    question.typeSnapshot === QuestionType.SINGLE_CHOICE ||
    question.typeSnapshot === QuestionType.MULTIPLE_CHOICE
      ? "CHOICE"
      : question.typeSnapshot === QuestionType.TRUE_FALSE
        ? "BOOLEAN"
        : question.typeSnapshot === QuestionType.PYTHON_PROGRAMMING
          ? "CODE"
          : "TEXT";
  if (answer.kind !== expectedKind) {
    throw new AssignmentOperationError("答案类型与题型不匹配", 400);
  }
  if (answer.kind === "CHOICE") {
    if (
      question.typeSnapshot === QuestionType.SINGLE_CHOICE &&
      answer.optionIds.length > 1
    ) {
      throw new AssignmentOperationError("单选题只能选择一个选项", 400);
    }
    const validIds = new Set(
      question.optionSnapshots.map((option) => option.id),
    );
    if (answer.optionIds.some((optionId) => !validIds.has(optionId))) {
      throw new AssignmentOperationError("答案包含不属于该题的选项", 400);
    }
  }
}

export async function saveStudentAnswers(
  studentId: string,
  submissionId: string,
  input: AutosaveAnswersData,
  tx?: Prisma.TransactionClient,
) {
  const now = new Date();
  const save = async (transaction: Prisma.TransactionClient) => {
    const submission = await transaction.submission.findFirst({
      where: { id: submissionId, studentId },
      include: {
        assignment: {
          include: {
            classroom: {
              select: {
                status: true,
                memberships: {
                  where: { studentId },
                  select: { status: true },
                },
              },
            },
          },
        },
      },
    });
    if (!submission) throw new ResourceNotFoundError("作答记录不存在");
    assertActiveMembership(
      submission.assignment.classroom.memberships[0] ?? null,
    );
    await assertStudentWorkAccess(
      transaction,
      submission.assignmentId,
      studentId,
      submissionId,
    );
    await assertClassroomWorkAllowed(
      transaction,
      submission.assignment.classroomId,
    );
    if (submission.status !== SubmissionStatus.IN_PROGRESS) {
      throw new AssignmentOperationError("该作答已经提交，不能继续修改");
    }

    const answerQuestionIds = input.answers.map(
      (answer) => answer.assignmentQuestionId,
    );
    if (new Set(answerQuestionIds).size !== answerQuestionIds.length) {
      throw new AssignmentOperationError("同一道题不能重复保存", 400);
    }
    const questions = await transaction.assignmentQuestion.findMany({
      where: {
        assignmentId: submission.assignmentId,
        id: { in: answerQuestionIds },
      },
      include: { optionSnapshots: { select: { id: true } } },
    });
    if (questions.length !== answerQuestionIds.length) {
      throw new AssignmentOperationError("答案包含不属于该作业的题目", 400);
    }
    const questionMap = new Map(
      questions.map((question) => [question.id, question]),
    );
    for (const answer of input.answers) {
      const question = questionMap.get(answer.assignmentQuestionId);
      if (!question) {
        throw new AssignmentOperationError("作业题目不存在", 400);
      }
      validateAnswerShape(question, answer);
    }

    const versionUpdate = await transaction.submission.updateMany({
      where: {
        id: submissionId,
        studentId,
        status: SubmissionStatus.IN_PROGRESS,
        saveVersion: input.version,
      },
      data: { saveVersion: { increment: 1 }, lastSavedAt: now },
    });
    if (versionUpdate.count !== 1) {
      throw new AssignmentOperationError(
        "答案已在其他页面更新，请刷新后重试",
        409,
      );
    }

    for (const answer of input.answers) {
      const question = questionMap.get(answer.assignmentQuestionId);
      if (!question) continue;
      if (answer.kind === "EMPTY") {
        if (answer.responseTimeMs === undefined) {
          await transaction.studentAnswer.deleteMany({
            where: {
              submissionId,
              assignmentQuestionId: answer.assignmentQuestionId,
            },
          });
        } else {
          const persisted = await transaction.studentAnswer.upsert({
            where: {
              submissionId_assignmentQuestionId: {
                submissionId,
                assignmentQuestionId: answer.assignmentQuestionId,
              },
            },
            update: {
              textAnswer: null,
              booleanAnswer: null,
              responseTimeMs: answer.responseTimeMs,
              gradingStatus: GradingStatus.UNGRADED,
              score: null,
              isCorrect: null,
              gradedAt: null,
            },
            create: {
              submissionId,
              assignmentQuestionId: answer.assignmentQuestionId,
              responseTimeMs: answer.responseTimeMs,
              maxScore: question.points,
            },
            select: { id: true },
          });
          await transaction.studentAnswerOption.deleteMany({
            where: { studentAnswerId: persisted.id },
          });
        }
        continue;
      }
      const persisted = await transaction.studentAnswer.upsert({
        where: {
          submissionId_assignmentQuestionId: {
            submissionId,
            assignmentQuestionId: answer.assignmentQuestionId,
          },
        },
        update: {
          textAnswer:
            answer.kind === "TEXT" || answer.kind === "CODE"
              ? answer.value
              : null,
          booleanAnswer: answer.kind === "BOOLEAN" ? answer.value : null,
          responseTimeMs: answer.responseTimeMs,
          gradingStatus: GradingStatus.UNGRADED,
          score: null,
          isCorrect: null,
          gradedAt: null,
        },
        create: {
          submissionId,
          assignmentQuestionId: answer.assignmentQuestionId,
          textAnswer:
            answer.kind === "TEXT" || answer.kind === "CODE"
              ? answer.value
              : null,
          booleanAnswer: answer.kind === "BOOLEAN" ? answer.value : null,
          responseTimeMs: answer.responseTimeMs,
          maxScore: question.points,
        },
        select: { id: true },
      });
      await transaction.studentAnswerOption.deleteMany({
        where: { studentAnswerId: persisted.id },
      });
      if (answer.kind === "CHOICE" && answer.optionIds.length > 0) {
        await transaction.studentAnswerOption.createMany({
          data: answer.optionIds.map((assignmentQuestionOptionId) => ({
            studentAnswerId: persisted.id,
            assignmentQuestionOptionId,
          })),
        });
      }
    }
    return { version: input.version + 1, lastSavedAt: now };
  };
  return tx ? save(tx) : prisma.$transaction(save);
}

const gradingSubmissionInclude = {
  attachments: {
    where: { deletedAt: null },
    select: { assignmentQuestionId: true },
  },
  assignment: {
    include: {
      examSession: { select: { type: true } },
      classroom: {
        select: {
          status: true,
          courseId: true,
          memberships: {
            select: { studentId: true, status: true },
          },
        },
      },
      questions: {
        orderBy: { sortOrder: "asc" as const },
        include: {
          optionSnapshots: {
            select: { id: true, isCorrectSnapshot: true },
          },
        },
      },
    },
  },
  answers: {
    include: {
      selectedOptions: {
        select: { assignmentQuestionOptionId: true },
      },
    },
  },
} satisfies Prisma.SubmissionInclude;

export async function submitStudentAssignment(
  studentId: string,
  submissionId: string,
  mode: "STUDENT" | "EXAM_AUTO" | "EXAM_EXIT" = "STUDENT",
  exitAnswers?: AutosaveAnswersData,
): Promise<SubmissionResultView> {
  const completed = await runAssignmentSerializable(
    async (transaction) => {
      const submission = await transaction.submission.findFirst({
        where: { id: submissionId, studentId, assignment: { deletedAt: null } },
        include: gradingSubmissionInclude,
      });
      if (!submission) throw new ResourceNotFoundError("作答记录不存在");
      if (mode !== "STUDENT" && !submission.assignment.examSessionId)
        throw new ResourceNotFoundError("考试作答不存在");
      if (submission.status !== SubmissionStatus.IN_PROGRESS) return;
      const membership = submission.assignment.classroom.memberships.find(
        (item) => item.studentId === studentId,
      );
      if (mode === "STUDENT") assertActiveMembership(membership ?? null);
      const work =
        mode === "STUDENT"
          ? await assertStudentWorkAccess(
              transaction,
              submission.assignmentId,
              studentId,
              submissionId,
            )
          : { grant: null };
      const now = new Date();
      let examSubmissionReason: ExamSubmissionReason | null = submission
        .assignment.examSessionId
        ? "MANUAL"
        : null;
      if (mode !== "STUDENT") {
        const exam = await transaction.examSession.findFirst({
          where: {
            assignments: { some: { id: submission.assignmentId } },
            cancelledAt: null,
          },
        });
        if (!exam) throw new ResourceNotFoundError("考试作答不存在");
        if (mode === "EXAM_EXIT" && !exam.autoSubmitOnExit)
          throw new AssignmentOperationError("本场考试未启用退出自动交卷", 409);
        if (now >= exam.endsAt) {
          examSubmissionReason = "TIME_UP";
        } else if (mode === "EXAM_EXIT") {
          await assertStudentWorkAccess(
            transaction,
            submission.assignmentId,
            studentId,
            submissionId,
          );
          examSubmissionReason = "PAGE_EXIT";
          if (exitAnswers && exitAnswers.version === submission.saveVersion) {
            await saveStudentAnswers(
              studentId,
              submissionId,
              exitAnswers,
              transaction,
            );
            submission.answers = await transaction.studentAnswer.findMany({
              where: { submissionId },
              include: gradingSubmissionInclude.answers.include,
            });
          }
        } else {
          const switches = await transaction.examSwitchEvent.count({
            where: { submissionId, kind: { in: [...countedExamSwitchKinds] } },
          });
          if (switches <= exam.allowedSwitches)
            throw new AssignmentOperationError("尚未达到考试自动交卷条件", 409);
          examSubmissionReason = "SWITCH_LIMIT";
        }
      } else {
        await assertClassroomWorkAllowed(
          transaction,
          submission.assignment.classroomId,
        );
        if (
          submission.assignment.examSessionId &&
          submission.assignment.dueAt &&
          new Date() >= submission.assignment.dueAt
        )
          throw new AssignmentOperationError("考试时间已到，等待自动收卷", 409);
      }
      const claimed = await transaction.submission.updateMany({
        where: {
          id: submissionId,
          studentId,
          status: SubmissionStatus.IN_PROGRESS,
        },
        data: {
          status: SubmissionStatus.SUBMITTED,
          submittedAt: now,
          examSubmissionReason,
        },
      });
      if (claimed.count !== 1) return;
      if (work.grant) {
        const consumed = await transaction.assignmentMakeupGrant.updateMany({
          where: {
            id: work.grant.id,
            status: "ACTIVE",
            expiresAt: { gt: now },
            submissionId,
          },
          data: { status: "USED", usedAt: now },
        });
        if (consumed.count !== 1)
          throw new AssignmentOperationError(
            "补交授权已失效，请刷新后重试",
            409,
          );
      }

      const answerMap = new Map(
        submission.answers.map((answer) => [
          answer.assignmentQuestionId,
          answer,
        ]),
      );
      const individual = usesIndividualGrading(submission.assignment);
      const attached = new Set(
        submission.attachments.map((a) => a.assignmentQuestionId),
      );

      const answerIds: string[] = [];
      for (const question of submission.assignment.questions) {
        const currentAnswer = answerMap.get(question.id);
        const savedInput = savedAnswerInput(
          { id: question.id, type: question.typeSnapshot },
          currentAnswer,
        );
        const result = gradeAnswer(
          {
            type: question.typeSnapshot,
            points: question.points.toNumber(),
            correctBoolean: question.correctBooleanSnapshot,
            acceptableAnswers: question.acceptableAnswersSnapshot,
            isCaseSensitive: question.isCaseSensitiveSnapshot,
            options: question.optionSnapshots.map((option) => ({
              id: option.id,
              isCorrect: option.isCorrectSnapshot,
            })),
          },
          savedInput,
        );
        const shortText =
          individual &&
          question.typeSnapshot === "SHORT_ANSWER" &&
          !attached.has(question.id);
        const empty = !currentAnswer?.textAnswer?.trim();
        if (shortText && empty) {
          result.gradingStatus = GradingStatus.AUTO_GRADED;
          result.score = 0;
          result.isCorrect = false;
        }
        const persisted = await transaction.studentAnswer.upsert({
          where: {
            submissionId_assignmentQuestionId: {
              submissionId,
              assignmentQuestionId: question.id,
            },
          },
          update: {
            gradingStatus: result.gradingStatus,
            score: result.score,
            maxScore: question.points,
            isCorrect: result.isCorrect,
            gradedAt:
              result.gradingStatus === GradingStatus.AUTO_GRADED ? now : null,
          },
          create: {
            submissionId,
            assignmentQuestionId: question.id,
            maxScore: question.points,
            gradingStatus: result.gradingStatus,
            score: result.score,
            isCorrect: result.isCorrect,
            gradedAt:
              result.gradingStatus === GradingStatus.AUTO_GRADED ? now : null,
          },
          select: { id: true },
        });
        answerIds.push(persisted.id);
        if (shortText && !empty && question.referenceAnswerSnapshot?.trim()) {
          await enqueueShortAnswerGrading(
            transaction,
            persisted.id,
            studentId,
            submission.assignment.classroom.courseId,
          );
        }
        if (question.typeSnapshot === QuestionType.PYTHON_PROGRAMMING) {
          await createFormalProgrammingAttempt(transaction, {
            studentAnswerId: persisted.id,
            assignmentQuestionId: question.id,
            studentId,
            sourceCode: currentAnswer?.textAnswer ?? "",
            courseId: submission.assignment.classroom.courseId,
          });
        }
        if (result.isCorrect === false) {
          await transaction.wrongQuestion.upsert({
            where: { studentAnswerId: persisted.id },
            update: { isResolved: false },
            create: {
              studentId,
              studentAnswerId: persisted.id,
              assignmentQuestionId: question.id,
            },
          });
        }
      }
      await recomputeSubmission(transaction, submissionId, now);
      await appendAssessmentLearningEventsAndProjectEvidence(
        transaction,
        answerIds,
      );
      return { teacherId: submission.assignment.teacherId };
    },
    "提交状态已发生变化，请刷新后重试",
    30_000,
  );
  if (completed) notifyWorkspace(completed.teacherId);

  return getStudentSubmissionResult(studentId, submissionId);
}

export async function getStudentSubmissionResult(
  studentId: string,
  submissionId: string,
  reviewQuestionNumber?: number,
): Promise<SubmissionResultView> {
  const submission = await prisma.submission.findFirst({
    where: {
      id: submissionId,
      studentId,
      assignment: { deletedAt: null },
      status: {
        in: [
          SubmissionStatus.SUBMITTED,
          SubmissionStatus.PENDING_REVIEW,
          SubmissionStatus.GRADED,
          SubmissionStatus.PUBLISHED,
        ],
      },
    },
    include: {
      assignment: {
        select: {
          title: true,
          status: true,
          examSessionId: true,
          allowPaperReview: true,
          _count: { select: { questions: true } },
          totalPoints: true,
          classroom: {
            select: {
              memberships: {
                where: { studentId, status: "ACTIVE" },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      },
      attachments: {
        where: { deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          assignmentQuestionId: true,
          originalName: true,
          sizeBytes: true,
        },
      },
      answers: {
        orderBy: { assignmentQuestion: { sortOrder: "asc" } },
        include: {
          programmingAttempts: {
            where: { kind: "FORMAL_JUDGE" },
            orderBy: { revisionNumber: "desc" },
            take: 1,
            select: { id: true, assignmentQuestionId: true, status: true },
          },
          selectedOptions: {
            orderBy: { assignmentQuestionOption: { sortOrder: "asc" } },
            select: {
              assignmentQuestionOption: {
                select: {
                  labelSnapshot: true,
                  contentSnapshot: true,
                },
              },
            },
          },
          assignmentQuestion: {
            include: {
              examImages: { orderBy: { sortOrder: "asc" } },
              optionSnapshots: { orderBy: { sortOrder: "asc" } },
              knowledgePointSnapshots: {
                orderBy: [{ nameSnapshot: "asc" }, { knowledgePointId: "asc" }],
                select: {
                  knowledgePointId: true,
                  codeSnapshot: true,
                  nameSnapshot: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!submission) throw new ResourceNotFoundError("提交结果不存在");
  if (submission.assignment.status === "REVOKED")
    throw new AssignmentRevokedError();
  // Ownership is established in the query. Leaving a class does not erase personal submitted history.
  // This read path does not grant access to current assignments or allow new work.
  if (submission.status === SubmissionStatus.IN_PROGRESS) {
    throw new AssignmentOperationError("作业尚未提交", 409);
  }
  const isPublished = submission.status === SubmissionStatus.PUBLISHED;
  const paperHidden = submission.assignment.allowPaperReview === false;
  const showSolutions =
    !paperHidden &&
    (isPublished || submission.assignment.allowPaperReview === true);
  const gradingInProgress =
    !isPublished &&
    submission.assignment.allowPaperReview !== null &&
    (submission.answers.some((a) =>
      a.programmingAttempts.some(
        (job) => job.status === "PENDING" || job.status === "RUNNING",
      ),
    ) ||
      !!(await prisma.backgroundJob.findFirst({
        where: {
          type: SHORT_ANSWER_JOB,
          status: { in: ["PENDING", "RUNNING"] },
          idempotencyKey: {
            in: submission.answers
              .filter((a) => a.gradingStatus === "MANUAL_REVIEW_REQUIRED")
              .map((a) => a.id),
          },
        },
        select: { id: true },
      })));
  const answeredQuestions = new Set<string>();
  let missingExamQuestions: SubmissionResultView["submittedAnswers"] = [];
  if (submission.assignment.examSessionId) {
    for (const answer of submission.answers) {
      if (hasRecordedStudentAnswer(answer, answer.selectedOptions.length)) {
        answeredQuestions.add(answer.assignmentQuestionId);
      }
    }
    for (const attachment of submission.attachments) {
      answeredQuestions.add(attachment.assignmentQuestionId);
    }
    if (
      !paperHidden &&
      submission.answers.length < submission.assignment._count.questions
    ) {
      const missing = await prisma.assignmentQuestion.findMany({
        where: {
          assignmentId: submission.assignmentId,
          id: {
            notIn: submission.answers.map(
              ({ assignmentQuestionId }) => assignmentQuestionId,
            ),
          },
        },
        select: {
          id: true,
          titleSnapshot: true,
          contentSnapshot: true,
          typeSnapshot: true,
          sortOrder: true,
          examImages: { select: { id: true }, orderBy: { sortOrder: "asc" } },
        },
      });
      missingExamQuestions = missing.map((question) => ({
        assignmentQuestionId: question.id,
        title: question.titleSnapshot,
        content: question.contentSnapshot,
        images: question.examImages.map(({ id }) => ({
          id,
          url: `/api/assignment-question-images/${id}`,
        })),
        type: question.typeSnapshot,
        sortOrder: question.sortOrder,
        studentAnswer: "未作答",
      }));
    }
  }
  return {
    examReceipt: submission.assignment.examSessionId
      ? {
          reason: submission.examSubmissionReason,
          lastSavedAt: submission.lastSavedAt,
          answeredCount: answeredQuestions.size,
        }
      : null,
    ...(!paperHidden &&
      submission.assignment.examSessionId && {
        examAnswerSheet: {
          examId: submission.assignment.examSessionId,
          totalPoints: submission.assignment.totalPoints.toNumber(),
          answeredQuestionIds: [...answeredQuestions],
          unansweredQuestions: missingExamQuestions,
        },
      }),
    id: submission.id,
    assignmentId: submission.assignmentId,
    assignmentTitle: submission.assignment.title,
    attemptNumber: submission.attemptNumber,
    status: submission.status,
    submittedAt: submission.submittedAt,
    score: isPublished ? decimalNumber(submission.score) : null,
    maxScore: isPublished ? decimalNumber(submission.maxScore) : null,
    percentage: isPublished ? decimalNumber(submission.percentage) : null,
    isPublished,
    paperHidden,
    gradingInProgress,
    submittedAnswers:
      showSolutions || paperHidden
        ? []
        : submission.answers.map((answer) => ({
            assignmentQuestionId: answer.assignmentQuestionId,
            title: answer.assignmentQuestion.titleSnapshot,
            content: answer.assignmentQuestion.contentSnapshot,
            images: answer.assignmentQuestion.examImages.map((image) => ({
              id: image.id,
              url: `/api/assignment-question-images/${image.id}`,
            })),
            type: answer.assignmentQuestion.typeSnapshot,
            sortOrder: answer.assignmentQuestion.sortOrder,
            studentAnswer: formatStudentAnswer(
              answer,
              answer.assignmentQuestion.typeSnapshot,
            ),
          })),
    attachments:
      !paperHidden && submission.assignment.classroom.memberships.length
        ? submission.attachments
        : [],
    programmingAttempts:
      paperHidden || (submission.assignment.examSessionId && !isPublished)
        ? []
        : submission.answers.flatMap((answer) =>
            answer.programmingAttempts.flatMap((attempt) =>
              attempt.assignmentQuestionId
                ? [attempt as typeof attempt & { assignmentQuestionId: string }]
                : [],
            ),
          ),
    answers: showSolutions
      ? submission.answers.map((answer) => ({
          id: answer.id,
          assignmentQuestionId: answer.assignmentQuestionId,
          title: answer.assignmentQuestion.titleSnapshot,
          content: answer.assignmentQuestion.contentSnapshot,
          images: answer.assignmentQuestion.examImages.map((image) => ({
            id: image.id,
            url: `/api/assignment-question-images/${image.id}`,
          })),
          type: answer.assignmentQuestion.typeSnapshot,
          sortOrder: answer.assignmentQuestion.sortOrder,
          score: decimalNumber(answer.score),
          maxScore: answer.maxScore.toNumber(),
          isCorrect: answer.isCorrect,
          gradingStatus: answer.gradingStatus,
          studentAnswer: formatStudentAnswer(
            answer,
            answer.assignmentQuestion.typeSnapshot,
          ),
          correctAnswer: formatCorrectAnswer(answer.assignmentQuestion),
          ...((submission.assignment.allowPaperReview === true ||
            (submission.assignment.examSessionId &&
              answer.assignmentQuestion.sortOrder ===
                reviewQuestionNumber)) && {
            reviewOptions: answer.assignmentQuestion.optionSnapshots.map(
              (option) => ({
                id: option.id,
                label: option.labelSnapshot,
                content: option.contentSnapshot,
                isCorrect: option.isCorrectSnapshot,
              }),
            ),
          }),
          explanation: answer.assignmentQuestion.explanationSnapshot,
          teacherFeedback: answer.teacherFeedback,
          knowledgePoints:
            answer.assignmentQuestion.knowledgePointSnapshots.map(
              (knowledgePoint) => ({
                id: knowledgePoint.knowledgePointId,
                code: knowledgePoint.codeSnapshot,
                name: knowledgePoint.nameSnapshot,
              }),
            ),
        }))
      : [],
  };
}

/** Each classroom gets a separate frozen assignment; identical retried requests reuse the same IDs. */
export async function createAssignmentBatch(
  teacherId: string,
  raw: AssignmentBatchData,
) {
  const input = assignmentBatchSchema.parse(raw);
  const classroomIds = [...input.classroomIds].sort();
  if (
    classroomIds.length * Math.max(1, input.assignment.questions.length) >
    400
  )
    throw new AssignmentOperationError(
      "单次最多复制400题次，请减少班级或题目后分批发布",
      400,
    );
  const signature = createHash("sha256")
    .update(JSON.stringify({ teacherId, ...input, classroomIds }))
    .digest("hex");
  const ids = classroomIds.map(
    (id) =>
      "c" +
      createHash("sha256")
        .update(`${signature}:${id}`)
        .digest("hex")
        .slice(0, 24),
  );
  // 多班级一次保存：同批作业共享 batchId，之后可在草稿阶段一次编辑并一次发布。
  // 单班级不写该字段，保持原有单班行为完全不变。
  const batchId =
    classroomIds.length > 1
      ? "b" +
        createHash("sha256")
          .update(`batch:${signature}`)
          .digest("hex")
          .slice(0, 24)
      : null;
  return runAssignmentSerializable(
    async (tx) => {
      // Coordinate publication with class completion/closure in a stable lock order.
      await tx.$queryRaw`SELECT id FROM "Classroom" WHERE id IN (${Prisma.join(classroomIds)}) AND "teacherId" = ${teacherId} ORDER BY id FOR SHARE`;
      const classrooms = await tx.classroom.findMany({
        where: { id: { in: classroomIds }, teacherId },
        select: {
          id: true,
          name: true,
          status: true,
          courseId: true,
          course: { select: { teacherId: true, status: true } },
        },
      });
      if (classrooms.length !== classroomIds.length)
        throw new ResourceNotFoundError("班级不存在");
      const existing = await tx.assignment.findMany({
        where: { id: { in: ids }, teacherId },
        include: teacherAssignmentInclude,
      });
      if (existing.length === ids.length) {
        if (
          existing.some(
            (item) =>
              item.deletedAt ||
              item.status === AssignmentStatus.REVOKED ||
              (input.publish && item.status === AssignmentStatus.DRAFT),
          )
        )
          throw new AssignmentOperationError(
            "原批次中有作业已删除或取消预约，或已撤销，请重新发起操作",
            409,
          );
        return { assignments: existing.map(teacherView), reused: true };
      }
      if (existing.length)
        throw new AssignmentOperationError("批次状态异常，请刷新后重试", 409);
      const inactive = classrooms.filter((item) => item.status !== "ACTIVE");
      if (inactive.length)
        throw new AssignmentOperationError(
          `以下班级已结课、已关闭或已归档，不能保存或发布作业：${inactive.map((item) => item.name).join("、")}`,
          409,
        );
      if (
        classrooms.some(
          (item) =>
            item.courseId &&
            (item.course?.teacherId !== teacherId ||
              item.course.status === "ARCHIVED"),
        )
      )
        throw new ResourceNotFoundError("课程或班级不存在");
      if (
        classroomIds.length > 1 &&
        (new Set(classrooms.map((item) => item.courseId)).size !== 1 ||
          classrooms.some(
            (item) =>
              !item.courseId ||
              item.course?.teacherId !== teacherId ||
              item.course.status === "ARCHIVED",
          ))
      )
        throw new AssignmentOperationError(
          "批量发布仅支持本人同一课程下的有效班级",
          400,
        );
      for (let index = 0; index < classroomIds.length; index++) {
        await createDraftInTransaction(
          tx,
          teacherId,
          { ...input.assignment, classroomId: classroomIds[index] },
          ids[index],
          batchId,
        );
        if (input.publish)
          await publishInTransaction(tx, teacherId, ids[index]);
      }
      const saved = await tx.assignment.findMany({
        where: { id: { in: ids }, teacherId },
        include: teacherAssignmentInclude,
      });
      return { assignments: saved.map(teacherView), reused: false };
    },
    "多班作业正在保存，请使用原请求重试",
    30000,
  );
}

export async function updateTeacherAssignmentObjectives(
  teacherId: string,
  assignmentId: string,
  objectiveCodes: readonly string[],
): Promise<{ assignmentId: string; objectiveCodes: string[] }> {
  return runAssignmentSerializable(async (transaction) => {
    const assignment = await transaction.assignment.findFirst({
      where: {
        id: assignmentId,
        teacherId,
        examSessionId: null,
        deletedAt: null,
      },
      select: { id: true, classroomId: true },
    });
    if (!assignment) {
      throw new ResourceNotFoundError("作业不存在");
    }
    await replaceAssignmentCourseObjectives(
      transaction,
      assignment.id,
      assignment.classroomId,
      objectiveCodes,
    );
    const saved = await transaction.assignmentCourseObjective.findMany({
      where: { assignmentId: assignment.id },
      orderBy: { objectiveCode: "asc" },
      select: { objectiveCode: true },
    });
    return {
      assignmentId: assignment.id,
      objectiveCodes: saved.map((row) => row.objectiveCode),
    };
  }, "作业目标关联正在更新，请稍后重试");
}
