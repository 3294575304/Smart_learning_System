"use client";

import { useState } from "react";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, Plan } from "@/services/accreditation/schemas";

const fmt = (n: number | null | undefined) =>
  n == null ? "待完成" : n.toFixed(4);

export function AttainmentVisualizations({
  state,
  cycle,
  report,
  canArchive,
  busy,
  onArchive,
}: {
  state: Plan;
  cycle: Cycle | undefined;
  report: Report;
  canArchive?: boolean;
  busy?: boolean;
  onArchive?: () => void;
}) {
  const [subTab, setSubTab] = useState<"viz" | "points" | "table">("viz");
  const [focusPointId, setFocusPointId] = useState<string | null>(null);
  const threshold = state.threshold;
  const reqs = report.requirements;

  // SVG 雷达图几何参数
  const cx = 160;
  const cy = 135;
  const radius = 92;
  const count = Math.max(reqs.length, 3);
  const pointAt = (index: number, r: number): [number, number] => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const visiblePoints = focusPointId
    ? report.points.filter((p) => p.id === focusPointId)
    : report.points;

  return (
    <div className="space-y-4">
      {/* 3 栏目分段切换条，避免单页超长滚动 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="毕业要求达成度栏目切换"
          className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1"
        >
          {(
            [
              ["viz", "① 可视化总览（柱状图 + 雷达图）"],
              ["points", `② 观测点矩阵与加权算式（${report.points.length} 项）`],
              ["table", `③ 毕业要求正式明细表（${reqs.length} 项）`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={subTab === key}
              onClick={() => setSubTab(key)}
              className={
                "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (subTab === key
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              {label}
            </button>
          ))}
        </div>

        {onArchive && (
          <button
            type="button"
            disabled={busy || !canArchive}
            onClick={onArchive}
            className="inline-flex items-center rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cycle?.locked ? "已归档快照" : "归档评价快照"}
          </button>
        )}
      </div>

      {/* 栏目 1：可视化总览（柱状图 + 雷达图 一屏看完） */}
      {subTab === "viz" && (
        <div
          key="sub-viz"
          className="wizard-panel-enter grid gap-5 xl:grid-cols-[1.35fr_1fr]"
        >
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  毕业要求达成度柱状图（达标线 {threshold.toFixed(2)}）
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  取所属观测点最小值；绿色达到阈值，红色低于阈值，灰色为数据待完善。
                </p>
              </div>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                实时联动
              </span>
            </div>
            <div className="space-y-2.5">
              {reqs.map((r) => {
                const val = r.value;
                const pass = val !== null && val >= threshold;
                const pct = val !== null ? Math.min(100, val * 100) : 0;
                return (
                  <div
                    key={r.id}
                    className="grid grid-cols-[118px_minmax(0,1fr)_56px] items-center gap-3 text-xs"
                  >
                    <span
                      className="truncate font-medium text-slate-700"
                      title={`${r.id}. ${r.name}`}
                    >
                      {r.id}. {r.name}
                    </span>
                    <div className="relative h-4 rounded-full bg-slate-100">
                      {val !== null && (
                        <div
                          className={
                            "h-full rounded-full transition-all duration-300 " +
                            (pass
                              ? "bg-gradient-to-r from-sky-600 to-emerald-500"
                              : "bg-gradient-to-r from-rose-500 to-rose-600")
                          }
                          style={{ width: `${pct}%` }}
                        />
                      )}
                      <div
                        className="pointer-events-none absolute -top-1 -bottom-1 w-0.5 bg-rose-600/80"
                        style={{ left: `${Math.min(100, threshold * 100)}%` }}
                        title={`达标线 ${threshold.toFixed(2)}`}
                      />
                    </div>
                    <span
                      className={
                        "text-right font-bold tabular-nums " +
                        (val === null
                          ? "text-slate-400"
                          : pass
                            ? "text-emerald-700"
                            : "text-rose-700")
                      }
                    >
                      {val !== null ? val.toFixed(3) : "待完成"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="mb-2">
              <h2 className="text-base font-bold text-slate-900">
                毕业要求综合雷达图
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                蓝面为当前达成度，红虚线为 {threshold.toFixed(2)} 达标基线。
              </p>
            </div>
            <div className="flex flex-1 items-center justify-center py-2">
              <svg
                viewBox="0 0 320 270"
                className="h-auto w-full max-w-[340px]"
                role="img"
                aria-label="毕业要求达成度雷达图"
              >
                {[0.25, 0.5, threshold, 1].map((ratio, idx) => {
                  const isTh = idx === 2;
                  const poly = reqs
                    .map((_, i) => pointAt(i, radius * ratio).join(","))
                    .join(" ");
                  return (
                    <polygon
                      key={idx}
                      points={poly}
                      fill="none"
                      stroke={isTh ? "#e11d48" : "#cbd5e1"}
                      strokeWidth={isTh ? 1.5 : 1}
                      strokeDasharray={isTh ? "4,3" : undefined}
                    />
                  );
                })}
                {reqs.map((r, i) => {
                  const [x, y] = pointAt(i, radius);
                  const [lx, ly] = pointAt(i, radius + 18);
                  return (
                    <g key={r.id}>
                      <line
                        x1={cx}
                        y1={cy}
                        x2={x}
                        y2={y}
                        stroke="#e2e8f0"
                        strokeWidth="1"
                      />
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill="#475569"
                      >
                        GR{r.id}
                      </text>
                    </g>
                  );
                })}
                {reqs.some((r) => r.value !== null) && (
                  <>
                    <polygon
                      points={reqs
                        .map((r, i) =>
                          pointAt(i, radius * Math.min(1, r.value ?? 0)).join(
                            ",",
                          ),
                        )
                        .join(" ")}
                      fill="rgba(3,105,161,0.22)"
                      stroke="#0369a1"
                      strokeWidth="2.2"
                    />
                    {reqs.map((r, i) => {
                      if (r.value === null) return null;
                      const [x, y] = pointAt(i, radius * Math.min(1, r.value));
                      return (
                        <circle
                          key={r.id}
                          cx={x}
                          cy={y}
                          r="3.5"
                          fill={r.value >= threshold ? "#0369a1" : "#e11d48"}
                        />
                      );
                    })}
                  </>
                )}
              </svg>
            </div>
          </section>
        </div>
      )}

      {/* 栏目 2：观测点达标热力矩阵 + 并列加权计算明细 */}
      {subTab === "points" && (
        <div key="sub-points" className="wizard-panel-enter space-y-4">
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  观测点达标热力矩阵（{report.points.length} 项）
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  点击任意观测点可精准定位下方加权算式；绿为稳健达标、黄为临界、红为未达标、灰为待完善。
                </p>
              </div>
              {focusPointId && (
                <button
                  type="button"
                  onClick={() => setFocusPointId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-700"
                >
                  显示全部观测点
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
              {report.points.map((p) => {
                const val = p.value;
                const tone =
                  val === null
                    ? "border-slate-200 bg-slate-50 text-slate-500"
                    : val < threshold
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : val < threshold + 0.05
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800";
                const active = focusPointId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setFocusPointId(active ? null : p.id)}
                    className={
                      "rounded-xl border px-3 py-2 text-left transition hover:-translate-y-0.5 " +
                      tone +
                      (active ? " ring-2 ring-sky-600" : "")
                    }
                  >
                    <div className="text-[11px] font-bold">观测点 {p.id}</div>
                    <div className="mt-0.5 text-sm font-extrabold tabular-nums">
                      {val !== null ? val.toFixed(3) : "待完成"}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  各观测点加权计算明细
                  {focusPointId ? `（当前定位：观测点 ${focusPointId}）` : ""}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  公式：P<sub>p</sub> = Σ W<sub>p,c</sub> × (Σ α<sub>p,c,o</sub>{" "}
                  · A<sub>c,o</sub>)，有效权重 β = W × α
                </p>
              </div>
              <span className="text-xs text-slate-500">
                展示 {visiblePoints.length} / {report.points.length} 项观测点
              </span>
            </div>
            <div className="space-y-3">
              {visiblePoints.map((p) => {
                const pass = p.value !== null && p.value >= threshold;
                const formulaText = p.details
                  .map(
                    (s) =>
                      `${s.weight.toFixed(2)}×${s.value === null ? "待定" : s.value.toFixed(4)}`,
                  )
                  .join(" + ");
                return (
                  <div
                    key={p.id}
                    className={
                      "rounded-xl border p-4 " +
                      (p.value === null
                        ? "border-slate-200 bg-slate-50/50"
                        : pass
                          ? "border-emerald-200/80 border-l-4 border-l-emerald-500 bg-white"
                          : "border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/30")
                    }
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">
                          观测点 {p.id}
                        </span>
                        <p className="mt-1.5 text-xs leading-5 text-slate-600">
                          {p.description}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div
                          className={
                            "text-lg font-extrabold tabular-nums " +
                            (p.value === null
                              ? "text-slate-400"
                              : pass
                                ? "text-emerald-700"
                                : "text-rose-700")
                          }
                        >
                          {fmt(p.value)}
                        </div>
                        <span className="text-[11px] text-slate-500">
                          权重和 {p.sum.toFixed(2)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-3 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2.5 font-mono text-xs leading-6 text-slate-700">
                      <div>
                        <strong>加权算式：</strong>P<sub>{p.id}</sub> ={" "}
                        {formulaText} = <strong>{fmt(p.value)}</strong>
                      </div>
                      {p.details.map((s) => {
                        const statePoint = state.points.find(
                          (pt) => pt.id === p.id,
                        );
                        const stateSupport = statePoint?.supports.find(
                          (sup) => sup.course === s.course,
                        );
                        const objParts = (stateSupport?.goals ?? []).map(
                          (g) => {
                            const score = cycle?.scores[s.course]?.[g.id];
                            const beta = s.weight * g.weight;
                            return `${g.id}(α=${g.weight.toFixed(2)}, A=${score == null ? "—" : score.toFixed(3)}, β=${beta.toFixed(3)})`;
                          },
                        );
                        return (
                          <div key={s.course} className="text-slate-600">
                            • {s.course}：方案权重 W={s.weight.toFixed(2)} ×
                            课达成 {fmt(s.value)}
                            {objParts.length
                              ? ` [${objParts.join(" + ")}]`
                              : ""}{" "}
                            → 贡献{" "}
                            <strong>
                              {s.value == null
                                ? "待完成"
                                : (s.value * s.weight).toFixed(4)}
                            </strong>
                            {s.errors.length > 0 && (
                              <span className="ml-2 text-amber-700">
                                （{s.errors.join("；")}）
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* 栏目 3：毕业要求正式明细表 */}
      {subTab === "table" && (
        <section
          key="sub-table"
          className="wizard-panel-enter rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm"
        >
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">
              毕业要求达成度正式汇总表（{reqs.length} 项）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              多班按有效参评人数汇总；毕业要求取所属最低观测点达成度。
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">毕业要求</th>
                  <th className="px-3 py-2.5 font-semibold">达成度</th>
                  <th className="px-3 py-2.5 font-semibold">最低观测点</th>
                  <th className="px-3 py-2.5 font-semibold">达标判定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reqs.map((r) => {
                  const pass = r.value !== null && r.value >= threshold;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/50">
                      <td className="px-3 py-3 font-medium text-slate-900">
                        {r.id}. {r.name}
                      </td>
                      <td className="px-3 py-3 font-bold text-sky-800 tabular-nums">
                        {fmt(r.value)}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {r.minimum.join("、") || "—"}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {r.value === null ? (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-500">
                            待完成
                          </span>
                        ) : pass ? (
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                            ✓ 达到阈值
                          </span>
                        ) : (
                          <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                            低于阈值
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
