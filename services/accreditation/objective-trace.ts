import type { Report } from "./calculation.mjs";
import type { Cycle, Plan } from "./schemas";

export function traceObjective(
  plan: Plan,
  report: Report,
  scores: Cycle["scores"],
  course: string,
  goal: string,
) {
  const score = scores[course]?.[goal] ?? null;
  return plan.points.flatMap((point) => {
    const support = point.supports.find((s) => s.course === course);
    const mapped = support?.goals.find((g) => g.id === goal);
    if (!support || !mapped) return [];
    const result = report.points.find((p) => p.id === point.id);
    const detail = result?.details.find((d) => d.course === course);
    const requirement = report.requirements.find((r) =>
      r.points.includes(point.id),
    );
    const members = (requirement?.points ?? []).map((id) => ({
      id,
      value: report.points.find((p) => p.id === id)?.value ?? null,
    }));
    const rows = (result?.details ?? []).map((d) => ({
      course: d.course,
      weight: d.weight,
      value: d.value,
      goals:
        point.supports
          .find((s) => s.course === d.course)
          ?.goals.map((g) => g.id) ?? [],
      contribution: d.value == null ? null : d.weight * d.value,
    }));
    const contribution =
      detail?.value == null || score == null
        ? null
        : score * mapped.weight * detail.weight;
    return [
      {
        point,
        support,
        mapped,
        detail,
        result,
        requirement,
        members,
        rows,
        contribution,
      },
    ];
  });
}

export function classBreakdown(cycle: Cycle, course: string, goal: string) {
  const code = cycle.bindings?.[course]?.goalMap[goal];
  const rows = (cycle.cohort ?? [])
    .filter((c) => c.course === course)
    .flatMap((c) => {
      const item = c.goals.find((g) => g.code === code);
      if (
        !item ||
        item.value == null ||
        !item.value.trim() ||
        item.participants <= 0 ||
        !Number.isFinite(Number(item.value))
      )
        return [];
      return [
        {
          name: c.className,
          term: c.term,
          value: Number(item.value),
          participants: item.participants,
        },
      ];
    });
  const count = rows.reduce((sum, c) => sum + c.participants, 0);
  const sum = rows.reduce((sum, c) => sum + c.participants * c.value, 0);
  const complete =
    count > 0 && rows.length === cycle.bindings?.[course]?.gradebookIds.length;
  return {
    code,
    rows,
    count,
    sum,
    value: complete ? Number((sum / count).toFixed(4)) : null,
  };
}
