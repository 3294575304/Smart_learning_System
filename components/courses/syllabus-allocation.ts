import type { SyllabusParseOutput } from "@/services/syllabus-parsing/schemas";

export function allocationRows(structure: SyllabusParseOutput) {
  if (structure.assessmentMethod === "FORWARD_DECOMPOSITION") {
    return (structure.forwardAssessmentTable?.items ?? []).map((item) => ({
      code: item.code,
      name: item.name,
      weight: item.points,
      rates: item.objectivePoints.map((points) => (points / item.points) * 100),
    }));
  }
  return structure.assessments.map(({ code, name, weight }) => ({
    code,
    name,
    weight,
    rates: structure.objectives.map(
      (objective) =>
        structure.objectiveAssessmentMappings.find(
          (entry) =>
            entry.objectiveCode === objective.code &&
            entry.assessmentCode === code,
        )?.allocationRate ?? null,
    ),
  }));
}

export function updateAllocation(
  draft: SyllabusParseOutput,
  code: string,
  index: number,
  rate: number | null,
) {
  if (draft.assessmentMethod === "FORWARD_DECOMPOSITION") {
    const table = draft.forwardAssessmentTable;
    const item = table?.items.find((entry) => entry.code === code);
    if (!table || !item || rate === null) return;
    // Keep source points at full precision for untouched cells.
    item.objectivePoints[index] = Number(
      ((item.points * rate) / 100).toFixed(10),
    );
    table.objectiveTotals[index] = Number(
      table.items
        .reduce((sum, entry) => sum + (entry.objectivePoints[index] ?? 0), 0)
        .toFixed(10),
    );
    table.sourceRefs = [];
    return;
  }
  const objectiveCode = draft.objectives[index]?.code;
  if (!objectiveCode) return;
  const mapping = draft.objectiveAssessmentMappings.find(
    (entry) =>
      entry.objectiveCode === objectiveCode && entry.assessmentCode === code,
  );
  if (mapping) {
    mapping.allocationRate = rate;
    mapping.sourceRefs = [];
  } else {
    draft.objectiveAssessmentMappings.push({
      objectiveCode,
      assessmentCode: code,
      allocationRate: rate,
      sourceRefs: [],
    });
  }
}
