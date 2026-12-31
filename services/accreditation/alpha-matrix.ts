import type { Plan } from "./schemas";
import { inspectMappings } from "./goal-matching";

export type SupportRow = ReturnType<typeof inspectMappings>[number];
export type MatrixCourse = {
  course: Plan["courses"][number];
  rows: SupportRow[];
  status: "missing" | "pending" | "ready";
};
export function matrixCourses(plan: Plan): MatrixCourse[] {
  const groups = new Map<string, SupportRow[]>();
  for (const row of inspectMappings(plan)) {
    const list = groups.get(row.support.course) ?? [];
    list.push(row);
    groups.set(row.support.course, list);
  }
  return plan.courses.flatMap<MatrixCourse>((course) => {
    const rows = groups.get(course.name);
    if (!rows?.length) return [];
    const status = !course.goals.length
      ? "missing"
      : rows.some((r) => !r.valid)
        ? "pending"
        : "ready";
    return [{ course, rows, status }];
  });
}

export type Mapping = {
  pointId: string;
  goals: { id: string; weight: number }[];
};
export function singleMapping(row: SupportRow, id: string): Mapping {
  return { pointId: row.point.id, goals: [{ id, weight: 1 }] };
}
export function selectedGoal(row: SupportRow) {
  return row.valid ? row.support.goals[0].id : "";
}
export function goalResult(
  row: SupportRow,
  id: string,
  scores: Record<string, number | null | undefined> | undefined,
) {
  const value = id ? scores?.[id] : null;
  const score =
    value != null && Number.isFinite(value) && value >= 0 && value <= 1
      ? value
      : null;
  return {
    score,
    contribution: score == null ? null : score * row.support.weight,
  };
}
