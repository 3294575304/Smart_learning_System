import type { Plan } from "./schemas";
import { inspectMappings } from "./goal-matching";

export type SupportRow = ReturnType<typeof inspectMappings>[number];
export type MatrixCourse = {
  course: Plan["courses"][number];
  rows: SupportRow[];
  status: "missing" | "pending" | "auto" | "ready";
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
        : rows.some((r) => r.support.equalObjFallback)
          ? "auto"
          : "ready";
    return [{ course, rows, status }];
  });
}

export function originalWeights(item: MatrixCourse, row: SupportRow) {
  return item.course.goals.map(
    (g) => row.support.goals.find((m) => m.id === g.id)?.weight ?? 0,
  );
}
export function validWeights(weights: number[]) {
  return (
    !!weights.length &&
    weights.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
    Math.abs(weights.reduce((s, n) => s + n, 0) - 1) <= 1e-6
  );
}
// Zero is unchecked. A text value stays checked while its percentage is being edited.
export type AlphaValues = (number | string)[];
export type Edits = Record<string, AlphaValues>;
export function equalSelected(values: AlphaValues) {
  const count = values.filter((v) => v !== 0).length;
  return values.map((v) => (v === 0 ? 0 : 1 / count));
}
export function toggleGoal(values: AlphaValues, index: number) {
  return equalSelected(
    values.map((v, i) => (i === index ? (v === 0 ? 1 : 0) : v)),
  );
}
export function completeSelected(values: AlphaValues, weights: number[]) {
  const last = values.findLastIndex((v) => v !== 0);
  if (last < 0) return null;
  const rest = weights.slice(0, last);
  if (rest.some((n, i) => values[i] !== 0 && !(n > 0 && n < 1))) return null;
  const remaining = 1 - rest.reduce((sum, n) => sum + n, 0);
  if (remaining <= 1e-12) return null;
  return values.map((v, i) => (i === last ? remaining : v));
}
export function inspectEdits(item: MatrixCourse, edits: Edits) {
  return item.rows.map((row) => {
    const before = originalWeights(item, row);
    const values = edits[row.point.id] ?? before;
    // Numeric fields retain the original fraction until the user edits that particular cell.
    const weights = values.map((x) =>
      typeof x === "string" ? (x === "" ? 0 : Number(x) / 100) : x,
    );
    const changed = weights.some(
      (w, i) => Math.abs(w - before[i]) > 1e-12 || !Number.isFinite(w),
    );
    const count = values.filter((v) => v !== 0).length;
    const invalid = weights.some(
      (n, i) => values[i] !== 0 && !(n > 0 && n <= 1),
    );
    const valid =
      !invalid && count > 0 && (changed ? validWeights(weights) : row.valid);
    const completed = valid ? null : completeSelected(values, weights);
    return {
      row,
      before,
      count,
      invalid,
      completed,
      values,
      weights,
      changed,
      valid,
      sum: weights.reduce((s, x) => s + x, 0),
    };
  });
}
export function alphaChanges(
  item: MatrixCourse,
  entries: ReturnType<typeof inspectEdits>,
) {
  return entries
    .filter((e) => e.changed)
    .map(({ row, weights }) => ({
      pointId: row.point.id,
      goals: item.course.goals
        .map((g, i) => ({ id: g.id, weight: weights[i] }))
        .filter((g) => g.weight > 0),
    }));
}
export function contribution(
  weights: number[],
  scores: (number | null | undefined)[],
  w: number,
) {
  if (!validWeights(weights)) return null;
  let total = 0;
  for (const [i, a] of weights.entries()) {
    if (!a) continue;
    const score = scores[i];
    if (score == null || !Number.isFinite(score) || score < 0 || score > 1)
      return null;
    total += a * score;
  }
  return total * w;
}
