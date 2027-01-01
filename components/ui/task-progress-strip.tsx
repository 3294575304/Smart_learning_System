"use client";

import { useEffect, useState } from "react";

/**
 * 通用慢任务流光进度条（适用于教师端导入/解析/关联与学生端 AI 推荐/总结生成）。
 * - 传入 progress (0-100) 时显示精确进度；
 * - 未传 progress 时按平滑渐进曲线自动推进至 92%，消除干等焦虑。
 */
export function TaskProgressStrip({
  label,
  hint,
  progress,
  tone = "brand",
  className = "",
}: {
  label: string;
  hint?: string;
  progress?: number;
  tone?: "brand" | "ai";
  className?: string;
}) {
  const [simulated, setSimulated] = useState(14);

  useEffect(() => {
    if (typeof progress === "number") return;
    setSimulated(14);
    const id = window.setInterval(() => {
      setSimulated((prev) => {
        if (prev >= 92) return 92;
        const step = prev < 50 ? 7 : prev < 78 ? 3.5 : 1.2;
        return Math.min(92, prev + step);
      });
    }, 650);
    return () => window.clearInterval(id);
  }, [progress, label]);

  const pct =
    typeof progress === "number"
      ? Math.max(0, Math.min(100, Math.round(progress)))
      : Math.round(simulated);

  const barGradient =
    tone === "ai"
      ? "from-sky-600 via-indigo-600 to-violet-600"
      : "from-[#0369a1] via-sky-500 to-emerald-500";
  const dotColor = tone === "ai" ? "bg-violet-600" : "bg-[#0369a1]";
  const textColor = tone === "ai" ? "text-violet-700" : "text-[#0369a1]";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`${label} ${pct}%`}
      className={`space-y-2 rounded-xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-xs ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-2 font-semibold ${textColor}`}
        >
          <span className="relative inline-flex size-2 items-center justify-center">
            <span
              aria-hidden="true"
              className={`absolute -inset-0.5 animate-ping rounded-full opacity-55 motion-reduce:animate-none ${dotColor}`}
            />
            <span className={`relative size-2 rounded-full ${dotColor}`} />
          </span>
          <span>{label}</span>
        </span>
        <span className="font-semibold text-slate-700 tabular-nums">
          {pct}%
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80"
      >
        <div
          className={`relative h-full overflow-hidden rounded-full bg-gradient-to-r transition-[width] duration-300 ease-out motion-reduce:transition-none ${barGradient}`}
          style={{ width: `${pct}%` }}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 block w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent motion-reduce:hidden"
            style={{ animation: "slShimmerSweep 1.5s linear infinite" }}
          />
        </div>
      </div>
      {hint ? <p className="text-[11.5px] text-slate-500">{hint}</p> : null}
    </div>
  );
}
