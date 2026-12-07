import "server-only";

import { KnowledgeGraphNodeType } from "@prisma/client";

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

export interface ContentCoveragePoint {
  conceptId: string;
  code: string;
  name: string;
  chapterName: string | null;
  chapterTitle?: string;
  questionCount: number;
  hasEvidence: boolean;
  objectiveLinks?: ContentCoverageObjectiveLink[];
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
      bindingRate: null as number | null,
      evidenceRate: null as number | null,
      objectiveRate: null as number | null,
    },
    chapters: [] as ContentCoverageChapter[],
    gaps: [] as ContentCoveragePoint[],
    objectiveGaps: [] as ContentCoveragePoint[],
    pointsWithoutEvidence: [] as ContentCoveragePoint[],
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

  const [bindings, latestRevisions, objectiveLinks] = await Promise.all([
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
     * 这里直接按 stateId 去重取 revisionNumber 最大的一条。
     */
    prisma.studentCourseConceptMasteryRevision.findMany({
      where: { state: { courseId } },
      orderBy: [{ stateId: "asc" }, { revisionNumber: "desc" }],
      distinct: ["stateId"],
      select: { id: true },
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
  ]);

  const latestRevisionIds = latestRevisions.map((revision) => revision.id);
  const evidenced = latestRevisionIds.length
    ? await prisma.studentCourseConceptMasteryEntry.findMany({
        where: {
          masteryRevisionId: { in: latestRevisionIds },
          conceptId: { in: conceptIds },
          evidenceCount: { gt: 0 },
        },
        distinct: ["conceptId"],
        select: { conceptId: true },
      })
    : [];

  const questionCountByConcept = new Map<string, number>();
  const questionIdsByChapterKey = new Map<string, Set<string>>();
  for (const binding of bindings) {
    questionCountByConcept.set(
      binding.conceptId,
      (questionCountByConcept.get(binding.conceptId) ?? 0) + 1,
    );
    const chKey = chapterByConceptId.get(binding.conceptId)?.key ?? "未归章";
    const set = questionIdsByChapterKey.get(chKey) ?? new Set<string>();
    set.add(binding.questionId);
    questionIdsByChapterKey.set(chKey, set);
  }
  const evidencedConceptIds = new Set(evidenced.map((row) => row.conceptId));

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
    return {
      conceptId: point.conceptId,
      code: point.code,
      name: point.name,
      chapterName: ch?.name ?? null,
      chapterTitle: ch?.title ?? "未归章",
      questionCount: questionCountByConcept.get(point.conceptId) ?? 0,
      hasEvidence: evidencedConceptIds.has(point.conceptId),
      objectiveLinks: links,
    };
  });

  const boundConceptCount = rows.filter((row) => row.questionCount > 0).length;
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
      evidencedConceptCount,
      mappedConceptCount,
      confirmedConceptCount,
      derivedLinkCount,
      unmappedConceptCount,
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
    canRemediate: gaps.length,
  };
}

export type CourseContentCoverage = Awaited<
  ReturnType<typeof getTeacherCourseContentCoverage>
>;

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
