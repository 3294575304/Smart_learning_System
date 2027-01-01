import type {
  Cycle,
  Plan,
  SyllabusEntry,
} from "@/services/accreditation/schemas";
import {
  inspectMappings,
  seedSyllabusGoals,
  syllabusGoals,
} from "@/services/accreditation/goal-matching";
import { goalsChanged } from "@/services/accreditation/carry-course-results";

export type Draft = SyllabusEntry & {
  selected: string;
  automatic: string;
  skipped?: boolean;
  choices?: { pointId: string; goalId: string }[];
};
type Course = Plan["courses"][number];
export function repeatedGoals(item: SyllabusEntry) {
  return new Set(item.targets.map((t) => t.id)).size !== item.targets.length;
}

// Match on a preview copy only. A draft must not replace saved OBJ IDs or grades until confirmed.
function previewCourse(
  course: Course,
  draft: Draft | undefined,
  cycle?: Cycle,
) {
  if (!draft) return { course, retained: false };
  const name = course.name;
  const old = course.syllabusTargets?.length
    ? course.syllabusTargets
    : course.goals;
  const retained = Boolean(
    cycle?.retainedResults &&
    cycle.scores[name] &&
    !cycle.bindings?.[name] &&
    !course.sourceCourseId &&
    old.length &&
    goalsChanged(old, draft.targets),
  );
  const rebuild =
    course.syllabusTargets &&
    !course.sourceCourseId &&
    !cycle?.bindings?.[name] &&
    (retained ||
      (!cycle?.submitted[name] &&
        !Object.keys(cycle?.scores[name] ?? {}).length));
  const preview = {
    ...course,
    syllabusTargets: draft.targets,
    goals: rebuild ? [] : course.goals,
  };
  seedSyllabusGoals(preview);
  return { course: preview, retained };
}

export function syllabusPreview(plan: Plan, rows: Draft[], cycle?: Cycle) {
  const drafts = new Map<string, number[]>();
  for (const [index, row] of rows.entries()) {
    const ids = drafts.get(row.selected) ?? [];
    ids.push(index);
    drafts.set(row.selected, ids);
  }
  const links = inspectMappings(plan);
  const grouped = new Map<string, typeof links>();
  for (const link of links) {
    const group = grouped.get(link.support.course) ?? [];
    group.push(link);
    grouped.set(link.support.course, group);
  }
  function review(source: Course | undefined, index?: number) {
    const draft = index === undefined ? undefined : rows[index];
    const name = source?.name ?? draft?.course ?? "";
    const { course, retained } = source
      ? previewCourse(source, draft, cycle)
      : { course: undefined, retained: false };
    const targets = draft?.targets ?? course?.syllabusTargets ?? [];
    const duplicate =
      !!draft?.selected && (drafts.get(draft.selected)?.length ?? 0) > 1;
    const invalid = !!draft && repeatedGoals(draft);
    const mappings = (course ? (grouped.get(name) ?? []) : []).map(
      ({ point, support, valid }) => {
        const candidates = targets
          .filter((t) => t.points.includes(point.id))
          .map((target) => ({
            target,
            goalId: course
              ? syllabusGoals(
                  { ...course, syllabusTargets: [target] },
                  point.id,
                )[0]?.id
              : undefined,
          }));
        const choice = draft?.choices?.find((c) => c.pointId === point.id);
        const selected = draft
          ? candidates.length === 1
            ? candidates[0]
            : candidates.find((c) => c.target.id === choice?.goalId)
          : valid
            ? candidates.find((c) => c.goalId === support.goals[0].id)
            : undefined;
        const match =
          !invalid && !duplicate && selected?.goalId
            ? selected.target
            : undefined;
        // A manual choice from step 4 can be valid even when the syllabus lacks explicit evidence.
        const applied =
          !draft && valid
            ? course?.goals.find((g) => g.id === support.goals[0].id)
            : undefined;
        const goal = duplicate || invalid ? undefined : (match ?? applied);
        const status = duplicate
          ? "归属重复"
          : invalid
            ? "编号重复"
            : !targets.length
              ? "缺大纲"
              : match
                ? candidates.length > 1
                  ? "人工确认"
                  : "已匹配"
                : applied
                  ? "人工指定"
                  : candidates.length > 1
                    ? "多候选"
                    : candidates.length
                      ? "编号不符"
                      : "缺映射";
        return {
          point,
          support,
          candidates,
          goal,
          status,
          manual: !!applied && !match,
          gr: plan.requirements[Number(point.id.split("-")[0]) - 1],
        };
      },
    );
    const supported = new Set(mappings.map((m) => m.point.id));
    const extra = course
      ? targets.flatMap((t) =>
          t.points
            .filter((id) => !supported.has(id))
            .map((id) => ({ id, goal: t.id })),
        )
      : [];
    const unmarked = targets.filter((t) => !t.points.length);
    const ready = mappings.filter((m) => m.goal).length;
    const warning = draft?.skipped
      ? ""
      : duplicate
        ? "归属重复"
        : !course
          ? "未匹配"
          : invalid
            ? "编号重复"
            : !targets.length
              ? "缺大纲"
              : (mappings.find((m) => !m.goal)?.status ??
                (extra.length
                  ? "方案外"
                  : unmarked.length
                    ? "未标注"
                    : mappings.some((m) => m.manual)
                      ? "人工指定"
                      : draft && targets.some((t) => t.originalId)
                        ? "已合并"
                        : ""));
    return {
      id: index === undefined ? "course:" + name : "draft:" + index,
      name,
      index,
      draft,
      retained,
      targets,
      mappings,
      ready,
      warning,
      extra,
      unmarked,
      invalid,
      duplicate,
      file: draft?.file ?? course?.syllabusName,
    };
  }
  // Unmatched and duplicate uploads stay editable. Only one slot per plan course counts towards totals.
  const courses = plan.courses.map((c) => review(c, drafts.get(c.name)?.[0]));
  const pending = rows.flatMap((r, i) =>
    !r.selected || drafts.get(r.selected)?.[0] !== i
      ? [review(undefined, i)]
      : [],
  );
  const entries = [
    ...pending.filter((e) => !e.draft?.skipped),
    ...courses,
    ...pending.filter((e) => e.draft?.skipped),
  ];
  return {
    entries,
    total: links.length,
    ready: courses.reduce((n, c) => n + c.ready, 0),
    linked: courses.filter(
      (c) => c.targets.length && !c.duplicate && !c.invalid,
    ).length,
    retained: courses.filter((c) => c.retained).length,
  };
}

export type SyllabusPreview = ReturnType<typeof syllabusPreview>;
export type CoursePreview = SyllabusPreview["entries"][number];

// Keep this upload separate from previously saved courses in the plan totals.
export function syllabusSummary(data: SyllabusPreview) {
  const drafts = data.entries.filter((row) => row.draft);
  const current = drafts.length ? drafts : data.entries;
  const matched = current.filter(
    (row) =>
      (!row.draft || (row.draft.selected && !row.draft.skipped)) &&
      row.targets.length &&
      !row.duplicate &&
      !row.invalid,
  );
  const origins = matched.filter((row) =>
    row.targets.some((target) => target.originalCourse),
  );
  // A single misspelled heading can be renamed without merging two outlines.
  const merged = origins.filter(
    (row) =>
      new Set(row.targets.map((t) => t.originalCourse).filter(Boolean)).size >
      1,
  ).length;
  const skipped = drafts.filter((row) => row.draft?.skipped).length;
  return {
    matched: matched.length,
    origins,
    merged,
    renamed: origins.length - merged,
    skipped,
    unresolved: current.length - matched.length - skipped,
    total: matched.reduce((sum, row) => sum + row.mappings.length, 0),
    ready: matched.reduce((sum, row) => sum + row.ready, 0),
  };
}
