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
