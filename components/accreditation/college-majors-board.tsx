"use client";
import { reportStageLabel } from "@/services/accreditation/evaluation-scope";
import { completionPercent,completionLabel } from "@/services/accreditation/course-scope";
import { EvaluationBadge, StatusIcon } from "@/components/accreditation/evaluation-status";

import { useMemo, useState } from "react";
import { ArrowRight, Search } from "lucide-react";

export interface CollegeMajorBoardItem {
  id: string;
  name: string;
  collegeName: string;
  cycleId: string;
  cycleName: string;
  version: string;
  managerNames: string[];
  planStatus: string;
  planIssues: number;
  pointCount: number;
  totalCourses: number;
  receivedCourses: number;
  returnedCourses: number;
  reportPhase: string;
  progress?: string;
  reviewVersion?: number;
  minimumAttainment: number | null;
  trial?: boolean;
  threshold: number;
}

type FilterKey = "ALL" | "PENDING" | "ISSUE" | "DONE";

export function CollegeMajorsBoard({
  mode,
  collegeName,
  cycleName,
  items,
  onEnterMajor,
}: {
  mode: "plan" | "overview";
  collegeName: string;
  cycleName: string;
  items: CollegeMajorBoardItem[];
  onEnterMajor: (workspaceId: string, cycleId: string) => void;
}) {
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [search, setSearch] = useState("");

  const isPending = (m: CollegeMajorBoardItem) =>
    mode === "plan" ? m.planStatus === "待上传" : m.reportPhase === "院级审核";

  const isDone = (m: CollegeMajorBoardItem) =>
    mode === "plan"
      ? m.planStatus === "已配置"
      : m.reportPhase === "已发布" || m.reportPhase === "已归档";

  const hasIssue = (m: CollegeMajorBoardItem) => {
    if (mode === "plan") {
      return m.planStatus === "待核对";
    }
    return (
      (m.minimumAttainment !== null && m.minimumAttainment < m.threshold) ||
      m.reportPhase === "已退回"
    );
  };

  const stats = useMemo(() => {
    const pending = items.filter(isPending).length;
    const done = items.filter(isDone).length;
    const issues = items.filter(hasIssue).length;
    const participating = items.filter(m => m.cycleId && m.reportPhase !== "历史补录");
    const totalCourses = participating.reduce((sum, m) => sum + m.totalCourses, 0);
    const receivedCourses = participating.reduce(
      (sum, m) => sum + m.receivedCourses,
      0,
    );
    const belowThreshold = items.filter(
      (m) =>
        isDone(m) &&
        m.minimumAttainment !== null &&
        m.minimumAttainment < m.threshold,
    ).length;
    const pct = completionPercent(receivedCourses,totalCourses);
    return {
      total: items.length,
      pending,
      done,
      issues,
      totalCourses,
      receivedCourses,
      pct,
      belowThreshold,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, mode]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((m) => {
        if (filter === "PENDING" && !isPending(m)) return false;
        if (filter === "ISSUE" && !hasIssue(m)) return false;
        if (filter === "DONE" && !isDone(m)) return false;
        if (q) {
          const hay = [m.name, m.version, ...m.managerNames]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(isPending(b)) - Number(isPending(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, filter, search, mode]);

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <h2 className="font-semibold text-slate-800">
            {collegeName} · {cycleName}
          </h2>
          {mode === "overview" && (
            <span className="tabular-nums">
              课程数据收集进度 {stats.receivedCourses} / {stats.totalCourses} 门次
              {stats.totalCourses > 0 && "（" + stats.pct + "%）"} ·
              已发布或归档中低于阈值 {stats.belowThreshold} 个专业
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", `全部专业 (${stats.total})`],
                [
                  "PENDING",
                  `${mode === "plan" ? "待上传" : "待审核报告"} (${stats.pending})`,
                ],
                [
                  "ISSUE",
                  `${mode === "plan" ? "待核对" : "需关注异常"} (${stats.issues})`,
                ],
                [
                  "DONE",
                  `${mode === "plan" ? "已配置" : "已发布/归档"} (${stats.done})`,
                ],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (filter === key
                    ? "bg-sky-700 text-white"
                    : "bg-white text-slate-600 ring-1 ring-slate-200/80 hover:text-slate-900")
                }
              >
                {key !== "ALL" && (
                  <StatusIcon
                    status={key === "DONE" ? "已通过" : key === "ISSUE" ? "待核对" : mode === "plan" ? "待上传" : "院级审核"}
                    selected={filter === key}
                  />
                )}
                {label}
              </button>
            ))}
          </div>

          <div className="relative max-w-full">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索专业名称或管理员…"
              aria-label="搜索专业名称、版本或管理员"
              className="w-56 max-w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
            />
          </div>
        </div>
      </div>
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">
          当前筛选条件下暂无匹配的专业
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((m) => {
            const pct = completionPercent(m.receivedCourses,m.totalCourses);
            const low =
              m.minimumAttainment !== null && m.minimumAttainment < m.threshold;
            const pending = isPending(m);
            const stage = m.progress ?? m.reportPhase;
            const reportStatus = reportStageLabel(stage);
            const focusStatus = mode === "plan" ? m.planStatus : reportStatus;
            const ctaLabel =
              mode === "plan"
                ? "查看培养方案"
                : m.reportPhase === "院级审核"
                  ? "查看审核详情"
                  : "进入达成度看板";

            return (
              <button
                key={m.id}
                type="button"
                disabled={!m.cycleId}
                onClick={() => onEnterMajor(m.id, m.cycleId)}
                className={
                  "group flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-sky-400 hover:shadow-md " +
                  (pending
                    ? "border-amber-300 ring-1 ring-amber-200/70"
                    : "border-slate-200/90")
                }
              >
                <div className="w-full space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-slate-900 group-hover:text-sky-800">
                        {m.name}
                      </h3>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {m.cycleName} · {m.version} · 管理员：
                        {m.managerNames.length > 0
                          ? m.managerNames.join("、")
                          : "空缺"}
                      </p>
                    </div>
                    <EvaluationBadge status={focusStatus} className="shrink-0">
                      {mode === "overview" && m.reviewVersion ? "V" + m.reviewVersion + " · " : ""}
                      {focusStatus}
                    </EvaluationBadge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    {mode === "plan" ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        达成度报告{m.reviewVersion ? " V" + m.reviewVersion : ""}
                        <EvaluationBadge status={reportStatus} compact />
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        培养方案 <EvaluationBadge status={m.planStatus} compact />
                      </span>
                    )}
                    {m.planIssues > 0 && (
                      <span className="text-amber-800">
                        方案待核对 {m.planIssues} 项
                      </span>
                    )}
                    {low && <span className="text-rose-700">低于阈值</span>}
                  </div>
                  {/* 课程数据进度条 + 最低达成度 */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">课程数据收集进度</span>
                      <span className="font-semibold text-slate-700 tabular-nums">
                        {m.reportPhase==="历史补录" ? "仅汇总" : !m.totalCourses ? "—" : `${m.receivedCourses} / ${m.totalCourses} 门（${completionLabel(m.receivedCourses,m.totalCourses)}）`}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-sky-600 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-slate-500">
                        毕业要求最低达成度（阈值 {m.threshold.toFixed(2)}）
                      </span>
                      <span
                        className={
                          "font-extrabold tabular-nums " +
                          (m.minimumAttainment === null
                            ? "text-slate-400"
                            : low
                              ? "text-rose-700"
                              : "text-emerald-700")
                        }
                      >
                        {m.minimumAttainment !== null ? m.minimumAttainment.toFixed(4) : "待完成"}
                        {m.minimumAttainment !== null && m.trial && (
                          <EvaluationBadge status="试算" compact className="ml-1" />
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex w-full items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="text-slate-400 tabular-nums">
                    {m.pointCount} 指标点
                    {m.reportPhase!=="历史补录" && m.totalCourses>0 && <> · 待补齐 {Math.max(0,m.totalCourses-m.receivedCourses)} 门
                      {m.returnedCourses>0 && <span className="text-rose-700"> · 需补正 {m.returnedCourses} 门</span>}
                    </>}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-sky-700 transition group-hover:translate-x-0.5">
                    {m.cycleId ? ctaLabel : "本专业暂无所选批次"}
                    <ArrowRight className="size-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
