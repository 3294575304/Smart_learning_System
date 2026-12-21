import { evaluationClassroom } from "@/services/gradebook/classroom-scope";
import { activeMembership } from "@/services/courses/active-enrollment";
import { assignmentSyncIssue } from "@/services/assignments/category";
import { createHash, randomUUID } from "node:crypto";
import {
  AttendanceStatus,
  AuditAction,
  AuditTargetType,
  type ExamType,
  GradeSourceType,
  GradeValueStatus,
  MembershipStatus,
  Prisma,
  SubmissionStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import {
  calculateCourseGrade,
  type FinalGradeOverrideInput,
  type GradeCalculationComponent,
} from "@/services/gradebook/calculation";
import {
  CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
  COURSE_GRADE_RULE_VERSION,
  importedComponentSourceKey,
  externalComponentSourceKey,
} from "@/services/gradebook/constants";
import {
  computeLiveGradebookOutcomes,
  type LiveComponentScoreSnapshot,
} from "@/services/gradebook/live-table-calculation";
import { groupCourseGradebooks } from "@/services/gradebook/overview";
import { calculateAttendanceRate } from "@/services/attendance/calculation";
import { GradebookOperationError } from "@/services/gradebook/errors";
import { tryAutoGenerateOutcomeAttainmentInTransaction } from "@/services/outcome-attainment/service";
import type { AuditRequestContext } from "@/services/audit/types";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherCourseClassroom } from "@/services/courses/classroom-context";
import type { z } from "zod";
import type {
  classroomParticipationBonusSchema,
  createManualGradeItemSchema,
} from "@/services/gradebook/schemas";

const examComponentTypes = {
  MIDTERM: "MIDTERM_EXAM",
  FINAL: "FINAL_EXAM",
  REGULAR: "REGULAR_PERFORMANCE",
} as const;

function examGradeSyncIssue(
  exam: { type: ExamType; cancelledAt: Date | null },
  component: {
    type: string;
    enabled: boolean;
    sourceType: GradeSourceType;
    platformDataMode?: string | null;
  },
) {
  if (exam.cancelledAt) return "已取消考试不能同步成绩";
  const canSyncPlatformAssignments =
    component.sourceType === GradeSourceType.PLATFORM_ASSIGNMENT ||
    (component.sourceType === GradeSourceType.PLATFORM_DATA &&
      ["ASSIGNMENT", "BOTH"].includes(component.platformDataMode ?? ""));
  if (
    exam.type === "REGULAR" &&
    (component.type !== examComponentTypes.REGULAR ||
      !canSyncPlatformAssignments)
  )
    return "平时考试只能同步至包含平台作业的平时表现项目。";
  if (
    component.type !== examComponentTypes[exam.type] ||
    component.sourceType === GradeSourceType.ATTENDANCE ||
    component.sourceType === GradeSourceType.TEMPLATE_IMPORT ||
    !canSyncPlatformAssignments
  )
    return "考核项目与考试类型不匹配。";
  return component.enabled ? null : "考核项目尚未启用，请先确认考核方案。";
}

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, stableValue(child)]),
    );
  }
  return value;
}

export function gradeFingerprint(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(stableValue(value)))
    .digest("hex");
}

async function ownedCourseOrThrow(
  teacherId: string,
  courseId: string,
  client: typeof prisma | Prisma.TransactionClient = prisma,
) {
  const course = await client.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      courseNo: true,
      term: true,
      currentPublishedAssessmentSchemeId: true,
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  return course;
}

async function ownedGradebookOrThrow(
  teacherId: string,
  gradebookId: string,
  client: typeof prisma | Prisma.TransactionClient = prisma,
) {
  const gradebook = await client.courseGradebook.findFirst({
    where: {
      id: gradebookId,
      course: { teacherId },
      classroom: { teacherId },
    },
    include: {
      course: { select: { id: true, name: true, courseNo: true, term: true } },
      classroom: { select: { id: true, name: true, courseId: true } },
      scheme: {
        include: {
          components: { orderBy: { sortOrder: "asc" } },
          outcomes: { orderBy: { sortOrder: "asc" } },
          publishedAssessmentOutcomeMappings: true,
        },
      },
    },
  });
  if (!gradebook) throw new ResourceNotFoundError("形成性评价数据不存在。");
  return gradebook;
}

export async function createTeacherCourseGradebook(
  teacherId: string,
  courseId: string,
  classroomId: string,
  context: AuditRequestContext,
  expectedSchemeId?: string,
) {
  return prisma.$transaction(
    async (transaction) => {
      await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Course"
        WHERE "id" = ${courseId} AND "teacherId" = ${teacherId}
        FOR UPDATE
      `;
      const course = await ownedCourseOrThrow(teacherId, courseId, transaction);
      if (!course.currentPublishedAssessmentSchemeId) {
        throw new GradebookOperationError(
          "请先发布正式考核方案。",
          409,
          "PUBLISHED_ASSESSMENT_SCHEME_REQUIRED",
        );
      }
      if (
        expectedSchemeId &&
        expectedSchemeId !== course.currentPublishedAssessmentSchemeId
      ) {
        throw new GradebookOperationError(
          "考核方案已更新，请刷新列表后再建立形成性评价数据。",
          409,
          "ASSESSMENT_SCHEME_CHANGED",
        );
      }
      const classroom = await transaction.classroom.findFirst({
        where: {
          id: classroomId,
          teacherId,
          courseId,
          status: { in: ["ACTIVE", "COMPLETED"] },
        },
        select: { id: true, name: true },
      });
      if (!classroom) throw new ResourceNotFoundError("班级不存在。");
      const existing = await transaction.courseGradebook.findUnique({
        where: {
          courseId_classroomId_schemeId: {
            courseId,
            classroomId,
            schemeId: course.currentPublishedAssessmentSchemeId,
          },
        },
      });
      if (existing) return existing;
      const scheme =
        await transaction.publishedAssessmentScheme.findUniqueOrThrow({
          where: { id: course.currentPublishedAssessmentSchemeId },
          include: { components: { orderBy: { sortOrder: "asc" } } },
        });
      const gradebook = await transaction.courseGradebook.create({
        data: {
          courseId,
          classroomId,
          schemeId: scheme.id,
          createdById: teacherId,
        },
      });
      const defaultComponents = scheme.components.filter(
        (component) =>
          component.enabled &&
          component.sourceType !== GradeSourceType.PLATFORM_ASSIGNMENT &&
          component.sourceType !== GradeSourceType.PLATFORM_DATA &&
          component.sourceType !== GradeSourceType.ATTENDANCE &&
          component.sourceType !== GradeSourceType.TEMPLATE_IMPORT,
      );
      if (defaultComponents.length > 0) {
        await transaction.gradeItem.createMany({
          data: defaultComponents.map((component, index) => ({
            gradebookId: gradebook.id,
            componentId: component.id,
            sourceKey: `component:${component.id}:default`,
            name: component.name,
            maxScore: component.fullScore,
            itemWeight: new Prisma.Decimal(1),
            sourceType: component.sourceType,
            sortOrder: index + 1,
          })),
        });
      }
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.GRADEBOOK_CREATED,
        targetType: AuditTargetType.GRADEBOOK,
        targetId: gradebook.id,
        summary: `创建班级形成性评价数据：${classroom.name}`,
        beforeData: null,
        afterData: {
          courseId,
          classroomId,
          schemeId: scheme.id,
          schemeVersion: scheme.versionNumber,
        },
        context,
      });
      return gradebook;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

function normalizedRevisionValue(
  status: GradeValueStatus,
  requestedScore: number | Prisma.Decimal | null,
  maxScore?: Prisma.Decimal,
) {
  if (status === GradeValueStatus.SCORED) {
    if (requestedScore === null) {
      throw new GradebookOperationError("数值成绩必须填写分数。", 400);
    }
    const score = new Prisma.Decimal(requestedScore);
    if (score.isNegative() || (maxScore && score.greaterThan(maxScore))) {
      throw new GradebookOperationError("分数必须在 0 到满分之间。", 422);
    }
    return score.toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  }
  if (
    status === GradeValueStatus.ABSENT ||
    status === GradeValueStatus.CHEATING
  ) {
    return new Prisma.Decimal(0);
  }
  return null;
}

interface AppendGradeRevisionInput {
  gradebookId: string;
  gradeItemId: string;
  studentId: string;
  status: GradeValueStatus;
  score: number | Prisma.Decimal | null;
  sourceType: GradeSourceType;
  sourceAssignmentId?: string | null;
  sourceSubmissionId?: string | null;
  sourceFingerprint: string;
  changedById: string;
  reason?: string | null;
  expectedRevisionNumber?: number;
}

export async function appendGradeRevision(
  transaction: Prisma.TransactionClient,
  input: AppendGradeRevisionInput,
) {
  const item = await transaction.gradeItem.findFirst({
    where: { id: input.gradeItemId, gradebookId: input.gradebookId },
    select: { id: true, maxScore: true },
  });
  if (!item) throw new ResourceNotFoundError("成绩项不存在。");
  let entry = await transaction.studentGradeEntry.findUnique({
    where: {
      gradeItemId_studentId: {
        gradeItemId: input.gradeItemId,
        studentId: input.studentId,
      },
    },
  });
  if (!entry) {
    entry = await transaction.studentGradeEntry.create({
      data: {
        gradebookId: input.gradebookId,
        gradeItemId: input.gradeItemId,
        studentId: input.studentId,
      },
    });
  }
  await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StudentGradeEntry"
    WHERE "id" = ${entry.id}
    FOR UPDATE
  `;
  entry = await transaction.studentGradeEntry.findUniqueOrThrow({
    where: { id: entry.id },
  });
  if (
    input.expectedRevisionNumber !== undefined &&
    entry.currentRevisionNumber !== input.expectedRevisionNumber
  ) {
    throw new GradebookOperationError(
      "该学生成绩已被更新，请刷新后重试。",
      409,
      "GRADE_ENTRY_REVISION_CONFLICT",
    );
  }
  const replay = await transaction.studentGradeEntryRevision.findUnique({
    where: {
      entryId_sourceFingerprint: {
        entryId: entry.id,
        sourceFingerprint: input.sourceFingerprint,
      },
    },
  });
  if (replay) return { revision: replay, reused: true };
  const revisionNumber = entry.currentRevisionNumber + 1;
  const score = normalizedRevisionValue(
    input.status,
    input.score,
    item.maxScore,
  );
  const revision = await transaction.studentGradeEntryRevision.create({
    data: {
      entryId: entry.id,
      gradebookId: input.gradebookId,
      gradeItemId: input.gradeItemId,
      studentId: input.studentId,
      revisionNumber,
      status: input.status,
      score,
      sourceType: input.sourceType,
      sourceAssignmentId: input.sourceAssignmentId ?? null,
      sourceSubmissionId: input.sourceSubmissionId ?? null,
      sourceFingerprint: input.sourceFingerprint,
      changedById: input.changedById,
      reason: input.reason ?? null,
    },
  });
  await transaction.studentGradeEntry.update({
    where: { id: entry.id },
    data: { currentRevisionNumber: revisionNumber },
  });
  return { revision, reused: false };
}

export async function appendFinalGradeOverrideRevision(
  transaction: Prisma.TransactionClient,
  input: {
    gradebookId: string;
    studentId: string;
    status: GradeValueStatus;
    score: number | Prisma.Decimal | null;
    sourceType: GradeSourceType;
    sourceFingerprint: string;
    sourceImportRowId?: string | null;
    changedById: string;
    reason?: string | null;
  },
) {
  let state = await transaction.studentFinalGradeOverride.findUnique({
    where: {
      gradebookId_studentId: {
        gradebookId: input.gradebookId,
        studentId: input.studentId,
      },
    },
  });
  if (!state) {
    state = await transaction.studentFinalGradeOverride.create({
      data: { gradebookId: input.gradebookId, studentId: input.studentId },
    });
  }
  await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StudentFinalGradeOverride"
    WHERE "id" = ${state.id}
    FOR UPDATE
  `;
  state = await transaction.studentFinalGradeOverride.findUniqueOrThrow({
    where: { id: state.id },
  });
  const replay = await transaction.studentFinalGradeOverrideRevision.findUnique(
    {
      where: {
        overrideId_sourceFingerprint: {
          overrideId: state.id,
          sourceFingerprint: input.sourceFingerprint,
        },
      },
    },
  );
  if (replay) return { revision: replay, reused: true };
  const score = normalizedRevisionValue(input.status, input.score);
  if (score && score.greaterThan(100)) {
    throw new GradebookOperationError(
      "课程总评分数必须在 0 到 100 之间。",
      422,
    );
  }
  const revisionNumber = state.currentRevisionNumber + 1;
  const revision = await transaction.studentFinalGradeOverrideRevision.create({
    data: {
      overrideId: state.id,
      gradebookId: input.gradebookId,
      studentId: input.studentId,
      revisionNumber,
      status: input.status,
      score,
      sourceType: input.sourceType,
      sourceFingerprint: input.sourceFingerprint,
      sourceImportRowId: input.sourceImportRowId ?? null,
      changedById: input.changedById,
      reason: input.reason ?? null,
    },
  });
  await transaction.studentFinalGradeOverride.update({
    where: { id: state.id },
    data: { currentRevisionNumber: revisionNumber },
  });
  return { revision, reused: false };
}

export async function correctTeacherGradeEntry(
  teacherId: string,
  gradebookId: string,
  gradeItemId: string,
  studentId: string,
  input: {
    status: GradeValueStatus;
    score: number | null;
    reason: string;
    idempotencyKey: string;
    expectedRevisionNumber: number;
  },
  context: AuditRequestContext,
) {
  return prisma.$transaction(async (transaction) => {
    const reason = input.reason.trim() || "教师手动修正成绩（未填写原因）";
    const gradebook = await ownedGradebookOrThrow(
      teacherId,
      gradebookId,
      transaction,
    );
    const membership = await transaction.classMembership.findFirst({
      where: {
        classroomId: gradebook.classroomId,
        studentId,
        status: MembershipStatus.ACTIVE,
      },
      select: { id: true },
    });
    if (!membership) throw new ResourceNotFoundError("学生不在当前班级中。");
    const result = await appendGradeRevision(transaction, {
      gradebookId,
      gradeItemId,
      studentId,
      status: input.status,
      score: input.score,
      sourceType: GradeSourceType.MANUAL,
      sourceFingerprint: gradeFingerprint({
        source: "MANUAL",
        idempotencyKey: input.idempotencyKey,
        gradebookId,
        gradeItemId,
        studentId,
        status: input.status,
        score: input.score,
      }),
      changedById: teacherId,
      reason,
      expectedRevisionNumber: input.expectedRevisionNumber,
    });
    if (!result.reused) {
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.GRADE_ENTRY_CORRECTED,
        targetType: AuditTargetType.GRADE_ENTRY,
        targetId: result.revision.id,
        summary: "人工录入或修正学生成绩",
        beforeData: {
          expectedRevisionNumber: input.expectedRevisionNumber,
        },
        afterData: {
          gradebookId,
          gradeItemId,
          studentId,
          revisionNumber: result.revision.revisionNumber,
          status: result.revision.status,
          score: result.revision.score?.toFixed(4) ?? null,
          reason,
        },
        context,
      });
    }
    const calculated = await calculateStudentGradeInTransaction(
      transaction,
      gradebookId,
      studentId,
      teacherId,
    );
    return { ...result, gradeRevision: calculated.revision };
  });
}

export async function createTeacherManualGradeItem(
  teacherId: string,
  gradebookId: string,
  input: z.infer<typeof createManualGradeItemSchema>,
  context: AuditRequestContext,
) {
  return prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "CourseGradebook"
      WHERE "id" = ${gradebookId}
      FOR UPDATE
    `;
    const gradebook = await ownedGradebookOrThrow(
      teacherId,
      gradebookId,
      transaction,
    );
    const component = gradebook.scheme.components.find(
      (item) => item.id === input.componentId && item.enabled,
    );
    if (!component) {
      throw new GradebookOperationError(
        "所选考核项目不存在或未启用。",
        409,
        "COMPONENT_NOT_ENABLED",
      );
    }
    const [totalCount, componentItemCount] = await Promise.all([
      transaction.gradeItem.count({ where: { gradebookId } }),
      transaction.gradeItem.count({
        where: { gradebookId, componentId: component.id, enabled: true },
      }),
    ]);
    const itemName =
      input.name?.trim() ||
      (componentItemCount === 0
        ? component.name
        : `${component.name} ${componentItemCount + 1}`);
    const created = await transaction.gradeItem.create({
      data: {
        gradebookId,
        componentId: component.id,
        sourceKey: `manual:${randomUUID()}`,
        name: itemName,
        maxScore: new Prisma.Decimal(input.maxScore),
        itemWeight: new Prisma.Decimal(1),
        sourceType: GradeSourceType.MANUAL,
        sortOrder: totalCount + 1,
        enabled: true,
      },
    });
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.GRADE_ENTRY_CORRECTED,
      targetType: AuditTargetType.GRADEBOOK,
      targetId: gradebookId,
      summary: `手动新增成绩项：${itemName}`,
      beforeData: null,
      afterData: {
        gradebookId,
        componentId: component.id,
        gradeItemId: created.id,
        name: created.name,
        maxScore: created.maxScore.toFixed(4),
      },
      context,
    });
    return { ...created, entries: [] };
  });
}

function platformWeights(structure: Prisma.JsonValue, code: string) {
  const data = structure as {
    components?: Array<{
      code: string;
      attendancePercent?: number;
      platformDataMode?: string;
    }>;
  };
  const component = data?.components?.find((c) => c.code === code);
  const percent = component?.attendancePercent;
  if (
    component?.platformDataMode === "BOTH" &&
    typeof percent === "number" &&
    percent > 0 &&
    percent < 100
  )
    return { attendance: percent, assignment: 100 - percent, weighted: true };
  return { attendance: 1, assignment: 1, weighted: false };
}

export async function syncTeacherPlatformAssignmentGrades(
  teacherId: string,
  gradebookId: string,
  componentId: string,
  assignmentId: string,
  context: AuditRequestContext,
) {
  return prisma.$transaction(
    async (transaction) => {
      const gradebook = await ownedGradebookOrThrow(
        teacherId,
        gradebookId,
        transaction,
      );
      if (!gradebook.scheme.sourcePublishedSyllabusStructureId)
        throw new GradebookOperationError(
          "尚无正式教学大纲来源，请先确认考核方案后再同步。",
          409,
          "FORMAL_SYLLABUS_REQUIRED",
        );
      const component = gradebook.scheme.components.find(
        (item) => item.id === componentId,
      );
      const exam = await transaction.examSession.findFirst({
        where: {
          teacherId,
          assignments: {
            some: { id: assignmentId, classroomId: gradebook.classroomId },
          },
        },
        select: { type: true, cancelledAt: true },
      });
      if (exam?.cancelledAt)
        throw new GradebookOperationError("已取消考试不能同步成绩", 409);
      const examSyncIssue =
        exam && component ? examGradeSyncIssue(exam, component) : null;
      const supportsPlatformAssignments = component
        ? component.sourceType === GradeSourceType.PLATFORM_ASSIGNMENT ||
          (component.sourceType === GradeSourceType.PLATFORM_DATA &&
            ["ASSIGNMENT", "BOTH"].includes(component.platformDataMode ?? ""))
        : false;
      if (
        !component ||
        (exam
          ? component.enabled && examSyncIssue
          : !supportsPlatformAssignments ||
            ["MIDTERM_EXAM", "FINAL_EXAM"].includes(component.type))
      ) {
        throw new GradebookOperationError(
          examSyncIssue ?? "考核项目与作业或考试类型不匹配。",
          409,
          "PLATFORM_COMPONENT_REQUIRED",
        );
      }
      await transaction.$queryRaw`SELECT id FROM "Assignment" WHERE id = ${assignmentId} AND "teacherId" = ${teacherId} FOR UPDATE`;
      const assignment = await transaction.assignment.findFirst({
        where: {
          id: assignmentId,
          classroomId: gradebook.classroomId,
          teacherId,
          status: { in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
        },
        select: { id: true, title: true, totalPoints: true, category: true },
      });
      if (!assignment) throw new ResourceNotFoundError("作业不存在。");
      const categoryIssue = exam
        ? examSyncIssue
        : assignmentSyncIssue(assignment.category, component);
      if (categoryIssue)
        throw new GradebookOperationError(
          categoryIssue,
          409,
          "ASSIGNMENT_CATEGORY_RULE_REQUIRED",
        );
      const weights = platformWeights(
        gradebook.scheme.structureJson,
        component.code,
      );
      const componentItems = await transaction.gradeItem.findMany({
        where: {
          gradebookId,
          componentId,
          enabled: true,
        },
        select: {
          name: true,
          sourceKey: true,
          sourceType: true,
          assignmentId: true,
          itemWeight: true,
          assignment: {
            select: { category: true, examSession: { select: { type: true } } },
          },
          _count: { select: { entries: true } },
        },
      });
      const assignmentSourceKey = `assignment:${assignment.id}`;
      const defaultComponentSourceKey = `component:${componentId}:default`;
      const incompatible = componentItems.find((item) => {
        if (
          [
            externalComponentSourceKey(componentId),
            importedComponentSourceKey(componentId),
          ].includes(item.sourceKey)
        )
          return false;
        if (
          item.itemWeight.equals(1) &&
          item._count.entries === 0 &&
          ((item.sourceKey === defaultComponentSourceKey &&
            (item.assignmentId === null ||
              item.assignmentId === assignment.id)) ||
            (item.sourceKey === assignmentSourceKey &&
              (item.assignmentId === null ||
                item.assignmentId === assignment.id)))
        )
          return false;
        if (
          weights.weighted &&
          item.assignmentId &&
          item.assignmentId !== assignmentId
        )
          return true;
        if (
          !item.itemWeight.equals(
            item.sourceType === GradeSourceType.ATTENDANCE
              ? weights.attendance
              : weights.assignment,
          )
        )
          return true;
        if (
          item.sourceType === GradeSourceType.ATTENDANCE &&
          component.sourceType === GradeSourceType.PLATFORM_DATA
        )
          return (
            item.sourceKey !== "attendance:summary" ||
            item.assignmentId !== null
          );
        return (
          item.sourceType !== GradeSourceType.PLATFORM_ASSIGNMENT ||
          (component.type === "REGULAR_PERFORMANCE"
            ? !(
                item.assignment?.examSession?.type === "REGULAR" ||
                (item.assignment?.category === "PRACTICE" &&
                  !item.assignment.examSession)
              )
            : exam
              ? item.assignmentId !== assignmentId
              : item.assignment?.category !== assignment.category)
        );
      });
      if (incompatible)
        throw new GradebookOperationError(
          `考核项目「${component.name}」中的成绩项「${incompatible.name}」与所选来源不兼容。请在成绩明细核对该成绩项的来源和权重。`,
          409,
          "ASSIGNMENT_COMPONENT_MIXED",
        );
      if (assignment.totalPoints.lessThanOrEqualTo(0)) {
        throw new GradebookOperationError("作业满分必须大于 0。", 409);
      }
      await disableExternalComponentImport(
        transaction,
        gradebookId,
        componentId,
      );
      let existingItem = await transaction.gradeItem.findUnique({
        where: {
          gradebookId_sourceKey: {
            gradebookId,
            sourceKey: assignmentSourceKey,
          },
        },
      });
      if (!existingItem) {
        const defaultItem = await transaction.gradeItem.findUnique({
          where: {
            gradebookId_sourceKey: {
              gradebookId,
              sourceKey: defaultComponentSourceKey,
            },
          },
          include: { _count: { select: { entries: true } } },
        });
        if (
          defaultItem &&
          defaultItem.itemWeight.equals(1) &&
          defaultItem._count.entries === 0 &&
          (defaultItem.assignmentId === null ||
            defaultItem.assignmentId === assignment.id)
        ) {
          existingItem = await transaction.gradeItem.update({
            where: { id: defaultItem.id },
            data: {
              sourceKey: assignmentSourceKey,
              assignmentId: assignment.id,
              name: assignment.title,
              maxScore: assignment.totalPoints,
              itemWeight: new Prisma.Decimal(weights.assignment),
              sourceType: GradeSourceType.PLATFORM_ASSIGNMENT,
              enabled: true,
            },
          });
        }
      } else if (existingItem.componentId !== componentId) {
        throw new GradebookOperationError(
          "该作业已绑定到其他考核项目。",
          409,
          "ASSIGNMENT_GRADE_ITEM_CONFLICT",
        );
      } else {
        existingItem = await transaction.gradeItem.update({
          where: { id: existingItem.id },
          data: {
            sourceKey: assignmentSourceKey,
            assignmentId: assignment.id,
            name: assignment.title,
            maxScore: assignment.totalPoints,
            itemWeight: new Prisma.Decimal(weights.assignment),
            sourceType: GradeSourceType.PLATFORM_ASSIGNMENT,
            enabled: true,
          },
        });
      }
      const item =
        existingItem ??
        (await transaction.gradeItem.create({
          data: {
            gradebookId,
            componentId,
            assignmentId: assignment.id,
            sourceKey: `assignment:${assignment.id}`,
            name: assignment.title,
            maxScore: assignment.totalPoints,
            itemWeight: new Prisma.Decimal(weights.assignment),
            sourceType: GradeSourceType.PLATFORM_ASSIGNMENT,
            sortOrder:
              (await transaction.gradeItem.count({ where: { gradebookId } })) +
              1,
          },
        }));
      if (item.componentId !== componentId) {
        throw new GradebookOperationError(
          "该作业已绑定到其他考核项目。",
          409,
          "ASSIGNMENT_GRADE_ITEM_CONFLICT",
        );
      }
      const memberships = await transaction.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        select: { studentId: true },
      });
      const submissions = await transaction.submission.findMany({
        where: {
          assignmentId,
          studentId: { in: memberships.map((item) => item.studentId) },
          status: {
            in: [
              SubmissionStatus.SUBMITTED,
              SubmissionStatus.PENDING_REVIEW,
              SubmissionStatus.GRADED,
              SubmissionStatus.PUBLISHED,
            ],
          },
        },
        orderBy: [{ studentId: "asc" }, { attemptNumber: "desc" }],
      });
      const latest = new Map<string, (typeof submissions)[number]>();
      submissions.forEach((submission) => {
        if (!latest.has(submission.studentId)) {
          latest.set(submission.studentId, submission);
        }
      });
      if (
        ![...latest.values()].some(
          (submission) =>
            submission.status === SubmissionStatus.PUBLISHED &&
            submission.score !== null &&
            submission.maxScore !== null,
        )
      ) {
        throw new GradebookOperationError("该来源还没有已发布的成绩。", 409);
      }
      let synced = 0;
      let reused = 0;
      for (const submission of latest.values()) {
        if (
          submission.status !== SubmissionStatus.PUBLISHED ||
          submission.score === null ||
          submission.maxScore === null
        )
          continue;
        const result = await appendGradeRevision(transaction, {
          gradebookId,
          gradeItemId: item.id,
          studentId: submission.studentId,
          status: GradeValueStatus.SCORED,
          score: submission.score,
          sourceType: GradeSourceType.PLATFORM_ASSIGNMENT,
          sourceAssignmentId: assignment.id,
          sourceSubmissionId: submission.id,
          sourceFingerprint: gradeFingerprint({
            source: "PLATFORM_ASSIGNMENT",
            assignmentId,
            submissionId: submission.id,
            attemptNumber: submission.attemptNumber,
            score: submission.score?.toFixed(4),
            maxScore: submission.maxScore?.toFixed(4),
            publishedAt: submission.publishedAt?.toISOString(),
          }),
          changedById: teacherId,
          reason: "同步已发布的平台作业成绩",
        });
        if (result.reused) reused += 1;
        else synced += 1;
      }
      for (const membership of memberships) {
        await calculateStudentGradeInTransaction(
          transaction,
          gradebookId,
          membership.studentId,
          teacherId,
        );
      }
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.PLATFORM_GRADES_SYNCED,
        targetType: AuditTargetType.GRADEBOOK,
        targetId: gradebookId,
        summary: `同步平台作业成绩：${assignment.title}`,
        beforeData: null,
        afterData: {
          assignmentId,
          componentId,
          gradeItemId: item.id,
          publishedSubmissionCount: [...latest.values()].filter(
            (item) =>
              item.status === SubmissionStatus.PUBLISHED &&
              item.score !== null &&
              item.maxScore !== null,
          ).length,
          syncedCount: synced,
          reusedCount: reused,
        },
        context,
      });
      return {
        gradeItemId: item.id,
        publishedSubmissionCount: [...latest.values()].filter(
          (item) =>
            item.status === SubmissionStatus.PUBLISHED &&
            item.score !== null &&
            item.maxScore !== null,
        ).length,
        syncedCount: synced,
        reusedCount: reused,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

async function disableExternalComponentImport(
  transaction: Prisma.TransactionClient,
  gradebookId: string,
  componentId: string,
) {
  await transaction.gradeItem.updateMany({
    where: {
      gradebookId,
      componentId,
      sourceKey: {
        in: [
          externalComponentSourceKey(componentId),
          importedComponentSourceKey(componentId),
        ],
      },
      enabled: true,
    },
    data: { enabled: false },
  });
}

export async function syncTeacherAttendanceGrades(
  teacherId: string,
  gradebookId: string,
  componentId: string,
  context: AuditRequestContext,
) {
  return prisma.$transaction(
    async (transaction) => {
      const gradebook = await ownedGradebookOrThrow(
        teacherId,
        gradebookId,
        transaction,
      );
      if (!gradebook.scheme.sourcePublishedSyllabusStructureId)
        throw new GradebookOperationError(
          "尚无正式教学大纲来源，请先确认考核方案后再同步。",
          409,
          "FORMAL_SYLLABUS_REQUIRED",
        );
      const component = gradebook.scheme.components.find(
        (item) => item.id === componentId,
      );
      if (
        !component ||
        !component.enabled ||
        (component.sourceType !== GradeSourceType.PLATFORM_DATA &&
          component.sourceType !== GradeSourceType.ATTENDANCE) ||
        (component.sourceType === GradeSourceType.PLATFORM_DATA &&
          !["ATTENDANCE", "BOTH"].includes(component.platformDataMode ?? ""))
      )
        throw new GradebookOperationError(
          "请选择已启用的平台数据考核项目。",
          409,
          "PLATFORM_DATA_COMPONENT_REQUIRED",
        );

      const memberships = await transaction.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        select: { studentId: true },
      });
      if (memberships.length === 0)
        throw new GradebookOperationError("当前班级暂无在读学生。", 409);
      const studentIds = memberships.map((item) => item.studentId);
      const sessions = await transaction.attendanceSession.findMany({
        where: {
          courseId: gradebook.courseId,
          classroomId: gradebook.classroomId,
          status: "CLOSED",
        },
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          records: {
            where: { studentId: { in: studentIds } },
            select: {
              studentId: true,
              currentStatus: true,
              currentRevisionNumber: true,
            },
          },
        },
      });
      if (sessions.length === 0)
        throw new GradebookOperationError(
          "当前班级还没有已结束的考勤场次。",
          409,
          "CLOSED_ATTENDANCE_REQUIRED",
        );

      const weights = platformWeights(
        gradebook.scheme.structureJson,
        component.code,
      );
      const gradeItemKey = "attendance:summary";
      let gradeItem = await transaction.gradeItem.findUnique({
        where: {
          gradebookId_sourceKey: { gradebookId, sourceKey: gradeItemKey },
        },
      });
      if (
        gradeItem &&
        (gradeItem.componentId !== componentId ||
          gradeItem.sourceType !== GradeSourceType.ATTENDANCE ||
          !gradeItem.itemWeight.equals(weights.attendance))
      )
        throw new GradebookOperationError(
          "考勤汇总已绑定到其他考核项目，请核对原形成性评价数据；系统不会自动移动历史成绩。",
          409,
          "ATTENDANCE_GRADE_ITEM_CONFLICT",
        );

      const existingItems = await transaction.gradeItem.findMany({
        where: { gradebookId, componentId, enabled: true },
        select: { sourceKey: true, sourceType: true, itemWeight: true },
      });
      const hasIncompatibleItem = existingItems.some(
        (item) =>
          item.sourceKey !== gradeItemKey &&
          ![
            externalComponentSourceKey(componentId),
            importedComponentSourceKey(componentId),
          ].includes(item.sourceKey) &&
          (item.sourceType !== GradeSourceType.PLATFORM_ASSIGNMENT ||
            !item.itemWeight.equals(weights.assignment)),
      );
      if (hasIncompatibleItem)
        throw new GradebookOperationError(
          "当前考核项目含有非平台作业或权重不匹配的成绩项，无法与考勤自动汇总；请核对原形成性评价数据。",
          409,
          "PLATFORM_DATA_COMPONENT_MIXED",
        );

      await disableExternalComponentImport(
        transaction,
        gradebookId,
        componentId,
      );
      if (gradeItem && !gradeItem.enabled) {
        gradeItem = await transaction.gradeItem.update({
          where: { id: gradeItem.id },
          data: { enabled: true },
        });
      }
      if (!gradeItem) {
        gradeItem = await transaction.gradeItem.create({
          data: {
            gradebookId,
            componentId,
            sourceKey: gradeItemKey,
            name: "考勤出勤率",
            maxScore: new Prisma.Decimal(100),
            itemWeight: new Prisma.Decimal(weights.attendance),
            sourceType: GradeSourceType.ATTENDANCE,
            sortOrder:
              (await transaction.gradeItem.count({ where: { gradebookId } })) +
              1,
          },
        });
      }

      const recordsByStudent = new Map<
        string,
        Array<{
          sessionId: string;
          status: AttendanceStatus;
          revisionNumber: number;
        }>
      >();
      for (const session of sessions) {
        for (const record of session.records) {
          const studentRecords = recordsByStudent.get(record.studentId) ?? [];
          studentRecords.push({
            sessionId: session.id,
            status: record.currentStatus,
            revisionNumber: record.currentRevisionNumber,
          });
          recordsByStudent.set(record.studentId, studentRecords);
        }
      }

      let syncedCount = 0;
      let reusedCount = 0;
      let exemptCount = 0;
      let notEnteredCount = 0;
      for (const studentId of studentIds) {
        const records = recordsByStudent.get(studentId) ?? [];
        const rate = calculateAttendanceRate(
          records.map((record) => record.status),
        );
        const status =
          rate.rate !== null
            ? GradeValueStatus.SCORED
            : records.length > 0 &&
                records.every(
                  (record) => record.status === AttendanceStatus.LEAVE,
                )
              ? GradeValueStatus.EXEMPT
              : GradeValueStatus.NOT_ENTERED;
        const result = await appendGradeRevision(transaction, {
          gradebookId,
          gradeItemId: gradeItem.id,
          studentId,
          status,
          score: rate.rate === null ? null : new Prisma.Decimal(rate.rate),
          sourceType: GradeSourceType.ATTENDANCE,
          sourceFingerprint: gradeFingerprint({
            source: "ATTENDANCE",
            gradebookId,
            componentId,
            closedSessionIds: sessions.map((session) => session.id),
            records,
          }),
          changedById: teacherId,
          reason: "按已结束考勤场次自动汇总出勤率",
        });
        if (result.reused) reusedCount += 1;
        else syncedCount += 1;
        if (status === GradeValueStatus.EXEMPT) exemptCount += 1;
        if (status === GradeValueStatus.NOT_ENTERED) notEnteredCount += 1;
      }

      for (const studentId of studentIds) {
        await calculateStudentGradeInTransaction(
          transaction,
          gradebookId,
          studentId,
          teacherId,
        );
      }

      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.PLATFORM_GRADES_SYNCED,
        targetType: AuditTargetType.GRADEBOOK,
        targetId: gradebookId,
        summary: "同步平台考勤数据",
        beforeData: null,
        afterData: {
          componentId,
          gradeItemId: gradeItem.id,
          closedSessionCount: sessions.length,
          studentCount: studentIds.length,
          syncedCount,
          reusedCount,
          exemptCount,
          notEnteredCount,
        },
        context,
      });
      return {
        gradeItemId: gradeItem.id,
        closedSessionCount: sessions.length,
        studentCount: studentIds.length,
        syncedCount,
        reusedCount,
        exemptCount,
        notEnteredCount,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function awardClassroomParticipationBonus(
  teacherId: string,
  courseId: string,
  input: z.infer<typeof classroomParticipationBonusSchema>,
  context: AuditRequestContext,
) {
  return prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "Course"
      WHERE "id" = ${courseId} AND "teacherId" = ${teacherId}
      FOR UPDATE
    `;
    const course = await ownedCourseOrThrow(teacherId, courseId, transaction);
    const membership = await transaction.classMembership.findFirst({
      where: {
        classroomId: input.classroomId,
        studentId: input.studentId,
        status: MembershipStatus.ACTIVE,
        classroom: { courseId, teacherId, status: "ACTIVE" },
        student: { role: "STUDENT", status: "ACTIVE", deletedAt: null },
      },
      select: { id: true },
    });
    if (!membership) throw new ResourceNotFoundError("学生不在当前授课班级。");
    const gradebook = course.currentPublishedAssessmentSchemeId
      ? await transaction.courseGradebook.findUnique({
          where: {
            courseId_classroomId_schemeId: {
              courseId,
              classroomId: input.classroomId,
              schemeId: course.currentPublishedAssessmentSchemeId,
            },
          },
          include: {
            scheme: {
              include: {
                components: {
                  where: { enabled: true, type: "REGULAR_PERFORMANCE" },
                },
              },
            },
          },
        })
      : null;
    if (!gradebook) {
      throw new GradebookOperationError(
        "请先在形成性评价数据为当前班级建立形成性评价数据。",
        409,
        "GRADEBOOK_REQUIRED",
      );
    }
    const component = gradebook.scheme.components[0];
    if (!component || gradebook.scheme.components.length !== 1) {
      throw new GradebookOperationError(
        "当前考核方案需要有一个已启用的平时表现项目。",
        409,
        "REGULAR_PERFORMANCE_REQUIRED",
      );
    }

    // Serialize cumulative bonus writes and retries for this gradebook.
    await transaction.$queryRaw`SELECT "id" FROM "CourseGradebook" WHERE "id" = ${gradebook.id} FOR UPDATE`;
    const item = await transaction.gradeItem.upsert({
      where: {
        gradebookId_sourceKey: {
          gradebookId: gradebook.id,
          sourceKey: CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
        },
      },
      update: {},
      create: {
        gradebookId: gradebook.id,
        componentId: component.id,
        sourceKey: CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
        name: "课堂互动加分",
        maxScore: 100,
        sourceType: GradeSourceType.MANUAL,
        sortOrder: 1,
        // The item stores revisions and is applied after the weighted average.
        enabled: false,
      },
    });
    const fingerprint = gradeFingerprint({
      source: item.sourceKey,
      requestId: input.requestId,
    });
    const reason = `随机点名加分 +${input.points}`;
    const [replay, latest] = await Promise.all([
      transaction.studentGradeEntryRevision.findFirst({
        where: {
          gradeItemId: item.id,
          studentId: input.studentId,
          sourceFingerprint: fingerprint,
        },
      }),
      transaction.studentGradeEntryRevision.findFirst({
        where: { gradeItemId: item.id, studentId: input.studentId },
        orderBy: { revisionNumber: "desc" },
      }),
    ]);
    if (replay) {
      if (replay.reason !== reason) {
        throw new GradebookOperationError(
          "该请求已用其他分值提交，请重新发起加分。",
          409,
          "BONUS_REQUEST_CONFLICT",
        );
      }
      return { totalBonus: latest?.score?.toNumber() ?? 0 };
    }

    const previous = latest?.score ?? new Prisma.Decimal(0);
    const next = Prisma.Decimal.min(100, previous.plus(input.points));
    const { revision } = await appendGradeRevision(transaction, {
      gradebookId: gradebook.id,
      gradeItemId: item.id,
      studentId: input.studentId,
      status: GradeValueStatus.SCORED,
      score: next.toNumber(),
      sourceType: GradeSourceType.MANUAL,
      sourceFingerprint: fingerprint,
      changedById: teacherId,
      reason,
    });
    await calculateStudentGradeInTransaction(
      transaction,
      gradebook.id,
      input.studentId,
      teacherId,
    );
    await writeGovernanceAuditLog(transaction, {
      actorId: teacherId,
      action: AuditAction.GRADE_ENTRY_CORRECTED,
      targetType: AuditTargetType.GRADE_ENTRY,
      targetId: revision.id,
      summary: "随机点名加平时分",
      beforeData: { bonus: previous.toFixed(4) },
      afterData: {
        gradebookId: gradebook.id,
        studentId: input.studentId,
        points: input.points,
        bonus: next.toFixed(4),
      },
      context,
    });
    return { totalBonus: next.toNumber() };
  });
}

export async function calculateStudentGradeInTransaction(
  transaction: Prisma.TransactionClient,
  gradebookId: string,
  studentId: string,
  calculatedById: string,
) {
  const gradebook = await transaction.courseGradebook.findUniqueOrThrow({
    where: { id: gradebookId },
    include: {
      scheme: {
        include: {
          components: {
            where: { enabled: true },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
      gradeItems: {
        where: {
          OR: [
            { enabled: true },
            { sourceKey: CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY },
          ],
        },
        orderBy: { sortOrder: "asc" },
        include: {
          entries: {
            where: { studentId },
            include: {
              revisions: {
                orderBy: { revisionNumber: "desc" },
                take: 1,
              },
            },
          },
        },
      },
    },
  });
  const overrideRecord = await transaction.studentFinalGradeOverride.findUnique(
    {
      where: { gradebookId_studentId: { gradebookId, studentId } },
      include: {
        revisions: { orderBy: { revisionNumber: "desc" }, take: 1 },
      },
    },
  );
  const overrideRevision = overrideRecord?.revisions[0] ?? null;
  const effectiveOverrideRevision =
    overrideRevision?.sourceType === GradeSourceType.TEMPLATE_IMPORT &&
    overrideRevision.status === GradeValueStatus.SCORED
      ? null
      : overrideRevision;
  const override: FinalGradeOverrideInput | null = effectiveOverrideRevision
    ? {
        revisionId: effectiveOverrideRevision.id,
        status: effectiveOverrideRevision.status,
        score: effectiveOverrideRevision.score,
      }
    : null;
  const components: GradeCalculationComponent[] =
    gradebook.scheme.components.map((component) => {
      const items = gradebook.gradeItems.filter(
        (item) => item.componentId === component.id && item.enabled,
      );
      const bonusRevision = gradebook.gradeItems.find(
        (item) =>
          item.componentId === component.id &&
          item.sourceKey === CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
      )?.entries[0]?.revisions[0];
      const importKey = importedComponentSourceKey(component.id);
      const imported = items.find((item) => item.sourceKey === importKey);
      const importRevision = imported?.entries[0]?.revisions[0];
      const evidenceItems =
        imported &&
        importRevision &&
        importRevision.status !== GradeValueStatus.NOT_ENTERED
          ? [imported]
          : items.filter((item) => item.sourceKey !== importKey);
      return {
        componentId: component.id,
        code: component.code,
        name: component.name,
        weight: component.weight,
        ...(bonusRevision?.status === GradeValueStatus.SCORED &&
          bonusRevision.score !== null && {
            bonus: {
              revisionId: bonusRevision.id,
              points: bonusRevision.score,
            },
          }),
        entries: evidenceItems.map((item) => {
          const revision = item.entries[0]?.revisions[0];
          return {
            revisionId: revision?.id ?? null,
            gradeItemId: item.id,
            itemName: item.name,
            itemWeight: item.itemWeight,
            maxScore: item.maxScore,
            status: revision?.status ?? GradeValueStatus.NOT_ENTERED,
            score: revision?.score ?? null,
          };
        }),
      };
    });
  const result = calculateCourseGrade(components, override);
  const inputSnapshot = {
    schemeId: gradebook.schemeId,
    schemeVersion: gradebook.scheme.versionNumber,
    calculationRuleVersion: COURSE_GRADE_RULE_VERSION,
    studentId,
    components: result.componentResults,
    override: effectiveOverrideRevision
      ? {
          revisionId: effectiveOverrideRevision.id,
          status: effectiveOverrideRevision.status,
          score: effectiveOverrideRevision.score?.toFixed(4) ?? null,
        }
      : null,
  };
  const fingerprint = gradeFingerprint(inputSnapshot);
  const state = await transaction.studentCourseGradeState.upsert({
    where: { gradebookId_studentId: { gradebookId, studentId } },
    update: {},
    create: { gradebookId, studentId },
  });
  await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StudentCourseGradeState"
    WHERE "id" = ${state.id}
    FOR UPDATE
  `;
  const latest = await transaction.studentCourseGradeRevision.findFirst({
    where: { stateId: state.id },
    orderBy: { revisionNumber: "desc" },
  });
  if (latest && gradeFingerprint(latest.inputSnapshotJson) === fingerprint)
    return { revision: latest, reused: true };
  const existing = await transaction.studentCourseGradeRevision.findUnique({
    where: {
      stateId_inputFingerprint: {
        stateId: state.id,
        inputFingerprint: fingerprint,
      },
    },
    select: { id: true },
  });
  const inputFingerprint = existing
    ? gradeFingerprint({ fingerprint, previousRevisionId: latest?.id })
    : fingerprint;
  const revision = await transaction.studentCourseGradeRevision.create({
    data: {
      stateId: state.id,
      gradebookId,
      schemeId: gradebook.schemeId,
      studentId,
      revisionNumber: (latest?.revisionNumber ?? 0) + 1,
      inputFingerprint,
      calculationRuleVersion: COURSE_GRADE_RULE_VERSION,
      status: result.status,
      calculatedScore: result.calculatedScore,
      effectiveStatus: result.effectiveStatus,
      effectiveScore: result.effectiveScore,
      componentResultsJson: jsonValue(result.componentResults),
      inputSnapshotJson: jsonValue(inputSnapshot),
      calculatedById,
    },
  });
  return { revision, reused: false };
}

export async function recalculateTeacherGradebook(
  teacherId: string,
  gradebookId: string,
) {
  return prisma.$transaction(
    async (transaction) => {
      const gradebook = await ownedGradebookOrThrow(
        teacherId,
        gradebookId,
        transaction,
      );
      const memberships = await transaction.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        orderBy: { studentId: "asc" },
        select: { studentId: true },
      });
      let createdCount = 0;
      let reusedCount = 0;
      const revisions = [];
      for (const membership of memberships) {
        const result = await calculateStudentGradeInTransaction(
          transaction,
          gradebookId,
          membership.studentId,
          teacherId,
        );
        revisions.push(result.revision);
        if (result.reused) reusedCount += 1;
        else createdCount += 1;
      }
      return {
        studentCount: memberships.length,
        createdCount,
        reusedCount,
        revisions,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function publishTeacherGradebook(
  teacherId: string,
  gradebookId: string,
  context: AuditRequestContext,
) {
  return prisma.$transaction(
    async (transaction) => {
      await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "CourseGradebook"
        WHERE "id" = ${gradebookId}
        FOR UPDATE
      `;
      const gradebook = await ownedGradebookOrThrow(
        teacherId,
        gradebookId,
        transaction,
      );
      const memberships = await transaction.classMembership.findMany({
        where: {
          classroomId: gradebook.classroomId,
          status: MembershipStatus.ACTIVE,
        },
        orderBy: { studentId: "asc" },
        select: { studentId: true },
      });
      if (memberships.length === 0) {
        throw new GradebookOperationError("当前班级没有在读学生。", 409);
      }
      const revisions = [];
      for (const membership of memberships) {
        revisions.push(
          (
            await calculateStudentGradeInTransaction(
              transaction,
              gradebookId,
              membership.studentId,
              teacherId,
            )
          ).revision,
        );
      }
      const inputFingerprint = gradeFingerprint({
        ruleVersion: COURSE_GRADE_RULE_VERSION,
        gradebookId,
        schemeId: gradebook.schemeId,
        revisions: revisions
          .map((revision) => ({
            id: revision.id,
            studentId: revision.studentId,
            inputFingerprint: revision.inputFingerprint,
          }))
          .sort((left, right) => left.studentId.localeCompare(right.studentId)),
      });
      const replay = await transaction.gradebookPublication.findUnique({
        where: {
          gradebookId_inputFingerprint: { gradebookId, inputFingerprint },
        },
      });
      if (replay) {
        await transaction.courseGradebook.update({
          where: { id: gradebookId },
          data: { currentPublicationId: replay.id },
        });
        const outcomeAttainment =
          await tryAutoGenerateOutcomeAttainmentInTransaction(
            transaction,
            teacherId,
            gradebookId,
            context,
          );
        return { ...replay, reused: true, outcomeAttainment };
      }
      const latest = await transaction.gradebookPublication.findFirst({
        where: { gradebookId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const publication = await transaction.gradebookPublication.create({
        data: {
          gradebookId,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          inputFingerprint,
          publishedById: teacherId,
        },
      });
      await transaction.gradebookPublicationStudent.createMany({
        data: revisions.map((revision) => ({
          publicationId: publication.id,
          studentId: revision.studentId,
          gradeRevisionId: revision.id,
        })),
      });
      await transaction.courseGradebook.update({
        where: { id: gradebookId },
        data: { currentPublicationId: publication.id },
      });
      const outcomeAttainment =
        await tryAutoGenerateOutcomeAttainmentInTransaction(
          transaction,
          teacherId,
          gradebookId,
          context,
        );
      await writeGovernanceAuditLog(transaction, {
        actorId: teacherId,
        action: AuditAction.GRADEBOOK_PUBLISHED,
        targetType: AuditTargetType.GRADEBOOK_PUBLICATION,
        targetId: publication.id,
        summary: `发布班级成绩版本 ${publication.versionNumber}`,
        beforeData: gradebook.currentPublicationId
          ? { currentPublicationId: gradebook.currentPublicationId }
          : null,
        afterData: {
          gradebookId,
          versionNumber: publication.versionNumber,
          studentCount: revisions.length,
          inputFingerprint,
          calculationRuleVersion: COURSE_GRADE_RULE_VERSION,
          outcomeAttainmentGenerated: outcomeAttainment.generated,
        },
        context,
      });
      return { ...publication, reused: false, outcomeAttainment };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

export async function getTeacherGradebookWorkspace(
  teacherId: string,
  gradebookId: string,
) {
  const gradebook = await ownedGradebookOrThrow(teacherId, gradebookId);
  const [
    items,
    memberships,
    states,
    publications,
    assignments,
    overrides,
    attainment,
    courseOverview,
    teacherCourses,
  ] = await Promise.all([
    prisma.gradeItem.findMany({
      where: { gradebookId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: {
        entries: {
          include: {
            revisions: {
              orderBy: { revisionNumber: "desc" },
              take: 1,
            },
          },
        },
      },
    }),
    prisma.classMembership.findMany({
      where: {
        classroomId: gradebook.classroomId,
        status: MembershipStatus.ACTIVE,
      },
      orderBy: { joinedAt: "asc" },
      select: {
        studentId: true,
        student: {
          select: {
            profile: { select: { displayName: true, studentNo: true } },
          },
        },
      },
    }),
    prisma.studentCourseGradeState.findMany({
      where: { gradebookId },
      include: {
        revisions: { orderBy: { revisionNumber: "desc" }, take: 1 },
      },
    }),
    prisma.gradebookPublication.findMany({
      where: { gradebookId },
      orderBy: { versionNumber: "desc" },
    }),
    prisma.assignment.findMany({
      where: {
        classroomId: gradebook.classroomId,
        deletedAt: null,
        status: { not: "REVOKED" },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        title: true,
        status: true,
        totalPoints: true,
        publishedAt: true,
        examSession: { select: { type: true, cancelledAt: true } },
        category: true,
        categoryNeedsReview: true,
      },
    }),
    prisma.studentFinalGradeOverride.findMany({
      where: { gradebookId },
      select: {
        studentId: true,
        revisions: {
          orderBy: { revisionNumber: "desc" },
          take: 1,
          select: { sourceType: true },
        },
      },
    }),
    gradebook.currentPublicationId
      ? prisma.courseOutcomeAttainmentRun.findFirst({
          where: {
            gradebookId,
            gradebookPublicationId: gradebook.currentPublicationId,
          },
          orderBy: { versionNumber: "desc" },
          select: {
            results: {
              where: { meanScore: { not: null } },
              select: { id: true },
              take: 1,
            },
          },
        })
      : null,
    getTeacherGradebookOverview(teacherId, gradebook.course.id),
    prisma.course.findMany({
      where: {
        teacherId,
        OR: [{ status: { not: "ARCHIVED" } }, { id: gradebook.course.id }],
      },
      orderBy: [{ updatedAt: "desc" }],
      select: {
        id: true,
        name: true,
        courseNo: true,
        term: true,
        currentPublishedAssessmentSchemeId: true,
        gradebooks: {
          where: { classroom: evaluationClassroom(teacherId) },
          orderBy: [{ updatedAt: "desc" }],
          select: { id: true, schemeId: true },
        },
      },
    }),
  ]);
  const activeStudentIds = new Set(
    memberships.map(({ studentId }) => studentId),
  );
  const currentGradeSources = new Set<GradeSourceType>();
  for (const item of items) {
    if (!item.enabled) continue;
    for (const entry of item.entries) {
      const revision = entry.revisions[0];
      if (revision && activeStudentIds.has(entry.studentId)) {
        currentGradeSources.add(revision.sourceType);
      }
    }
  }
  for (const override of overrides) {
    const revision = override.revisions[0];
    if (revision && activeStudentIds.has(override.studentId)) {
      currentGradeSources.add(revision.sourceType);
    }
  }
  const latestByStudent = new Map(
    states
      .filter((state) => state.revisions[0])
      .map((state) => [state.studentId, state.revisions[0]!] as const),
  );
  const publishedRows = gradebook.currentPublicationId
    ? await prisma.gradebookPublicationStudent.findMany({
        where: { publicationId: gradebook.currentPublicationId },
        select: { studentId: true, gradeRevisionId: true },
      })
    : [];
  const publicationMatchesDraft =
    publishedRows.length > 0 &&
    publishedRows.length === activeStudentIds.size &&
    publishedRows.every(
      ({ studentId, gradeRevisionId }) =>
        activeStudentIds.has(studentId) &&
        latestByStudent.get(studentId)?.id === gradeRevisionId,
    );
  return {
    gradebook,
    items,
    publicationMatchesDraft,
    currentGradeSources: [...currentGradeSources],
    students: memberships.map((membership) => ({
      id: membership.studentId,
      studentNo: membership.student.profile?.studentNo ?? null,
      displayName: membership.student.profile?.displayName ?? "未命名学生",
      latestGrade: latestByStudent.get(membership.studentId) ?? null,
    })),
    assignments: assignments.map((assignment) => ({
      ...assignment,
      syncBlockedReasons: Object.fromEntries(
        gradebook.scheme.components.map((component) => [
          component.id,
          assignment.examSession
            ? examGradeSyncIssue(assignment.examSession, component)
            : assignmentSyncIssue(assignment.category, component),
        ]),
      ),
      legacyBindingWarning: items.some(
        (item) =>
          item.assignmentId === assignment.id &&
          gradebook.scheme.components.some(
            (component) =>
              component.id === item.componentId &&
              (assignment.examSession
                ? examGradeSyncIssue(assignment.examSession, component)
                : assignmentSyncIssue(assignment.category, component)),
          ),
      ),
    })),
    currentPublication:
      publications.find((item) => item.id === gradebook.currentPublicationId) ??
      null,
    publicationHistory: publications,
    hasOutcomeAttainment: Boolean(attainment?.results.length),
    navigationContext: {
      courses: teacherCourses.map((courseItem) => {
        const preferred =
          courseItem.gradebooks.find(
            (book) =>
              courseItem.currentPublishedAssessmentSchemeId &&
              book.schemeId === courseItem.currentPublishedAssessmentSchemeId,
          ) ?? courseItem.gradebooks[0];
        return {
          id: courseItem.id,
          name: courseItem.name,
          courseNo: courseItem.courseNo,
          term: courseItem.term,
          primaryGradebookId: preferred?.id ?? null,
        };
      }),
      siblingClassrooms: groupCourseGradebooks(
        courseOverview.classrooms,
        courseOverview.gradebooks.map((book) => ({
          ...book,
          currentPublication: book.currentPublication
            ? {
                id: book.currentPublication.id,
                versionNumber: book.currentPublication.versionNumber,
                publishedAt: new Date(
                  book.currentPublication.publishedAt,
                ).toISOString(),
              }
            : null,
        })),
        courseOverview.currentScheme?.id ?? null,
      ).map((row) => ({
        classroomId: row.classroom.id,
        classroomName: row.classroom.name,
        studentCount: row.classroom.studentCount,
        gradebookId: row.primary?.id ?? null,
        publishedVersion:
          row.primary?.currentPublication?.versionNumber ?? null,
        canCreate: row.canCreate,
        expectedSchemeId: courseOverview.currentScheme?.id ?? null,
      })),
    },
  };
}

const directorySchemeSelect = {
  id: true,
  versionNumber: true,
  sourcePublishedSyllabusStructureId: true,
  components: {
    where: { enabled: true },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      weight: true,
      enabled: true,
    },
  },
  outcomes: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      code: true,
      title: true,
      attainmentThreshold: true,
    },
  },
  publishedAssessmentOutcomeMappings: {
    select: {
      componentId: true,
      outcomeId: true,
      allocationRate: true,
    },
  },
} satisfies Prisma.PublishedAssessmentSchemeSelect;

export interface TeacherGradebookDirectoryRow {
  classroomId: string;
  classroomName: string;
  linked: boolean;
  studentCount: number;
  gradebookId: string | null;
  schemeVersion: number | null;
  historical: boolean;
  canCreate: boolean;
  publishedVersion: number | null;
  publicationId: string | null;
  avgScore: string | null;
  failCount: number;
  mappingReady: boolean;
  outcomeSummaryText: string;
}

export async function getTeacherCourseGradebookDirectory(
  teacherId: string,
  courseId: string,
) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      name: true,
      term: true,
      currentPublishedAssessmentScheme: { select: directorySchemeSelect },
      classrooms: {
        where: evaluationClassroom(teacherId, courseId),
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          status: true,
          memberships: {
            where: { status: MembershipStatus.ACTIVE },
            select: { studentId: true },
          },
        },
      },
      gradebooks: {
        where: { classroom: evaluationClassroom(teacherId, courseId) },
        select: {
          id: true,
          classroom: {
            select: {
              id: true,
              name: true,
              status: true,
              _count: {
                select: {
                  memberships: { where: { status: MembershipStatus.ACTIVE } },
                },
              },
            },
          },
          scheme: { select: directorySchemeSelect },
          currentPublication: {
            select: { id: true, versionNumber: true, publishedAt: true },
          },
        },
      },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");

  const currentScheme = course.currentPublishedAssessmentScheme;
  const activeStudentsByClassroomId = new Map(
    course.classrooms.map((classroom) => [
      classroom.id,
      new Set(classroom.memberships.map(({ studentId }) => studentId)),
    ]),
  );
  const grouped = groupCourseGradebooks(
    course.classrooms.map(({ memberships, ...classroom }) => ({
      ...classroom,
      studentCount: memberships.length,
    })),
    course.gradebooks.map(
      ({ classroom: { _count, ...classroom }, ...book }) => ({
        ...book,
        classroom: { ...classroom, studentCount: _count.memberships },
        currentPublication: book.currentPublication
          ? {
              ...book.currentPublication,
              publishedAt: book.currentPublication.publishedAt.toISOString(),
            }
          : null,
      }),
    ),
    currentScheme?.id ?? null,
  );
  const booksById = new Map(course.gradebooks.map((book) => [book.id, book]));
  const states = booksById.size
    ? await prisma.studentCourseGradeState.findMany({
        where: { gradebookId: { in: [...booksById.keys()] } },
        select: {
          gradebookId: true,
          studentId: true,
          revisions: {
            orderBy: { revisionNumber: "desc" },
            take: 1,
            select: {
              effectiveStatus: true,
              effectiveScore: true,
              componentResultsJson: true,
            },
          },
        },
      })
    : [];
  const statesByGradebookId = new Map<string, typeof states>();
  for (const state of states) {
    const bucket = statesByGradebookId.get(state.gradebookId) ?? [];
    bucket.push(state);
    statesByGradebookId.set(state.gradebookId, bucket);
  }

  const rows: TeacherGradebookDirectoryRow[] = grouped.flatMap((row) =>
    [row.primary, ...row.history].map((summary, index) => {
      const book = summary ? booksById.get(summary.id) : undefined;
      const scheme = book?.scheme ?? currentScheme;
      const activeStudentIds = activeStudentsByClassroomId.get(
        row.classroom.id,
      );
      const bookStates = book
        ? (statesByGradebookId.get(book.id) ?? []).filter(
            ({ studentId }) =>
              !activeStudentIds || activeStudentIds.has(studentId),
          )
        : [];

      const scoredValues: number[] = [];
      let failCount = 0;
      const studentComponentInputs: Array<{
        studentId: string;
        components: Record<string, LiveComponentScoreSnapshot>;
      }> = [];

      for (const st of bookStates) {
        const rev = st.revisions[0];
        if (!rev) continue;
        if (
          rev.effectiveStatus === GradeValueStatus.SCORED &&
          rev.effectiveScore !== null
        ) {
          const val = Number(rev.effectiveScore);
          if (Number.isFinite(val)) {
            scoredValues.push(val);
            if (val < 60) failCount += 1;
          }
        } else if (rev.effectiveStatus === GradeValueStatus.ABSENT) {
          failCount += 1;
        }

        const rawComponents = Array.isArray(rev.componentResultsJson)
          ? (rev.componentResultsJson as Array<{
              componentId?: string;
              status?: string;
              score?: string | null;
            }>)
          : [];
        const compRecord: Record<string, LiveComponentScoreSnapshot> = {};
        for (const item of rawComponents) {
          if (typeof item.componentId !== "string") continue;
          const num =
            item.score !== null && item.score !== undefined
              ? Number(item.score)
              : Number.NaN;
          compRecord[item.componentId] = {
            componentId: item.componentId,
            status:
              item.status === "COMPLETE" || item.status === "EXEMPT"
                ? item.status
                : "INCOMPLETE",
            score: Number.isFinite(num) ? num : null,
            displayScore: Number.isFinite(num) ? Math.ceil(num) : null,
          };
        }
        studentComponentInputs.push({
          studentId: st.studentId,
          components: compRecord,
        });
      }

      const avgScore =
        scoredValues.length > 0
          ? (
              scoredValues.reduce((sum, v) => sum + v, 0) / scoredValues.length
            ).toFixed(1)
          : null;

      let mappingReady = false;
      let outcomeSummaryText = "待发布考核方案";
      if (scheme) {
        const outcomeResult = computeLiveGradebookOutcomes({
          sourcePublishedSyllabusStructureId:
            scheme.sourcePublishedSyllabusStructureId,
          components: scheme.components.map((c) => ({
            id: c.id,
            code: c.code,
            name: c.name,
            weight: c.weight.toFixed(4),
            enabled: c.enabled,
          })),
          outcomes: scheme.outcomes.map((o) => ({
            id: o.id,
            code: o.code,
            title: o.title,
            attainmentThreshold: o.attainmentThreshold.toFixed(4),
          })),
          mappings: scheme.publishedAssessmentOutcomeMappings.map((m) => ({
            componentId: m.componentId,
            outcomeId: m.outcomeId,
            allocationRate: m.allocationRate.toFixed(4),
          })),
          students: studentComponentInputs,
        });
        mappingReady = outcomeResult.readiness.ready;
        if (!mappingReady) {
          outcomeSummaryText =
            outcomeResult.readiness.reasonCode === "SYLLABUS_OUTCOMES_REQUIRED"
              ? "未配置大纲课程目标"
              : "未配目标映射";
        } else if (!book || studentComponentInputs.length === 0) {
          outcomeSummaryText = "待录入成绩自动核算";
        } else {
          const withScores = outcomeResult.outcomes.filter(
            (o) => o.attainmentIndex !== null,
          );
          if (withScores.length === 0) {
            outcomeSummaryText = "成绩录入中";
          } else {
            const attainedCount = withScores.filter(
              (o) => o.attained === true,
            ).length;
            const avgIndex =
              withScores.reduce((sum, o) => sum + (o.attainmentIndex ?? 0), 0) /
              withScores.length;
            outcomeSummaryText = `${attainedCount}/${outcomeResult.outcomes.length} 达标 (${avgIndex.toFixed(2)})`;
          }
        }
      }

      return {
        classroomId: row.classroom.id,
        classroomName: row.classroom.name,
        linked: row.linked,
        studentCount: row.classroom.studentCount,
        gradebookId: book?.id ?? null,
        schemeVersion: scheme?.versionNumber ?? null,
        historical: index > 0,
        canCreate: index === 0 && row.canCreate,
        publishedVersion: book?.currentPublication?.versionNumber ?? null,
        publicationId: book?.currentPublication?.id ?? null,
        avgScore,
        failCount,
        mappingReady,
        outcomeSummaryText,
      };
    }),
  );

  return {
    courseName: course.name,
    term: course.term,
    currentSchemeId: currentScheme?.id ?? null,
    rows,
  };
}

export async function getTeacherGradebookPageContext(
  teacherId: string,
  courseId: string,
  gradebookId: string,
) {
  const book = await prisma.courseGradebook.findFirst({
    where: {
      id: gradebookId,
      courseId,
      course: { teacherId },
      classroom: { teacherId },
    },
    select: { classroomId: true, classroom: { select: { courseId: true } } },
  });
  if (!book) throw new ResourceNotFoundError("形成性评价数据不存在。");
  return {
    classroomId: book.classroomId,
    linkedClassroomId:
      book.classroom.courseId === courseId ? book.classroomId : null,
  };
}

export async function listTeacherCourseGradebooks(
  teacherId: string,
  courseId: string,
  classroomId?: string,
) {
  await ownedCourseOrThrow(teacherId, courseId);
  await getTeacherCourseClassroom(teacherId, courseId, classroomId);
  return prisma.courseGradebook.findMany({
    where: { courseId, ...(classroomId ? { classroomId } : {}) },
    include: {
      classroom: { select: { id: true, name: true } },
      scheme: { select: { id: true, versionNumber: true } },
      currentPublication: {
        select: { id: true, versionNumber: true, publishedAt: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getTeacherGradebookOverview(
  teacherId: string,
  courseId: string,
  classroomId?: string,
) {
  const course = await ownedCourseOrThrow(teacherId, courseId);
  await getTeacherCourseClassroom(teacherId, courseId, classroomId);
  const [classrooms, gradebooks, currentScheme] = await Promise.all([
    prisma.classroom.findMany({
      where: {
        ...evaluationClassroom(teacherId, courseId),
        ...(classroomId ? { id: classroomId } : {}),
      },
      select: {
        id: true,
        name: true,
        status: true,
        _count: {
          select: {
            memberships: { where: { status: MembershipStatus.ACTIVE } },
          },
        },
      },
    }),
    prisma.courseGradebook.findMany({
      where: {
        courseId,
        classroom: evaluationClassroom(teacherId, courseId),
        ...(classroomId ? { classroomId } : {}),
      },
      select: {
        id: true,
        classroom: {
          select: {
            id: true,
            name: true,
            status: true,
            _count: {
              select: {
                memberships: { where: { status: MembershipStatus.ACTIVE } },
              },
            },
          },
        },
        scheme: { select: { id: true, versionNumber: true } },
        currentPublication: {
          select: { id: true, versionNumber: true, publishedAt: true },
        },
      },
    }),
    course.currentPublishedAssessmentSchemeId
      ? prisma.publishedAssessmentScheme.findUnique({
          where: { id: course.currentPublishedAssessmentSchemeId },
          select: { id: true, versionNumber: true },
        })
      : null,
  ]);
  return {
    currentScheme,
    classrooms: classrooms.map(({ _count, ...classroom }) => ({
      ...classroom,
      studentCount: _count.memberships,
    })),
    gradebooks: gradebooks.map(
      ({ classroom: { _count, ...classroom }, ...gradebook }) => ({
        ...gradebook,
        classroom: { ...classroom, studentCount: _count.memberships },
      }),
    ),
  };
}

export async function getStudentPublishedCourseGrades(
  studentId: string,
  courseId: string,
) {
  const memberships = await prisma.classMembership.findMany({
    where: {
      studentId,
      status: MembershipStatus.ACTIVE,
      classroom: { courseId },
    },
    select: { classroomId: true, classroom: { select: { name: true } } },
  });
  if (memberships.length === 0) {
    throw new ResourceNotFoundError("课程不存在。");
  }
  const gradebooks = await prisma.courseGradebook.findMany({
    where: {
      courseId,
      classroomId: { in: memberships.map((item) => item.classroomId) },
      currentPublicationId: { not: null },
    },
    include: {
      classroom: { select: { id: true, name: true } },
      scheme: {
        select: { id: true, versionNumber: true, calculationRuleVersion: true },
      },
      currentPublication: {
        include: {
          students: {
            where: { studentId },
            include: { gradeRevision: true },
          },
        },
      },
    },
  });
  return gradebooks.flatMap((gradebook) => {
    const row = gradebook.currentPublication?.students[0];
    if (!row || !gradebook.currentPublication) return [];
    return [
      {
        gradebookId: gradebook.id,
        classroom: gradebook.classroom,
        scheme: gradebook.scheme,
        publication: {
          id: gradebook.currentPublication.id,
          versionNumber: gradebook.currentPublication.versionNumber,
          publishedAt: gradebook.currentPublication.publishedAt,
        },
        result: row.gradeRevision,
      },
    ];
  });
}

export async function listStudentPublishedCourseGradeResults(
  studentId: string,
) {
  const gradebooks = await prisma.courseGradebook.findMany({
    where: {
      currentPublicationId: { not: null },
      classroom: {
        memberships: { some: { studentId, status: MembershipStatus.ACTIVE } },
      },
    },
    include: {
      course: { select: { id: true, name: true, courseNo: true, term: true } },
      classroom: { select: { id: true, name: true } },
      scheme: { select: { versionNumber: true, calculationRuleVersion: true } },
      currentPublication: {
        include: {
          students: {
            where: { studentId },
            include: { gradeRevision: true },
          },
        },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  return gradebooks.flatMap((gradebook) => {
    const row = gradebook.currentPublication?.students[0];
    if (!row || !gradebook.currentPublication) return [];
    return [
      {
        gradebookId: gradebook.id,
        course: gradebook.course,
        classroom: gradebook.classroom,
        scheme: gradebook.scheme,
        publication: {
          versionNumber: gradebook.currentPublication.versionNumber,
          publishedAt: gradebook.currentPublication.publishedAt,
        },
        result: row.gradeRevision,
      },
    ];
  });
}

export async function listStudentCourseEvaluationContexts(
  studentId: string,
  activeOnly = false,
) {
  const memberships = await prisma.classMembership.findMany({
    where: activeOnly
      ? activeMembership(studentId)
      : {
          studentId,
          status: MembershipStatus.ACTIVE,
          classroom: { course: { is: { status: { not: "DRAFT" } } } },
        },
    select: {
      classroom: {
        select: {
          id: true,
          name: true,
          status: true,
          course: {
            select: {
              id: true,
              name: true,
              term: true,
              status: true,
              courseNo: true,
              template: { select: { coverKey: true } },
              teacher: {
                select: { profile: { select: { displayName: true } } },
              },
            },
          },
        },
      },
    },
    orderBy: { classroom: { name: "asc" } },
  });
  return memberships.flatMap(({ classroom }) =>
    classroom.course
      ? [
          {
            course: classroom.course,
            classroom: {
              id: classroom.id,
              name: classroom.name,
              status: classroom.status,
            },
          },
        ]
      : [],
  );
}
