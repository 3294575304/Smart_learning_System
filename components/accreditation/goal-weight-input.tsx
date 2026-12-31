"use client";

import {
  toggleGoal,
  type AlphaValues,
} from "@/services/accreditation/alpha-matrix";

export function GoalWeightInput({
  pointId,
  goal,
  index,
  values,
  disabled,
  onEdit,
  onBlur,
  original,
}: {
  pointId: string;
  goal: { id: string; name: string };
  index: number;
  values: AlphaValues;
  disabled: boolean;
  onEdit: (values: AlphaValues, typing?: boolean) => void;
  onBlur?: () => void;
  original: number;
}) {
  const value = values[index];
  const checked = value !== 0;
  const percent =
    typeof value === "number" ? Number((value * 100).toFixed(6)) : value;
  const invalid = checked && !(Number(percent) > 0 && Number(percent) <= 100);
  const changed = Math.abs(Number(percent) - original * 100) > 1e-6;
  return (
    <div
      className="inline-flex items-center gap-1.5"
      title={
        goal.name + " · 原权重 " + Number((original * 100).toFixed(6)) + "%"
      }
    >
      <input
        type="checkbox"
        aria-label={pointId + " 选择 " + goal.id}
        className="size-4 shrink-0 cursor-pointer rounded accent-sky-700 disabled:cursor-default"
        disabled={disabled}
        checked={checked}
        onChange={() => onEdit(toggleGoal(values, index))}
      />
      <input
        type="text"
        inputMode="decimal"
        aria-label={pointId + " " + goal.id + " 权重百分比"}
        disabled={disabled || !checked}
        aria-invalid={invalid}
        placeholder="—"
        className={
          "w-[5.5rem] rounded-lg border bg-white px-1 py-1.5 text-center text-xs font-semibold tabular-nums focus:border-sky-500 focus:ring-2 focus:ring-sky-100 disabled:bg-slate-50 " +
          (invalid
            ? "border-amber-500"
            : changed
              ? "border-sky-400"
              : "border-slate-200")
        }
        value={checked ? percent : ""}
        onBlur={onBlur}
        onChange={(e) => {
          const next = e.target.value.trim().replace(/[%％]$/, "");
          if (/^\d*\.?\d*$/.test(next))
            onEdit(
              values.map((v, i) => (i === index ? next : v)),
              true,
            );
        }}
      />
      <span className="text-slate-500">%</span>
    </div>
  );
}
