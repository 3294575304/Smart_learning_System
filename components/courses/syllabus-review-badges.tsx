"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";

export function CompletionBadge({ pendingCount }: { pendingCount: number }) {
  const complete = pendingCount === 0;

  return (
    <span
      className={
        complete
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-3 py-1 text-[13px] leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-3 py-1 text-[13px] leading-5 font-semibold text-red-900"
      }
    >
      {complete ? (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-emerald-700"
        />
      ) : (
        <AlertCircle
          aria-hidden="true"
          className="size-4 shrink-0 text-red-700"
        />
      )}
      <span>{complete ? "全部完成" : `${pendingCount}项待完成`}</span>
    </span>
  );
}

export function PercentageTotalBadge({
  itemCount,
  label,
  total,
  complete,
  valid,
}: {
  itemCount?: number;
  label: string;
  total: number;
  complete: boolean;
  valid: boolean;
}) {
  return (
    <span
      className={
        valid
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-3 py-1 text-[13px] leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-3 py-1 text-[13px] leading-5 font-semibold text-red-900"
      }
    >
      {valid ? (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-emerald-700"
        />
      ) : (
        <AlertCircle
          aria-hidden="true"
          className="size-4 shrink-0 text-red-700"
        />
      )}
      <span>
        {itemCount !== undefined ? `${itemCount}项 · ` : ""}
        {valid
          ? `${label}合计 100%`
          : complete
            ? `${label}不正确：合计 ${total}%，需 100%`
            : `${label}未填写完整：当前合计 ${total}%，需 100%`}
      </span>
    </span>
  );
}

export function ParseStatusIcon({
  missing,
  optional = false,
  small = false,
}: {
  missing: boolean;
  optional?: boolean;
  small?: boolean;
}) {
  const Icon = missing ? AlertCircle : CheckCircle2;
  const label = missing ? (optional ? "选填，未填写" : "未解析") : "已解析";
  const color = missing
    ? optional
      ? "text-amber-500"
      : "text-red-600"
    : "text-emerald-600";

  return (
    <span
      aria-label={label}
      className={
        "flex shrink-0 items-center justify-center " +
        (small ? "size-5" : "size-6") +
        " " +
        color
      }
      role="img"
      title={label}
    >
      <Icon
        aria-hidden="true"
        className={small ? "size-4" : "size-5"}
        fill="currentColor"
        stroke="white"
        strokeWidth={2.5}
      />
    </span>
  );
}

export function Field({
  label,
  missing,
  optional = false,
  children,
}: {
  label: string;
  missing?: boolean;
  optional?: boolean;
  children: ReactNode;
}) {
  const showRequiredMissing = Boolean(missing && !optional);

  return (
    <label className="block space-y-1.5 text-sm font-medium text-slate-700">
      <span className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center">
          {label}
          {optional ? <FieldRequirement optional /> : <FieldRequirement />}
        </span>
        {showRequiredMissing ? (
          <span className="inline-flex items-center rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
            待补充
          </span>
        ) : null}
      </span>
      <div className="min-w-0">{children}</div>
    </label>
  );
}
