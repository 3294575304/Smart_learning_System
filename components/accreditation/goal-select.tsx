"use client";
import { ObjectiveLink } from "./objective-detail";
import type { SupportRow } from "@/services/accreditation/alpha-matrix";

export function GoalSelect({
  row,
  value,
  disabled,
  inlineDetails = false,
  compact = false,
  onSelect,
}: {
  row: SupportRow;
  value: string;
  disabled: boolean;
  inlineDetails?: boolean;
  compact?: boolean;
  onSelect: (id: string) => void;
}) {
  const { point, support, course } = row;
  const options = course?.goals ?? [];
  const candidates =
    course?.syllabusTargets?.filter((t) => t.points.includes(point.id)) ?? [];
  const previous = support.goals.map((g) => g.id).join("、");
  const conflict = support.goals.length > 1 || candidates.length > 1;
  const hint = !options.length
    ? "缺少目标"
    : conflict
      ? "多项待核对"
      : "请选择 OBJ";
  const selected = options.find((g) => g.id === value);
  const detail =
    selected?.name ||
    (previous ? "原记录 " + previous : candidates.map((g) => g.id).join("、"));
  return (
    <div
      className={
        compact
          ? "flex min-w-0 flex-col gap-1"
          : inlineDetails && value
            ? "inline-flex min-w-0 items-center gap-2 text-left whitespace-nowrap"
            : "inline-flex min-w-32 flex-col gap-1 text-left"
      }
    >
      <select
        aria-label={support.course + " 指标点 " + point.id + " 对应 OBJ"}
        title={point.description + " · " + detail}
        className={
          "rounded-lg border px-2 text-xs font-semibold focus:ring-2 focus:ring-sky-100 disabled:cursor-default " +
          (compact
            ? "h-8 w-full max-w-32 min-w-0 py-0"
            : inlineDetails
              ? "h-8 w-32 min-w-0 py-0"
              : "w-full max-w-48 py-2") +
          " " +
          (value
            ? "border-slate-200 bg-white text-sky-800"
            : "border-amber-200 bg-amber-50 text-amber-800")
        }
        disabled={disabled || !options.length}
        value={value}
        onChange={(e) => onSelect(e.target.value)}
      >
        <option value="" disabled>
          {hint}
        </option>
        {options.map((g) => (
          <option key={g.id} value={g.id} title={g.name}>
            {g.id}
          </option>
        ))}
      </select>
      {!compact && value && (
        <ObjectiveLink
          course={support.course}
          goal={value}
          className={
            inlineDetails
              ? "inline-flex h-8 shrink-0 items-center text-[11px]"
              : "text-[11px]"
          }
        >
          查看计算过程 ›
        </ObjectiveLink>
      )}
      {!value && detail && (
        <span className="max-w-48 text-[11px] break-words whitespace-normal text-amber-700">
          {detail}
        </span>
      )}
    </div>
  );
}
