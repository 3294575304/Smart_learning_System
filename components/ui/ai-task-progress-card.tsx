"use client";

import { Sparkles } from "lucide-react";

export function AiTaskProgressCard({
  title,
  progress,
  stages,
  subtitle,
}: {
  title: string;
  progress: number;
  stages: string[];
  subtitle?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const activeIndex =
    stages.length > 0
      ? Math.min(
          stages.length - 1,
          Math.floor((clamped / 100) * stages.length),
        )
      : 0;

  return (
    <div
      role="status"
      aria-label={`${title} ${clamped}%`}
      className="space-y-3 rounded-xl border border-indigo-200/80 bg-gradient-to-b from-white to-indigo-50/40 p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
          <Sparkles className="size-3.5 text-indigo-600" />
          <span>{title}</span>
        </div>
        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
          {clamped}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        className="h-1.5 overflow-hidden rounded-full bg-slate-200/80"
      >
        <div
          className="h-full rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${Math.max(6, clamped)}%`,
            background: "linear-gradient(90deg, #0f172a, #2563eb, #7c3aed)",
          }}
        />
      </div>
      {stages.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {stages.map((label, idx) => {
            const done = clamped >= 100 || idx < activeIndex;
            const now = clamped < 100 && idx === activeIndex;
            return (
              <span
                key={label}
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all ${
                  done
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : now
                      ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                      : "border-slate-200 bg-white text-slate-400"
                }`}
              >
                {done ? `✓ ${label}` : label}
              </span>
            );
          })}
        </div>
      ) : null}
      {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
    </div>
  );
}
