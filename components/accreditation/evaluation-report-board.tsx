"use client";
import { previewMinimum } from "@/services/accreditation/helpers";

import { useMemo, useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { evaluate, type Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";

const plotHeight = 180;
const plotY = (value: number) => Math.round(value * plotHeight);

function ThresholdLine() {
  return (
    <svg aria-hidden="true" width="100%" height="2" className="block">
      <line x2="100%" y1="1" y2="1" stroke="#dc2626" strokeWidth="2" strokeDasharray="6 4" />
    </svg>
  );
}

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-40";

export function EvaluationReportBoard({
  state,
  cycle,
  report,
  isCollegeAdmin,
  busy,
  onBackToInstances,
  onExportReport,
  onAssignTask,
  onAcceptTask,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  isCollegeAdmin: boolean;
  busy: boolean;
  onBackToInstances?: () => void;
  onExportReport: () => void;
  onAssignTask: (courseName: string) => void;
  onAcceptTask: (courseName: string, taskId: string) => void;
}) {
  const otherCycles = useMemo(
    () => state.cycles.filter((c) => c.id !== cycle.id),
    [state.cycles, cycle.id],
  );
  const [baselineId, setBaselineId] = useState(() => {
    // The workspace can list a more recent cohort before the one opened from the archive.
    const year = (c: Cycle) => Number(c.name.match(/^(\d{4})[级届]/u)?.[1]);
    const currentYear = year(cycle);
    if (!Number.isFinite(currentYear)) return otherCycles[0]?.id ?? "";
    const previous = otherCycles
      .filter((c) => year(c) < currentYear)
      .sort((a, b) => year(b) - year(a));
    return previous[0]?.id ?? "";
  });
  const [subTab, setSubTab] = useState<"compare" | "pdca">("compare");
  const [highlightReqId, setHighlightReqId] = useState<number | null>(null);

  const baselineCycle = otherCycles.find((c) => c.id === baselineId) ?? null;

  const baselineReport = useMemo<Report | null>(() => {
    if (!baselineCycle) return null;
    if (baselineCycle.archivedReport) return baselineCycle.archivedReport;
    try {
      return evaluate(state as unknown as Plan, baselineCycle.id);
    } catch {
      return null;
    }
  }, [baselineCycle, state]);

  const threshold = state.threshold;
  const rows = useMemo(() => {
    return report.requirements.map((req) => {
      const prevReq = baselineReport?.requirements.find((r) => r.id === req.id);
      const curr = req.value;
      const prev = prevReq?.value ?? null;
      const delta = curr !== null && prev !== null ? curr - prev : null;
      const lowestPointId = req.minimum[0] ?? "";
      const lowestPoint = report.points.find((p) => p.id === lowestPointId);
      // P2-2: 优先选取最低指标点中达成度最低（平分时权重最大）的短板课程，不再机械取第一门
      const rankedSupports = [...(lowestPoint?.details ?? [])].sort((a, b) => {
        const av = a.value ?? -1;
        const bv = b.value ?? -1;
        if (Math.abs(av - bv) > 1e-6) return av - bv;
        return b.weight - a.weight;
      });
      const mainCourse = rankedSupports[0]?.course ?? "";
      return {
        id: req.id,
        name: req.name,
        shortName: req.name.split(/[：:]/)[0],
        curr,
        prev,
        delta,
        minimumText: req.minimum.join("、") || "—",
        mainCourse,
        supportCandidates: rankedSupports.map((s) => s.course),
        pass: curr !== null && curr >= threshold,
      };
    });
  }, [report, baselineReport, threshold]);

  const columnWidth = baselineCycle ? 62 : 48;
  const gridTemplateColumns = `repeat(${rows.length}, minmax(${columnWidth}px, 1fr))`;

  const stats = useMemo(() => {
    const scored = rows.filter((r) => r.curr !== null);
    const passCount = scored.filter((r) => r.pass).length;
    const compared = rows.filter((r) => r.delta !== null);
    const improved = compared.filter((r) => (r.delta ?? 0) > 0).length;
    const avgDelta =
      compared.length > 0
        ? compared.reduce((s, r) => s + (r.delta ?? 0), 0) / compared.length
        : null;
    const minVal = previewMinimum(report);
    return {
      total: rows.length,
      passCount,
      comparedCount: compared.length,
      improved,
      avgDelta,
      minVal,
    };
  }, [rows, report]);

  const openTasksCount = (cycle.tasks ?? []).filter((t) => !t.done).length;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* 顶部轻量控制条（去掉冗余白卡外框） */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isCollegeAdmin
              ? `本院毕业要求评价与督办报告 · ${cycle.name}`
              : `毕业要求评价报告 · ${cycle.name}`}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {stats.minVal === null
              ? "本届尚未全部出分，缺少成绩的毕业要求显示为待完成。"
              : report.minimum == null
                ? "当前为试算结果，正式结果以审批发布的报告为准。"
                : "查看本届各项毕业要求的达标情况和变化，跟进持续改进任务。"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onBackToInstances && (
            <button type="button" className={btn} onClick={onBackToInstances}>
              <ArrowLeft aria-hidden className="size-3.5" />
              返回历届档案
            </button>
          )}
          {otherCycles.length > 0 && (
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              对比批次：
              <select
                value={baselineId}
                onChange={(e) => setBaselineId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-sky-500"
              >
                <option value="">仅看本期</option>
                {otherCycles.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.locked ? "历史归档" : "评价中"}）
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onExportReport}
            className={primaryBtn}
          >
            <Download className="size-3.5" />
            导出评价报告
          </button>
        </div>
      </div>

      {/* 合并式 4 列分割 KPI 条 */}
      <div className="grid grid-cols-2 divide-y divide-slate-100 rounded-2xl border border-slate-200/90 bg-white py-3 shadow-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">
            本期达标毕业要求
          </div>
          <div
            className={
              "mt-0.5 text-xl font-extrabold tabular-nums " +
              (stats.passCount === stats.total
                ? "text-emerald-700"
                : "text-amber-700")
            }
          >
            {rows.some((r) => r.curr !== null) ? stats.passCount + " / " + stats.total : "待完成"}
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">
            较前期提升项
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-sky-700 tabular-nums">
            {stats.comparedCount > 0
              ? `${stats.improved} / ${stats.comparedCount}`
              : "暂无前期"}
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">
            平均达成度变化
          </div>
          <div
            className={
              "mt-0.5 text-xl font-extrabold tabular-nums " +
              (stats.avgDelta === null
                ? "text-slate-400"
                : stats.avgDelta >= 0
                  ? "text-emerald-700"
                  : "text-rose-700")
            }
          >
            {stats.avgDelta === null
              ? "—"
              : `${stats.avgDelta >= 0 ? "+" : ""}${stats.avgDelta.toFixed(4)}`}
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">
            本期最低达成度{stats.minVal !== null && report.minimum == null && "（试算）"}
          </div>
          <div
            className={
              "mt-0.5 text-xl font-extrabold tabular-nums " +
              (stats.minVal === null
                ? "text-slate-400"
                : stats.minVal >= threshold
                  ? "text-emerald-700"
                  : "text-orange-600")
            }
          >
            {stats.minVal !== null ? stats.minVal.toFixed(4) : "待完成"}
          </div>
        </div>
      </div>

      {/* 本期与前期达成度分组竖向柱形对比图 */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {baselineCycle
                ? `本期与前期达成度对比（${cycle.name} vs ${baselineCycle.name}）`
                : `本期各毕业要求达成度总览（${cycle.name}）`}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {baselineCycle
                ? `浅灰柱为 ${baselineCycle.name} 达成值，品牌蓝柱为本期达标值，橙色柱为低于 ${threshold.toFixed(2)} 阈值预警；点击柱子高亮下方明细行。`
                : `品牌蓝柱为本期达标值，橙色柱为低于 ${threshold.toFixed(2)} 阈值预警；有往届归档批次后将自动开启同期对比。`}
            </p>
          </div>
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
            达标阈值 {threshold.toFixed(2)}
          </span>
        </div>

        <div className="overflow-x-auto">
          <div
            className="rounded-xl border border-slate-100 bg-gradient-to-b from-slate-50/50 to-white px-4 pt-9 pb-3 pl-11"
            style={{ minWidth: Math.max(760, rows.length * (columnWidth + 8) - 8 + 62) }}
          >
            <div
              className="relative isolate grid items-end gap-2 border-b border-slate-300"
              style={{ gridTemplateColumns, height: plotHeight + 26 }}
            >
              {[1, 0.8, 0.6, 0.4, 0.2].map((tick) => (
                <div
                  key={tick}
                  className="pointer-events-none absolute inset-x-0 -z-10 border-t border-dashed border-slate-200/90"
                  style={{ bottom: plotY(tick) }}
                >
                  {Math.abs(plotY(tick) - plotY(threshold)) >= 16 && (
                    <span className="absolute -top-2 -left-9 text-[10.5px] text-slate-400 tabular-nums">
                      {tick.toFixed(2)}
                    </span>
                  )}
                </div>
              ))}
              <div
                className="pointer-events-none absolute inset-x-0 z-10"
                style={{ bottom: plotY(threshold) - 1 }}
              >
                <span className="absolute -left-9 top-1/2 -translate-y-1/2 text-[11px] font-bold tabular-nums" style={{ color: "#dc2626" }}>
                  {threshold.toFixed(2)}
                </span>
                <ThresholdLine />
              </div>
              {rows.map((r) => {
                const showPrev = Boolean(baselineCycle && r.prev !== null);
                const prevH =
                  r.prev !== null ? Math.max(4, plotY(r.prev)) : 0;
                const currH =
                  r.curr !== null ? Math.max(4, plotY(r.curr)) : 6;
                const warn = r.curr !== null && r.curr < threshold;
                const active = highlightReqId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setHighlightReqId(active ? null : r.id)
                    }
                    title={
                      showPrev && r.prev !== null
                        ? `${r.id}. ${r.name}：${baselineCycle?.name ?? "前期"} ${r.prev.toFixed(4)} / 本期 ${r.curr?.toFixed(4) ?? "待完成"}`
                        : `${r.id}. ${r.name}：本期 ${r.curr?.toFixed(4) ?? "待完成"}`
                    }
                    className={
                      "group flex h-full items-end justify-center rounded-t-lg px-0.5 transition-colors " +
                      (active ? "bg-sky-50/70" : "hover:bg-slate-50/70")
                    }
                  >
                    <div className="flex h-full items-end gap-1.5">
                      {showPrev && r.prev !== null && (
                        <div className="flex flex-col items-center justify-end">
                          <span className="relative z-20 mb-1 bg-white text-[10px] leading-none font-semibold text-slate-400 tabular-nums">
                            {r.prev.toFixed(3)}
                          </span>
                          <div
                            className="w-4 rounded-t bg-slate-300 transition-[height] duration-300 group-hover:bg-slate-400/80"
                            style={{ height: `${prevH}px` }}
                          />
                        </div>
                      )}
                      <div className="flex flex-col items-center justify-end">
                        <span
                          className={
                            "relative z-20 mb-1 bg-white text-[10.5px] leading-none font-bold tabular-nums " +
                            (r.curr === null
                              ? "text-slate-400"
                              : warn
                                ? "text-orange-600"
                                : "text-slate-700")
                          }
                        >
                          {r.curr !== null ? r.curr.toFixed(3) : "—"}
                        </span>
                        <div
                          className={
                            (showPrev ? "w-4.5 " : "w-7 ") +
                            "rounded-t transition-[height] duration-300 " +
                            (r.curr === null
                              ? "bg-slate-200"
                              : warn
                                ? "bg-orange-500 group-hover:bg-orange-600"
                                : "bg-sky-700 group-hover:bg-sky-800")
                          }
                          style={{ height: `${currH}px` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div
              className="mt-2 grid gap-2 text-center text-[11px] font-bold text-slate-600"
              style={{ gridTemplateColumns }}
            >
              {rows.map((r) => (
                <div key={r.id} title={`${r.id}. ${r.name}`} className="truncate">
                  GR{r.id}
                  <span className="block truncate text-[10px] font-normal text-slate-400">
                    {r.shortName.slice(0, 4)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-500">
          {baselineCycle && (
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-xs bg-slate-300" />
              灰色：前期（{baselineCycle.name}）
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-xs bg-sky-700" />
            品牌蓝：本期达标
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-xs bg-orange-500" />
            橙色：本期低于阈值
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-6"><ThresholdLine /></span>
            红色虚线：达标阈值（{threshold.toFixed(2)}）
          </span>
        </div>
      </section>

      {/* 下方 2 栏目切换：变化明细表 | 持续改进闭环 */}
      <div className="inline-flex rounded-xl bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setSubTab("compare")}
          className={
            "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
            (subTab === "compare"
              ? "bg-white text-sky-700 shadow-xs"
              : "text-slate-600 hover:text-slate-900")
          }
        >
          ① {baselineCycle ? "本期 vs 前期变化明细表" : "本期毕业要求明细表"}（{rows.length} 项）
        </button>
        <button
          type="button"
          onClick={() => setSubTab("pdca")}
          className={
            "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
            (subTab === "pdca"
              ? "bg-white text-sky-700 shadow-xs"
              : "text-slate-600 hover:text-slate-900")
          }
        >
          ② 持续改进闭环（PDCA · {openTasksCount} 项待闭环）
        </button>
      </div>

      {subTab === "compare" ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="min-w-[260px] px-3 py-2.5 font-semibold">
                    毕业要求
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    本期
                  </th>
                  {baselineCycle && (
                    <>
                      <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                        前期（{baselineCycle.name}）
                      </th>
                      <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                        较前期变化
                      </th>
                    </>
                  )}
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    最低指标点
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                    达标判定
                  </th>
                  <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className={
                      highlightReqId === r.id
                        ? "bg-sky-50/70"
                        : "hover:bg-slate-50/60"
                    }
                  >
                    <td className="px-3 py-3 leading-5 font-bold text-slate-900">
                      {r.id} {r.name}
                    </td>
                    <td
                      className={
                        "whitespace-nowrap px-3 py-3 font-extrabold tabular-nums " +
                        (r.curr === null
                          ? "text-slate-400"
                          : r.pass
                            ? "text-sky-800"
                            : "text-orange-600")
                      }
                    >
                      {r.curr !== null ? r.curr.toFixed(4) : "待完成"}
                    </td>
                    {baselineCycle && (
                      <>
                        <td className="whitespace-nowrap px-3 py-3 text-slate-500 tabular-nums">
                          {r.prev !== null ? r.prev.toFixed(4) : "无记录"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                          {r.delta !== null ? (
                            <span
                              className={
                                "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 font-bold " +
                                (r.delta >= 0
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700")
                              }
                            >
                              {r.delta >= 0 ? "+" : ""}
                              {r.delta.toFixed(4)} {r.delta >= 0 ? "↑" : "↓"}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="whitespace-nowrap px-3 py-3">
                      <span className="inline-flex items-center whitespace-nowrap rounded bg-sky-50 px-2 py-0.5 font-mono font-bold text-sky-800">
                        {r.minimumText}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {r.curr === null ? (
                        <span className="inline-flex items-center whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-500">
                          待完成
                        </span>
                      ) : r.pass ? (
                        <span className="inline-flex items-center whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                          ✓ 达标
                        </span>
                      ) : (
                        <span className="inline-flex items-center whitespace-nowrap rounded-full bg-orange-100 px-2.5 py-0.5 font-bold text-orange-800">
                          低于阈值
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      {r.mainCourse && (!r.pass || (r.delta !== null && r.delta < 0)) ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onAssignTask(r.mainCourse)}
                          className={btn + " whitespace-nowrap"}
                        >
                          分派改进
                        </button>
                      ) : (
                        <span className="whitespace-nowrap text-slate-400">
                          稳健
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              持续改进任务与验收闭环（{cycle.name}）
            </h3>
            <span className="text-xs text-slate-500">
              共 {(cycle.tasks ?? []).length} 项任务，{openTasksCount} 项待闭环
            </span>
          </div>
          {!cycle.tasks?.length ? (
            <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
              暂无已分派的持续改进任务。可在上方「变化明细表」中针对低于阈值或下滑的毕业要求一键分派整改。
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {cycle.tasks.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <strong className="text-slate-900">{t.course}</strong>
                    <span className="ml-2 text-slate-600">{t.description}</span>
                    <span className="ml-2 text-slate-400">截止 {t.due}</span>
                    {t.feedback && (
                      <p className="mt-1 text-sky-800">
                        教师整改反馈：{t.feedback}
                      </p>
                    )}
                  </div>
                  <div>
                    {t.done ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                        ✓ 已验收闭环
                      </span>
                    ) : t.feedback ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAcceptTask(t.course, t.id)}
                        className={primaryBtn}
                      >
                        验收闭环
                      </button>
                    ) : t.due < today ? (
                      <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                        逾期待反馈
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">
                        待教师反馈
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
