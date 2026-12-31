"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import type { Plan } from "@/services/accreditation/schemas";
import { IncrementalPointEditor } from "./incremental-editors";

const BAR_COLORS = [
  "bg-sky-600",
  "bg-indigo-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-cyan-500",
  "bg-violet-500",
];

export function PointsGroupedView({
  state,
  busy,
  disabled,
  onSavePoint,
  onEditFullPlan,
  onLockedEdit,
  returnPoint,
}: {
  onLockedEdit?: () => void;
  returnPoint?: string;
  state: Plan;
  busy: boolean;
  disabled: boolean;
  onSavePoint: (
    pointId: string,
    supports: Array<{ course: string; weight: number }>,
    reason: string,
  ) => Promise<boolean>;
  onEditFullPlan: () => void;
}) {
  const [search, setSearch] = useState(returnPoint ?? "");
  const [filterMode, setFilterMode] = useState<"ALL" | "ISSUE">("ALL");
  const [selectedReq, setSelectedReq] = useState<number | "ALL">("ALL");
  const [expandedReqs, setExpandedReqs] = useState<Set<number>>(() => {
    const init = new Set<number>([1]);
    for (const p of state.points) {
      const sum = p.supports.reduce((acc, s) => acc + s.weight, 0);
      if (
        Math.abs(sum - 1) > 1e-6 ||
        p.supports.some((s) => s.level === "待核对")
      ) {
        init.add(Number(p.id.split("-")[0]));
      }
    }
    return init;
  });

  const forceExpandAll =
    selectedReq !== "ALL" || filterMode === "ISSUE" || search.trim().length > 0;
  const allExpanded =
    state.requirements.length > 0 &&
    expandedReqs.size >= state.requirements.length;

  function toggleReq(reqNo: number) {
    setExpandedReqs((prev) => {
      const next = new Set(prev);
      if (next.has(reqNo)) next.delete(reqNo);
      else next.add(reqNo);
      return next;
    });
  }

  function toggleAllReqs() {
    if (allExpanded) {
      setExpandedReqs(new Set());
    } else {
      setExpandedReqs(new Set(state.requirements.map((_, i) => i + 1)));
    }
  }

  const anomalyCount = useMemo(
    () =>
      state.points.filter((p) => {
        const sum = p.supports.reduce((acc, s) => acc + s.weight, 0);
        return (
          Math.abs(sum - 1) > 1e-6 ||
          p.supports.some((s) => s.level === "待核对")
        );
      }).length,
    [state.points],
  );

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const exactPoint = !!q && state.points.some((item) => item.id === q);
    return state.requirements
      .map((reqText, index) => {
        const reqNo = index + 1;
        if (selectedReq !== "ALL" && selectedReq !== reqNo) return null;
        const pts = state.points.filter((p) => {
          if (Number(p.id.split("-")[0]) !== reqNo) return false;
          const sum = p.supports.reduce((acc, s) => acc + s.weight, 0);
          const hasIssue =
            Math.abs(sum - 1) > 1e-6 ||
            p.supports.some((s) => s.level === "待核对");
          if (filterMode === "ISSUE" && !hasIssue) return false;
          if (exactPoint) return p.id === q;
          if (q) {
            const hay = (
              p.id +
              p.description +
              reqText +
              p.supports.map((s) => s.course).join(" ")
            ).toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        if (pts.length === 0) return null;
        const [shortName, ...rest] = reqText.split(/[：:]/);
        return {
          reqNo,
          shortName: shortName.trim(),
          fullDesc: rest.join("：").trim(),
          points: pts,
          issueCount: pts.filter((p) => {
            const sum = p.supports.reduce((acc, s) => acc + s.weight, 0);
            return (
              Math.abs(sum - 1) > 1e-6 ||
              p.supports.some((s) => s.level === "待核对")
            );
          }).length,
        };
      })
      .filter((g): g is NonNullable<typeof g> => g !== null);
  }, [state.requirements, state.points, search, filterMode, selectedReq]);

  return (
    <div className="space-y-4">
      {/* 顶部筛选与工具栏 */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              毕业要求与指标点权重矩阵（{state.requirements.length} 项毕业要求 ·{" "}
              {state.points.length} 个指标点）
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              按毕业要求分组去重展示，直观呈现各支撑课程权重占比条；支持单指标点局部微调并单独保存。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="搜索指标点"
                placeholder="搜索编号、描述或课程"
                className="w-52 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={onLockedEdit ?? onEditFullPlan}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40"
            >
              <SlidersHorizontal className="size-3.5" />
              全表编辑
            </button>
          </div>
        </div>

        {/* 快速筛选胶囊 */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={() => {
              setFilterMode("ALL");
              setSelectedReq("ALL");
            }}
            className={
              "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
              (filterMode === "ALL" && selectedReq === "ALL"
                ? "bg-sky-700 text-white shadow-xs"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200")
            }
          >
            全部 ({state.points.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setFilterMode("ISSUE");
              setSelectedReq("ALL");
            }}
            className={
              "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
              (filterMode === "ISSUE"
                ? "bg-rose-600 text-white"
                : "bg-rose-50 text-rose-700 hover:bg-rose-100")
            }
          >
            异常项 ({anomalyCount})
          </button>
          {state.requirements.map((req, idx) => {
            const no = idx + 1;
            const title = req.split(/[：:]/)[0];
            return (
              <button
                key={no}
                type="button"
                title={title}
                onClick={() => {
                  setFilterMode("ALL");
                  setSelectedReq(no);
                }}
                className={
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
                  (selectedReq === no
                    ? "bg-sky-700 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
                }
              >
                GR{no}
              </button>
            );
          })}
          {!forceExpandAll && (
            <button
              type="button"
              onClick={toggleAllReqs}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
            >
              <ChevronDown
                className={
                  "size-3.5 transition-transform " +
                  (allExpanded ? "rotate-180" : "")
                }
              />
              {allExpanded ? "全部折叠" : "全部展开"}
            </button>
          )}
        </div>
      </section>

      {/* 按毕业要求分组渲染（合并为单张手风琴主卡，减少边框噪音） */}
      {grouped.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">
          当前筛选条件下未找到匹配的指标点。
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          {grouped.map((group) => {
            const isOpen = forceExpandAll || expandedReqs.has(group.reqNo);
            return (
              <section key={group.reqNo}>
            <button
              type="button"
              onClick={() => {
                if (!forceExpandAll) toggleReq(group.reqNo);
              }}
              aria-expanded={isOpen}
              className={
                "flex w-full flex-wrap items-start justify-between gap-3 bg-slate-50/80 px-5 py-3.5 text-left transition " +
                (isOpen ? "border-b border-slate-100 " : "") +
                (!forceExpandAll ? "cursor-pointer hover:bg-slate-100/70" : "cursor-default")
              }
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-sky-700 px-2 py-0.5 text-xs font-extrabold text-white">
                    GR{group.reqNo}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    {group.shortName}
                  </h3>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                    {group.points.length} 个指标点
                  </span>
                  {group.issueCount > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">
                      <AlertTriangle className="size-3" />
                      {group.issueCount} 项异常
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                      <CheckCircle2 className="size-3" />
                      权重校验通过
                    </span>
                  )}
                </div>
                {group.fullDesc && (
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {group.fullDesc}
                  </p>
                )}
              </div>
              {!forceExpandAll && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  {isOpen ? "收起指标点" : `展开 ${group.points.length} 项`}
                  <ChevronDown
                    className={
                      "size-3.5 transition-transform duration-200 " +
                      (isOpen ? "rotate-180" : "")
                    }
                  />
                </span>
              )}
            </button>

            {isOpen && (
            <div className="divide-y divide-slate-100">
              {group.points.map((p) => {
                const sum = p.supports.reduce((acc, s) => acc + s.weight, 0);
                const bad = Math.abs(sum - 1) > 1e-6;
                return (
                  <div
                    key={p.id}
                    className={
                      "grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_auto] lg:items-start " +
                      (p.id===returnPoint ? "bg-amber-50/70" : bad ? "bg-rose-50/30" : "hover:bg-slate-50/50")
                    }
                  >
                    {/* 观测点编号与描述 */}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-xs font-extrabold text-sky-800 ring-1 ring-sky-200/80">
                          {p.id}
                        </span>
                        {p.id===returnPoint && <span className="text-xs font-semibold text-amber-800">院级退回待核对</span>}
                        {p.page && (
                          <span className="text-[11px] text-slate-400">
                            原文 P{p.page}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-slate-600">
                        {p.description}
                      </p>
                    </div>

                    {/* 可视化权重比例条 + 支撑课程胶囊 */}
                    <div className="min-w-0 space-y-2">
                      <div
                        className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100"
                        title="支撑课程权重占比分布"
                      >
                        {p.supports.map((s, si) => (
                          <div
                            key={s.course}
                            className={
                              BAR_COLORS[si % BAR_COLORS.length] +
                              " h-full border-r border-white/60 last:border-r-0"
                            }
                            style={{
                              width: `${Math.min(100, Math.round(s.weight * 100))}%`,
                            }}
                            title={`${s.course}：${Math.round(s.weight * 100)}%`}
                          />
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {p.supports.map((t, si) => (
                          <span
                            key={t.course}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 py-1 text-xs text-slate-700 shadow-2xs"
                          >
                            <span
                              className={
                                "size-2 shrink-0 rounded-full " +
                                BAR_COLORS[si % BAR_COLORS.length]
                              }
                            />
                            <span className="font-medium">{t.course}</span>
                            {t.level && (
                              <span
                                className={
                                  "rounded px-1 text-[10px] font-bold " +
                                  (t.level === "待核对"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-500")
                                }
                              >
                                {t.level}
                              </span>
                            )}
                            <strong className="text-sky-700 tabular-nums">
                              {Math.round(t.weight * 100)}%
                            </strong>
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* 权重合计与局部保存入口 */}
                    <div className="flex flex-col items-end gap-2">
                      <span
                        className={
                          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums " +
                          (bad
                            ? "bg-rose-100 text-rose-800"
                            : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200")
                        }
                      >
                        合计 {Number(sum.toPrecision(12))} {bad ? "· 异常" : "✓"}
                      </span>
                      {onLockedEdit ? (
                        <button type="button" disabled={busy || disabled} onClick={onLockedEdit}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50">
                          查看锁定原因
                        </button>
                      ) : <IncrementalPointEditor
                        point={p}
                        busy={busy}
                        disabled={disabled}
                        onSavePoint={onSavePoint}
                      />}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
