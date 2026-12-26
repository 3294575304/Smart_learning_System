"use client";
import { moveTabFocus } from "@/components/ui/tab-list-keys";

import { ArrowRight } from "lucide-react";
import React, { useState } from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import type { StudentClassAnalysis } from "@/services/dashboard/student-class-analytics";
import type { StudentHomePulse } from "@/services/dashboard/student-home-pulse";
import { studentAnalysisHref } from "@/services/student-experience/analysis-navigation";
import { StudentPageLink } from "./student-page-link";
import { monthDay } from "./student-time";
import { FOCUS_RING } from "./ui-focus";

function scoreToneClass(score: number, maxScore: number | null): string {
  const ratio = maxScore && maxScore > 0 ? score / maxScore : score / 100;
  if (ratio >= 0.8) return "bg-emerald-50 text-emerald-700";
  if (ratio >= 0.6) return "bg-sky-50 text-sky-700";
  return "bg-rose-50 text-rose-600";
}

function ScoreSparkline({
  history,
}: {
  history: StudentClassAnalysis["scoreHistory"];
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (!history.length) {
    return (
      <div className="flex h-[108px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center text-xs text-slate-500">
        完成并发布作业或考试成绩后，这里会自动绘制你的成绩走势。
      </div>
    );
  }

  const W = 420;
  const H = 108;
  const padL = 28;
  const padR = 18;
  const padT = 16;
  const padB = 22;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const points = history.map((item, index) => {
    const x =
      history.length === 1
        ? padL + innerW / 2
        : padL + (index / (history.length - 1)) * innerW;
    const clamped = Math.max(0, Math.min(100, item.percentage));
    const y = padT + (1 - clamped / 100) * innerH;
    return { ...item, x, y, value: Math.round(clamped) };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    points.length > 1
      ? `${linePath} L${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : "";
  const passY = padT + (1 - 60 / 100) * innerH;
  const activePoint = hovered !== null ? points[hovered] : null;

  return (
    <div
      className="relative rounded-xl border border-slate-200/80 bg-[#fafcff] px-2.5 pt-2 pb-1"
      data-chart-motion="true"
      style={{
        animation: "slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) both",
      }}
    >
      {activePoint ? (
        <div className="pointer-events-none absolute top-2 right-2.5 z-10 rounded-lg border border-sky-200 bg-white/95 px-2 py-1 text-[11px] shadow-xs">
          <span className="font-semibold text-slate-800">
            {activePoint.title}
          </span>
          <span className="ml-1.5 font-bold text-sky-700 tabular-nums">
            {activePoint.value} 分
          </span>
        </div>
      ) : null}
      <svg
        aria-label="近期作业与考试成绩走势图"
        className="block h-[108px] w-full"
        role="img"
        viewBox={`0 0 ${W} ${H}`}
      >
        <defs>
          <linearGradient id="stHomeScoreArea" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <line
          stroke="#cbd5e1"
          strokeDasharray="4 3"
          x1={padL}
          x2={W - padR}
          y1={passY}
          y2={passY}
        />
        <text fill="#94a3b8" fontSize="9.5" x="4" y={passY + 3}>
          60
        </text>
        {areaPath ? <path d={areaPath} fill="url(#stHomeScoreArea)" /> : null}
        {points.length > 1 ? (
          <path
            d={linePath}
            data-chart-motion="true"
            fill="none"
            pathLength={1}
            stroke="#0284c7"
            strokeDasharray={1}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.4"
            style={{
              animation:
                "chartLineDraw 760ms cubic-bezier(0.22, 1, 0.36, 1) both",
            }}
          />
        ) : null}
        {points.map((point, index) => {
          const isLast = index === points.length - 1;
          const isLow = point.value < 60;
          const showLabel =
            points.length <= 5 ||
            index === 0 ||
            isLast ||
            index === Math.floor(points.length / 2);
          return (
            <g
              key={point.id}
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
            >
              <circle
                cx={point.x}
                cy={point.y}
                data-chart-motion="true"
                fill={isLast ? "#0284c7" : "#ffffff"}
                r={isLast ? 4.5 : 3.6}
                stroke={isLast ? "#e0f2fe" : isLow ? "#e11d48" : "#0284c7"}
                strokeWidth={isLast ? 3 : 2.2}
                style={{
                  transformOrigin: `${point.x}px ${point.y}px`,
                  animation: `chartDotPop 320ms cubic-bezier(0.22, 1, 0.36, 1) ${120 + index * 55}ms both`,
                }}
              />
              {showLabel ? (
                <text
                  fill={isLast ? "#0369a1" : "#94a3b8"}
                  fontSize="9.5"
                  fontWeight={isLast ? 700 : 500}
                  textAnchor="middle"
                  x={point.x}
                  y={H - 5}
                >
                  {(() => {
                    const tag = point.submittedAt
                      ? monthDay(point.submittedAt)
                      : point.title.slice(0, 4);
                    return isLast ? `${tag} (${point.value})` : tag;
                  })()}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function PracticeBars({
  history,
}: {
  history: StudentClassAnalysis["practiceHistory"];
}) {
  const recent = history.slice(-6);
  if (!recent.length) {
    return (
      <div className="flex h-[108px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center text-xs text-slate-500">
        暂无近期自主练习记录，完成一组练习后会按天展示正确率。
      </div>
    );
  }
  return (
    <div
      className="grid h-[108px] items-end gap-2 rounded-xl border border-slate-200/80 bg-[#fafcff] px-3 pt-3 pb-2"
      data-chart-motion="true"
      style={{
        gridTemplateColumns: `repeat(${recent.length}, minmax(0, 1fr))`,
        animation: "slFadeSlide 300ms cubic-bezier(0.22, 1, 0.36, 1) both",
      }}
    >
      {recent.map((day, idx) => {
        const isLast = idx === recent.length - 1;
        return (
          <div
            className="flex h-full flex-col items-center justify-end gap-1"
            key={day.id}
            title={`${day.label}：作答 ${day.answered} 题，正确 ${day.correct} 题（${day.rate}%）`}
          >
            <span
              className={`text-[10.5px] font-bold tabular-nums ${isLast ? "text-teal-700" : "text-sky-700"}`}
            >
              {day.rate}%
            </span>
            <div className="flex w-full flex-1 items-end justify-center">
              <span
                className="w-5 rounded-t-md"
                data-chart-motion="true"
                style={{
                  height: `${Math.max(14, day.rate)}%`,
                  background: isLast
                    ? "linear-gradient(180deg, #14b8a6, #0d9488)"
                    : "linear-gradient(180deg, #38bdf8, #0284c7)",
                  transformOrigin: "bottom",
                  animation: `chartGrowY 520ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 55}ms both`,
                }}
              />
            </div>
            <span className="text-[10px] text-slate-400 tabular-nums">
              {day.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function StudentHomeTrendRecent({
  scope,
  finished,
  scoreHistory,
  practiceHistory,
}: {
  scope?: { courseId: string; classroomId: string };
  finished: StudentHomePulse["finished"];
  scoreHistory: StudentClassAnalysis["scoreHistory"];
  practiceHistory: StudentClassAnalysis["practiceHistory"];
}) {
  const [chartMode, setChartMode] = useState<"score" | "practice">("score");
  const hasPractice = practiceHistory.length > 0;

  return (
    <section
      aria-labelledby="student-recent-heading"
      className="workspace-panel st-home-panel st-recent-panel flex h-full min-w-0 flex-col"
    >
      <header className="st-panel-header flex flex-wrap items-center justify-between gap-2">
        <h2 id="student-recent-heading">成绩走势与最近学习</h2>
        <div className="flex items-center gap-2">
          {hasPractice ? (
            <div
              className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold"
              role="tablist" onKeyDown={moveTabFocus}
            >
              <button
                aria-selected={chartMode === "score"}
                tabIndex={chartMode === "score" ? 0 : -1}
                className={`rounded-md px-2 py-0.5 transition ${
                  chartMode === "score"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                onClick={() => setChartMode("score")}
                role="tab"
                type="button"
              >
                成绩走势
              </button>
              <button
                aria-selected={chartMode === "practice"}
                tabIndex={chartMode === "practice" ? 0 : -1}
                className={`rounded-md px-2 py-0.5 transition ${
                  chartMode === "practice"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                onClick={() => setChartMode("practice")}
                role="tab"
                type="button"
              >
                练习正确率
              </button>
            </div>
          ) : null}
          <StudentPageLink
            className={`st-section-link ${FOCUS_RING}`}
            href={studentAnalysisHref(scope ?? {}, {
              chart: chartMode === "practice" ? "practice" : "all",
            })}
          >
            学习分析
            <ArrowRight aria-hidden="true" className="size-3" />
          </StudentPageLink>
        </div>
      </header>

      <div className="mt-3">
        {chartMode === "score" ? (
          <ScoreSparkline history={scoreHistory} />
        ) : (
          <PracticeBars history={practiceHistory} />
        )}
      </div>

      {finished.length ? (
        <ul className="mt-3 space-y-2">
          {finished.slice(0, 3).map((item, idx) => (
            <li
              className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2 transition hover:border-sky-200 hover:bg-white hover:shadow-xs"
              data-chart-motion="true"
              key={item.submissionId}
              style={{
                animation: `slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 55}ms both`,
              }}
            >
              <time
                className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums"
                dateTime={item.submittedAt.toISOString()}
              >
                {monthDay(item.submittedAt)}
              </time>
              <div className="min-w-0 flex-1">
                <StudentPageLink
                  className={`st-agenda-title ${FOCUS_RING}`}
                  href={item.href}
                >
                  {item.title}
                </StudentPageLink>
                <p className="st-agenda-meta">
                  {item.courseName} ·{" "}
                  {item.score !== null
                    ? "成绩已发布"
                    : item.graded
                      ? "已批改，待发布"
                      : "已交，等待批改"}
                </p>
              </div>
              {item.graded && item.score !== null ? (
                <p
                  className={`inline-flex shrink-0 items-baseline gap-0.5 rounded-lg px-2 py-0.5 text-sm font-extrabold tabular-nums ${scoreToneClass(item.score, item.maxScore)}`}
                >
                  <AnimatedNumber
                    decimals={Number.isInteger(item.score) ? 0 : 1}
                    value={item.score}
                  />
                  <span className="text-[10.5px] font-medium opacity-75">
                    {item.maxScore ? `/${item.maxScore}` : "分"}
                  </span>
                </p>
              ) : (
                <span className="st-course-tag">
                  {item.graded ? "待发布" : "待批改"}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="st-panel-empty mt-3">
          还没有已提交的学习记录。完成作业后，可以在这里查看结果。
        </p>
      )}
    </section>
  );
}
