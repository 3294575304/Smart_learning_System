import type { Cycle, Plan } from "./schemas";
import { requiredCourses } from "./course-scope";
import { editReportScore, type BatchReportItem } from "./report-aliases";

type Course = Plan["courses"][number];
export type ReportObjective = BatchReportItem["objectives"][number];
export type ReportFilter =
  "all" | "pending" | "missing" | "done" | "source" | "review" | "optional";
export interface ReportSelection {
  layout: "single" | "matrix";
  filter: ReportFilter;
  query: string;
  key: string;
}

export const initialReportSelection: ReportSelection = {
  layout: "matrix",
  filter: "all",
  query: "",
  key: "",
};

export function validAttainment(
  value: number | null | undefined,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}

export function reportKey(course: string, draft?: BatchReportItem) {
  return draft ? "draft:" + draft.localId : "course:" + course;
}

// 只有编号是现有目标的严格子集时才补空位。不得按列顺序推断编号或覆盖新大纲。
export function reviewObjectives(
  course: Course | undefined,
  cycle: Cycle,
  draft?: BatchReportItem,
): ReportObjective[] {
  const goals = course?.goals.length
    ? course.goals
    : (course?.syllabusTargets ?? []);
  if (draft) {
    const ids = new Set(draft.objectives.map((o) => o.id));
    const targets = course?.syllabusTargets;
    if (
      draft.sources ||
      draft.mergeIssue ||
      ids.size !== draft.objectives.length ||
      (targets?.length === ids.size && targets.every((g) => ids.has(g.id))) ||
      draft.objectives.length >= goals.length ||
      !draft.objectives.every((o) => goals.some((g) => g.id === o.id))
    )
      return draft.objectives;
  }
  return goals.map(
    ({ id, name }) =>
      draft?.objectives.find((obj) => obj.id === id) ?? {
        id,
        name,
        alpha: 0,
        score:
          !draft && course ? (cycle.scores[course.name]?.[id] ?? NaN) : NaN,
      },
  );
}

export function reportReviewRows(
  plan: Plan,
  cycle: Cycle,
  drafts: BatchReportItem[],
) {
  const courses = new Map(plan.courses.map((c) => [c.name, c]));
  const required = new Set(requiredCourses(plan));
  const grouped = new Map<string, BatchReportItem[]>();
  const unmatched: BatchReportItem[] = [];
  for (const draft of drafts) {
    if (!courses.has(draft.matchedCourse)) {
      unmatched.push(draft);
      continue;
    }
    const rows = grouped.get(draft.matchedCourse) ?? [];
    rows.push(draft);
    grouped.set(draft.matchedCourse, rows);
  }
  function row(course?: Course, draft?: BatchReportItem) {
    const name =
      course?.name || draft?.detectedCourseName || draft?.fileName || "未匹配";
    const bound = !!course && !!cycle.bindings?.[course.name];
    const objectives = reviewObjectives(course, cycle, draft);
    const incomplete =
      !objectives.length ||
      objectives.some((obj) => !validAttainment(obj.score));
    const duplicate = !!course && (grouped.get(name)?.length ?? 0) > 1;
    let status: Exclude<ReportFilter, "all">;
    if (draft) {
      if (!course || duplicate || draft.mergeIssue || bound) status = "review";
      else status = incomplete ? "missing" : "pending";
    } else if (cycle.submitted[name] && !incomplete) status = "done";
    else if (bound) status = "source";
    else status = required.has(name) ? "missing" : "optional";
    return {
      key: reportKey(name, draft),
      course,
      draft,
      name,
      objectives,
      duplicate,
      bound,
      status,
      incomplete,
    };
  }
  return [
    ...unmatched.map((item) => row(undefined, item)),
    ...plan.courses.flatMap((course) => {
      const entries = grouped.get(course.name);
      return entries ? entries.map((item) => row(course, item)) : [row(course)];
    }),
  ];
}

export type ReviewCourse = ReturnType<typeof reportReviewRows>[number];

export function filterReports(
  rows: ReviewCourse[],
  selection: ReportSelection,
) {
  const query = selection.query.trim().toLowerCase();
  const counts: Record<ReportFilter, number> = {
    all: 0,
    missing: 0,
    pending: 0,
    done: 0,
    source: 0,
    review: 0,
    optional: 0,
  };
  const matched = rows.filter(({ draft, name, status }) => {
    if (
      query &&
      ![
        name,
        draft?.fileName,
        draft?.detectedCourseName,
        ...(draft?.sources?.map((source) => source.originalCourse) ?? []),
      ].some((str) => str?.toLowerCase().includes(query))
    )
      return false;
    counts.all++;
    counts[status]++;
    return true;
  });
  const items = matched.filter(
    (r) => selection.filter === "all" || r.status === selection.filter,
  );
  const index = Math.max(
    0,
    items.findIndex((row) => row.key === selection.key),
  );
  return { counts, items, index, selected: items[index] };
}

export function matrixGoals(rows: ReviewCourse[]) {
  return [
    ...new Set(rows.flatMap((r) => r.objectives.map((obj) => obj.id))),
  ].sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }));
}

export function stageAttainments(
  rows: BatchReportItem[],
  draft: BatchReportItem | undefined,
  name: string,
  objectives: ReportObjective[],
  localId: string,
  reason: string,
): BatchReportItem[] {
  if (!draft)
    return [
      ...rows,
      {
        localId,
        matchedCourse: name,
        detectedCourseName: name,
        fileName: "手工核定",
        usedAI: false,
        summary: reason,
        saved: false,
        objectives,
      },
    ];
  // 合并课显示的是重排后的编号。按审核时保留的来源写回各原始行。
  if (draft.sources)
    return draft.objectives.reduce((next, obj, index) => {
      const current = objectives.find((o) => o.id === obj.id);
      return current
        ? editReportScore(next, draft, index, current.score)
        : next;
    }, rows);
  return rows.map((r) =>
    r.localId === draft.localId ? { ...r, objectives } : r,
  );
}
