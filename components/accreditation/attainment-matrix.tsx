"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Report } from "@/services/accreditation/calculation.mjs";

const tones = {
  pass: {
    label: "稳健达标",
    dot: "bg-emerald-500",
    tile: "border-emerald-200 bg-emerald-50/70 text-emerald-900",
  },
  near: {
    label: "临界达标",
    dot: "bg-amber-400",
    tile: "border-amber-200 bg-amber-50 text-amber-900",
  },
  fail: {
    label: "未达标",
    dot: "bg-rose-500",
    tile: "border-rose-200 bg-rose-50 text-rose-900",
  },
  pending: {
    label: "待完善",
    dot: "bg-slate-300",
    tile: "border-slate-200 bg-slate-50 text-slate-600",
  },
};

function pointTone(value: number | null, threshold: number) {
  if (value === null) return tones.pending;
  if (value < threshold) return tones.fail;
  return value < threshold + 0.05 ? tones.near : tones.pass;
}

function requirementName(name: string) {
  return name.split(/[：:]/)[0].trim() || name;
}

export function AttainmentMatrix({
  report,
  threshold,
  onOpenPoint,
}: {
  report: Report;
  threshold: number;
  onOpenPoint: (id: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const { requirements, points } = report;
  const current = requirements.find((r) => String(r.id) === selected);
  const rows = current ? [current] : requirements;
  const byId = new Map(points.map((point) => [point.id, point]));
  // Use the same column width for every row, including when filtering a single GR.
  const columns = Math.max(3, ...requirements.map((r) => r.points.length));
  const gap = "0.5rem";
  const width = `calc((100% + ${gap}) / ${columns} - ${gap})`;

  return (
    <section
      aria-label="指标点达标热力矩阵"
      className="wizard-panel-enter @container w-full min-w-0 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-base font-bold text-slate-900">
            指标点达标热力矩阵
          </h2>
          <span className="text-xs text-slate-500">
            {requirements.length} 项毕业要求 · {points.length} 个指标点
          </span>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
            达标阈值 {threshold.toFixed(2)}
          </span>
          <select
            aria-label="按毕业要求筛选指标点"
            className="w-44 max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-sky-600"
            value={current?.id ?? ""}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">全部毕业要求</option>
            {requirements.map((r) => (
              <option value={r.id} key={r.id}>
                GR{r.id} · {requirementName(r.name)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pb-3 text-xs text-slate-600">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {Object.values(tones).map(({ label, dot }) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`size-2.5 rounded-sm ${dot}`}
              />
              {label}
            </span>
          ))}
        </div>
        <p>毕业要求达成度取组内最低值。点击指标点查看加权算式。</p>
      </div>
      <div className="divide-y divide-slate-100 border-t border-slate-200">
        {rows.map((r) => (
          <section
            key={r.id}
            aria-label={`GR${r.id} ${r.name}`}
            className="grid min-w-0 items-center gap-2 py-3 last:pb-0 @min-[45rem]:grid-cols-[13rem_minmax(0,1fr)] @min-[45rem]:gap-4"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 @min-[45rem]:flex-col @min-[45rem]:items-start">
              <h3
                className="flex min-w-0 items-center gap-2 text-sm font-bold text-slate-900"
                title={r.name}
              >
                <span className="shrink-0 rounded-md bg-sky-50 px-1.5 py-0.5 text-xs font-bold text-sky-800">
                  GR{r.id}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {requirementName(r.name)}
                </span>
              </h3>
              <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-slate-500">
                达成度
                <strong className="text-sm text-slate-800 tabular-nums">
                  {r.value === null ? "待完成" : r.value.toFixed(4)}
                </strong>
                <span>· {r.points.length} 个指标点</span>
              </div>
            </div>
            {r.points.length === 0 ? (
              <p className="text-xs text-slate-500">暂无关联指标点</p>
            ) : (
              <div
                className="grid min-w-0"
                style={{
                  gap,
                  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, max(7.75rem, ${width})), 1fr))`,
                }}
              >
                {r.points.map((id) => {
                  const point = byId.get(id);
                  if (!point)
                    return (
                      <span key={id} className="text-xs text-slate-500">
                        {id} 暂无明细
                      </span>
                    );
                  const tone = pointTone(point.value, threshold);
                  const value =
                    point.value === null ? "待完成" : point.value.toFixed(4);
                  const lowest = r.minimum.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={`指标点 ${id}，${value}，${tone.label}${lowest ? "，组内最低" : ""}，${point.details.length} 门支撑课程，查看加权算式`}
                      title={`指标点 ${id} · ${tone.label} · 查看加权算式`}
                      onClick={() => onOpenPoint(id)}
                      className={`group grid min-w-0 gap-1 rounded-lg border px-2 py-2 text-start transition hover:border-sky-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${tone.tile}`}
                    >
                      <span className="flex flex-wrap items-center justify-between gap-1 text-xs">
                        <b dir="ltr" className="[overflow-wrap:anywhere]">
                          {id}
                        </b>
                        <span className="text-[11px] opacity-80">
                          {point.details.length} 门课
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        <strong className="text-base leading-5 tabular-nums">
                          {value}
                        </strong>
                        {lowest && (
                          <span className="rounded bg-white/80 px-1 text-[10px] font-semibold">
                            最低
                          </span>
                        )}
                        <ChevronRight
                          aria-hidden="true"
                          className="ms-auto size-3 opacity-60 group-hover:opacity-100 rtl:rotate-180"
                        />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ))}
        {!rows.length && (
          <p className="pt-4 text-sm text-slate-500">当前批次暂无毕业要求。</p>
        )}
      </div>
    </section>
  );
}
