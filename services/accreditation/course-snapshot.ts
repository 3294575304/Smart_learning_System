import {
  summarizeCoursePointMappings,
  type CoursePointMappingEntry,
} from "./helpers";
import type { Report } from "./calculation.mjs";
import type { Cycle, Plan } from "./schemas";

interface ObjectiveRow {
  id: string | null;
  score: number | null;
  points: CoursePointMappingEntry[];
}

export function snapshotSearchKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

export function requirementNumber(term: string) {
  const match = /^(?:毕业要求|gr-?)0*(\d+)$/.exec(term);
  return match ? Number(match[1]) : undefined;
}

export function courseSnapshotRows(
  plan: Plan,
  cycle: Pick<Cycle, "scores" | "submitted" | "cohort">,
) {
  const participants = new Map<string, number>();
  for (const { course, count } of cycle.cohort ?? []) {
    participants.set(course, (participants.get(course) ?? 0) + count);
  }
  return plan.courses.map((course) => {
    const { name, goals } = course;
    const scores = cycle.scores[name] ?? {};
    const mapping = summarizeCoursePointMappings(plan, name, scores);
    const objectives: ObjectiveRow[] = goals.map(({ id }) => ({
      id,
      score: scores[id] ?? null,
      points: [],
    }));
    const byId = new Map(objectives.map((row) => [row.id, row]));
    const pending: CoursePointMappingEntry[] = [];
    // 旧版多目标、缺失或失效的映射须保留在课程下，不能猜测它属于哪个目标。
    for (const entry of mapping.entries) {
      const row = entry.alphaValid ? byId.get(entry.goals[0].id) : undefined;
      (row?.points ?? pending).push(entry);
    }
    if (pending.length)
      objectives.push({ id: null, score: null, points: pending });
    const values = objectives
      .map((o) => o.score)
      .filter((v): v is number => v !== null);
    return {
      name,
      course,
      mapping,
      objectives,
      submitted: Boolean(cycle.submitted[name]),
      participants: participants.get(name) ?? null,
      minObj: values.length ? Math.min(...values) : null,
      searchTerms: [name, ...goals.map((g) => g.id), ...mapping.pointIds].map(
        snapshotSearchKey,
      ),
    };
  });
}

export type SnapshotCourse = ReturnType<typeof courseSnapshotRows>[number];
type DisplayCourse = SnapshotCourse & {
  teacherName?: string;
  statusLabel?: string;
};

// 分组只引用原课程行。筛选仅改变显示范围，指标点总值始终来自完整评价报告。
export function groupByIndicator<T extends DisplayCourse>(
  plan: Plan,
  courses: T[],
  report?: Pick<Report, "points">,
) {
  const byCourse = new Map(courses.map((row) => [row.name, row]));
  const results = new Map(report?.points.map((p) => [p.id, p.value]));
  return plan.points
    .map((point) => {
      const reqId = Number(point.id.split("-")[0]);
      const supports = point.supports.flatMap((s) => {
        const row = byCourse.get(s.course);
        if (!row) return [];
        const objective = row.objectives.find((o) =>
          o.points.some((p) => p.pointId === point.id),
        );
        const goal = objective?.id ?? null;
        const score = objective?.score ?? null;
        return [
          {
            row,
            goal,
            score,
            weight: s.weight,
            contribution:
              row.submitted && goal && score !== null ? score * s.weight : null,
          },
        ];
      });
      return {
        id: point.id,
        description: point.description,
        reqId,
        requirement: plan.requirements[reqId - 1] ?? "",
        value: results.get(point.id) ?? null,
        weight: point.supports.reduce((sum, s) => sum + s.weight, 0),
        total: point.supports.length,
        pending: supports.some((s) => !s.goal),
        supports,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function filterCourseResults<T extends DisplayCourse>(
  courses: T[],
  groups: ReturnType<typeof groupByIndicator<T>>,
  query: string,
  requirement: number,
  include?: (row: T) => boolean,
) {
  const term = snapshotSearchKey(query).replace(/^指标点(?=\d+-\d+$)/, "");
  const exactPoint = /^\d+-\d+$/.test(term);
  const exactRequirement = requirementNumber(term);
  const eligible = courses.filter((row) => !include || include(row));
  const allowed = new Set(eligible);
  const matches = (...parts: string[]) =>
    parts.some((value) => snapshotSearchKey(value).includes(term));
  const common = (row: T) =>
    matches(row.name, row.teacherName ?? "", row.statusLabel ?? "");
  const linked = new Set<T>();
  const visible = groups.flatMap((group) => {
    if (requirement && requirement !== group.reqId) return [];
    if (exactPoint && group.id !== term) return [];
    if (exactRequirement !== undefined && group.reqId !== exactRequirement)
      return [];
    const pointMatches =
      !term ||
      exactRequirement !== undefined ||
      matches(group.id, group.requirement, group.description);
    const supports = group.supports.filter(
      ({ row, goal }) =>
        allowed.has(row) &&
        (pointMatches || common(row) || matches(goal ?? "待确认")),
    );
    if (!supports.length) return [];
    for (const { row } of supports) linked.add(row);
    return [{ ...group, supports }];
  });
  // 课程视图还应允许查找尚未关联指标点的课程和 OBJ。
  const rows = eligible.filter(
    (row) =>
      linked.has(row) ||
      (!requirement &&
        !exactPoint &&
        exactRequirement === undefined &&
        (!term ||
          common(row) ||
          row.searchTerms.some((t) => t.includes(term)))),
  );
  return { groups: visible, rows, linkedCount: linked.size };
}

export type IndicatorGroup<T extends SnapshotCourse> = ReturnType<
  typeof groupByIndicator<T>
>[number];

// 毕业要求达成度与最低项直接来自该届报告。筛选仅约束可展开的明细。
export function summarizeRequirements<T extends SnapshotCourse>(
  plan: Plan,
  groups: IndicatorGroup<T>[],
  report?: Pick<Report, "requirements">,
) {
  const results = new Map(report?.requirements.map((r) => [r.id, r]));
  return plan.requirements.map((name, index) => {
    const id = index + 1;
    const points = groups.filter((g) => g.reqId === id);
    const result = results.get(id);
    const value = result?.value ?? null;
    const minimum = value === null ? [] : (result?.minimum ?? []);
    const courses = new Set(
      points.flatMap((p) => p.supports.map((s) => s.row.name)),
    );
    return {
      id,
      name,
      value,
      minimum,
      courseCount: courses.size,
      pointCount: points.length,
      status:
        value === null ? "待完成" : value < plan.threshold ? "未达标" : "达标",
    } as const;
  });
}

export type RequirementSummary = ReturnType<
  typeof summarizeRequirements
>[number];

export function defaultIndicator<T extends SnapshotCourse>(
  requirement: RequirementSummary,
  visible: IndicatorGroup<T>[],
) {
  // 并列最低按指标点编号排序。未完成时先看缺失项；筛选隐藏最低项时不修改报告。
  const preferred = visible.find((point) =>
    requirement.value === null
      ? point.value === null
      : requirement.minimum.includes(point.id),
  );
  if (preferred) return preferred;
  return visible.reduce<IndicatorGroup<T> | undefined>(
    (lowest, point) =>
      !lowest || (point.value ?? Infinity) < (lowest.value ?? Infinity)
        ? point
        : lowest,
    undefined,
  );
}
