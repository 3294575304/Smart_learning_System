"use client";

import { planReviewLabel } from "@/services/accreditation/batch-review";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  Search,
  University,
} from "lucide-react";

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
  reviewedCourses: number;
  reportPhase: string;
  progress?: string;
  reviewVersion?: number;
  minimumAttainment: number | null;
  trial?: boolean;
  threshold: number;
}

type FilterKey = "ALL" | "PENDING" | "ISSUE" | "DONE";

function statusBadgeClass(status: string): string {
  if (status === "待审核" || status === "院级审核") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (status === "已通过" || status === "已发布" || status === "已归档") {
    return "border-emerald-200 bg-emerald-50 text-emerald-700";
  }
  if (status === "已退回") {
    return "border-rose-200 bg-rose-50 text-rose-700";
  }
  return "border-slate-200 bg-slate-50 text-slate-600";
}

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
    mode === "plan"
      ? m.planStatus === "待审核"
      : m.reportPhase === "院级审核";

  const isDone = (m: CollegeMajorBoardItem) =>
    mode === "plan"
      ? m.planStatus === "已通过"
      : m.reportPhase === "已发布" || m.reportPhase === "已归档";

  const hasIssue = (m: CollegeMajorBoardItem) => {
    if (mode === "plan") {
      return m.planIssues > 0 || m.planStatus === "已退回";
    }
    return (
      (m.minimumAttainment !== null && m.minimumAttainment < m.threshold) ||
      m.planStatus === "已退回" || m.reportPhase === "已退回"
    );
  };

  const stats = useMemo(() => {
    const pending = items.filter(isPending).length;
    const done = items.filter(isDone).length;
    const issues = items.filter(hasIssue).length;
    const totalCourses = items.reduce((sum, m) => sum + m.totalCourses, 0);
    const receivedCourses = items.reduce(
      (sum, m) => sum + m.receivedCourses,
      0,
    );
    const belowThreshold = items.filter(
      (m) => isDone(m) && m.minimumAttainment !== null && m.minimumAttainment < m.threshold,
    ).length;
    const pct =
      totalCourses > 0 ? Math.round((receivedCourses / totalCourses) * 100) : 0;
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

  const kpis =
    mode === "plan"
      ? [
          {
            label: "本院在评专业",
            value: `${stats.total} 个`,
            hint: `${collegeName} · ${cycleName}`,
            tone: "text-slate-900",
            icon: University,
            iconClass: "bg-sky-50 text-sky-700",
          },
          {
            label: "待复核方案",
            value: `${stats.pending} 个`,
            hint: "点击下方卡片进入审核",
            tone: stats.pending > 0 ? "text-amber-700" : "text-slate-900",
            icon: FileCheck2,
            iconClass: "bg-amber-50 text-amber-700",
          },
          {
            label: "已通过方案",
            value: `${stats.done} 个`,
            hint: "方案通过后可开展达成发布",
            tone: "text-emerald-700",
            icon: CheckCircle2,
            iconClass: "bg-emerald-50 text-emerald-700",
          },
          {
            label: "含异常 / 退回修订",
            value: `${stats.issues} 个`,
            hint: "权重异常、待核对或已退回",
            tone: stats.issues > 0 ? "text-rose-700" : "text-slate-500",
            icon: AlertTriangle,
            iconClass: "bg-rose-50 text-rose-700",
          },
        ]
      : [
          {
            label: "本院在评专业",
            value: `${stats.total} 个`,
            hint: `${collegeName} · ${cycleName}`,
            tone: "text-slate-900",
            icon: University,
            iconClass: "bg-sky-50 text-sky-700",
          },
          {
            label: "待院级终审发布",
            value: `${stats.pending} 个`,
            hint: "专业已送审等待发布归档",
            tone: stats.pending > 0 ? "text-amber-700" : "text-slate-900",
            icon: ClipboardCheck,
            iconClass: "bg-amber-50 text-amber-700",
          },
          {
            label: "全院有效课程归集",
            value: `${stats.pct}%`,
            hint: `${stats.receivedCourses} / ${stats.totalCourses} 门课程`,
            tone: "text-sky-700",
            icon: GraduationCap,
            iconClass: "bg-sky-50 text-sky-700",
          },
          {
            label: "已发布 / 低于阈值",
            value: `${stats.done} / ${stats.belowThreshold}`,
            hint: "仅统计已发布或已归档的报告",
            tone: stats.belowThreshold > 0 ? "text-rose-700" : "text-emerald-700",
            icon: CheckCircle2,
            iconClass:
              stats.belowThreshold > 0
                ? "bg-rose-50 text-rose-700"
                : "bg-emerald-50 text-emerald-700",
          },
        ];

  return (
    <div className="space-y-4">
      {/* 1. 全院 4 张总览 KPI */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-500">
                {k.label}
              </div>
              <div
                className={
                  "mt-1.5 text-2xl font-extrabold tabular-nums " + k.tone
                }
              >
                {k.value}
              </div>
              <div className="mt-1 truncate text-[11px] text-slate-400">
                {k.hint}
              </div>
            </div>
            <k.icon
              className={"size-9 shrink-0 rounded-xl p-2 " + k.iconClass}
            />
          </div>
        ))}
      </div>

      {/* 2. 状态筛选与搜索条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["ALL", `全部专业 (${stats.total})`],
              [
                "PENDING",
                `${mode === "plan" ? "待复核" : "待审核发布"} (${stats.pending})`,
              ],
              ["ISSUE", `需关注异常 (${stats.issues})`],
              [
                "DONE",
                `${mode === "plan" ? "已通过" : "已发布/归档"} (${stats.done})`,
              ],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                (filter === key
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
              }
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索专业名称或管理员…"
            className="w-56 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
          />
        </div>
      </div>

      {/* 3. 方案 A：多专业双轨卡片网格 */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">
          当前筛选条件下暂无匹配的专业
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((m) => {
            const pct =
              m.totalCourses > 0
                ? Math.round((m.receivedCourses / m.totalCourses) * 100)
                : 0;
            const low =
              m.minimumAttainment !== null &&
              m.minimumAttainment < m.threshold;
            const pending = isPending(m);
            const focusStatus =
              mode === "plan" ? m.planStatus : m.reportPhase;
            const ctaLabel =
              mode === "plan"
                ? m.planStatus === "待审核"
                  ? "立即审核方案"
                  : "查看培养方案"
                : m.reportPhase === "院级审核"
                  ? "立即审核发布"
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
                    <span
                      className={
                        "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold " +
                        statusBadgeClass(focusStatus)
                      }
                    >
                      {mode === "plan" ? planReviewLabel(focusStatus,m.reportPhase) : m.progress ?? focusStatus}
                    </span>
                  </div>

                  {/* 双阶段状态对照条 */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50/90 p-2.5 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-400">
                        ① 培养方案
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 font-semibold text-slate-800">
                        <span>{planReviewLabel(m.planStatus,m.reportPhase)}</span>
                        {m.planIssues > 0 && (
                          <span className="text-[11px] text-rose-600">
                            · {m.planIssues} 异常
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">
                        ② 达成度报告{m.reviewVersion ? " V"+m.reviewVersion : ""}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 font-semibold text-slate-800">
                        <span>{m.progress ?? m.reportPhase}</span>
                        {low && (
                          <span className="text-[11px] text-rose-600">
                            · 低于阈值
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 课程归集条 + 最低达成度 */}
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">支撑课程报送</span>
                      <span className="font-semibold text-slate-700 tabular-nums">
                        {m.receivedCourses} / {m.totalCourses} 门（{pct}%）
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
                        {m.minimumAttainment !== null
                          ? m.minimumAttainment.toFixed(4) + (m.trial ? "（试算）" : "")
                          : "待完成"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex w-full items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <span className="text-slate-400 tabular-nums">
                    {m.pointCount} 指标点 · 已通过 {m.reviewedCourses} 门
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-sky-700 group-hover:translate-x-0.5 transition">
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
