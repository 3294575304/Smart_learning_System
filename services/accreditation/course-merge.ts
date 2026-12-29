import { normalizeCourseName } from "./helpers";
import type { Cycle, Plan } from "./schemas";

type Objective = { id: string; score: number; alpha: number };
export function sameResults(a: Objective[], b: Objective[]) {
  return (
    a.length === b.length &&
    a.every((g) =>
      b.some(
        (h) => g.id === h.id && g.score === h.score && g.alpha === h.alpha,
      ),
    )
  );
}

// Only merge the same source course, never two unrelated fuzzy matches.
export function mergeReports<
  T extends {
    detectedCourseName: string;
    matchedCourse: string;
    objectives: Objective[];
    saved: boolean;
  },
>(rows: T[]) {
  const kept: T[] = [];
  for (const row of rows) {
    if (
      !row.saved &&
      row.matchedCourse &&
      kept.some(
        (other) =>
          !other.saved &&
          other.matchedCourse === row.matchedCourse &&
          normalizeCourseName(other.detectedCourseName) ===
            normalizeCourseName(row.detectedCourseName) &&
          sameResults(other.objectives, row.objectives),
      )
    )
      continue;
    kept.push(row);
  }
  return kept;
}

export function mergeDraftCourses(plan: Plan, cycle?: Cycle) {
  const groups = new Map<string, Plan["courses"]>();
  for (const course of plan.courses) {
    const key = normalizeCourseName(course.name);
    if (key) groups.set(key, [...(groups.get(key) ?? []), course]);
  }
  const aliases = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const names = new Set(group.map((c) => c.name));
    // Two entries in one point may represent separate contributions.
    if (
      names.size !== group.length ||
      plan.points.some(
        (p) => p.supports.filter((s) => names.has(s.course)).length > 1,
      )
    )
      continue;
    if (
      cycle &&
      (group.some((c) => cycle.bindings?.[c.name] || cycle.reviews?.[c.name]) ||
        cycle.collaborations?.some((c) => names.has(c.course)) ||
        cycle.tasks?.some((t) => names.has(t.course)))
    )
      continue;
    const scored = group.filter(
      (c) => cycle?.scores[c.name] || cycle?.submitted[c.name],
    );
    const primary = scored[0] ?? group.find((c) => c.goals.length) ?? group[0];
    if (
      cycle &&
      scored.some((c) => {
        const a = cycle.scores[c.name] ?? {},
          b = cycle.scores[primary.name] ?? {};
        return (
          Object.keys(a).length !== Object.keys(b).length ||
          Object.keys(a).some((id) => a[id] !== b[id])
        );
      })
    )
      continue;
    const metadata = (c: Plan["courses"][number]) =>
      Object.entries(c)
        .filter(([key]) => key !== "name" && key !== "goals")
        .sort();
    if (
      group.some(
        (c) =>
          JSON.stringify(metadata(c)) !== JSON.stringify(metadata(primary)) ||
          (c.goals.length &&
            JSON.stringify(c.goals) !== JSON.stringify(primary.goals)),
      )
    )
      continue;
    for (const c of group) {
      if (c === primary) continue;
      aliases.set(c.name, primary.name);
      if (cycle) {
        if (cycle.submitted[c.name] && !cycle.submitted[primary.name]) {
          cycle.submitted[primary.name] = cycle.submitted[c.name];
          if (cycle.authors?.[c.name])
            cycle.authors[primary.name] = cycle.authors[c.name];
        }
        delete cycle.scores[c.name];
        delete cycle.submitted[c.name];
        delete cycle.authors?.[c.name];
      }
    }
  }
  if (aliases.size) {
    plan.courses = plan.courses.filter((c) => !aliases.has(c.name));
    for (const p of plan.points)
      for (const s of p.supports) s.course = aliases.get(s.course) ?? s.course;
  }
  return aliases;
}
