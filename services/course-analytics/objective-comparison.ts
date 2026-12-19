import type { ObjectiveMetricMode } from "./objective-calculations";
type Prior = { code: string; title: string } & Record<
  ObjectiveMetricMode,
  number | null
>;
export function compareObjective(
  objective: { code: string; title: string; thresholdIndex: number },
  current: number | null,
  mode: ObjectiveMetricMode,
  rows: Prior[] = [],
) {
  const matches = rows.filter(
    (r) =>
      r.code === objective.code && r.title.trim() === objective.title.trim(),
  );
  const previous = matches.length === 1 ? matches[0]![mode] : null;
  const delta =
    previous === null || current === null
      ? null
      : Math.round((current - previous) * 10000) / 10000;
  const status =
    current === null
      ? "待评价"
      : current < objective.thresholdIndex
        ? "未达标"
        : "已达标";
  return { previous, delta, status };
}
