"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";

export interface CourseScoreTrendPoint {
  id: string;
  title: string;
  kind: string;
  href?: string | null;
  percentage: number;
}

type FilterKind = "all" | "assignment" | "exam";

function shortTaskLabel(title: string) {
  const cleaned = title
    .replace(/^.*?(?:成绩台账|在线考试)\s*[·•-]\s*/u, "")
    .trim();
  const chars = Array.from(cleaned || title);
  return chars.length <= 7 ? chars.join("") : `${chars.slice(0, 7).join("")}…`;
}

function kindBadgeLabel(kind: string, title: string) {
  if (kind === "exam") {
    if (title.includes("期中")) return "期中考试";
    if (title.includes("期末")) return "期末考试";
    return "考试";
  }
  if (title.includes("实验")) return "实验";
  if (title.includes("练习")) return "练习";
  return "作业";
}

export function CourseScoreTrendsPanel({
  points,
}: {
  points: CourseScoreTrendPoint[];
}) {
  const [filter, setFilter] = useState<FilterKind>("all");

  const filtered = useMemo(() => {
    if (filter === "all") return points;
    if (filter === "exam") return points.filter((p) => p.kind === "exam");
    return points.filter((p) => p.kind !== "exam");
  }, [points, filter]);

  const delta =
    filtered.length >= 2
      ? Number(
          (
            filtered[filtered.length - 1]!.percentage -
            filtered[filtered.length - 2]!.percentage
          ).toFixed(1),
        )
      : null;

  const width = Math.max(640, filtered.length * 88 + 80);
  const left = 44;
  const right = 32;
  const top = 26;
  const bottom = 158;
  const plotW = width - left - right;
  const plotH = bottom - top;

  const plotted = filtered.map((p, i) => ({
    ...p,
    short: shortTaskLabel(p.title),
    badge: kindBadgeLabel(p.kind, p.title),
    x:
      filtered.length === 1
        ? left + plotW / 2
        : left + (i / (filtered.length - 1)) * plotW,
    y: top + ((100 - Math.min(100, Math.max(0, p.percentage))) / 100) * plotH,
  }));

  const pathD = plotted
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaD =
    plotted.length > 1
      ? `${pathD} L${plotted[plotted.length - 1]!.x.toFixed(1)},${bottom} L${plotted[0]!.x.toFixed(1)},${bottom} Z`
      : "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          aria-label="按任务类型筛选成绩"
          className="bg-muted inline-flex rounded-lg p-0.5"
          role="group"
        >
          {[
            { id: "all" as const, label: "全部" },
            { id: "assignment" as const, label: "作业与实验" },
            { id: "exam" as const, label: "考试" },
          ].map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                aria-pressed={active}
                className={`inline-flex min-h-8 items-center rounded-md px-3 text-xs font-medium transition ${
                  active
                    ? "text-ink bg-white shadow-xs"
                    : "text-ink-soft hover:text-ink"
                }`}
                onClick={() => setFilter(item.id)}
                type="button"
              >
                {item.label}
              </button>
            );
          })}
        </div>
        <span className="text-xs text-slate-500">
          已统一换算为百分制（悬停圆点查看完整任务名）
        </span>
      </div>

      <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-5">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-bold text-slate-900">
              我的历次成绩走势
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {filter === "all"
                ? "含作业、实验、平时考与期中期末"
                : filter === "assignment"
                  ? "仅统计课程作业、实验与练习"
                  : "仅统计平时考、期中与期末考试"}
            </p>
          </div>
          {delta !== null ? (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
                delta >= 0
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              最近一次 {delta >= 0 ? "+" : ""}
              {delta} 分
            </span>
          ) : null}
        </header>

        {plotted.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-sm text-slate-500">
            当前筛选范围内暂无已公布成绩记录。
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <svg
              aria-label="我的历次成绩走势折线图"
              className="block h-auto w-full min-w-[540px]"
              role="img"
              viewBox={`0 0 ${width} 195`}
            >
              <defs>
                <linearGradient id="courseScoreArea" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#0284c7" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {[0, 50, 100].map((tick) => {
                const y = top + ((100 - tick) / 100) * plotH;
                return (
                  <g key={tick}>
                    <line
                      stroke="#e2e8f0"
                      strokeDasharray={tick === 0 ? undefined : "4 4"}
                      x1={left}
                      x2={width - right}
                      y1={y}
                      y2={y}
                    />
                    <text
                      fill="#64748b"
                      fontSize="11"
                      textAnchor="end"
                      x={left - 8}
                      y={y + 4}
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}
              {plotted.length > 1 ? (
                <>
                  <path d={areaD} fill="url(#courseScoreArea)" />
                  <path
                    key={`line-${filter}-${plotted.length}`}
                    data-chart-motion="true"
                    d={pathD}
                    fill="none"
                    pathLength={1}
                    stroke="#0284c7"
                    strokeDasharray={1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2.5"
                    style={{
                      animation:
                        "chartLineDraw 850ms cubic-bezier(0.22, 1, 0.36, 1) both",
                    }}
                  />
                </>
              ) : null}
              {plotted.map((p, idx) => {
                const low = p.percentage < 60;
                return (
                  <g key={p.id}>
                    <title>{`${p.title}：${p.percentage} 分`}</title>
                    <circle
                      data-chart-motion="true"
                      cx={p.x}
                      cy={p.y}
                      fill="#ffffff"
                      r="4.5"
                      stroke={low ? "#e11d48" : "#0284c7"}
                      strokeWidth="2.5"
                      style={{
                        transformOrigin: "center",
                        transformBox: "fill-box",
                        animation: `chartDotPop 350ms cubic-bezier(0.22, 1, 0.36, 1) ${140 + idx * 70}ms both`,
                      }}
                    />
                    <text
                      fill={low ? "#e11d48" : "#0369a1"}
                      fontSize="11.5"
                      fontWeight="700"
                      textAnchor="middle"
                      x={p.x}
                      y={p.y - 10}
                    >
                      {p.percentage}
                    </text>
                    <text
                      fill="#475569"
                      fontSize="11"
                      textAnchor="middle"
                      x={p.x}
                      y={bottom + 22}
                    >
                      {p.short}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-bold text-slate-900">
              历次成绩明细
            </h3>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 tabular-nums">
              共 {plotted.length} 项
            </span>
          </div>
        </div>

        {plotted.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            暂无符合条件的成绩明细。
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">任务名称</th>
                  <th className="px-3 py-2 font-semibold">类型</th>
                  <th className="px-3 py-2 text-right font-semibold">
                    百分制得分
                  </th>
                  <th className="py-2 pl-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...plotted].reverse().map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {item.title}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {item.badge}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-bold tabular-nums ${
                        item.percentage < 60
                          ? "text-rose-600"
                          : "text-slate-900"
                      }`}
                    >
                      {item.percentage} 分
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {item.href ? (
                        <Link
                          className="font-semibold text-sky-700 hover:underline"
                          href={item.href}
                        >
                          查看详情 →
                        </Link>
                      ) : (
                        <span className="text-slate-400">已归档</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
