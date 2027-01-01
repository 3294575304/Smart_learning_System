import type { Cycle, Plan } from "./schemas";
import { matchImportedCourseName } from "./helpers";

type SavedResult = NonNullable<Cycle["retainedResults"]>[number];

export function savedResult(
  cycle: Cycle,
  plan: Plan,
  course: string,
): SavedResult {
  return {
    course,
    goals: plan.courses.find((c) => c.name === course)?.goals ?? [],
    scores: cycle.scores[course],
    submitted: cycle.submitted[course] ?? null,
    author: cycle.authors?.[course],
  };
}

// 编号相同而实际考核内容已经改变时，旧分数只能供核对，不能当作新目标的成绩。
export function goalsChanged(
  before: SavedResult["goals"],
  after: SavedResult["goals"],
) {
  const text = (s: string) =>
    s
      .normalize("NFKC")
      .replace(/\s+/gu, "")
      .replace(/[。.]$/u, "");
  return (
    before.length !== after.length ||
    before.some((g) => {
      const next = after.find((t) => t.id === g.id);
      return !next || text(g.name) !== text(next.name);
    })
  );
}

export function retainIncompatibleGrades(
  cycle: Cycle,
  plan: Plan,
  course: Plan["courses"][number],
  targets: SavedResult["goals"],
) {
  const name = course.name;
  if (
    course.sourceCourseId ||
    cycle.bindings?.[name] ||
    !cycle.scores[name] ||
    !cycle.retainedResults
  )
    return;
  const prior = course.syllabusTargets?.length
    ? course.syllabusTargets
    : course.goals;
  if (!prior.length || !goalsChanged(prior, targets)) return;
  cycle.retainedResults.push(savedResult(cycle, plan, name));
  delete cycle.scores[name];
  delete cycle.submitted[name];
  delete cycle.authors?.[name];
  delete cycle.reviews?.[name];
}

// 仅已开启成绩保留的批次参与。待核对记录不进入计算，也不沿用旧大纲和复核。
export function carryCourseResults(
  previous: Cycle,
  oldPlan: Plan,
  next: Cycle,
  plan: Plan,
) {
  if (!previous.retainedResults) return;
  const records = [
    ...Object.keys(previous.scores).map((course) =>
      savedResult(previous, oldPlan, course),
    ),
    ...previous.retainedResults,
  ];
  const names = plan.courses.map((c) => c.name);
  const candidates = records.map((record) => {
    const name = matchImportedCourseName(record.course, names).matched;
    const course = plan.courses.find((c) => c.name === name);
    if (!course || course.sourceCourseId) return;
    const goals = course.goals.length ? course.goals : record.goals;
    const ids = Object.keys(record.scores);
    if (
      !goals.length ||
      goals.length !== ids.length ||
      goalsChanged(record.goals, goals) ||
      !goals.every((g) => Object.hasOwn(record.scores, g.id))
    )
      return;
    return course;
  });
  next.retainedResults = [];
  for (const [index, record] of records.entries()) {
    const course = candidates[index];
    if (
      !course ||
      candidates.indexOf(course) !== candidates.lastIndexOf(course)
    ) {
      next.retainedResults.push(record);
      continue;
    }
    if (!course.goals.length) {
      course.goals = structuredClone(record.goals);
      course.syllabusTargets ??= [];
    }
    next.scores[course.name] = record.scores;
    next.submitted[course.name] = record.submitted;
    if (record.author) (next.authors ??= {})[course.name] = record.author;
  }
}
