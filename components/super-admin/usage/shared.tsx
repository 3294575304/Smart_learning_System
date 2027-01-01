import type { ReactNode } from "react";
export function UsageMetric({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: ReactNode;
  note: ReactNode;
  tone?: "blue" | "green" | "amber" | "red";
}) {
  return (
    <div className="usage-metric" data-tone={tone}>
      <span>{label}</span>
      <strong>{value}</strong>
      <div className="usage-muted">{note}</div>
    </div>
  );
}
export function MeteredCost({
  metric,
}: {
  metric: { cost: number | null; unmetered: number };
}) {
  return (
    <>
      {cny(metric.cost)}
      {metric.cost !== null && metric.unmetered > 0 && (
        <span
          className="u-partial"
          aria-label={"缺少 " + metric.unmetered + " 次用量"}
          title={"仅含已计量费用，缺少 " + metric.unmetered + " 次用量"}
        >
          {" "}
          *
        </span>
      )}
    </>
  );
}
export const numberText = (n: number) => n.toLocaleString("zh-CN");
export const percent = (n: number, d: number) =>
  d ? ((n / d) * 100).toFixed(2) + "%" : "—";
export const cny = (n: number | null) =>
  n === null
    ? "无法估算"
    : n > 0 && n < 0.01
      ? "< ¥0.01"
      : "¥" +
        n.toLocaleString("zh-CN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
export const duration = (ms: number | null) =>
  ms === null
    ? "—"
    : ms >= 1000
      ? (ms / 1000).toFixed(2) + " 秒"
      : Math.round(ms) + " ms";
export function PageBar({
  total,
  page,
  size,
  onPage,
  unit = "项",
}: {
  total: number;
  page: number;
  size: number;
  onPage: (value: number) => void;
  unit?: string;
}) {
  const pages = Math.ceil(total / size);
  return pages > 1 ? (
    <div className="u-pages">
      <span>
        第 {page * size + 1}–{Math.min((page + 1) * size, total)} {unit}，共{" "}
        {numberText(total)} {unit}
      </span>
      <div className="u-inline">
        <button
          type="button"
          className="u-btn"
          disabled={!page}
          onClick={() => onPage(page - 1)}
        >
          上一页
        </button>
        <span>
          {page + 1} / {pages}
        </span>
        <button
          type="button"
          className="u-btn"
          disabled={page + 1 >= pages}
          onClick={() => onPage(page + 1)}
        >
          下一页
        </button>
      </div>
    </div>
  ) : null;
}
