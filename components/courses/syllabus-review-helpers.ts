import type {
  SyllabusParseOutput,
  SyllabusParseOutputV1,
} from "@/services/syllabus-parsing/schemas";

export interface DraftView {
  id: string;
  status: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  parserVersion: string;
  errorCode: string | null;
  hasFieldSourceRefs: boolean;
  isCurrentSyllabusVersion: boolean;
  syllabus: { id: string; versionNumber: number; originalName: string };
  result: SyllabusParseOutput | SyllabusParseOutputV1 | null;
  updatedAt: string;
}

export interface ReviewView {
  id: string;
  revisionNumber: number;
  structure: SyllabusParseOutput;
  updatedAt: string;
}

export interface PublishedView {
  id: string;
  versionNumber: number;
  syllabusId: string;
  sourceReviewRevisionId: string;
  isFromCurrentSyllabus: boolean;
  publishedAt: string;
  syllabus: { versionNumber: number; originalName: string };
  structure: SyllabusParseOutput;
}

export interface ParseState {
  current: DraftView | null;
  history: DraftView[];
  review: ReviewView | null;
  published: {
    currentPublishedStructure: PublishedView | null;
    currentPublishedSyllabusStructureId: string | null;
    sourceReviewRevisionId: string | null;
    currentReviewRevisionId: string | null;
    isCurrentReviewRevisionPublished: boolean;
    isCurrentPublishedStructureStale: boolean;
    current: PublishedView | null;
    history: PublishedView[];
  };
}

export const syllabusInputClass =
  "w-full rounded-[8px] border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none";

export const syllabusMissingInputClass =
  "w-full rounded-[8px] border border-red-300 bg-red-50/30 px-3.5 py-2.5 text-base text-slate-900 focus:border-red-500 focus:ring-2 focus:ring-red-500/15 focus:outline-none";

export function isUnparsed(value: string | number | null | undefined): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}

export function formatHistoryTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function objectivePendingCount(
  objective: SyllabusParseOutput["objectives"][number],
): number {
  return [objective.code, objective.title, objective.description].filter(
    isUnparsed,
  ).length;
}

export function chapterPendingCount(
  chapter: SyllabusParseOutput["chapters"][number],
): number {
  return (
    [chapter.code, chapter.title].filter(isUnparsed).length +
    (chapter.order > 0 ? 0 : 1) +
    chapter.knowledgePoints.reduce(
      (pointTotal, point) =>
        pointTotal + [point.code, point.name].filter(isUnparsed).length,
      0,
    )
  );
}

export function chaptersPendingCount(structure: SyllabusParseOutput): number {
  if (structure.chapters.length === 0) return 1;

  return (
    structure.chapters.reduce(
      (total, chapter) => total + chapterPendingCount(chapter),
      0,
    ) +
    structure.keyTopics.filter((topic) => isUnparsed(topic.name)).length +
    structure.difficultTopics.filter((topic) => isUnparsed(topic.name)).length +
    structure.prerequisites.reduce(
      (total, prerequisite) =>
        total +
        [
          prerequisite.fromKnowledgePointCode,
          prerequisite.toKnowledgePointCode,
        ].filter(isUnparsed).length,
      0,
    )
  );
}

export function practiceItemPendingCount(
  item: SyllabusParseOutput["practiceItems"][number],
): number {
  return (
    [item.code, item.title, item.suggestedHours].filter(isUnparsed).length +
    (item.relatedChapterCodes.length === 0 ? 1 : 0)
  );
}

export function practicePendingCount(structure: SyllabusParseOutput): number {
  return structure.practiceItems.reduce(
    (total, item) => total + practiceItemPendingCount(item),
    0,
  );
}

export function assessmentItemPendingCount(
  item: SyllabusParseOutput["assessments"][number],
): number {
  return [item.code, item.name, item.type, item.weight].filter(isUnparsed)
    .length;
}

export function assessmentPendingCount(structure: SyllabusParseOutput): number {
  if (structure.assessments.length === 0) return 1;

  const missingAssessmentFields = structure.assessments.reduce(
    (total, assessment) => total + assessmentItemPendingCount(assessment),
    0,
  );
  const assessmentWeightsComplete = structure.assessments.every(
    (assessment) => assessment.weight != null,
  );
  const assessmentWeightTotal = structure.assessments.reduce(
    (total, assessment) => total + (assessment.weight ?? 0),
    0,
  );
  const assessmentWeightPending =
    assessmentWeightsComplete &&
    Math.abs(assessmentWeightTotal - 100) < 0.000001
      ? 0
      : 1;

  if (structure.assessmentMethod === "FORWARD_DECOMPOSITION") {
    return missingAssessmentFields + assessmentWeightPending;
  }

  return (
    missingAssessmentFields +
    assessmentWeightPending +
    structure.assessments.reduce((pending, assessment) => {
      const rates = structure.objectives.map((objective) => {
        const mapping = structure.objectiveAssessmentMappings.find(
          (item) =>
            item.objectiveCode === objective.code &&
            item.assessmentCode === assessment.code,
        );
        return mapping?.allocationRate ?? null;
      });
      const missingRates = rates.filter((rate) => rate === null).length;
      const total = rates.reduce<number>((sum, rate) => sum + (rate ?? 0), 0);
      const incorrectTotal =
        rates.length > 0 &&
        missingRates === 0 &&
        Math.abs(total - 100) >= 0.000001;
      return pending + missingRates + (incorrectTotal ? 1 : 0);
    }, 0)
  );
}

export function materialPendingCount(
  item: SyllabusParseOutput["materials"][number],
): number {
  return [item.code, item.title, item.type].filter(isUnparsed).length;
}

export function materialsPendingCount(structure: SyllabusParseOutput): number {
  return structure.materials.reduce(
    (total, item) => total + materialPendingCount(item),
    0,
  );
}

export function materialTypeLabel(type: string): string {
  const normalized = type.trim().toUpperCase();
  const labels: Record<string, string> = {
    TEXTBOOK: "主教材",
    MAIN_TEXTBOOK: "主教材",
    REFERENCE: "参考资料",
    REFERENCE_BOOK: "参考书",
    DIGITAL: "数字资源",
    ONLINE: "在线资源",
    LAB_MANUAL: "实验指导书",
    OTHER: "其他资料",
  };
  return labels[normalized] ?? type;
}

export function syncDerivedOverallRates(
  value: SyllabusParseOutput,
): SyllabusParseOutput {
  const next = structuredClone(value);
  let derived: number[] | null = null;

  if (
    next.assessmentMethod === "FORWARD_DECOMPOSITION" &&
    next.forwardAssessmentTable &&
    next.forwardAssessmentTable.objectiveTotals.length ===
      next.objectives.length
  ) {
    const candidate = next.forwardAssessmentTable.objectiveTotals.map(Number);
    if (
      candidate.length > 0 &&
      candidate.every((rate) => Number.isFinite(rate) && rate >= 0) &&
      Math.abs(candidate.reduce((sum, rate) => sum + rate, 0) - 100) < 0.01
    ) {
      derived = candidate;
    }
  } else if (
    next.objectives.length > 0 &&
    next.assessments.length > 0 &&
    next.assessments.every((assessment) => assessment.weight != null) &&
    Math.abs(
      next.assessments.reduce(
        (sum, assessment) => sum + (assessment.weight ?? 0),
        0,
      ) - 100,
    ) < 0.000001 &&
    next.objectives.every((objective) =>
      next.assessments.every((assessment) =>
        next.objectiveAssessmentMappings.some(
          (mapping) =>
            mapping.objectiveCode === objective.code &&
            mapping.assessmentCode === assessment.code &&
            mapping.allocationRate != null,
        ),
      ),
    )
  ) {
    const candidate = next.objectives.map((objective) =>
      next.assessments.reduce(
        (sum, assessment) =>
          sum +
          ((assessment.weight ?? 0) *
            (next.objectiveAssessmentMappings.find(
              (mapping) =>
                mapping.objectiveCode === objective.code &&
                mapping.assessmentCode === assessment.code,
            )?.allocationRate ?? 0)) /
            100,
        0,
      ),
    );
    if (
      candidate.every((rate) => Number.isFinite(rate) && rate >= 0) &&
      Math.abs(candidate.reduce((sum, rate) => sum + rate, 0) - 100) < 0.01
    ) {
      derived = candidate;
    }
  }

  if (derived) {
    const rounded = derived.map(Math.round);
    const useRounded =
      derived.every(
        (rate, index) => Math.abs(rate - rounded[index]!) <= 0.01,
      ) && rounded.reduce((sum, rate) => sum + rate, 0) === 100;
    next.objectives.forEach((objective, index) => {
      objective.overallAllocationRate = useRounded
        ? rounded[index]!
        : Number(derived![index]!.toFixed(4));
    });
  } else {
    next.objectives.forEach((objective) => {
      objective.overallAllocationRate = null;
    });
  }

  return next;
}

export function prepareObjectiveEditor(
  value: SyllabusParseOutput,
  original?: SyllabusParseOutput,
): SyllabusParseOutput {
  const next = structuredClone(value);
  // Repair old numeric headers by source column without replacing teacher-edited scores.
  const table = next.forwardAssessmentTable;
  const source = original?.forwardAssessmentTable;
  if (table && source && source.tableNumber === table.tableNumber) {
    for (const item of table.items) {
      if (
        !/^\d+(?:\.\d+)?$/u.test(item.name) &&
        !/^\d+(?:\.\d+)?$/u.test(item.group)
      )
        continue;
      const match = source.items.find(
        (candidate) => candidate.sourceColumn === item.sourceColumn,
      );
      if (match && match.points === item.points) {
        item.name = match.name;
        item.group = match.group;
      }
    }
  }
  for (const objective of next.objectives) {
    if (objective.sourceObjectiveCode === undefined) {
      const match =
        original?.objectives.find(
          (candidate) => candidate.code === objective.code,
        ) ??
        original?.objectives.find(
          (candidate) =>
            objective.sourceRefs.length > 0 &&
            JSON.stringify(candidate.sourceRefs) ===
              JSON.stringify(objective.sourceRefs),
        );
      objective.sourceObjectiveCode = match?.code ?? objective.code;
    }
  }
  return next;
}
