"use client";

import { useEffect, useMemo, useState } from "react";
import type { Report } from "@/services/accreditation/calculation.mjs";

export function RequirementResults({
  report,
  threshold,
  missingCourses,
  busy,
  onRefresh,
  onFillCourse,
}: {
  report: Report;
  threshold: number;
  missingCourses: { name: string }[];
  busy: boolean;
  onRefresh?: (signal: AbortSignal) => Promise<void>;
  onFillCourse: (name: string) => void;
}) {
  const [sortBy, setSortBy] = useState<"id" | "asc">("id");

  useEffect(() => {
    if (busy || !onRefresh) return;
    const controller = new AbortController();
    let running = false;
    const refresh = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        await onRefresh(controller.signal);
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(refresh, 15000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [busy, onRefresh]);

  const missing = useMemo(
    () => new Set(missingCourses.map((course) => course.name)),
    [missingCourses],
  );
  const ready = report.requirements.filter((req) => req.value !== null).length;
  const passed = report.requirements.filter(
    (req) => req.value !== null && req.value >= threshold,
  ).length;
  const pending = report.requirements.length - ready;

  const minReqId = useMemo(() => {
    const scored = report.requirements.filter((r) => r.value !== null);
    if (!scored.length) return null;
    return scored.reduce((min, cur) =>
      (cur.value as number) < (min.value as number) ? cur : min,
    ).id;
  }, [report.requirements]);

  const orderedRequirements = useMemo(() => {
    const list = [...report.requirements];
    if (sortBy === "asc") {
      list.sort((a, b) => {
        if (a.value === null && b.value === null) return a.id - b.id;
        if (a.value === null) return -1;
        if (b.value === null) return 1;
        return a.value - b.value;
      });
    }
    return list;
  }, [report.requirements, sortBy]);

  const thresholdPct = Math.min(100, Math.max(0, Math.round(threshold * 100)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          aria-live="polite"
          className="flex flex-wrap items-center gap-3 text-xs font-semibold"
        >
          <h3 className="border-r border-slate-200 pr-3 text-sm font-bold text-slate-900">
            毕业要求达成情况
          </h3>
          <span className="text-sky-700">{passed} 项达标</span>
          {ready > passed && (
            <span className="text-orange-700">{ready - passed} 项未达标</span>
          )}
          {pending > 0 && (
            <span className="text-slate-600">{pending} 项待出分</span>
          )}
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSortBy("id")}
            className={
              "rounded-md px-2.5 py-1 font-medium transition " +
              (sortBy === "id"
                ? "bg-white text-sky-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            按编号排序
          </button>
          <button
            type="button"
            onClick={() => setSortBy("asc")}
            className={
              "rounded-md px-2.5 py-1 font-medium transition " +
              (sortBy === "asc"
                ? "bg-white text-sky-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            薄弱项优先
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {orderedRequirements.map((req) => {
          const points = report.points.filter(
            (p) => Number(p.id.split("-")[0]) === req.id,
          );
          const absent = Array.from(
            new Set(
              points.flatMap((p) =>
                p.details
                  .filter((d) => d.value === null && missing.has(d.course))
                  .map((d) => d.course),
              ),
            ),
          );
          const scoredPoints = points.filter((p) => p.value !== null);
          const bottleneckPoint = scoredPoints.length
            ? scoredPoints.reduce((min, cur) =>
                (cur.value as number) < (min.value as number) ? cur : min,
              )
            : null;
          const below = req.value !== null && req.value < threshold;
          const isMin = req.id === minReqId && req.value !== null;

          return (
            <article
              key={req.id}
              className={
                "space-y-2.5 rounded-xl border p-3.5 transition " +
                (req.value === null
                  ? "border-dashed border-slate-300 bg-slate-50"
                  : below
                    ? "border-orange-300 bg-orange-50/50"
                    : isMin
                      ? "border-sky-300 bg-sky-50/30"
                      : "border-slate-200 bg-white")
              }
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="truncate text-xs font-bold text-slate-900">
                  <span className="mr-1.5 font-mono text-slate-400">
                    GR{req.id}
                  </span>
                  {req.name.split(/[：:]/)[0]}
                </h4>
                <strong
                  className={
                    "shrink-0 text-sm tabular-nums " +
                    (req.value === null
                      ? "text-slate-400"
                      : below
                        ? "text-orange-700"
                        : "text-sky-700")
                  }
                >
                  {req.value === null ? "待出分" : req.value.toFixed(4)}
                </strong>
              </div>

              <div
                aria-hidden
                className="relative h-2 rounded-full bg-slate-100"
              >
                {req.value !== null && (
                  <div
                    className={
                      "h-full rounded-full motion-safe:transition-[width] " +
                      (below ? "bg-orange-500" : "bg-sky-600")
                    }
                    style={{ width: Math.min(100, req.value * 100) + "%" }}
                  />
                )}
                <div
                  className="absolute -top-0.5 -bottom-0.5 w-px bg-slate-400/70"
                  style={{ left: `${thresholdPct}%` }}
                  title={`达标阈值 ${threshold.toFixed(2)}`}
                />
              </div>

              {req.value !== null ? (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>
                    {bottleneckPoint ? (
                      <>
                        最低观测点{" "}
                        <span className="font-mono font-medium text-slate-700">
                          {bottleneckPoint.id}
                        </span>
                      </>
                    ) : (
                      `阈值 ${threshold.toFixed(2)}`
                    )}
                  </span>
                  <span
                    className={
                      "font-semibold " +
                      (below
                        ? "text-orange-700"
                        : isMin
                          ? "text-sky-700"
                          : "text-emerald-700")
                    }
                  >
                    {below
                      ? `低于 ${threshold.toFixed(2)}`
                      : isMin
                        ? "达标（最低项）"
                        : "✓ 达标"}
                  </span>
                </div>
              ) : absent.length ? (
                <button
                  type="button"
                  onClick={() => onFillCourse(absent[0])}
                  className="text-left text-xs font-semibold text-amber-800 underline underline-offset-2"
                  title={absent.join("、")}
                >
                  缺《{absent[0]}》
                  {absent.length > 1 ? "等 " + absent.length + " 门" : ""} →
                  点此补录
                </button>
              ) : (
                <p className="text-xs text-amber-800">
                  {points.flatMap((p) => p.issues)[0] ??
                    "请核对该毕业要求关联的观测点"}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
