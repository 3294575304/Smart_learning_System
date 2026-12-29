"use client";

import { useState } from "react";
import { Calculator } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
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
  const [modalPointId, setModalPointId] = useState<string | null>(null);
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

  const activeModalPoint = modalPointId
    ? report.points.find((p) => p.id === modalPointId) ?? null
    : null;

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
              ["points", `② 指标点达成矩阵（${report.points.length} 项）`],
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
                  取所属指标点最小值；绿色达到阈值，红色低于阈值，灰色为数据待完善。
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
                    className="grid grid-cols-[148px_minmax(0,1fr)_56px] items-center gap-3 text-xs"
                  >
                    <span
                      className="truncate font-medium text-slate-700"
                      title={`${r.id}. ${r.name}`}
                    >
                      GR{r.id} {r.name.split(/[：:]/)[0]}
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
                  const [lx, ly] = pointAt(i, radius + 20);
                  const shortTitle = r.name.split(/[：:]/)[0].slice(0, 4);
                  return (
                    <g key={r.id}>
                      <title>{`GR${r.id} ${r.name}：${r.value != null ? r.value.toFixed(4) : "待完成"}`}</title>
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
                        fontSize="9.5"
                        fontWeight="700"
                        fill="#475569"
                      >
                        {`GR${r.id} ${shortTitle}`}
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

      {/* 栏目 2：指标点达标热力矩阵（点击任意卡片弹出统一算式与符号说明弹窗） */}
      {subTab === "points" && (
        <section
          key="sub-points"
          className="wizard-panel-enter rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                指标点达标热力矩阵（{report.points.length} 项 · 点击任意指标点查看加权算式）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                绿为稳健达标、黄为临界、红为未达标、灰为待完善；点击卡片即刻弹出公式、符号说明与支撑课程贡献拆解表。
              </p>
            </div>
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
              达标阈值 {threshold.toFixed(2)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {report.points.map((p) => {
              const val = p.value;
              const tone =
                val === null
                  ? "border-slate-200 bg-slate-50 text-slate-500"
                  : val < threshold
                    ? "border-rose-200 bg-rose-50/70 text-rose-800"
                    : val < threshold + 0.05
                      ? "border-amber-200 bg-amber-50/70 text-amber-800"
                      : "border-emerald-200 bg-emerald-50/60 text-emerald-800";
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setModalPointId(p.id)}
                  className={
                    "group flex flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:border-sky-400 hover:shadow-md " +
                    tone
                  }
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs font-extrabold">
                      指标点 {p.id}
                    </span>
                    <span className="text-[10px] font-semibold opacity-75">
                      {p.details.length} 课
                    </span>
                  </div>
                  <div className="mt-1.5 text-lg font-extrabold tabular-nums">
                    {val !== null ? val.toFixed(4) : "待完成"}
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-sky-700 opacity-85 group-hover:underline">
                    查看加权算式 ›
                  </div>
                </button>
              );
            })}
          </div>
        </section>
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
              多班按有效参评人数汇总；毕业要求取所属最低指标点达成度（点击最低指标点编号可直接查看加权算式）。
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">毕业要求</th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    达成度
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    最低指标点
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    达标判定
                  </th>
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
                      <td className="whitespace-nowrap px-3 py-3 font-bold text-sky-800 tabular-nums">
                        {fmt(r.value)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                        {r.minimum.length > 0 ? (
                          <div className="inline-flex flex-wrap gap-1">
                            {r.minimum.map((pid) => (
                              <button
                                key={pid}
                                type="button"
                                onClick={() => setModalPointId(pid)}
                                title={`点击查看指标点 ${pid} 加权计算明细`}
                                className="rounded-md bg-sky-50 px-2 py-0.5 font-mono font-bold text-sky-800 transition hover:bg-sky-100"
                              >
                                {pid}
                              </button>
                            ))}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-xs">
                        {r.value === null ? (
                          <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-500">
                            待完成
                          </span>
                        ) : pass ? (
                          <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                            ✓ 达到阈值
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 whitespace-nowrap rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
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

      {/* 统一 AdminModal：指标点加权计算明细 + 公式与符号说明 */}
      <AdminModal
        open={Boolean(activeModalPoint)}
        onClose={() => setModalPointId(null)}
        size="xl"
        badge={
          activeModalPoint ? (
            <>
              <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono text-xs font-extrabold text-sky-900">
                指标点 {activeModalPoint.id}
              </span>
              {activeModalPoint.value === null ? (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                  数据待完善
                </span>
              ) : activeModalPoint.value >= threshold ? (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  ✓ 达到阈值（≥ {threshold.toFixed(2)}）
                </span>
              ) : (
                <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                  低于阈值（&lt; {threshold.toFixed(2)}）
                </span>
              )}
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                权重合计 {activeModalPoint.sum.toFixed(2)}
              </span>
            </>
          ) : null
        }
        title={
          activeModalPoint
            ? `指标点 ${activeModalPoint.id} 加权计算明细 · 综合达成度 ${fmt(activeModalPoint.value)}`
            : ""
        }
        description={activeModalPoint?.description}
      >
        {activeModalPoint && (
          <div className="space-y-4">
            {/* 公式与符号说明卡 */}
            <div className="rounded-2xl border border-indigo-200/90 bg-gradient-to-br from-indigo-50/80 via-sky-50/60 to-white p-4">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                <Calculator className="size-3.5 text-indigo-600" />
                加权计算公式与符号说明
              </div>
              <div className="mt-2 rounded-xl border border-indigo-100 bg-white px-3.5 py-2.5 font-mono text-xs font-bold text-indigo-950">
                P({activeModalPoint.id}) ={" "}
                {activeModalPoint.details
                  .map(
                    (s) =>
                      `${s.weight.toFixed(2)}×${s.value === null ? "待定" : s.value.toFixed(4)}`,
                  )
                  .join(" + ")}{" "}
                = <span className="text-sky-700">{fmt(activeModalPoint.value)}</span>
              </div>
              <div className="mt-3 grid gap-x-4 gap-y-1.5 text-[11.5px] text-slate-600 sm:grid-cols-2">
                <div>
                  <strong className="font-mono text-indigo-800">W</strong>
                  ：培养方案规定的课程支撑权重（指标点内合计 = 1.00）
                </div>
                <div>
                  <strong className="font-mono text-indigo-800">α</strong>
                  ：课程内部各 OBJ 的分配比例（课内合计 = 1.00）
                </div>
                <div>
                  <strong className="font-mono text-indigo-800">A</strong>
                  ：对应课程目标（OBJ）的实际达成度
                </div>
                <div>
                  <strong className="font-mono text-indigo-800">β = W × α</strong>
                  ：单个 OBJ 对本指标点的有效权重
                </div>
                <div>
                  <strong className="font-mono text-indigo-800">
                    A<sub>c</sub> = Σ(α·A)
                  </strong>
                  ：单门支撑课程的综合达成度
                </div>
                <div>
                  <strong className="font-mono text-indigo-800">
                    贡献值 = W × A<sub>c</sub>
                  </strong>
                  ：该课程对本指标点分值的实际贡献
                </div>
              </div>
            </div>

            {/* 结构化加权贡献拆解表 */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      支撑课程
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      方案权重 W
                    </th>
                    <th className="px-3 py-2.5 font-semibold">
                      课程目标（OBJ）明细（α · A · β）
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      课程达成 A<sub>c</sub>
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                      贡献值 (W×A<sub>c</sub>)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeModalPoint.details.map((s) => {
                    const statePoint = state.points.find(
                      (pt) => pt.id === activeModalPoint.id,
                    );
                    const stateSupport = statePoint?.supports.find(
                      (sup) => sup.course === s.course,
                    );
                    const goals = stateSupport?.goals ?? [];
                    return (
                      <tr key={s.course} className="hover:bg-slate-50/50">
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-slate-900">
                          {s.course}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-slate-700 tabular-nums">
                          {s.weight.toFixed(2)} ({Math.round(s.weight * 100)}%)
                        </td>
                        <td className="px-3 py-2.5">
                          {goals.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {goals.map((g) => {
                                const score = cycle?.scores[s.course]?.[g.id];
                                const beta = s.weight * g.weight;
                                return (
                                  <span
                                    key={g.id}
                                    className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-800"
                                  >
                                    {g.id}: α={g.weight.toFixed(2)}, A=
                                    {score == null ? "—" : score.toFixed(3)}, β=
                                    {beta.toFixed(3)}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <span className="text-slate-400">暂无 OBJ 映射</span>
                          )}
                          {s.errors.length > 0 && (
                            <div className="mt-1 text-[11px] font-medium text-amber-700">
                              {s.errors.join("；")}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-slate-900 tabular-nums">
                          {fmt(s.value)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-extrabold text-sky-700 tabular-nums">
                          {s.value == null
                            ? "待完成"
                            : `+${(s.value * s.weight).toFixed(4)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
