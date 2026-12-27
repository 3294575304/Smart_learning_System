"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type KeyboardEvent } from "react";

import { shortKindLabel, withKind } from "@/components/dashboard/record-label";
import type { StudentClassAnalysis } from "@/services/dashboard/student-class-analytics";

type ScorePoint = StudentClassAnalysis["scoreHistory"][number];
type PracticePoint = StudentClassAnalysis["practiceHistory"][number];
type ChartTab = "all" | "assignment" | "exam" | "practice";

const tabOrder: ChartTab[] = ["all", "assignment", "exam", "practice"];
const tabLabels: Record<ChartTab, string> = {
  all: "全部成绩",
  assignment: "作业",
  exam: "考试",
  practice: "练习",
};

const emptyCopy: Record<ChartTab, { title: string; description: string }> = {
  all: {
    title: "等待第一份已公布成绩",
    description: "成绩公布后，我可以在这里查看每次作业与考试的得分。",
  },
  assignment: {
    title: "最近 8 项成绩中没有作业",
    description: "作业成绩公布后会进入这里；更早的作业可在下方记录表中查看。",
  },
  exam: {
    title: "最近 8 项成绩中没有考试",
    description: "考试成绩公布后会进入这里；连续新增作业不会把考试挤出本视图。",
  },
  practice: {
    title: "本课程还没有练习记录",
    description:
      "完成本课程知识点相关的推荐练习或自主练习后，正确率会按天汇总到这里。",
  },
};

function highlightTableRow(pointId: string) {
  if (typeof document === "undefined") return;
  const el = document.getElementById(`analytics-row-${pointId}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("bg-sky-50", "ring-1", "ring-inset", "ring-sky-300");
  window.setTimeout(() => {
    el.classList.remove("bg-sky-50", "ring-1", "ring-inset", "ring-sky-300");
  }, 1800);
}

/**
 * 「成绩走势 / 自主练习」主图。
 *
 * - 顶部操作按钮随统计口径自动联动（全部任务 / 作业记录 / 考试记录 / 自主练习）；
 * - 1–2 项极少样本采用饱满横向进度条卡，≥ 3 项自动绘制自适应纵轴趋势图或竖柱图；
 * - 练习是课程级、按天聚合的正确率，独立展示，不并入成绩折线与均分。
 */
export function ScoreTrendChart({
  series,
  practice,
  practiceHref,
  actionHrefs,
  courseAverage = null,
  initialTab = "all",
  status,
}: {
  series: Record<Exclude<ChartTab, "practice">, ScorePoint[]>;
  practice: PracticePoint[];
  practiceHref: string;
  actionHrefs?: {
    all: string;
    assignment: string;
    exam: string;
    practice: string;
  };
  courseAverage?: number | null;
  initialTab?: ChartTab;
  status: {
    total: number;
    published: number;
    awaiting: number;
    unsubmitted: number;
    examEnded: number;
    examSubmitted: number;
  };
}) {
  const [tab, setTab] = useState<ChartTab>(initialTab);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointRefs = useRef<Array<SVGGElement | null>>([]);

  const points = tab === "practice" ? [] : series[tab];
  const active =
    activeIndex !== null ? points[activeIndex] : points[points.length - 1];
  const countFor = (key: ChartTab) =>
    key === "practice" ? practice.length : series[key].length;

  function selectTab(next: ChartTab, focus = false) {
    setTab(next);
    setActiveIndex(null);
    if (focus) {
      const index = tabOrder.indexOf(next);
      tabRefs.current[index]?.focus();
    }
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (next === "all") url.searchParams.delete("chart");
    else url.searchParams.set("chart", next);
    window.history.replaceState(null, "", url);
  }

  function onTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
    if (!forward && !backward) return;
    event.preventDefault();
    const nextIndex =
      (index + (forward ? 1 : -1) + tabOrder.length) % tabOrder.length;
    selectTab(tabOrder[nextIndex], true);
  }

  function movePoint(index: number, delta: number) {
    const next = Math.min(Math.max(index + delta, 0), points.length - 1);
    setActiveIndex(next);
    pointRefs.current[next]?.focus();
  }

  // 自适应纵轴（保留合理上下余量，避免 80–90 飘在 0–100 空海顶端）
  const rawScores = points.map((p) => p.percentage);
  const minSample = rawScores.length ? Math.min(...rawScores) : 0;
  const maxSample = rawScores.length ? Math.max(...rawScores) : 100;
  const refAvg =
    typeof courseAverage === "number"
      ? courseAverage
      : rawScores.length
        ? Number(
            (
              rawScores.reduce((sum, v) => sum + v, 0) / rawScores.length
            ).toFixed(1),
          )
        : null;
  const yMin =
    points.length >= 3
      ? Math.max(
          0,
          Math.floor(
            (Math.min(minSample, refAvg ?? minSample) - 10) / 10,
          ) * 10,
        )
      : 0;
  const yMax =
    points.length >= 3
      ? Math.min(
          100,
          Math.ceil((Math.max(maxSample, refAvg ?? maxSample) + 6) / 10) * 10,
        )
      : 100;
  const ySpan = Math.max(20, yMax - yMin);
  const yTicks = [yMin, Math.round((yMin + yMax) / 2), yMax];

  const left = 40;
  const right = 18;
  const topPad = 24;
  const bottomY = 160;
  const plotH = bottomY - topPad;
  const width = Math.max(540, left + points.length * 94 + right);
  const plotWidth = width - left - right;
  const xs = points.map(
    (_, index) => left + ((index + 0.5) * plotWidth) / points.length,
  );
  const y = (value: number) =>
    bottomY - ((Math.max(yMin, Math.min(yMax, value)) - yMin) / ySpan) * plotH;
  const path = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${xs[index]},${y(point.percentage)}`,
    )
    .join(" ");

  const stripTotal = status.total;
  const percent = (value: number) =>
    stripTotal ? `${(value / stripTotal) * 100}%` : "0%";

  const syncedAction = actionHrefs
    ? tab === "assignment"
      ? { label: "作业记录", href: actionHrefs.assignment }
      : tab === "exam"
        ? { label: "考试记录", href: actionHrefs.exam }
        : tab === "practice"
          ? { label: "自主练习", href: actionHrefs.practice }
          : { label: "全部任务", href: actionHrefs.all }
    : null;

  const emptyState = (
    <div className="mt-3 flex min-h-44 flex-1 flex-col items-center justify-center rounded-xl bg-slate-50/80 px-5 text-center">
      <p className="text-sm font-medium text-slate-600">
        {emptyCopy[tab].title}
      </p>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        {emptyCopy[tab].description}
      </p>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* 卡片标题 + 随统计口径动态联动的右上按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-bold text-slate-900">
          {tab === "practice" ? "自主练习正确率" : "成绩走势"}
        </h2>
        {syncedAction ? (
          <Link
            href={syncedAction.href}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800 transition hover:bg-sky-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
          >
            {syncedAction.label}
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="学习记录统计口径"
          className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1"
        >
          {tabOrder.map((key, index) => {
            const selected = key === tab;
            return (
              <button
                key={key}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(key)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                  selected
                    ? "bg-white text-sky-900 shadow-xs"
                    : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                }`}
              >
                {tabLabels[key]}
                <span className="font-normal text-slate-400 tabular-nums">
                  {countFor(key)}
                </span>
              </button>
            );
          })}
        </div>
        {tab === "practice" ? (
          <span className="text-xs text-slate-500">
            本课程最近 8 个练习日的正确率，不计入课程成绩
          </span>
        ) : null}
      </div>

      {tab === "practice" ? (
        practice.length ? (
          <PracticeChart days={practice} href={practiceHref} />
        ) : (
          emptyState
        )
      ) : points.length === 0 ? (
        emptyState
      ) : points.length === 1 ? (
        <div className="mt-3 flex flex-1 flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/60 p-5">
          <div>
            <p className="text-xs font-medium text-slate-500">
              最近一次已公布成绩
            </p>
            <p className="mt-1.5 text-sm font-semibold [overflow-wrap:anywhere] break-words text-slate-900">
              {withKind(points[0].kind, points[0].title)}
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1.5">
              <p className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                {points[0].percentage}
                <span className="ml-1 text-sm font-medium text-slate-600">
                  分
                </span>
              </p>
              {points[0].submittedAt ? (
                <p className="text-xs text-slate-500 tabular-nums">
                  {points[0].submittedAt.toLocaleDateString("zh-CN")} 提交
                </p>
              ) : null}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-600 to-sky-400"
                style={{ width: `${Math.max(2, points[0].percentage)}%` }}
              />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-3">
            <p className="text-xs text-slate-500">
              只有 1 项已公布成绩，累积至 3 项自动展示走势曲线。
            </p>
            <Link
              className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-sky-50 px-3 text-xs font-semibold text-sky-900 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              href={points[0].href}
            >
              查看成绩与教师反馈
            </Link>
          </div>
        </div>
      ) : points.length === 2 ? (
        // 仅 2 项成绩：饱满横向对比进度条卡，告别孤单 2 点斜线
        <div className="mt-3 flex flex-1 flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-slate-200 pb-2.5 text-xs text-slate-500">
            <span>
              当前共 <strong className="text-slate-900">2</strong> 项成绩 · 均分{" "}
              <strong className="text-sm text-sky-700 tabular-nums">
                {Number(
                  ((points[0].percentage + points[1].percentage) / 2).toFixed(
                    1,
                  ),
                )}
              </strong>
            </span>
            {(() => {
              const delta = Number(
                (points[1].percentage - points[0].percentage).toFixed(1),
              );
              return (
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold tabular-nums ${
                    delta >= 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-700"
                  }`}
                >
                  较上次 {delta >= 0 ? "+" : ""}
                  {delta} 分
                </span>
              );
            })()}
          </div>
          <div className="space-y-2.5">
            {[...points].reverse().map((point) => {
              const isExam = point.kind !== "ASSIGNMENT";
              return (
                <Link
                  key={point.id}
                  href={point.href}
                  className="block rounded-xl border border-slate-200/80 bg-white px-4 py-3 transition hover:border-sky-300"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-semibold text-slate-900">
                      {withKind(point.kind, point.title)}
                    </span>
                    <span
                      className={`shrink-0 text-sm font-extrabold tabular-nums ${
                        isExam ? "text-violet-700" : "text-sky-700"
                      }`}
                    >
                      {point.percentage} 分
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/80">
                    <div
                      className={`h-full rounded-full ${
                        isExam
                          ? "bg-gradient-to-r from-violet-600 to-violet-400"
                          : "bg-gradient-to-r from-sky-600 to-sky-400"
                      }`}
                      style={{ width: `${Math.max(2, point.percentage)}%` }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      ) : (
        <figure className="mt-3 flex min-w-0 flex-1 flex-col">
          <div
            role="region"
            aria-label="成绩趋势图，可横向滚动"
            tabIndex={0}
            className="flex items-center overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-sky-700"
          >
            <div
              className="w-full"
              style={{
                minWidth: Math.max(340, left + points.length * 76 + right),
              }}
            >
              <svg
                viewBox={`0 0 ${width} 176`}
                className="block w-full"
                role="img"
                aria-label={`${tabLabels[tab]}趋势图，共 ${points.length} 项，按百分制展示`}
              >
                <title>{`${tabLabels[tab]}变化`}</title>
                <desc>
                  {points
                    .map((point) => `${point.title}：${point.percentage}分`)
                    .join("；")}
                </desc>
                {yTicks.map((value) => (
                  <g key={value}>
                    <line
                      x1={left}
                      y1={y(value)}
                      x2={width - right}
                      y2={y(value)}
                      stroke="#e2e8f0"
                      strokeDasharray="4 5"
                    />
                    <text
                      x={left - 8}
                      y={y(value) + 4}
                      textAnchor="end"
                      fill="#64748b"
                      fontSize="11"
                    >
                      {value}
                    </text>
                  </g>
                ))}
                {refAvg !== null && (
                  <g>
                    <line
                      x1={left}
                      y1={y(refAvg)}
                      x2={width - right}
                      y2={y(refAvg)}
                      stroke="#0f766e"
                      strokeWidth="1.2"
                      strokeDasharray="5 4"
                      opacity="0.7"
                    />
                    <text
                      x={width - right}
                      y={Math.max(12, y(refAvg) - 5)}
                      textAnchor="end"
                      fill="#0f766e"
                      fontSize="10.5"
                      fontWeight="700"
                    >
                      均分 {refAvg}
                    </text>
                  </g>
                )}
                <defs>
                  <linearGradient
                    id={`student-score-area-${tab}`}
                    x1="0"
                    x2="0"
                    y1="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor="#0284c7" stopOpacity="0.22" />
                    <stop
                      offset="100%"
                      stopColor="#0284c7"
                      stopOpacity="0.01"
                    />
                  </linearGradient>
                </defs>
                <path
                  d={`${path} L${xs[xs.length - 1]},${bottomY} L${xs[0]},${bottomY} Z`}
                  fill={`url(#student-score-area-${tab})`}
                />
                <path
                  key={`line-${tab}`}
                  data-chart-motion="true"
                  d={path}
                  fill="none"
                  pathLength={1}
                  stroke="#0284c7"
                  strokeDasharray={1}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  style={{
                    animation:
                      "chartLineDraw 850ms cubic-bezier(0.22, 1, 0.36, 1) both",
                  }}
                />
                {points.map((point, index) => {
                  const labelY = y(point.percentage) - 11;
                  const placed =
                    labelY < 14 ? y(point.percentage) + 18 : labelY;
                  const isExam = point.kind !== "ASSIGNMENT";
                  return (
                    <g
                      key={point.id}
                      ref={(node) => {
                        pointRefs.current[index] = node;
                      }}
                      role="button"
                      tabIndex={
                        activeIndex === index ||
                        (activeIndex === null && index === 0)
                          ? 0
                          : -1
                      }
                      aria-label={`${shortKindLabel(point.kind)} ${point.title}，${point.percentage} 分，查看详情`}
                      onMouseEnter={() => setActiveIndex(index)}
                      onFocus={() => setActiveIndex(index)}
                      onClick={() => {
                        setActiveIndex(index);
                        highlightTableRow(point.id);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowRight") {
                          event.preventDefault();
                          movePoint(index, 1);
                        } else if (event.key === "ArrowLeft") {
                          event.preventDefault();
                          movePoint(index, -1);
                        } else if (event.key === "Home") {
                          event.preventDefault();
                          movePoint(index, -index);
                        } else if (event.key === "End") {
                          event.preventDefault();
                          movePoint(index, points.length - 1 - index);
                        }
                      }}
                      className="cursor-pointer focus-visible:outline-none"
                    >
                      {activeIndex === index && (
                        <circle
                          cx={xs[index]}
                          cy={y(point.percentage)}
                          r="9"
                          fill="none"
                          stroke="#0369a1"
                          strokeWidth="1.5"
                          strokeOpacity="0.45"
                        />
                      )}
                      {isExam ? (
                        <path
                          data-chart-motion="true"
                          d={`M${xs[index]},${y(point.percentage) - 5} l5,5 l-5,5 l-5,-5 Z`}
                          fill="white"
                          stroke="#7c3aed"
                          strokeWidth="2.5"
                        />
                      ) : (
                        <circle
                          data-chart-motion="true"
                          cx={xs[index]}
                          cy={y(point.percentage)}
                          r="4.5"
                          fill="white"
                          stroke="#0284c7"
                          strokeWidth="2.5"
                        />
                      )}
                      <text
                        x={xs[index]}
                        y={placed}
                        textAnchor="middle"
                        fill="#0369a1"
                        fontSize="11.5"
                        fontWeight="700"
                      >
                        {point.percentage}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <ol
                aria-label="横轴任务名称"
                className="grid pb-1 text-center text-[11px] leading-4 text-slate-500"
                style={{
                  gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`,
                  paddingInline: `${(left / width) * 100}% ${(right / width) * 100}%`,
                }}
              >
                {points.map((point) => (
                  <li
                    key={point.id}
                    className="min-w-0 px-1"
                    title={point.title}
                  >
                    <span className="line-clamp-1 [overflow-wrap:anywhere]">
                      {point.submittedAt
                        ? point.submittedAt.toLocaleDateString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                          })
                        : point.title}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          {active ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span className="min-w-0 truncate font-medium text-slate-800">
                {withKind(active.kind, active.title)}
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="font-bold text-slate-900 tabular-nums">
                  {active.percentage} 分
                </span>
                <Link
                  className="font-semibold text-sky-800 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                  href={active.href}
                >
                  查看详情
                </Link>
              </span>
            </div>
          ) : null}
          <ol className="sr-only">
            {points.map((point) => (
              <li key={`sr-${point.id}`}>
                {shortKindLabel(point.kind)} · {point.title}：{point.percentage}{" "}
                分
              </li>
            ))}
          </ol>
        </figure>
      )}

      {/* 精简任务状态进度条 */}
      <div className="mt-4 border-t border-slate-100 pt-3">
        {stripTotal ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
              <span>
                在线任务 {stripTotal} 项 · 已结束考试 {status.examEnded}{" "}
                场（已交卷 {status.examSubmitted} 场）
              </span>
              <span className="tabular-nums">
                已公布 {status.published} · 待公布 {status.awaiting} · 未提交{" "}
                {status.unsubmitted}
              </span>
            </div>
            <div
              className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100"
              role="img"
              aria-label={`在线任务 ${stripTotal} 项：已公布 ${status.published} 项，待公布 ${status.awaiting} 项，未提交 ${status.unsubmitted} 项`}
            >
              <div
                className="bg-sky-600"
                style={{ width: percent(status.published) }}
              />
              <div
                className="bg-indigo-300"
                style={{ width: percent(status.awaiting) }}
              />
              <div
                className="bg-slate-200"
                style={{ width: percent(status.unsubmitted) }}
              />
            </div>
          </>
        ) : (
          <p className="text-xs text-slate-500">
            已结束考试 {status.examEnded} 场（已交卷 {status.examSubmitted} 场）
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * 练习口径视图：
 * - ≤ 2 天：渲染饱满横向进度条卡，消除两根孤单细柱的空旷感；
 * - ≥ 3 天：渲染按天竖向柱状图。
 */
function PracticeChart({
  days,
  href,
}: {
  days: PracticePoint[];
  href: string;
}) {
  const answered = days.reduce((sum, day) => sum + day.answered, 0);
  const correct = days.reduce((sum, day) => sum + day.correct, 0);
  const overall = answered ? Math.round((correct / answered) * 100) : 0;

  if (days.length <= 2) {
    const delta =
      days.length === 2 ? days[1].rate - days[0].rate : null;
    return (
      <figure className="mt-3 flex min-w-0 flex-1 flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-slate-200 pb-2.5 text-xs text-slate-600">
          <span className="flex flex-wrap items-baseline gap-2">
            <span className="font-semibold text-slate-900 tabular-nums">
              合计 {answered} 道
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-bold text-teal-700 tabular-nums">
              正确率 {overall}%
            </span>
          </span>
          {delta !== null ? (
            <span
              className={`rounded-full px-2 py-0.5 font-semibold tabular-nums ${
                delta >= 0
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              }`}
            >
              较上次 {delta >= 0 ? "+" : ""}
              {delta}%
            </span>
          ) : (
            <Link
              href={href}
              className="font-semibold text-teal-700 hover:underline"
            >
              去练习 →
            </Link>
          )}
        </div>
        <div className="space-y-2.5">
          {[...days].reverse().map((day) => (
            <div
              key={day.id}
              className="rounded-xl border border-slate-200/80 bg-white px-4 py-3"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 tabular-nums">
                  {day.label}
                  <span className="ml-2 font-normal text-slate-500">
                    {day.answered} 题 · 答对 {day.correct} 题
                  </span>
                </span>
                <strong className="text-sm text-teal-700 tabular-nums">
                  {day.rate}%
                </strong>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-teal-600 to-teal-400"
                  style={{ width: `${Math.max(3, day.rate)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="text-[11px] leading-4 text-slate-500">
          只统计与本课程知识点相关的推荐练习与自主练习，不计入课程成绩。
        </p>
      </figure>
    );
  }

  const left = 40;
  const right = 16;
  const width = Math.max(540, left + days.length * 92 + right);
  const slot = (width - left - right) / days.length;
  const barWidth = Math.min(28, slot * 0.38);
  const y = (value: number) => 160 - value * 1.28;

  return (
    <figure className="mt-3 flex min-w-0 flex-1 flex-col">
      <div
        role="region"
        aria-label="练习正确率图，可横向滚动"
        tabIndex={0}
        className="flex items-center overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-sky-700"
      >
        <div
          className="w-full"
          style={{ minWidth: Math.max(340, left + days.length * 76 + right) }}
        >
          <svg
            viewBox={`0 0 ${width} 176`}
            className="block w-full"
            role="img"
            aria-label={`本课程最近 ${days.length} 个练习日正确率，共 ${answered} 道题，整体正确率 ${overall}%`}
          >
            <title>练习正确率</title>
            <desc>
              {days
                .map(
                  (day) =>
                    `${day.label}：${day.answered} 题，正确率 ${day.rate}%`,
                )
                .join("；")}
            </desc>
            {[0, 50, 100].map((value) => (
              <g key={value}>
                <line
                  x1={left}
                  y1={y(value)}
                  x2={width - right}
                  y2={y(value)}
                  stroke="#e2e8f0"
                  strokeDasharray="4 5"
                />
                <text
                  x={left - 8}
                  y={y(value) + 4}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="11"
                >
                  {value}
                </text>
              </g>
            ))}
            {days.map((day, index) => {
              const cx = left + (index + 0.5) * slot;
              const height = Math.max(2, day.rate * 1.28);
              return (
                <g key={day.id}>
                  <rect
                    x={cx - barWidth / 2}
                    y={160 - height}
                    width={barWidth}
                    height={height}
                    rx="5"
                    fill="#0d9488"
                    fillOpacity="0.88"
                  >
                    <title>{`${day.label}：${day.answered} 题，正确率 ${day.rate}%`}</title>
                  </rect>
                  <text
                    x={cx}
                    y={160 - height - 6}
                    textAnchor="middle"
                    fill="#0f766e"
                    fontSize="11.5"
                    fontWeight="700"
                  >
                    {day.rate}%
                  </text>
                </g>
              );
            })}
          </svg>
          <ol
            aria-label="横轴练习日期"
            className="grid pb-1 text-center text-[11px] leading-4 text-slate-600"
            style={{
              gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
              paddingInline: `${(left / width) * 100}% ${(right / width) * 100}%`,
            }}
          >
            {days.map((day) => (
              <li key={day.id} className="min-w-0 px-1 tabular-nums">
                {day.label} · {day.answered}题
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span>
          合计 {answered} 道 · 答对 {correct} 道 · 正确率{" "}
          <strong className="text-teal-700 tabular-nums">{overall}%</strong>
        </span>
        <Link
          className="font-semibold text-sky-800 underline underline-offset-2"
          href={href}
        >
          去练习
        </Link>
      </div>
      <p className="mt-1.5 text-[11px] leading-4 text-slate-500">
        只统计与本课程知识点相关的推荐练习与自主练习，不计入课程成绩。
      </p>
      <ol className="sr-only">
        {days.map((day) => (
          <li key={`sr-${day.id}`}>
            {day.label}：{day.answered} 题，正确率 {day.rate}%
          </li>
        ))}
      </ol>
    </figure>
  );
}
