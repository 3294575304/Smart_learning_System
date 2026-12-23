import "server-only";

import {
  ClassroomStatus,
  GradeSourceType,
  KnowledgeGraphNodeType,
  MembershipStatus,
} from "@prisma/client";

import { formatChapterTitle } from "@/lib/chapter-label";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  listCourseObjectives,
  type CourseObjective,
} from "@/services/learner-profiles/concept-objectives";
import { coverageQuestionWhere } from "@/services/question-graph-bindings/question-scope";
import { teacherCourseManagementWhere } from "./repository";

function percent(numerator: number, denominator: number) {
  return denominator > 0 ? Math.round((numerator / denominator) * 100) : null;
}

export interface ContentCoverageObjectiveLink {
  objectiveCode: string;
  source: string;
  needsReview: boolean;
}

export type PointSufficiencyStatus =
  | "EMPTY"
  | "INSUFFICIENT"
  | "SUFFICIENT"
  | "DENSE";

export interface ContentCoveragePoint {
  conceptId: string;
  code: string;
  name: string;
  chapterName: string | null;
  chapterTitle?: string;
  questionCount: number;
  sufficiencyStatus?: PointSufficiencyStatus;
  hasEvidence: boolean;
  objectiveLinks?: ContentCoverageObjectiveLink[];
}

export interface ContentCoverageClassroomEvidencePoint {
  conceptId: string;
  code: string;
  name: string;
  chapterTitle: string;
  scoredStudentCount: number;
  studentCoverageRate: number;
  questionCount: number;
  tier: "SUFFICIENT" | "LOW" | "SPARSE" | "NONE";
}

export interface ContentCoverageClassroomEvidence {
  classroomId: string;
  classroomName: string;
  studentCount: number;
  evidencedConceptCount: number;
  highCoverageConceptCount: number;
  points: ContentCoverageClassroomEvidencePoint[];
}

export interface AssessmentConsistencyItem {
  componentId: string;
  code: string;
  name: string;
  weightPercent: number;
  sourceType: GradeSourceType;
  sourceLabel: string;
  isManualMode: boolean;
  linkedItemCount: number;
  scoredEntryCount: number;
  expectedStudentCount: number;
  status: "OK" | "WARN" | "MANUAL_OK";
  statusLabel: string;
  detail: string;
}

export interface ContentCoverageAssessmentConsistency {
  schemeVersion: number | null;
  totalWeightPercent: number;
  readyCount: number;
  totalCount: number;
  items: AssessmentConsistencyItem[];
}

function classifySufficiency(questionCount: number): PointSufficiencyStatus {
  if (questionCount <= 0) return "EMPTY";
  if (questionCount < 3) return "INSUFFICIENT";
  if (questionCount > 15) return "DENSE";
  return "SUFFICIENT";
}

function describeGradeSource(sourceType: GradeSourceType): {
  label: string;
  isManual: boolean;
} {
  switch (sourceType) {
    case GradeSourceType.MANUAL:
      return { label: "人工录入成绩", isManual: true };
    case GradeSourceType.TEMPLATE_IMPORT:
      return { label: "表格导入成绩", isManual: true };
    case GradeSourceType.ATTENDANCE:
      return { label: "平台考勤数据", isManual: false };
    case GradeSourceType.PLATFORM_ASSIGNMENT:
      return { label: "平台作业 / 实验", isManual: false };
    case GradeSourceType.PLATFORM_DATA:
    default:
      return { label: "平台考核数据", isManual: false };
  }
}

export interface ContentCoverageChapter {
  key: string;
  name: string;
  title?: string;
  conceptCount: number;
  boundConceptCount: number;
  evidencedConceptCount: number;
  totalQuestionCount?: number;
  mappedConceptCount?: number;
  confirmedConceptCount?: number;
  derivedConceptCount?: number;
  coveredObjectiveCodes?: string[];
}

/**
 * 内容覆盖检查：按「知识点 → 题目覆盖 → OBJ 目标映射 → 评分证据」核查课程内容闭环。
 * 只作为备课提示，不做教师考核指标；缺口允许忽略。
 */
export async function getTeacherCourseContentCoverage(
  teacherId: string,
  courseId: string,
) {
  const [course, syllabus] = await Promise.all([
    prisma.course.findFirst({
      where: { id: courseId, teacherId },
      select: {
        id: true,
        name: true,
        questionCategoryId: true,
        currentPublishedAssessmentScheme: {
          select: {
            id: true,
            versionNumber: true,
            components: {
              where: { enabled: true },
              orderBy: { sortOrder: "asc" },
              select: {
                id: true,
                code: true,
                name: true,
                weight: true,
                sourceType: true,
              },
            },
          },
        },
        currentPublishedKnowledgeGraphVersion: {
          select: {
            id: true,
            versionNumber: true,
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
        },
      },
    }),
    listCourseObjectives(courseId),
  ]);
  if (!course) throw new ResourceNotFoundError("课程不存在");
  const graph = course.currentPublishedKnowledgeGraphVersion;
  const empty = {
    course: { id: course.id, name: course.name },
    graphVersion: null as number | null,
    syllabusVersion: syllabus.versionNumber,
    reviewVersion: null as string | null,
    objectives: syllabus.objectives as CourseObjective[],
    totals: {
      conceptCount: 0,
      boundConceptCount: 0,
      evidencedConceptCount: 0,
      mappedConceptCount: 0,
      confirmedConceptCount: 0,
      derivedLinkCount: 0,
      unmappedConceptCount: 0,
      sufficientConceptCount: 0,
      sufficientRate: null as number | null,
      confirmedObjectiveRate: null as number | null,
      zeroQuestionChapterCount: 0,
      totalBoundQuestionCount: 0,
      bindingRate: null as number | null,
      evidenceRate: null as number | null,
      objectiveRate: null as number | null,
    },
    chapters: [] as ContentCoverageChapter[],
    gaps: [] as ContentCoveragePoint[],
    objectiveGaps: [] as ContentCoveragePoint[],
    pointsWithoutEvidence: [] as ContentCoveragePoint[],
    classroomEvidence: [] as ContentCoverageClassroomEvidence[],
    assessmentConsistency: {
      schemeVersion: null,
      totalWeightPercent: 0,
      readyCount: 0,
      totalCount: 0,
      items: [],
    } as ContentCoverageAssessmentConsistency,
    canRemediate: 0,
  };
  if (!graph) return empty;

  const points = graph.nodes.filter(
    (node) => node.nodeType === KnowledgeGraphNodeType.KNOWLEDGE_POINT,
  );
  if (points.length === 0)
    return {
      ...empty,
      graphVersion: graph.versionNumber,
      reviewVersion: syllabus.structureId
        ? `${syllabus.structureId}/${graph.id}`
        : null,
    };

  const chapterNodes = graph.nodes
    .filter((node) => node.nodeType === KnowledgeGraphNodeType.CHAPTER)
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
    );
  const chapterMetaByNodeId = new Map(
    chapterNodes.map((chapter, index) => [
      chapter.id,
      {
        key: chapter.id,
        name: chapter.name,
        title: formatChapterTitle(chapter.name, index),
        order: index,
      },
    ]),
  );

  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const chapterByConceptId = new Map<
    string,
    { key: string; name: string; title: string; order: number }
  >();
  for (const edge of graph.edges) {
    const chapterMeta = chapterMetaByNodeId.get(edge.fromNodeId);
    const point = nodeById.get(edge.toNodeId);
    if (
      chapterMeta &&
      point?.nodeType === KnowledgeGraphNodeType.KNOWLEDGE_POINT
    ) {
      chapterByConceptId.set(point.conceptId, chapterMeta);
    }
  }
  const orderedPoints = [...points].sort(
    (a, b) =>
      (chapterByConceptId.get(a.conceptId)?.order ?? Number.MAX_SAFE_INTEGER) -
        (chapterByConceptId.get(b.conceptId)?.order ??
          Number.MAX_SAFE_INTEGER) ||
      a.sortOrder - b.sortOrder ||
      a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
  );
  const conceptIds = orderedPoints.map((point) => point.conceptId);
  const activeObjectiveCodes = new Set(
    syllabus.objectives.map((objective) => objective.code),
  );

  const [bindings, latestRevisions, objectiveLinks, classrooms, gradebooks] =
    await Promise.all([
      prisma.questionKnowledgeGraphBinding.findMany({
        where: {
          courseId,
          conceptId: { in: conceptIds },
          // 与绑定写入路径（accessibleQuestion）和知识图谱题库统计共用同一口径：
          // 启用 + 未删除 + 属于本课程题库分类。
          question: coverageQuestionWhere(course.questionCategoryId),
        },
        select: { conceptId: true, questionId: true },
      }),
      /*
       * 「有证据」必须以每个学生的最新掌握度修订为准。
       * 这里直接按 stateId 去重取 revisionNumber 最大的一条，并带出 studentId 供分班统计。
       */
      prisma.studentCourseConceptMasteryRevision.findMany({
        where: { state: { courseId } },
        orderBy: [{ stateId: "asc" }, { revisionNumber: "desc" }],
        distinct: ["stateId"],
        select: {
          id: true,
          state: { select: { studentId: true } },
        },
      }),
      syllabus.structureId
        ? prisma.conceptObjectiveLink.findMany({
            where: {
              courseId,
              conceptId: { in: conceptIds },
            },
            select: {
              conceptId: true,
              objectiveCode: true,
              source: true,
              syllabusStructureId: true,
            },
          })
        : Promise.resolve([]),
      prisma.classroom.findMany({
        where: { courseId, status: { not: ClassroomStatus.ARCHIVED } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          memberships: {
            where: { status: MembershipStatus.ACTIVE },
            select: { studentId: true },
          },
        },
      }),
      course.currentPublishedAssessmentScheme
        ? prisma.courseGradebook.findMany({
            where: {
              courseId,
              schemeId: course.currentPublishedAssessmentScheme.id,
            },
            select: {
              id: true,
              classroomId: true,
              gradeItems: {
                where: { enabled: true },
                select: {
                  id: true,
                  componentId: true,
                  assignmentId: true,
                  _count: { select: { entries: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

  const latestRevisionIds = latestRevisions.map((revision) => revision.id);
  const studentIdByRevisionId = new Map(
    latestRevisions.map((revision) => [revision.id, revision.state.studentId]),
  );
  const evidencedEntries = latestRevisionIds.length
    ? await prisma.studentCourseConceptMasteryEntry.findMany({
        where: {
          masteryRevisionId: { in: latestRevisionIds },
          conceptId: { in: conceptIds },
          evidenceCount: { gt: 0 },
        },
        select: { conceptId: true, masteryRevisionId: true },
      })
    : [];

  const questionCountByConcept = new Map<string, number>();
  const questionIdsByChapterKey = new Map<string, Set<string>>();
  const uniqueBoundQuestionIds = new Set<string>();
  for (const binding of bindings) {
    uniqueBoundQuestionIds.add(binding.questionId);
    questionCountByConcept.set(
      binding.conceptId,
      (questionCountByConcept.get(binding.conceptId) ?? 0) + 1,
    );
    const chKey = chapterByConceptId.get(binding.conceptId)?.key ?? "未归章";
    const set = questionIdsByChapterKey.get(chKey) ?? new Set<string>();
    set.add(binding.questionId);
    questionIdsByChapterKey.set(chKey, set);
  }
  const scoredStudentsByConcept = new Map<string, Set<string>>();
  for (const entry of evidencedEntries) {
    const studentId = studentIdByRevisionId.get(entry.masteryRevisionId);
    if (!studentId) continue;
    const set =
      scoredStudentsByConcept.get(entry.conceptId) ?? new Set<string>();
    set.add(studentId);
    scoredStudentsByConcept.set(entry.conceptId, set);
  }
  const evidencedConceptIds = new Set(scoredStudentsByConcept.keys());

  const linksByConcept = new Map<string, ContentCoverageObjectiveLink[]>();
  for (const link of objectiveLinks) {
    if (!activeObjectiveCodes.has(link.objectiveCode)) continue;
    const isCurrentSyllabus = link.syllabusStructureId === syllabus.structureId;
    if (!isCurrentSyllabus && link.source !== "MANUAL") continue;
    const list = linksByConcept.get(link.conceptId) ?? [];
    list.push({
      objectiveCode: link.objectiveCode,
      source: link.source,
      needsReview: !isCurrentSyllabus,
    });
    linksByConcept.set(link.conceptId, list);
  }

  const rows: ContentCoveragePoint[] = orderedPoints.map((point) => {
    const ch = chapterByConceptId.get(point.conceptId);
    const links = (linksByConcept.get(point.conceptId) ?? []).sort((a, b) =>
      a.objectiveCode.localeCompare(b.objectiveCode, "zh-CN", {
        numeric: true,
      }),
    );
    const questionCount = questionCountByConcept.get(point.conceptId) ?? 0;
    return {
      conceptId: point.conceptId,
      code: point.code,
      name: point.name,
      chapterName: ch?.name ?? null,
      chapterTitle: ch?.title ?? "未归章",
      questionCount,
      sufficiencyStatus: classifySufficiency(questionCount),
      hasEvidence: evidencedConceptIds.has(point.conceptId),
      objectiveLinks: links,
    };
  });

  const boundConceptCount = rows.filter((row) => row.questionCount > 0).length;
  const sufficientConceptCount = rows.filter(
    (row) => row.questionCount >= 3,
  ).length;
  const evidencedConceptCount = rows.filter((row) => row.hasEvidence).length;
  const mappedConceptCount = rows.filter(
    (row) => (row.objectiveLinks?.length ?? 0) > 0,
  ).length;
  const confirmedConceptCount = rows.filter((row) =>
    row.objectiveLinks?.some(
      (link) => link.source === "MANUAL" && !link.needsReview,
    ),
  ).length;
  const derivedLinkCount = rows.reduce(
    (sum, row) =>
      sum +
      (row.objectiveLinks?.filter((link) => link.source === "DERIVED").length ??
        0),
    0,
  );
  const unmappedConceptCount = rows.length - mappedConceptCount;

  const chapterMap = new Map<
    string,
    {
      key: string;
      name: string;
      title: string;
      conceptCount: number;
      boundConceptCount: number;
      evidencedConceptCount: number;
      totalQuestionCount: number;
      mappedConceptCount: number;
      confirmedConceptCount: number;
      derivedConceptCount: number;
      objectiveCodeSet: Set<string>;
    }
  >();

  // 按图谱正式章节顺序初始化，确保与左侧目录和下拉筛选完全一致
  for (const ch of chapterMetaByNodeId.values()) {
    chapterMap.set(ch.key, {
      key: ch.key,
      name: ch.name,
      title: ch.title,
      conceptCount: 0,
      boundConceptCount: 0,
      evidencedConceptCount: 0,
      totalQuestionCount: questionIdsByChapterKey.get(ch.key)?.size ?? 0,
      mappedConceptCount: 0,
      confirmedConceptCount: 0,
      derivedConceptCount: 0,
      objectiveCodeSet: new Set<string>(),
    });
  }

  for (const row of rows) {
    const ch = chapterByConceptId.get(row.conceptId);
    const key = ch?.key ?? "未归章";
    const chapter = chapterMap.get(key) ?? {
      key,
      name: row.chapterName ?? "未归章",
      title: row.chapterTitle ?? "未归章",
      conceptCount: 0,
      boundConceptCount: 0,
      evidencedConceptCount: 0,
      totalQuestionCount: questionIdsByChapterKey.get(key)?.size ?? 0,
      mappedConceptCount: 0,
      confirmedConceptCount: 0,
      derivedConceptCount: 0,
      objectiveCodeSet: new Set<string>(),
    };
    chapter.conceptCount += 1;
    if (row.questionCount > 0) chapter.boundConceptCount += 1;
    if (row.hasEvidence) chapter.evidencedConceptCount += 1;
    const links = row.objectiveLinks ?? [];
    if (links.length > 0) {
      chapter.mappedConceptCount += 1;
      for (const link of links) {
        chapter.objectiveCodeSet.add(link.objectiveCode);
      }
    }
    if (links.some((link) => link.source === "MANUAL" && !link.needsReview)) {
      chapter.confirmedConceptCount += 1;
    }
    if (links.some((link) => link.source === "DERIVED" || link.needsReview)) {
      chapter.derivedConceptCount += 1;
    }
    chapterMap.set(key, chapter);
  }

  const chapters: ContentCoverageChapter[] = [...chapterMap.values()]
    .filter((chapter) => chapter.conceptCount > 0)
    .map(({ objectiveCodeSet, ...chapter }) => ({
      ...chapter,
      coveredObjectiveCodes: [...objectiveCodeSet].sort((a, b) =>
        a.localeCompare(b, "zh-CN", { numeric: true }),
      ),
    }));

  const gaps = rows.filter((row) => row.questionCount === 0);
  const objectiveGaps = syllabus.objectives.length
    ? rows.filter((row) => {
        const links = row.objectiveLinks ?? [];
        return (
          links.length === 0 ||
          links.some((link) => link.source === "DERIVED" || link.needsReview)
        );
      })
    : [];

  const zeroQuestionChapterCount = chapters.filter(
    (ch) => (ch.totalQuestionCount ?? 0) === 0,
  ).length;

  const classroomEvidence: ContentCoverageClassroomEvidence[] = classrooms.map(
    (classroom) => {
      const studentIdSet = new Set(
        classroom.memberships.map((m) => m.studentId),
      );
      const studentCount = studentIdSet.size;
      const pointStats: ContentCoverageClassroomEvidencePoint[] = rows
        .filter((row) => row.questionCount > 0 || row.hasEvidence)
        .map((row) => {
          const scoredAll = scoredStudentsByConcept.get(row.conceptId);
          let scoredStudentCount = 0;
          if (scoredAll && studentCount > 0) {
            for (const sid of studentIdSet) {
              if (scoredAll.has(sid)) scoredStudentCount += 1;
            }
          }
          const studentCoverageRate =
            studentCount > 0
              ? Math.round((scoredStudentCount / studentCount) * 1000) / 10
              : 0;
          const tier: ContentCoverageClassroomEvidencePoint["tier"] =
            scoredStudentCount === 0
              ? "NONE"
              : studentCoverageRate >= 50
                ? "SUFFICIENT"
                : studentCoverageRate >= 20
                  ? "LOW"
                  : "SPARSE";
          return {
            conceptId: row.conceptId,
            code: row.code,
            name: row.name,
            chapterTitle: row.chapterTitle ?? "未归章",
            scoredStudentCount,
            studentCoverageRate,
            questionCount: row.questionCount,
            tier,
          };
        })
        .sort(
          (a, b) =>
            a.studentCoverageRate - b.studentCoverageRate ||
            a.code.localeCompare(b.code, "zh-CN", { numeric: true }),
        );
      return {
        classroomId: classroom.id,
        classroomName: classroom.name,
        studentCount,
        evidencedConceptCount: pointStats.filter(
          (p) => p.scoredStudentCount > 0,
        ).length,
        highCoverageConceptCount: pointStats.filter(
          (p) => p.studentCoverageRate >= 50,
        ).length,
        points: pointStats,
      };
    },
  );

  const scheme = course.currentPublishedAssessmentScheme;
  const totalCourseStudents = classrooms.reduce(
    (sum, c) => sum + c.memberships.length,
    0,
  );
  const assessmentItems: AssessmentConsistencyItem[] = scheme
    ? scheme.components.map((component) => {
        const { label: sourceLabel, isManual: isManualMode } =
          describeGradeSource(component.sourceType);
        const rawWeight = Number(component.weight);
        const weightPercent =
          rawWeight <= 1
            ? Math.round(rawWeight * 1000) / 10
            : Math.round(rawWeight * 10) / 10;
        const matchedItems = gradebooks.flatMap((gb) =>
          gb.gradeItems.filter((item) => item.componentId === component.id),
        );
        const linkedItemCount = matchedItems.length;
        const scoredEntryCount = matchedItems.reduce(
          (sum, item) => sum + item._count.entries,
          0,
        );
        let status: AssessmentConsistencyItem["status"] = "WARN";
        let statusLabel = "待核对";
        let detail = "";
        if (isManualMode) {
          if (totalCourseStudents === 0) {
            status = "MANUAL_OK";
            statusLabel = "人工录入（暂无学生）";
            detail = "已配置为人工/表格录入，不要求绑定平台题目。";
          } else if (scoredEntryCount >= totalCourseStudents) {
            status = "MANUAL_OK";
            statusLabel = "人工录入已齐";
            detail = `已录入 ${scoredEntryCount} 条成绩记录，不强制要求平台作答记录。`;
          } else if (scoredEntryCount > 0) {
            status = "WARN";
            statusLabel = "人工录入未完整";
            detail = `已录入 ${scoredEntryCount}/${totalCourseStudents} 人次，请核对未录入学生。`;
          } else {
            status = "WARN";
            statusLabel = "待录入人工成绩";
            detail =
              "已配置为人工/表格录入，尚未在成绩台账录入成绩（无需平台绑题）。";
          }
        } else if (linkedItemCount > 0 && scoredEntryCount > 0) {
          status = "OK";
          statusLabel = "来源齐全且已评分";
          detail = `已关联 ${linkedItemCount} 个成绩项，累计 ${scoredEntryCount} 条评分记录。`;
        } else if (linkedItemCount > 0) {
          status = "WARN";
          statusLabel = "已关联待出分";
          detail = `已关联 ${linkedItemCount} 个成绩项，但尚无正式评分记录。`;
        } else {
          status = "WARN";
          statusLabel = "未关联考核项";
          detail = "尚未在成绩台账中同步或关联该平台数据项。";
        }
        return {
          componentId: component.id,
          code: component.code,
          name: component.name,
          weightPercent,
          sourceType: component.sourceType,
          sourceLabel,
          isManualMode,
          linkedItemCount,
          scoredEntryCount,
          expectedStudentCount: totalCourseStudents,
          status,
          statusLabel,
          detail,
        };
      })
    : [];
  const assessmentConsistency: ContentCoverageAssessmentConsistency = {
    schemeVersion: scheme?.versionNumber ?? null,
    totalWeightPercent:
      Math.round(
        assessmentItems.reduce((sum, item) => sum + item.weightPercent, 0) * 10,
      ) / 10,
    readyCount: assessmentItems.filter((item) => item.status !== "WARN").length,
    totalCount: assessmentItems.length,
    items: assessmentItems,
  };

  return {
    course: { id: course.id, name: course.name },
    graphVersion: graph.versionNumber,
    syllabusVersion: syllabus.versionNumber,
    reviewVersion: syllabus.structureId
      ? `${syllabus.structureId}/${graph.id}`
      : null,
    objectives: syllabus.objectives,
    totals: {
      conceptCount: rows.length,
      boundConceptCount,
      sufficientConceptCount,
      sufficientRate: percent(sufficientConceptCount, rows.length),
      evidencedConceptCount,
      mappedConceptCount,
      confirmedConceptCount,
      confirmedObjectiveRate: syllabus.objectives.length
        ? percent(confirmedConceptCount, rows.length)
        : null,
      derivedLinkCount,
      unmappedConceptCount,
      zeroQuestionChapterCount,
      totalBoundQuestionCount: uniqueBoundQuestionIds.size,
      bindingRate: percent(boundConceptCount, rows.length),
      evidenceRate: percent(evidencedConceptCount, rows.length),
      objectiveRate: syllabus.objectives.length
        ? percent(mappedConceptCount, rows.length)
        : null,
    },
    chapters,
    gaps,
    objectiveGaps,
    pointsWithoutEvidence: rows.filter(
      (row) => row.questionCount > 0 && !row.hasEvidence,
    ),
    classroomEvidence,
    assessmentConsistency,
    canRemediate: gaps.length,
  };
}

export interface CourseContentCoverage {
  course: { id: string; name: string };
  graphVersion: number | null;
  syllabusVersion: number | null;
  reviewVersion: string | null;
  objectives: CourseObjective[];
  totals: {
    conceptCount: number;
    boundConceptCount: number;
    sufficientConceptCount?: number;
    sufficientRate?: number | null;
    evidencedConceptCount: number;
    mappedConceptCount: number;
    confirmedConceptCount: number;
    confirmedObjectiveRate?: number | null;
    derivedLinkCount: number;
    unmappedConceptCount: number;
    zeroQuestionChapterCount?: number;
    totalBoundQuestionCount?: number;
    bindingRate: number | null;
    evidenceRate: number | null;
    objectiveRate: number | null;
  };
  chapters: ContentCoverageChapter[];
  gaps: ContentCoveragePoint[];
  objectiveGaps: ContentCoveragePoint[];
  pointsWithoutEvidence: ContentCoveragePoint[];
  classroomEvidence?: ContentCoverageClassroomEvidence[];
  assessmentConsistency?: ContentCoverageAssessmentConsistency;
  canRemediate: number;
}

export async function getCoverageQuestionContext(
  teacherId: string,
  courseId: string,
  conceptId: string,
) {
  const course = await prisma.course.findFirst({
    where: { ...teacherCourseManagementWhere(teacherId), id: courseId },
    select: {
      name: true,
      questionCategoryId: true,
      currentPublishedKnowledgeGraphVersion: {
        select: {
          id: true,
          nodes: {
            where: {
              conceptId,
              nodeType: KnowledgeGraphNodeType.KNOWLEDGE_POINT,
            },
            take: 1,
            select: { id: true, code: true, name: true },
          },
        },
      },
    },
  });
  const version = course?.currentPublishedKnowledgeGraphVersion;
  const node = version?.nodes[0];
  return course && version && node
    ? {
        courseName: course.name,
        categoryId: course.questionCategoryId,
        graphVersionId: version.id,
        publishedNodeId: node.id,
        node,
      }
    : null;
}
