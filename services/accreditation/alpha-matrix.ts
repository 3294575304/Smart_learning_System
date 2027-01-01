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

// 筛选只决定可见的课程列。每门课保留完整映射，供课程卡片和编辑弹窗共用。
export function matrixScope(
  plan: Plan,
  items: MatrixCourse[],
  selection: { group: string; pointId: string; query: string },
) {
  const groupOf = (id: string) => id.split("-")[0];
  const groups = [...new Set(plan.points.map((p) => groupOf(p.id)))].sort(
    (a, b) => Number(a) - Number(b),
  );
  const q = selection.query.trim().toLowerCase();
  const match = plan.points.find((p) => p.id === q);
  const matches =
    q && !match
      ? items.filter((x) => x.course.name.toLowerCase().includes(q))
      : items;
  let group = groups.includes(selection.group) ? selection.group : "all";
  if (match) {
    group = groupOf(match.id);
  } else if (q && group !== "all") {
    const available = new Set(
      matches.flatMap((x) => x.rows.map((r) => groupOf(r.point.id))),
    );
    if (!available.has(group))
      group = groups.find((id) => available.has(id)) ?? group;
  }
  const points = plan.points
    .filter((p) => group === "all" || groupOf(p.id) === group)
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
  const focused = match ?? points.find((p) => p.id === selection.pointId);
  const courses = matches.filter((item) =>
    item.rows.some(({ point }) =>
      focused
        ? point.id === focused.id
        : group === "all" || groupOf(point.id) === group,
    ),
  );
  return { groups, group, points, focused, courses };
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
