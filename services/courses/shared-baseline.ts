import { isMatchingCourseSource } from "./shared-source";
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import {
  AIEnhancementStatus,
  AuditAction,
  AuditTargetType,
  CourseStatus,
  KnowledgeGraphStatus,
  NotificationSourceType,
  NotificationType,
  Prisma,
  QuestionStatus,
  SyllabusParseStatus,
  UserStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { ASSESSMENT_SCHEME_RULE_VERSION } from "@/services/assessment-schemes/constants";
import { publishableAssessmentSchemeSchema } from "@/services/assessment-schemes/schemas";
import { writeGovernanceAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { CourseOperationError } from "@/services/courses/errors";
import {
  buildSharedAssetSyncNotification,
  decideAssessmentAutoSync,
  resolveSyllabusMetadataForSharedImport,
  summarizeAssessmentStructure,
  summarizeKnowledgeGraphStructure,
  summarizeSyllabusStructure,
} from "@/services/courses/shared-baseline-helpers";
import type {
  CourseCategorySharedSummary,
  SharedAssessmentSummary,
  SharedKnowledgeGraphSummary,
  SharedSyllabusSummary,
} from "@/services/courses/shared-baseline-types";
import {
  KNOWLEDGE_GRAPH_GENERATOR_VERSION,
  KNOWLEDGE_GRAPH_PROMPT_VERSION,
  KNOWLEDGE_GRAPH_RULE_VERSION,
} from "@/services/knowledge-graph/constants";
import { knowledgeGraphStructureSchema } from "@/services/knowledge-graph/schemas";
import { createNotification } from "@/services/notifications/service";
import { getStorageService } from "@/services/storage";
import type { StorageService } from "@/services/storage/types";
import {
  SYLLABUS_PARSER_VERSION,
  SYLLABUS_PROMPT_VERSION,
  SYLLABUS_RULE_VERSION,
} from "@/services/syllabus-parsing/constants";

function jsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function teacherDisplayName(user: {
  profile?: { displayName: string | null } | null;
  email?: string | null;
}): string {
  const name = user.profile?.displayName?.trim();
  if (name) return name;
  return "同校教师";
}

function generatedSyllabusStorageKey(originalName: string): string {
  const ext = path.extname(originalName).toLowerCase() || ".pdf";
  return `course-syllabi/${randomUUID()}${ext}`;
}

async function cleanupStorageKey(
  storage: StorageService,
  storageKey: string,
  logger: Pick<Console, "error"> = console,
) {
  try {
    await storage.delete(storageKey);
  } catch (error) {
    logger.error("[shared-baseline-storage-cleanup-failed]", error);
  }
}

async function loadTeacherSchoolId(
  teacherId: string,
  client: typeof prisma | Prisma.TransactionClient = prisma,
): Promise<string | null> {
  const teacher = await client.user.findUnique({
    where: { id: teacherId },
    select: { schoolId: true },
  });
  return teacher?.schoolId ?? null;
}

async function loadCategorySharedSummaryInternal(
  categoryId: string,
  schoolId: string,
  excludeCourseId?: string,
  targetName?: string,
): Promise<CourseCategorySharedSummary | null> {
  const category = await prisma.questionCourseCategory.findFirst({
    where: { id: categoryId, schoolId, isActive: true },
    select: {
      id: true,
      name: true,
      courseNo: true,
      sharedBaseline: {
        select: {
          latestSyllabusStructure: {
            select: {
              id: true,
              syllabusId: true,
              versionNumber: true,
              structureJson: true,
              publishedAt: true,
              course: {
                select: {
                  id: true,
                  name: true,
                  term: true,
                  status: true,
                },
              },
              syllabus: {
                select: { originalName: true },
              },
              publishedBy: {
                select: {
                  email: true,
                  profile: { select: { displayName: true } },
                },
              },
            },
          },
          latestAssessmentScheme: {
            select: {
              id: true,
              versionNumber: true,
              structureJson: true,
              publishedAt: true,
              course: {
                select: {
                  id: true,
                  name: true,
                  term: true,
                  status: true,
                },
              },
              publishedBy: {
                select: {
                  email: true,
                  profile: { select: { displayName: true } },
                },
              },
            },
          },
          latestKnowledgeGraphVersion: {
            select: {
              id: true,
              versionNumber: true,
              structureJson: true,
              publishedAt: true,
              course: {
                select: {
                  id: true,
                  name: true,
                  term: true,
                  status: true,
                },
              },
              publishedBy: {
                select: {
                  email: true,
                  profile: { select: { displayName: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!category) return null;

  const baseline = category.sharedBaseline;
  const rawSyllabus = baseline?.latestSyllabusStructure ?? null;
  const rawAssessment = baseline?.latestAssessmentScheme ?? null;
  const rawGraph = baseline?.latestKnowledgeGraphVersion ?? null;

  const usableSyllabus =
    rawSyllabus &&
    isMatchingCourseSource(rawSyllabus.course, targetName ?? category.name) &&
    rawSyllabus.course.id !== excludeCourseId
      ? rawSyllabus
      : null;

  const usableAssessment =
    rawAssessment &&
    isMatchingCourseSource(rawAssessment.course, targetName ?? category.name) &&
    rawAssessment.course.id !== excludeCourseId
      ? rawAssessment
      : null;

  const usableGraph =
    rawGraph &&
    isMatchingCourseSource(rawGraph.course, targetName ?? category.name) &&
    rawGraph.course.id !== excludeCourseId
      ? rawGraph
      : null;

  const [sharedQuestionCount, confirmedBindingCount] = await Promise.all([
    prisma.question.count({
      where: {
        questionCategoryId: category.id,
        status: QuestionStatus.ACTIVE,
        deletedAt: null,
      },
    }),
    usableGraph
      ? prisma.questionKnowledgeGraphBinding.count({
          where: {
            courseId: usableGraph.course.id,
            question: {
              questionCategoryId: category.id,
              status: QuestionStatus.ACTIVE,
              deletedAt: null,
            },
          },
        })
      : Promise.resolve(0),
  ]);

  let syllabus: SharedSyllabusSummary | null = null;
  if (usableSyllabus) {
    const counts = summarizeSyllabusStructure(usableSyllabus.structureJson);
    syllabus = {
      structureId: usableSyllabus.id,
      syllabusId: usableSyllabus.syllabusId,
      versionNumber: usableSyllabus.versionNumber,
      sourceCourseId: usableSyllabus.course.id,
      sourceCourseName: usableSyllabus.course.name,
      sourceTerm: usableSyllabus.course.term,
      teacherName: teacherDisplayName(usableSyllabus.publishedBy),
      originalFileName: usableSyllabus.syllabus.originalName,
      updatedAt: usableSyllabus.publishedAt.toISOString(),
      ...counts,
    };
  }

  let assessment: SharedAssessmentSummary | null = null;
  if (usableAssessment) {
    const summary = summarizeAssessmentStructure(
      usableAssessment.structureJson,
    );
    assessment = {
      schemeId: usableAssessment.id,
      versionNumber: usableAssessment.versionNumber,
      sourceCourseId: usableAssessment.course.id,
      sourceCourseName: usableAssessment.course.name,
      sourceTerm: usableAssessment.course.term,
      teacherName: teacherDisplayName(usableAssessment.publishedBy),
      updatedAt: usableAssessment.publishedAt.toISOString(),
      componentSummary: summary.componentSummary,
      components: summary.components,
    };
  }

  let knowledgeGraph: SharedKnowledgeGraphSummary | null = null;
  if (usableGraph) {
    const counts = summarizeKnowledgeGraphStructure(usableGraph.structureJson);
    knowledgeGraph = {
      graphVersionId: usableGraph.id,
      versionNumber: usableGraph.versionNumber,
      sourceCourseId: usableGraph.course.id,
      sourceCourseName: usableGraph.course.name,
      sourceTerm: usableGraph.course.term,
      teacherName: teacherDisplayName(usableGraph.publishedBy),
      updatedAt: usableGraph.publishedAt.toISOString(),
      ...counts,
      confirmedBindingCount,
    };
  }

  return {
    categoryId: category.id,
    categoryName: category.name,
    courseNo: category.courseNo,
    sharedQuestionCount,
    syllabus,
    assessment,
    knowledgeGraph,
  };
}

/**
 * 新建课程弹窗与课程目录前置查询：仅返回同校同分类的共享资产摘要。
 */
export async function getTeacherCategorySharedSummary(
  teacherId: string,
  categoryId: string,
): Promise<CourseCategorySharedSummary> {
  const schoolId = await loadTeacherSchoolId(teacherId);
  if (!schoolId) {
    throw new ResourceNotFoundError("课程分类不存在。");
  }
  const summary = await loadCategorySharedSummaryInternal(categoryId, schoolId);
  if (!summary) {
    throw new ResourceNotFoundError("课程分类不存在。");
  }
  return summary;
}

/**
 * 课程工作区与四步引导查询：返回当前课程所属同校分类的共享基线摘要（排除当前课程自身版本），
 * 并附带本课程当前草稿/正式版与同校最新基线的关联状态，便于第一栏直接展示预载来源与同步提示。
 */
export async function getCourseSharedBaselineSummary(
  teacherId: string,
  courseId: string,
): Promise<CourseCategorySharedSummary | null> {
  const [schoolId, course] = await Promise.all([
    loadTeacherSchoolId(teacherId),
    prisma.course.findFirst({
      where: { id: courseId, teacherId },
      select: {
        id: true,
        name: true,
        questionCategoryId: true,
        currentPublishedSyllabusStructureId: true,
        currentPublishedAssessmentSchemeId: true,
        currentPublishedKnowledgeGraphVersionId: true,
        questionCategory: { select: { schoolId: true } },
      },
    }),
  ]);
  if (!course || !schoolId || course.questionCategory.schoolId !== schoolId) {
    return null;
  }
  const [summary, latestSyllabus, assessmentDraft, graphDraft] =
    await Promise.all([
      loadCategorySharedSummaryInternal(
        course.questionCategoryId,
        schoolId,
        course.id,
        course.name,
      ),
      prisma.courseSyllabus.findFirst({
        where: { courseId: course.id, quarantinedAt: null },
        orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          sharedFromSyllabusId: true,
          parseDrafts: {
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { sharedFromStructureId: true },
          },
        },
      }),
      prisma.assessmentSchemeDraft.findUnique({
        where: { courseId: course.id },
        select: { id: true, sharedFromSchemeId: true },
      }),
      prisma.knowledgeGraphDraft.findFirst({
        where: {
          courseId: course.id,
          ...(course.currentPublishedSyllabusStructureId
            ? {
                sourceSyllabusStructureId:
                  course.currentPublishedSyllabusStructureId,
              }
            : {}),
        },
        orderBy: { updatedAt: "desc" },
        select: { id: true, sharedFromGraphVersionId: true },
      }),
    ]);

  if (!summary) return null;

  if (summary.syllabus) {
    const latestParseSharedStructureId =
      latestSyllabus?.parseDrafts[0]?.sharedFromStructureId ?? null;
    summary.syllabus.localLink = {
      isFromShared: Boolean(
        latestSyllabus?.sharedFromSyllabusId || latestParseSharedStructureId,
      ),
      matchesLatestShared:
        latestParseSharedStructureId === summary.syllabus.structureId,
      hasLocalContent: Boolean(latestSyllabus),
      hasPublished: Boolean(course.currentPublishedSyllabusStructureId),
    };
  }

  if (summary.assessment) {
    summary.assessment.localLink = {
      isFromShared: Boolean(assessmentDraft?.sharedFromSchemeId),
      matchesLatestShared:
        assessmentDraft?.sharedFromSchemeId === summary.assessment.schemeId,
      hasLocalContent: Boolean(assessmentDraft),
      hasPublished: Boolean(course.currentPublishedAssessmentSchemeId),
    };
  }

  if (summary.knowledgeGraph) {
    summary.knowledgeGraph.localLink = {
      isFromShared: Boolean(graphDraft?.sharedFromGraphVersionId),
      matchesLatestShared:
        graphDraft?.sharedFromGraphVersionId ===
        summary.knowledgeGraph.graphVersionId,
      hasLocalContent: Boolean(graphDraft),
      hasPublished: Boolean(course.currentPublishedKnowledgeGraphVersionId),
    };
  }

  return summary;
}

/**
 * 在事务内更新课程分类的同校共享基线指针。
 */
export async function upsertCategorySharedBaseline(
  tx: Prisma.TransactionClient,
  input: {
    courseId: string;
    actorId: string;
    assetType: "syllabus" | "assessment" | "graph";
    assetId: string;
    updatedAt?: Date;
  },
): Promise<{
  questionCategoryId: string;
  schoolId: string;
  courseName: string;
  courseTerm: string;
} | null> {
  const course = await tx.course.findUnique({
    where: { id: input.courseId },
    select: {
      id: true,
      name: true,
      term: true,
      status: true,
      questionCategoryId: true,
      questionCategory: { select: { schoolId: true, isActive: true } },
    },
  });
  if (
    !course ||
    course.status === CourseStatus.ARCHIVED ||
    !course.questionCategory.schoolId ||
    !course.questionCategory.isActive
  ) {
    return null;
  }

  const now = input.updatedAt ?? new Date();
  const patch =
    input.assetType === "syllabus"
      ? {
          latestSyllabusStructureId: input.assetId,
          syllabusUpdatedById: input.actorId,
          syllabusUpdatedAt: now,
        }
      : input.assetType === "assessment"
        ? {
            latestAssessmentSchemeId: input.assetId,
            assessmentUpdatedById: input.actorId,
            assessmentUpdatedAt: now,
          }
        : {
            latestKnowledgeGraphVersionId: input.assetId,
            graphUpdatedById: input.actorId,
            graphUpdatedAt: now,
          };

  await tx.courseCategorySharedBaseline.upsert({
    where: { questionCategoryId: course.questionCategoryId },
    create: {
      questionCategoryId: course.questionCategoryId,
      schoolId: course.questionCategory.schoolId,
      ...patch,
    },
    update: {
      schoolId: course.questionCategory.schoolId,
      ...patch,
    },
  });

  return {
    questionCategoryId: course.questionCategoryId,
    schoolId: course.questionCategory.schoolId,
    courseName: course.name,
    courseTerm: course.term,
  };
}

class SkipSharedPreloadError extends Error {
  constructor() {
    super("SKIP_SHARED_PRELOAD");
  }
}

const AUTO_PRELOAD_AUDIT_CONTEXT: AuditRequestContext = {
  ipAddress: null,
  userAgent: "system:shared-baseline-auto-preload",
};

/**
 * 载入同校共享教学大纲为本课程的待审核草稿（复制 PDF 到本课受控存储键 + 建解析稿 + 建初始审核稿）。
 * 不自动发布，保留教师核对与显式发布流程。
 */
export async function importSharedSyllabusToCourse(
  teacherId: string,
  courseId: string,
  context: AuditRequestContext,
  dependencies: {
    storage?: StorageService;
    logger?: Pick<Console, "error">;
    onlyWhenEmpty?: boolean;
  } = {},
) {
  const schoolId = await loadTeacherSchoolId(teacherId);
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      status: true,
      questionCategoryId: true,
      questionCategory: { select: { schoolId: true } },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  if (course.status === CourseStatus.ARCHIVED) {
    throw new CourseOperationError("已归档课程不支持载入共享大纲。", 409);
  }
  if (!schoolId || course.questionCategory.schoolId !== schoolId) {
    throw new CourseOperationError("当前课程分类暂无可用的同校共享大纲。", 409);
  }

  const baseline = await prisma.courseCategorySharedBaseline.findUnique({
    where: { questionCategoryId: course.questionCategoryId },
    select: {
      schoolId: true,
      latestSyllabusStructure: {
        select: {
          id: true,
          courseId: true,
          course: {
            select: { name: true, status: true, questionCategoryId: true },
          },
          versionNumber: true,
          structureJson: true,
          syllabus: {
            select: {
              id: true,
              originalName: true,
              mimeType: true,
              sizeBytes: true,
              checksumSha256: true,
              storageKey: true,
            },
          },
          parseDraft: {
            select: {
              promptVersion: true,
              ruleVersion: true,
              extractedTextMetadata: true,
            },
          },
        },
      },
    },
  });

  const sourceStructure = baseline?.latestSyllabusStructure;
  if (
    !baseline ||
    baseline.schoolId !== schoolId ||
    !sourceStructure ||
    sourceStructure.courseId === course.id ||
    sourceStructure.course.questionCategoryId !== course.questionCategoryId ||
    !isMatchingCourseSource(sourceStructure.course, course.name)
  ) {
    throw new CourseOperationError("同校尚未发布可复用的正式教学大纲。", 409);
  }

  const storage = dependencies.storage ?? getStorageService();
  const logger = dependencies.logger ?? console;
  let pdfBytes: Buffer;
  try {
    pdfBytes = await storage.read(sourceStructure.syllabus.storageKey);
  } catch (error) {
    logger.error("[shared-syllabus-read-failed]", error);
    throw new CourseOperationError(
      "共享大纲原文件读取失败，请直接上传大纲文件。",
      500,
    );
  }

  const newStorageKey = generatedSyllabusStorageKey(
    sourceStructure.syllabus.originalName,
  );
  try {
    await storage.save(newStorageKey, pdfBytes);
  } catch (error) {
    logger.error("[shared-syllabus-copy-failed]", error);
    throw new CourseOperationError("复制共享大纲文件失败，请稍后重试。", 500);
  }

  const checksum =
    sourceStructure.syllabus.checksumSha256 ??
    createHash("sha256").update(pdfBytes).digest("hex");
  const metadata = resolveSyllabusMetadataForSharedImport(
    sourceStructure.parseDraft.extractedTextMetadata,
    sourceStructure.structureJson,
  );

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
      const previousSyllabus = await tx.courseSyllabus.findFirst({
        where: { courseId },
        orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
        select: { versionNumber: true },
      });
      if (dependencies.onlyWhenEmpty && previousSyllabus) {
        throw new SkipSharedPreloadError();
      }
      const now = new Date();
      const createdSyllabus = await tx.courseSyllabus.create({
        data: {
          courseId,
          uploadedById: teacherId,
          sharedFromSyllabusId: sourceStructure.syllabus.id,
          versionNumber: (previousSyllabus?.versionNumber ?? 0) + 1,
          originalName: sourceStructure.syllabus.originalName,
          mimeType: sourceStructure.syllabus.mimeType,
          sizeBytes: pdfBytes.byteLength,
          checksumSha256: checksum,
          storageKey: newStorageKey,
        },
      });
      const createdDraft = await tx.syllabusParseDraft.create({
        data: {
          courseId,
          syllabusId: createdSyllabus.id,
          requestedById: teacherId,
          sharedFromStructureId: sourceStructure.id,
          status: SyllabusParseStatus.SUCCEEDED,
          parserVersion: SYLLABUS_PARSER_VERSION,
          promptVersion:
            sourceStructure.parseDraft.promptVersion || SYLLABUS_PROMPT_VERSION,
          ruleVersion:
            sourceStructure.parseDraft.ruleVersion || SYLLABUS_RULE_VERSION,
          structuredResult: jsonValue(sourceStructure.structureJson),
          extractedTextMetadata: jsonValue(metadata),
          startedAt: now,
          completedAt: now,
        },
      });
      const createdReview = await tx.syllabusReviewRevision.create({
        data: {
          courseId,
          syllabusId: createdSyllabus.id,
          parseDraftId: createdDraft.id,
          editedById: teacherId,
          revisionNumber: 1,
          structureJson: jsonValue(sourceStructure.structureJson),
        },
      });
      await writeGovernanceAuditLog(tx, {
        actorId: teacherId,
        action: AuditAction.SHARED_COURSE_ASSET_IMPORTED,
        targetType: AuditTargetType.SYLLABUS_REVIEW,
        targetId: createdReview.id,
        summary: `载入同校共享教学大纲草稿（来源版本 v${sourceStructure.versionNumber}）`,
        beforeData: null,
        afterData: {
          courseId,
          syllabusId: createdSyllabus.id,
          parseDraftId: createdDraft.id,
          reviewRevisionId: createdReview.id,
          sharedFromStructureId: sourceStructure.id,
          sourceCourseId: sourceStructure.courseId,
          sourceVersionNumber: sourceStructure.versionNumber,
        },
        context,
      });
      return {
        syllabusId: createdSyllabus.id,
        syllabusVersionNumber: createdSyllabus.versionNumber,
        draftId: createdDraft.id,
        reviewRevisionId: createdReview.id,
        sharedFromStructureId: sourceStructure.id,
        sourceVersionNumber: sourceStructure.versionNumber,
      };
    });
  } catch (error) {
    await cleanupStorageKey(storage, newStorageKey, logger);
    if (error instanceof SkipSharedPreloadError) {
      return null;
    }
    throw error;
  }
}

/**
 * 载入同校共享考核方案为本课程的待审核草稿（不自动发布，支持差异化修改权重后发布）。
 */
export async function importSharedAssessmentSchemeToCourse(
  teacherId: string,
  courseId: string,
  context: AuditRequestContext,
  options: { onlyWhenEmpty?: boolean } = {},
) {
  const schoolId = await loadTeacherSchoolId(teacherId);
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      status: true,
      questionCategoryId: true,
      currentPublishedSyllabusStructureId: true,
      questionCategory: { select: { schoolId: true } },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  if (course.status === CourseStatus.ARCHIVED) {
    throw new CourseOperationError("已归档课程不支持载入共享考核方案。", 409);
  }
  if (!course.currentPublishedSyllabusStructureId) {
    throw new CourseOperationError(
      "请先发布本课程的正式教学大纲，再载入共享考核方案。",
      409,
    );
  }
  if (!schoolId || course.questionCategory.schoolId !== schoolId) {
    throw new CourseOperationError(
      "当前课程分类暂无可用的同校共享考核方案。",
      409,
    );
  }

  const baseline = await prisma.courseCategorySharedBaseline.findUnique({
    where: { questionCategoryId: course.questionCategoryId },
    select: {
      schoolId: true,
      latestAssessmentScheme: {
        select: {
          id: true,
          courseId: true,
          course: {
            select: { name: true, status: true, questionCategoryId: true },
          },
          versionNumber: true,
          structureJson: true,
        },
      },
    },
  });
  const sourceScheme = baseline?.latestAssessmentScheme;
  if (
    !baseline ||
    baseline.schoolId !== schoolId ||
    !sourceScheme ||
    sourceScheme.courseId === course.id ||
    sourceScheme.course.questionCategoryId !== course.questionCategoryId ||
    !isMatchingCourseSource(sourceScheme.course, course.name)
  ) {
    throw new CourseOperationError("同校尚未发布可复用的正式考核方案。", 409);
  }

  const sourceFingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        sharedFromSchemeId: sourceScheme.id,
        targetSyllabusStructureId: course.currentPublishedSyllabusStructureId,
      }),
    )
    .digest("hex");

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
    const [existing, publishedCourse] = await Promise.all([
      tx.assessmentSchemeDraft.findUnique({
        where: { courseId },
      }),
      tx.course.findUnique({
        where: { id: courseId },
        select: { currentPublishedAssessmentSchemeId: true },
      }),
    ]);
    if (
      options.onlyWhenEmpty &&
      (existing || publishedCourse?.currentPublishedAssessmentSchemeId)
    ) {
      return null;
    }
    const revisionNumber = (existing?.revisionNumber ?? 0) + 1;
    const draft = existing
      ? await tx.assessmentSchemeDraft.update({
          where: { id: existing.id },
          data: {
            sourcePublishedSyllabusStructureId:
              course.currentPublishedSyllabusStructureId,
            sharedFromSchemeId: sourceScheme.id,
            revisionNumber,
            structureJson: jsonValue(sourceScheme.structureJson),
            sourceFingerprint,
          },
        })
      : await tx.assessmentSchemeDraft.create({
          data: {
            courseId,
            sourcePublishedSyllabusStructureId:
              course.currentPublishedSyllabusStructureId,
            createdById: teacherId,
            sharedFromSchemeId: sourceScheme.id,
            revisionNumber,
            structureJson: jsonValue(sourceScheme.structureJson),
            sourceFingerprint,
          },
        });
    const review = await tx.assessmentSchemeReviewRevision.create({
      data: {
        draftId: draft.id,
        courseId,
        sourcePublishedSyllabusStructureId:
          course.currentPublishedSyllabusStructureId,
        editedById: teacherId,
        revisionNumber,
        structureJson: jsonValue(sourceScheme.structureJson),
        sourceFingerprint,
      },
    });
    await writeGovernanceAuditLog(tx, {
      actorId: teacherId,
      action: AuditAction.SHARED_COURSE_ASSET_IMPORTED,
      targetType: AuditTargetType.ASSESSMENT_SCHEME_DRAFT,
      targetId: draft.id,
      summary: `载入同校共享考核方案草稿（来源版本 v${sourceScheme.versionNumber}）`,
      beforeData: existing ? { revisionNumber: existing.revisionNumber } : null,
      afterData: {
        courseId,
        draftId: draft.id,
        reviewRevisionId: review.id,
        revisionNumber,
        sharedFromSchemeId: sourceScheme.id,
        sourceCourseId: sourceScheme.courseId,
        sourceVersionNumber: sourceScheme.versionNumber,
      },
      context,
    });
    return {
      draftId: draft.id,
      reviewRevisionId: review.id,
      revisionNumber,
      sharedFromSchemeId: sourceScheme.id,
      sourceVersionNumber: sourceScheme.versionNumber,
    };
  });
}

/**
 * 载入同校共享知识图谱为本课程的待审核草稿（不自动发布，保留可视化核对与编辑）。
 */
export async function importSharedKnowledgeGraphToCourse(
  teacherId: string,
  courseId: string,
  context: AuditRequestContext,
  options: { onlyWhenEmpty?: boolean } = {},
) {
  const schoolId = await loadTeacherSchoolId(teacherId);
  const course = await prisma.course.findFirst({
    where: { id: courseId, teacherId },
    select: {
      id: true,
      name: true,
      status: true,
      questionCategoryId: true,
      currentPublishedSyllabusStructureId: true,
      questionCategory: { select: { schoolId: true } },
      currentPublishedSyllabusStructure: {
        select: { id: true, syllabusId: true },
      },
      syllabi: {
        where: { quarantinedAt: null },
        orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!course) throw new ResourceNotFoundError("课程不存在。");
  if (course.status === CourseStatus.ARCHIVED) {
    throw new CourseOperationError("已归档课程不支持载入共享知识图谱。", 409);
  }
  const currentSyllabus = course.currentPublishedSyllabusStructure;
  const latestSyllabus = course.syllabi[0];
  if (
    !currentSyllabus ||
    !latestSyllabus ||
    currentSyllabus.syllabusId !== latestSyllabus.id
  ) {
    throw new CourseOperationError(
      "请先发布当前最新教学大纲的正式版本，再载入共享知识图谱。",
      409,
    );
  }
  if (!schoolId || course.questionCategory.schoolId !== schoolId) {
    throw new CourseOperationError(
      "当前课程分类暂无可用的同校共享知识图谱。",
      409,
    );
  }

  const baseline = await prisma.courseCategorySharedBaseline.findUnique({
    where: { questionCategoryId: course.questionCategoryId },
    select: {
      schoolId: true,
      latestKnowledgeGraphVersion: {
        select: {
          id: true,
          courseId: true,
          course: {
            select: { name: true, status: true, questionCategoryId: true },
          },
          versionNumber: true,
          structureJson: true,
        },
      },
    },
  });
  const sourceGraph = baseline?.latestKnowledgeGraphVersion;
  if (
    !baseline ||
    baseline.schoolId !== schoolId ||
    !sourceGraph ||
    sourceGraph.courseId === course.id ||
    sourceGraph.course.questionCategoryId !== course.questionCategoryId ||
    !isMatchingCourseSource(sourceGraph.course, course.name)
  ) {
    throw new CourseOperationError("同校尚未发布可复用的正式知识图谱。", 409);
  }

  const parsedGraph = knowledgeGraphStructureSchema.parse(
    sourceGraph.structureJson,
  );
  const totalCount = parsedGraph.nodes.length + parsedGraph.edges.length;

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${courseId} FOR UPDATE`;
    if (options.onlyWhenEmpty) {
      const [existingDraft, publishedCourse] = await Promise.all([
        tx.knowledgeGraphDraft.findUnique({
          where: {
            sourceSyllabusStructureId_generatorVersion: {
              sourceSyllabusStructureId: currentSyllabus.id,
              generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
            },
          },
          select: { id: true },
        }),
        tx.course.findUnique({
          where: { id: courseId },
          select: { currentPublishedKnowledgeGraphVersionId: true },
        }),
      ]);
      if (
        existingDraft ||
        publishedCourse?.currentPublishedKnowledgeGraphVersionId
      ) {
        return null;
      }
    }
    const now = new Date();
    const draft = await tx.knowledgeGraphDraft.upsert({
      where: {
        sourceSyllabusStructureId_generatorVersion: {
          sourceSyllabusStructureId: currentSyllabus.id,
          generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
        },
      },
      create: {
        courseId,
        sourceSyllabusStructureId: currentSyllabus.id,
        requestedById: teacherId,
        sharedFromGraphVersionId: sourceGraph.id,
        status: KnowledgeGraphStatus.SUCCEEDED,
        generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
        promptVersion: KNOWLEDGE_GRAPH_PROMPT_VERSION,
        ruleVersion: KNOWLEDGE_GRAPH_RULE_VERSION,
        progress: 100,
        successCount: totalCount,
        failureCount: 0,
        deterministicStructureJson: jsonValue(parsedGraph),
        generatedStructureJson: jsonValue(parsedGraph),
        aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
        startedAt: now,
        completedAt: now,
      },
      update: {
        requestedById: teacherId,
        sharedFromGraphVersionId: sourceGraph.id,
        status: KnowledgeGraphStatus.SUCCEEDED,
        progress: 100,
        successCount: totalCount,
        failureCount: 0,
        errorCode: null,
        deterministicStructureJson: jsonValue(parsedGraph),
        generatedStructureJson: jsonValue(parsedGraph),
        aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
        aiWarningCode: null,
        aiWarningMessage: null,
        aiFinishedAt: null,
        startedAt: now,
        completedAt: now,
      },
    });
    const latestReview = await tx.knowledgeGraphReviewRevision.findFirst({
      where: { graphDraftId: draft.id },
      orderBy: { revisionNumber: "desc" },
      select: { revisionNumber: true },
    });
    const review = await tx.knowledgeGraphReviewRevision.create({
      data: {
        courseId,
        graphDraftId: draft.id,
        sourceSyllabusStructureId: currentSyllabus.id,
        editedById: teacherId,
        revisionNumber: (latestReview?.revisionNumber ?? 0) + 1,
        structureJson: jsonValue(parsedGraph),
      },
    });
    await writeGovernanceAuditLog(tx, {
      actorId: teacherId,
      action: AuditAction.SHARED_COURSE_ASSET_IMPORTED,
      targetType: AuditTargetType.KNOWLEDGE_GRAPH_DRAFT,
      targetId: draft.id,
      summary: `载入同校共享知识图谱草稿（来源版本 v${sourceGraph.versionNumber}）`,
      beforeData: null,
      afterData: {
        courseId,
        draftId: draft.id,
        reviewRevisionId: review.id,
        revisionNumber: review.revisionNumber,
        sharedFromGraphVersionId: sourceGraph.id,
        sourceCourseId: sourceGraph.courseId,
        sourceVersionNumber: sourceGraph.versionNumber,
      },
      context,
    });
    return {
      draftId: draft.id,
      reviewRevisionId: review.id,
      revisionNumber: review.revisionNumber,
      sharedFromGraphVersionId: sourceGraph.id,
      sourceVersionNumber: sourceGraph.versionNumber,
    };
  });
}

/**
 * 首次进入「考核方案」工作区时，若正式教学大纲已发布、本课尚无考核方案草稿/正式版，
 * 且同校已有可复用共享考核方案，则幂等自动预载为待审核草稿。
 */
export async function ensureSharedAssessmentPreloadedForCourse(
  teacherId: string,
  courseId: string,
): Promise<boolean> {
  try {
    const [course, existingDraft] = await Promise.all([
      prisma.course.findFirst({
        where: { id: courseId, teacherId },
        select: {
          id: true,
          status: true,
          questionCategoryId: true,
          currentPublishedSyllabusStructureId: true,
          currentPublishedAssessmentSchemeId: true,
        },
      }),
      prisma.assessmentSchemeDraft.findUnique({
        where: { courseId },
        select: { id: true },
      }),
    ]);
    if (
      !course ||
      course.status === CourseStatus.ARCHIVED ||
      !course.currentPublishedSyllabusStructureId ||
      course.currentPublishedAssessmentSchemeId ||
      existingDraft
    ) {
      return false;
    }
    const baseline = await prisma.courseCategorySharedBaseline.findUnique({
      where: { questionCategoryId: course.questionCategoryId },
      select: {
        latestAssessmentScheme: { select: { id: true, courseId: true } },
      },
    });
    const source = baseline?.latestAssessmentScheme;
    if (!source || source.courseId === course.id) {
      return false;
    }
    const imported = await importSharedAssessmentSchemeToCourse(
      teacherId,
      courseId,
      AUTO_PRELOAD_AUDIT_CONTEXT,
      { onlyWhenEmpty: true },
    );
    return Boolean(imported);
  } catch (error) {
    console.error("[shared-assessment-auto-preload-failed]", error);
    return false;
  }
}

/**
 * 首次进入「知识图谱」工作区时，若最新教学大纲已发布、本课尚无图谱草稿/正式版，
 * 且同校已有可复用共享知识图谱，则幂等自动预载为待审核草稿。
 */
export async function ensureSharedKnowledgeGraphPreloadedForCourse(
  teacherId: string,
  courseId: string,
): Promise<boolean> {
  try {
    const course = await prisma.course.findFirst({
      where: { id: courseId, teacherId },
      select: {
        id: true,
        status: true,
        questionCategoryId: true,
        currentPublishedKnowledgeGraphVersionId: true,
        currentPublishedSyllabusStructure: {
          select: { id: true, syllabusId: true },
        },
        syllabi: {
          where: { quarantinedAt: null },
          orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
          take: 1,
          select: { id: true },
        },
      },
    });
    const currentSyllabus = course?.currentPublishedSyllabusStructure;
    const latestSyllabus = course?.syllabi[0];
    if (
      !course ||
      course.status === CourseStatus.ARCHIVED ||
      course.currentPublishedKnowledgeGraphVersionId ||
      !currentSyllabus ||
      !latestSyllabus ||
      currentSyllabus.syllabusId !== latestSyllabus.id
    ) {
      return false;
    }
    const existingDraft = await prisma.knowledgeGraphDraft.findUnique({
      where: {
        sourceSyllabusStructureId_generatorVersion: {
          sourceSyllabusStructureId: currentSyllabus.id,
          generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
        },
      },
      select: { id: true },
    });
    if (existingDraft) {
      return false;
    }
    const baseline = await prisma.courseCategorySharedBaseline.findUnique({
      where: { questionCategoryId: course.questionCategoryId },
      select: {
        latestKnowledgeGraphVersion: { select: { id: true, courseId: true } },
      },
    });
    const source = baseline?.latestKnowledgeGraphVersion;
    if (!source || source.courseId === course.id) {
      return false;
    }
    const imported = await importSharedKnowledgeGraphToCourse(
      teacherId,
      courseId,
      AUTO_PRELOAD_AUDIT_CONTEXT,
      { onlyWhenEmpty: true },
    );
    return Boolean(imported);
  } catch (error) {
    console.error("[shared-graph-auto-preload-failed]", error);
    return false;
  }
}

/**
 * 按 KnowledgeGraphConcept.stableKey 与课程目标编码，将来源课程已审核的题目关联复制到目标课程（幂等，不覆盖目标课程已有绑定）。
 */
export async function syncQuestionBindingsFromSharedGraph(
  tx: Prisma.TransactionClient,
  input: {
    sourceGraphVersionId: string;
    targetCourseId: string;
    targetGraphVersionId: string;
    targetSyllabusStructureId: string;
    actorId: string;
  },
): Promise<{
  syncedQuestionCount: number;
  syncedBindingCount: number;
  syncedObjectiveCount: number;
}> {
  const [sourceGraph, targetCourse] = await Promise.all([
    tx.publishedKnowledgeGraphVersion.findUnique({
      where: { id: input.sourceGraphVersionId },
      select: {
        id: true,
        courseId: true,
        sourceSyllabusStructureId: true,
      },
    }),
    tx.course.findUnique({
      where: { id: input.targetCourseId },
      select: { id: true, questionCategoryId: true },
    }),
  ]);
  if (
    !sourceGraph ||
    !targetCourse ||
    sourceGraph.courseId === targetCourse.id
  ) {
    return {
      syncedQuestionCount: 0,
      syncedBindingCount: 0,
      syncedObjectiveCount: 0,
    };
  }

  const [targetNodes, sourceBindings, existingTargetSets] = await Promise.all([
    tx.publishedKnowledgeGraphNode.findMany({
      where: { graphVersionId: input.targetGraphVersionId },
      select: {
        id: true,
        conceptId: true,
        concept: { select: { stableKey: true } },
      },
    }),
    tx.questionKnowledgeGraphBinding.findMany({
      where: {
        courseId: sourceGraph.courseId,
        question: {
          questionCategoryId: targetCourse.questionCategoryId,
          status: QuestionStatus.ACTIVE,
          deletedAt: null,
        },
      },
      select: {
        questionId: true,
        bindingType: true,
        concept: { select: { stableKey: true } },
      },
    }),
    tx.questionKnowledgeGraphBindingSet.findMany({
      where: {
        courseId: targetCourse.id,
        bindings: { some: {} },
      },
      select: { questionId: true },
    }),
  ]);

  const targetNodeByStableKey = new Map(
    targetNodes.map((node) => [
      node.concept.stableKey,
      { conceptId: node.conceptId, nodeId: node.id },
    ]),
  );
  const alreadyBoundQuestionIds = new Set(
    existingTargetSets.map((set) => set.questionId),
  );

  const groupedByQuestion = new Map<
    string,
    Array<{
      conceptId: string;
      nodeId: string;
      bindingType: "PRIMARY" | "SECONDARY";
    }>
  >();

  for (const binding of sourceBindings) {
    if (alreadyBoundQuestionIds.has(binding.questionId)) continue;
    const mapped = targetNodeByStableKey.get(binding.concept.stableKey);
    if (!mapped) continue;
    const list = groupedByQuestion.get(binding.questionId) ?? [];
    if (!list.some((item) => item.conceptId === mapped.conceptId)) {
      list.push({
        conceptId: mapped.conceptId,
        nodeId: mapped.nodeId,
        bindingType: binding.bindingType,
      });
      groupedByQuestion.set(binding.questionId, list);
    }
  }

  let syncedQuestionCount = 0;
  let syncedBindingCount = 0;

  for (const [questionId, items] of groupedByQuestion.entries()) {
    const bindingSet = await tx.questionKnowledgeGraphBindingSet.upsert({
      where: {
        questionId_courseId: { questionId, courseId: targetCourse.id },
      },
      create: {
        questionId,
        courseId: targetCourse.id,
        revision: 1,
      },
      update: {
        revision: { increment: 1 },
      },
    });
    const created = await tx.questionKnowledgeGraphBinding.createMany({
      data: items.map((item) => ({
        bindingSetId: bindingSet.id,
        questionId,
        courseId: targetCourse.id,
        conceptId: item.conceptId,
        sourceGraphVersionId: input.targetGraphVersionId,
        sourceNodeId: item.nodeId,
        bindingType: item.bindingType,
        createdById: input.actorId,
      })),
      skipDuplicates: true,
    });
    if (created.count > 0) {
      syncedQuestionCount += 1;
      syncedBindingCount += created.count;
    }
  }

  // 同步同分类有效题目的课程目标关联（按目标编码匹配目标大纲）
  let syncedObjectiveCount = 0;
  const targetSyllabus = await tx.publishedSyllabusStructure.findUnique({
    where: { id: input.targetSyllabusStructureId },
    select: { structureJson: true },
  });
  const objectiveCodes = new Set<string>();
  const syllabusRoot =
    targetSyllabus?.structureJson &&
    typeof targetSyllabus.structureJson === "object" &&
    !Array.isArray(targetSyllabus.structureJson)
      ? (targetSyllabus.structureJson as Record<string, unknown>)
      : null;
  if (Array.isArray(syllabusRoot?.objectives)) {
    for (const item of syllabusRoot.objectives) {
      if (item && typeof item === "object" && "code" in item) {
        const code = String((item as { code?: unknown }).code ?? "").trim();
        if (code) objectiveCodes.add(code);
      }
    }
  }
  if (objectiveCodes.size > 0) {
    const sourceObjectives = await tx.questionCourseObjective.findMany({
      where: {
        courseId: sourceGraph.courseId,
        syllabusStructureId: sourceGraph.sourceSyllabusStructureId,
        objectiveCode: { in: [...objectiveCodes] },
        question: {
          questionCategoryId: targetCourse.questionCategoryId,
          status: QuestionStatus.ACTIVE,
          deletedAt: null,
        },
      },
      select: {
        questionId: true,
        objectiveCode: true,
        source: true,
      },
    });
    if (sourceObjectives.length > 0) {
      const createdObjectives = await tx.questionCourseObjective.createMany({
        data: sourceObjectives.map((item) => ({
          questionId: item.questionId,
          courseId: targetCourse.id,
          syllabusStructureId: input.targetSyllabusStructureId,
          objectiveCode: item.objectiveCode,
          source: item.source,
        })),
        skipDuplicates: true,
      });
      syncedObjectiveCount = createdObjectives.count;
    }
  }

  return { syncedQuestionCount, syncedBindingCount, syncedObjectiveCount };
}

/**
 * 同校教师发布新版正式教学大纲后：自动向同校同分类下已发布过大纲的其他活跃课程追加新版本并发送站内通知。
 * 保留所有历史版本、作业快照与掌握度证据不被改写。
 */
export async function propagatePublishedSyllabusToSameSchoolCourses(
  input: {
    sourceCourseId: string;
    sourceStructureId: string;
    actorId: string;
    context: AuditRequestContext;
  },
  dependencies: {
    storage?: StorageService;
    logger?: Pick<Console, "error">;
  } = {},
): Promise<{ syncedCourseIds: string[] }> {
  const logger = dependencies.logger ?? console;
  const source = await prisma.publishedSyllabusStructure.findUnique({
    where: { id: input.sourceStructureId },
    select: {
      id: true,
      courseId: true,
      versionNumber: true,
      structureJson: true,
      syllabus: {
        select: {
          id: true,
          originalName: true,
          mimeType: true,
          sizeBytes: true,
          checksumSha256: true,
          storageKey: true,
        },
      },
      parseDraft: {
        select: {
          promptVersion: true,
          ruleVersion: true,
          extractedTextMetadata: true,
        },
      },
      course: {
        select: {
          id: true,
          name: true,
          status: true,
          questionCategoryId: true,
          questionCategory: { select: { schoolId: true, isActive: true } },
        },
      },
      publishedBy: {
        select: {
          email: true,
          profile: { select: { displayName: true } },
        },
      },
    },
  });
  if (
    !source ||
    source.course.status !== CourseStatus.ACTIVE ||
    !source.course.questionCategory.schoolId ||
    !source.course.questionCategory.isActive
  ) {
    return { syncedCourseIds: [] };
  }

  const schoolId = source.course.questionCategory.schoolId;
  const targets = await prisma.course.findMany({
    where: {
      id: { not: source.courseId },
      questionCategoryId: source.course.questionCategoryId,
      name: { equals: source.course.name, mode: "insensitive" },
      status: CourseStatus.ACTIVE,
      currentPublishedSyllabusStructureId: { not: null },
      teacher: {
        schoolId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    },
    select: {
      id: true,
      name: true,
      teacherId: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedSyllabusStructure: {
        select: { sharedFromStructureId: true },
      },
    },
  });
  if (targets.length === 0) return { syncedCourseIds: [] };

  const storage = dependencies.storage ?? getStorageService();
  let pdfBytes: Buffer;
  try {
    pdfBytes = await storage.read(source.syllabus.storageKey);
  } catch (error) {
    logger.error("[shared-syllabus-propagate-read-failed]", error);
    return { syncedCourseIds: [] };
  }

  const updaterName = teacherDisplayName(source.publishedBy);
  const metadata = resolveSyllabusMetadataForSharedImport(
    source.parseDraft.extractedTextMetadata,
    source.structureJson,
  );
  const checksum =
    source.syllabus.checksumSha256 ??
    createHash("sha256").update(pdfBytes).digest("hex");

  const syncedCourseIds: string[] = [];

  for (const target of targets) {
    if (
      target.currentPublishedSyllabusStructure?.sharedFromStructureId ===
      source.id
    ) {
      continue;
    }
    const newStorageKey = generatedSyllabusStorageKey(
      source.syllabus.originalName,
    );
    try {
      await storage.save(newStorageKey, pdfBytes);
    } catch (error) {
      logger.error("[shared-syllabus-propagate-copy-failed]", {
        targetCourseId: target.id,
        error,
      });
      continue;
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${target.id} FOR UPDATE`;
        const latestSyllabus = await tx.courseSyllabus.findFirst({
          where: { courseId: target.id },
          orderBy: [{ versionNumber: "desc" }, { createdAt: "desc" }],
          select: { versionNumber: true },
        });
        const latestPublished = await tx.publishedSyllabusStructure.findFirst({
          where: { courseId: target.id },
          orderBy: [{ versionNumber: "desc" }, { publishedAt: "desc" }],
          select: { versionNumber: true },
        });
        const now = new Date();
        const createdSyllabus = await tx.courseSyllabus.create({
          data: {
            courseId: target.id,
            uploadedById: target.teacherId,
            sharedFromSyllabusId: source.syllabus.id,
            versionNumber: (latestSyllabus?.versionNumber ?? 0) + 1,
            originalName: source.syllabus.originalName,
            mimeType: source.syllabus.mimeType,
            sizeBytes: pdfBytes.byteLength,
            checksumSha256: checksum,
            storageKey: newStorageKey,
          },
        });
        const createdDraft = await tx.syllabusParseDraft.create({
          data: {
            courseId: target.id,
            syllabusId: createdSyllabus.id,
            requestedById: target.teacherId,
            sharedFromStructureId: source.id,
            status: SyllabusParseStatus.SUCCEEDED,
            parserVersion: SYLLABUS_PARSER_VERSION,
            promptVersion:
              source.parseDraft.promptVersion || SYLLABUS_PROMPT_VERSION,
            ruleVersion: source.parseDraft.ruleVersion || SYLLABUS_RULE_VERSION,
            structuredResult: jsonValue(source.structureJson),
            extractedTextMetadata: jsonValue(metadata),
            startedAt: now,
            completedAt: now,
          },
        });
        const createdReview = await tx.syllabusReviewRevision.create({
          data: {
            courseId: target.id,
            syllabusId: createdSyllabus.id,
            parseDraftId: createdDraft.id,
            editedById: input.actorId,
            revisionNumber: 1,
            structureJson: jsonValue(source.structureJson),
          },
        });
        const published = await tx.publishedSyllabusStructure.create({
          data: {
            courseId: target.id,
            syllabusId: createdSyllabus.id,
            parseDraftId: createdDraft.id,
            reviewRevisionId: createdReview.id,
            publishedById: input.actorId,
            sharedFromStructureId: source.id,
            versionNumber: (latestPublished?.versionNumber ?? 0) + 1,
            structureJson: jsonValue(source.structureJson),
          },
        });
        await tx.course.update({
          where: { id: target.id },
          data: { currentPublishedSyllabusStructureId: published.id },
        });
        await writeGovernanceAuditLog(tx, {
          actorId: input.actorId,
          action: AuditAction.SHARED_COURSE_ASSET_SYNCED,
          targetType: AuditTargetType.SYLLABUS_STRUCTURE,
          targetId: published.id,
          summary: `同校共享大纲自动追加同步至《${target.name}》v${published.versionNumber}`,
          beforeData: target.currentPublishedSyllabusStructureId
            ? {
                currentPublishedSyllabusStructureId:
                  target.currentPublishedSyllabusStructureId,
              }
            : null,
          afterData: {
            targetCourseId: target.id,
            sourceCourseId: source.courseId,
            sharedFromStructureId: source.id,
            versionNumber: published.versionNumber,
          },
          context: input.context,
        });
        const notif = buildSharedAssetSyncNotification({
          assetType: "syllabus",
          mode: "AUTO_SYNCED",
          courseName: target.name,
          targetCourseId: target.id,
          updaterName,
          sourceVersionNumber: source.versionNumber,
          targetVersionNumber: published.versionNumber,
          sourceAssetId: source.id,
        });
        await createNotification(
          {
            recipientId: target.teacherId,
            type: NotificationType.COURSE_SHARED_ASSET_UPDATED,
            title: notif.title,
            content: notif.content,
            priority: notif.priority,
            actionUrl: notif.actionUrl,
            sourceType: NotificationSourceType.COURSE,
            sourceId: target.id,
            deduplicationKey: notif.deduplicationKey,
            expiresAt: null,
          },
          tx,
        );
      });
      syncedCourseIds.push(target.id);
    } catch (error) {
      await cleanupStorageKey(storage, newStorageKey, logger);
      logger.error("[shared-syllabus-propagate-course-failed]", {
        targetCourseId: target.id,
        error,
      });
    }
  }

  return { syncedCourseIds };
}

/**
 * 同校教师发布新版正式考核方案后：
 * - 未自定义且无形成性评价数据的活跃课程自动追加同步新版并通知；
 * - 已自定义权重或已存在形成性评价数据的活跃课程保护原版本不覆盖，仅发送重要提醒通知。
 */
export async function propagatePublishedAssessmentToSameSchoolCourses(
  input: {
    sourceCourseId: string;
    sourceSchemeId: string;
    actorId: string;
    context: AuditRequestContext;
  },
  dependencies: { logger?: Pick<Console, "error"> } = {},
): Promise<{ syncedCourseIds: string[]; notifiedOnlyCourseIds: string[] }> {
  const logger = dependencies.logger ?? console;
  const source = await prisma.publishedAssessmentScheme.findUnique({
    where: { id: input.sourceSchemeId },
    select: {
      id: true,
      courseId: true,
      versionNumber: true,
      structureJson: true,
      course: {
        select: {
          id: true,
          name: true,
          status: true,
          questionCategoryId: true,
          questionCategory: { select: { schoolId: true, isActive: true } },
        },
      },
      publishedBy: {
        select: {
          email: true,
          profile: { select: { displayName: true } },
        },
      },
    },
  });
  if (
    !source ||
    source.course.status !== CourseStatus.ACTIVE ||
    !source.course.questionCategory.schoolId ||
    !source.course.questionCategory.isActive
  ) {
    return { syncedCourseIds: [], notifiedOnlyCourseIds: [] };
  }

  const parsedSource = publishableAssessmentSchemeSchema.safeParse(
    source.structureJson,
  );
  if (!parsedSource.success) {
    return { syncedCourseIds: [], notifiedOnlyCourseIds: [] };
  }

  const schoolId = source.course.questionCategory.schoolId;
  const targets = await prisma.course.findMany({
    where: {
      id: { not: source.courseId },
      questionCategoryId: source.course.questionCategoryId,
      name: { equals: source.course.name, mode: "insensitive" },
      status: CourseStatus.ACTIVE,
      currentPublishedAssessmentSchemeId: { not: null },
      teacher: {
        schoolId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    },
    select: {
      id: true,
      name: true,
      teacherId: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedAssessmentScheme: {
        select: {
          id: true,
          sharedFromSchemeId: true,
          structureJson: true,
          _count: { select: { gradebooks: true } },
        },
      },
    },
  });
  if (targets.length === 0) {
    return { syncedCourseIds: [], notifiedOnlyCourseIds: [] };
  }

  const updaterName = teacherDisplayName(source.publishedBy);
  const weightSummary = summarizeAssessmentStructure(
    source.structureJson,
  ).componentSummary;

  // 批量查出各目标课程曾引用的共享基线原版本，用来比对是否做过个性化修改
  const referencedSharedIds = [
    ...new Set(
      targets
        .map((t) => t.currentPublishedAssessmentScheme?.sharedFromSchemeId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const baseSchemes =
    referencedSharedIds.length > 0
      ? await prisma.publishedAssessmentScheme.findMany({
          where: { id: { in: referencedSharedIds } },
          select: { id: true, structureJson: true },
        })
      : [];
  const baseStructureById = new Map(
    baseSchemes.map((item) => [item.id, item.structureJson]),
  );

  const syncedCourseIds: string[] = [];
  const notifiedOnlyCourseIds: string[] = [];

  for (const target of targets) {
    const currentScheme = target.currentPublishedAssessmentScheme;
    if (!currentScheme || currentScheme.sharedFromSchemeId === source.id) {
      continue;
    }
    const decision = decideAssessmentAutoSync({
      targetSharedFromSchemeId: currentScheme.sharedFromSchemeId,
      targetStructureJson: currentScheme.structureJson,
      sourceBaseStructureJson: currentScheme.sharedFromSchemeId
        ? (baseStructureById.get(currentScheme.sharedFromSchemeId) ?? null)
        : null,
      hasGradebooks: currentScheme._count.gradebooks > 0,
    });

    try {
      if (decision.action === "NOTIFY_CUSTOMIZED") {
        const notif = buildSharedAssetSyncNotification({
          assetType: "assessment",
          mode: "CUSTOMIZED_PROTECTED",
          courseName: target.name,
          targetCourseId: target.id,
          updaterName,
          sourceVersionNumber: source.versionNumber,
          sourceAssetId: source.id,
          extraSummary: weightSummary,
          protectedReason: decision.reason,
        });
        await createNotification({
          recipientId: target.teacherId,
          type: NotificationType.COURSE_SHARED_ASSET_UPDATED,
          title: notif.title,
          content: notif.content,
          priority: notif.priority,
          actionUrl: notif.actionUrl,
          sourceType: NotificationSourceType.COURSE,
          sourceId: target.id,
          deduplicationKey: notif.deduplicationKey,
          expiresAt: null,
        });
        notifiedOnlyCourseIds.push(target.id);
        continue;
      }

      // 自动追加同步新版正式考核方案
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${target.id} FOR UPDATE`;
        const existingDraft = await tx.assessmentSchemeDraft.findUnique({
          where: { courseId: target.id },
        });
        const revisionNumber = (existingDraft?.revisionNumber ?? 0) + 1;
        const sourceFingerprint = createHash("sha256")
          .update(
            JSON.stringify({
              sharedFromSchemeId: source.id,
              targetSyllabusStructureId:
                target.currentPublishedSyllabusStructureId,
            }),
          )
          .digest("hex");
        const draft = existingDraft
          ? await tx.assessmentSchemeDraft.update({
              where: { id: existingDraft.id },
              data: {
                sourcePublishedSyllabusStructureId:
                  target.currentPublishedSyllabusStructureId,
                sharedFromSchemeId: source.id,
                revisionNumber,
                structureJson: jsonValue(parsedSource.data),
                sourceFingerprint,
              },
            })
          : await tx.assessmentSchemeDraft.create({
              data: {
                courseId: target.id,
                sourcePublishedSyllabusStructureId:
                  target.currentPublishedSyllabusStructureId,
                createdById: target.teacherId,
                sharedFromSchemeId: source.id,
                revisionNumber,
                structureJson: jsonValue(parsedSource.data),
                sourceFingerprint,
              },
            });
        const review = await tx.assessmentSchemeReviewRevision.create({
          data: {
            draftId: draft.id,
            courseId: target.id,
            sourcePublishedSyllabusStructureId:
              target.currentPublishedSyllabusStructureId,
            editedById: input.actorId,
            revisionNumber,
            structureJson: jsonValue(parsedSource.data),
            sourceFingerprint,
          },
        });
        const latestPublished = await tx.publishedAssessmentScheme.findFirst({
          where: { courseId: target.id },
          orderBy: [{ versionNumber: "desc" }, { publishedAt: "desc" }],
          select: { versionNumber: true },
        });
        const scheme = await tx.publishedAssessmentScheme.create({
          data: {
            courseId: target.id,
            sourcePublishedSyllabusStructureId:
              target.currentPublishedSyllabusStructureId,
            reviewRevisionId: review.id,
            publishedById: input.actorId,
            sharedFromSchemeId: source.id,
            versionNumber: (latestPublished?.versionNumber ?? 0) + 1,
            structureJson: jsonValue(parsedSource.data),
            sourceFingerprint,
            calculationRuleVersion: ASSESSMENT_SCHEME_RULE_VERSION,
          },
        });
        const outcomeIds = new Map<string, string>();
        for (const outcome of parsedSource.data.outcomes) {
          const created = await tx.publishedCourseOutcome.create({
            data: {
              schemeId: scheme.id,
              code: outcome.code,
              title: outcome.title,
              description: outcome.description,
              attainmentThreshold: new Prisma.Decimal(
                outcome.attainmentThreshold!,
              ),
              sortOrder: outcome.sortOrder,
              sourceJson: jsonValue(outcome.sourceRefs),
            },
          });
          outcomeIds.set(outcome.code, created.id);
        }
        for (const component of parsedSource.data.components) {
          const created = await tx.publishedAssessmentComponent.create({
            data: {
              schemeId: scheme.id,
              code: component.code,
              name: component.name,
              type: component.type,
              fullScore: new Prisma.Decimal(component.fullScore!),
              weight: new Prisma.Decimal(component.weight!),
              sourceType: component.sourceType!,
              platformDataMode: component.platformDataMode ?? null,
              sortOrder: component.sortOrder,
              enabled: component.enabled,
              sourceJson: jsonValue(component.sourceRefs),
              rubricJson: jsonValue(component.rubricBands),
              assignmentAggregationConfirmed:
                component.assignmentAggregationConfirmed === true,
            },
          });
          for (const mapping of component.mappings) {
            const outcomeId = outcomeIds.get(mapping.objectiveCode);
            if (!outcomeId) continue;
            await tx.publishedAssessmentOutcomeMapping.create({
              data: {
                schemeId: scheme.id,
                componentId: created.id,
                outcomeId,
                allocationRate: new Prisma.Decimal(mapping.allocationRate!),
                sourceJson: jsonValue(mapping.sourceRefs),
              },
            });
          }
        }
        await tx.course.update({
          where: { id: target.id },
          data: { currentPublishedAssessmentSchemeId: scheme.id },
        });
        await writeGovernanceAuditLog(tx, {
          actorId: input.actorId,
          action: AuditAction.SHARED_COURSE_ASSET_SYNCED,
          targetType: AuditTargetType.ASSESSMENT_SCHEME_VERSION,
          targetId: scheme.id,
          summary: `同校共享考核方案自动追加同步至《${target.name}》v${scheme.versionNumber}`,
          beforeData: { currentPublishedAssessmentSchemeId: currentScheme.id },
          afterData: {
            targetCourseId: target.id,
            sourceCourseId: source.courseId,
            sharedFromSchemeId: source.id,
            versionNumber: scheme.versionNumber,
          },
          context: input.context,
        });
        const notif = buildSharedAssetSyncNotification({
          assetType: "assessment",
          mode: "AUTO_SYNCED",
          courseName: target.name,
          targetCourseId: target.id,
          updaterName,
          sourceVersionNumber: source.versionNumber,
          targetVersionNumber: scheme.versionNumber,
          sourceAssetId: source.id,
          extraSummary: weightSummary,
        });
        await createNotification(
          {
            recipientId: target.teacherId,
            type: NotificationType.COURSE_SHARED_ASSET_UPDATED,
            title: notif.title,
            content: notif.content,
            priority: notif.priority,
            actionUrl: notif.actionUrl,
            sourceType: NotificationSourceType.COURSE,
            sourceId: target.id,
            deduplicationKey: notif.deduplicationKey,
            expiresAt: null,
          },
          tx,
        );
      });
      syncedCourseIds.push(target.id);
    } catch (error) {
      logger.error("[shared-assessment-propagate-course-failed]", {
        targetCourseId: target.id,
        error,
      });
    }
  }

  return { syncedCourseIds, notifiedOnlyCourseIds };
}

/**
 * 同校教师发布新版正式知识图谱后：自动向同校同分类下已发布过图谱的其他活跃课程追加新版本、
 * 复用 stableKey 对应 Concept 并同步题目绑定，同时发送站内通知。
 */
export async function propagatePublishedKnowledgeGraphToSameSchoolCourses(
  input: {
    sourceCourseId: string;
    sourceGraphVersionId: string;
    actorId: string;
    context: AuditRequestContext;
  },
  dependencies: { logger?: Pick<Console, "error"> } = {},
): Promise<{ syncedCourseIds: string[] }> {
  const logger = dependencies.logger ?? console;
  const source = await prisma.publishedKnowledgeGraphVersion.findUnique({
    where: { id: input.sourceGraphVersionId },
    select: {
      id: true,
      courseId: true,
      versionNumber: true,
      structureJson: true,
      course: {
        select: {
          id: true,
          name: true,
          status: true,
          questionCategoryId: true,
          questionCategory: { select: { schoolId: true, isActive: true } },
        },
      },
      publishedBy: {
        select: {
          email: true,
          profile: { select: { displayName: true } },
        },
      },
    },
  });
  if (
    !source ||
    source.course.status !== CourseStatus.ACTIVE ||
    !source.course.questionCategory.schoolId ||
    !source.course.questionCategory.isActive
  ) {
    return { syncedCourseIds: [] };
  }

  const parsedGraph = knowledgeGraphStructureSchema.safeParse(
    source.structureJson,
  );
  if (!parsedGraph.success) {
    return { syncedCourseIds: [] };
  }

  const schoolId = source.course.questionCategory.schoolId;
  const targets = await prisma.course.findMany({
    where: {
      id: { not: source.courseId },
      questionCategoryId: source.course.questionCategoryId,
      name: { equals: source.course.name, mode: "insensitive" },
      status: CourseStatus.ACTIVE,
      currentPublishedSyllabusStructureId: { not: null },
      currentPublishedKnowledgeGraphVersionId: { not: null },
      teacher: {
        schoolId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
    },
    select: {
      id: true,
      name: true,
      teacherId: true,
      currentPublishedSyllabusStructureId: true,
      currentPublishedKnowledgeGraphVersionId: true,
      currentPublishedKnowledgeGraphVersion: {
        select: { sharedFromGraphVersionId: true },
      },
    },
  });
  if (targets.length === 0) return { syncedCourseIds: [] };

  const updaterName = teacherDisplayName(source.publishedBy);
  const graphCounts = summarizeKnowledgeGraphStructure(parsedGraph.data);
  const graphSummary = `${graphCounts.chapterCount} 章 · ${graphCounts.knowledgePointCount} 个知识点`;
  const totalCount =
    parsedGraph.data.nodes.length + parsedGraph.data.edges.length;
  const syncedCourseIds: string[] = [];

  for (const target of targets) {
    if (
      !target.currentPublishedSyllabusStructureId ||
      target.currentPublishedKnowledgeGraphVersion?.sharedFromGraphVersionId ===
        source.id
    ) {
      continue;
    }
    const targetSyllabusId = target.currentPublishedSyllabusStructureId;

    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Course" WHERE "id" = ${target.id} FOR UPDATE`;
        const now = new Date();
        const draft = await tx.knowledgeGraphDraft.upsert({
          where: {
            sourceSyllabusStructureId_generatorVersion: {
              sourceSyllabusStructureId: targetSyllabusId,
              generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
            },
          },
          create: {
            courseId: target.id,
            sourceSyllabusStructureId: targetSyllabusId,
            requestedById: target.teacherId,
            sharedFromGraphVersionId: source.id,
            status: KnowledgeGraphStatus.SUCCEEDED,
            generatorVersion: KNOWLEDGE_GRAPH_GENERATOR_VERSION,
            promptVersion: KNOWLEDGE_GRAPH_PROMPT_VERSION,
            ruleVersion: KNOWLEDGE_GRAPH_RULE_VERSION,
            progress: 100,
            successCount: totalCount,
            failureCount: 0,
            deterministicStructureJson: jsonValue(parsedGraph.data),
            generatedStructureJson: jsonValue(parsedGraph.data),
            aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
            startedAt: now,
            completedAt: now,
          },
          update: {
            sharedFromGraphVersionId: source.id,
            status: KnowledgeGraphStatus.SUCCEEDED,
            progress: 100,
            successCount: totalCount,
            failureCount: 0,
            errorCode: null,
            deterministicStructureJson: jsonValue(parsedGraph.data),
            generatedStructureJson: jsonValue(parsedGraph.data),
            aiEnhancementStatus: AIEnhancementStatus.NOT_ATTEMPTED,
            aiWarningCode: null,
            aiWarningMessage: null,
            aiFinishedAt: null,
            startedAt: now,
            completedAt: now,
          },
        });
        const latestReview = await tx.knowledgeGraphReviewRevision.findFirst({
          where: { graphDraftId: draft.id },
          orderBy: { revisionNumber: "desc" },
          select: { revisionNumber: true },
        });
        const review = await tx.knowledgeGraphReviewRevision.create({
          data: {
            courseId: target.id,
            graphDraftId: draft.id,
            sourceSyllabusStructureId: targetSyllabusId,
            editedById: input.actorId,
            revisionNumber: (latestReview?.revisionNumber ?? 0) + 1,
            structureJson: jsonValue(parsedGraph.data),
          },
        });
        const latestVersion = await tx.publishedKnowledgeGraphVersion.findFirst(
          {
            where: { courseId: target.id },
            orderBy: { versionNumber: "desc" },
            select: { versionNumber: true },
          },
        );
        const version = await tx.publishedKnowledgeGraphVersion.create({
          data: {
            courseId: target.id,
            sourceSyllabusStructureId: targetSyllabusId,
            graphDraftId: draft.id,
            reviewRevisionId: review.id,
            publishedById: input.actorId,
            sharedFromGraphVersionId: source.id,
            versionNumber: (latestVersion?.versionNumber ?? 0) + 1,
            structureJson: jsonValue(parsedGraph.data),
          },
        });
        const nodeIds = new Map<string, string>();
        for (const node of parsedGraph.data.nodes) {
          const concept = await tx.knowledgeGraphConcept.upsert({
            where: {
              courseId_stableKey: {
                courseId: target.id,
                stableKey: node.conceptKey,
              },
            },
            create: { courseId: target.id, stableKey: node.conceptKey },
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
              objectiveMappings: jsonValue(node.objectiveMappings),
              assessmentMappings: jsonValue(node.assessmentMappings),
              sourceType: node.sourceType,
              sourceRefs: jsonValue(node.sourceRefs),
              confidence: node.confidence,
              sourcePath: node.sourcePath,
              sortOrder: node.sortOrder,
            },
          });
          nodeIds.set(node.key, saved.id);
        }
        for (const edge of parsedGraph.data.edges) {
          const fromNodeId = nodeIds.get(edge.from);
          const toNodeId = nodeIds.get(edge.to);
          if (!fromNodeId || !toNodeId) continue;
          await tx.publishedKnowledgeGraphEdge.create({
            data: {
              graphVersionId: version.id,
              fromNodeId,
              toNodeId,
              relationType: edge.type,
              description: edge.description,
              sourceType: edge.sourceType,
              sourceRefs: jsonValue(edge.sourceRefs),
              confidence: edge.confidence,
            },
          });
        }
        await tx.course.update({
          where: { id: target.id },
          data: { currentPublishedKnowledgeGraphVersionId: version.id },
        });
        await syncQuestionBindingsFromSharedGraph(tx, {
          sourceGraphVersionId: source.id,
          targetCourseId: target.id,
          targetGraphVersionId: version.id,
          targetSyllabusStructureId: targetSyllabusId,
          actorId: input.actorId,
        });
        await writeGovernanceAuditLog(tx, {
          actorId: input.actorId,
          action: AuditAction.SHARED_COURSE_ASSET_SYNCED,
          targetType: AuditTargetType.KNOWLEDGE_GRAPH_VERSION,
          targetId: version.id,
          summary: `同校共享知识图谱自动追加同步至《${target.name}》v${version.versionNumber}`,
          beforeData: target.currentPublishedKnowledgeGraphVersionId
            ? {
                currentPublishedKnowledgeGraphVersionId:
                  target.currentPublishedKnowledgeGraphVersionId,
              }
            : null,
          afterData: {
            targetCourseId: target.id,
            sourceCourseId: source.courseId,
            sharedFromGraphVersionId: source.id,
            versionNumber: version.versionNumber,
          },
          context: input.context,
        });
        const notif = buildSharedAssetSyncNotification({
          assetType: "graph",
          mode: "AUTO_SYNCED",
          courseName: target.name,
          targetCourseId: target.id,
          updaterName,
          sourceVersionNumber: source.versionNumber,
          targetVersionNumber: version.versionNumber,
          sourceAssetId: source.id,
          extraSummary: graphSummary,
        });
        await createNotification(
          {
            recipientId: target.teacherId,
            type: NotificationType.COURSE_SHARED_ASSET_UPDATED,
            title: notif.title,
            content: notif.content,
            priority: notif.priority,
            actionUrl: notif.actionUrl,
            sourceType: NotificationSourceType.COURSE,
            sourceId: target.id,
            deduplicationKey: notif.deduplicationKey,
            expiresAt: null,
          },
          tx,
        );
      });
      syncedCourseIds.push(target.id);
    } catch (error) {
      logger.error("[shared-graph-propagate-course-failed]", {
        targetCourseId: target.id,
        error,
      });
    }
  }

  return { syncedCourseIds };
}
