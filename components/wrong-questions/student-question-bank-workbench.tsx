import type { QuestionType } from "@prisma/client";
import { ArrowRight, Bookmark, CheckCircle2, Sparkles } from "lucide-react";
import Link from "next/link";
import React from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { StudentWrongQuestionWorkbenchData } from "@/services/wrong-questions/service";

const QUESTION_TYPES: QuestionType[] = [
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "FILL_BLANK",
  "SHORT_ANSWER",
  "PYTHON_PROGRAMMING",
];

const TYPE_COLORS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "#0369a1",
  MULTIPLE_CHOICE: "#0284c7",
  TRUE_FALSE: "#0ea5e9",
  FILL_BLANK: "#38bdf8",
  SHORT_ANSWER: "#059669",
  PYTHON_PROGRAMMING: "#d97706",
};

export function StudentQuestionBankWorkbench({
  data,
}: {
  data: StudentWrongQuestionWorkbenchData;
}) {
  function listHref(params?: {
    type?: QuestionType;
    isMastered?: "all" | "false" | "true";
    courseId?: string;
  }) {
    const query = new URLSearchParams({ view: "list" });
    if (params?.isMastered) query.set("isMastered", params.isMastered);
    if (params?.type) query.set("type", params.type);
    if (params?.courseId) query.set("courseId", params.courseId);
    return `/student/wrong-questions?${query.toString()}`;
  }

  const total = data.total;
  const masteredPct = total > 0 ? Math.round((data.mastered / total) * 100) : 0;
  const unmasteredPct = total > 0 ? 100 - masteredPct : 0;

  const typeRows = QUESTION_TYPES.map((type) => {
    const bucket = data.typeCounts[type] ?? { total: 0, unmastered: 0 };
    return {
      type,
      label: QUESTION_TYPE_LABELS[type],
      count: bucket.total,
      unmastered: bucket.unmastered,
      color: TYPE_COLORS[type],
      pct: total > 0 ? ((bucket.total / total) * 100).toFixed(1) : "0.0",
    };
  });

  const maxTypeCount = Math.max(1, ...typeRows.map((row) => row.count));
  const topWeakType = [...typeRows].sort(
    (a, b) => b.unmastered - a.unmastered || b.count - a.count,
  )[0];

  return (
    <div className="space-y-4">
      {/* 顶部一体化数据汇总卡片：对标教师端题库工作台 */}
      <section
        aria-label="错题分类数据汇总"
        className="space-y-4 rounded-2xl border border-slate-900/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)] sm:px-6"
        data-chart-motion="true"
        style={{
          animation: "slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) both",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-baseline gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">累计错题总量</p>
              <p className="mt-1 flex items-baseline gap-1.5 text-3xl font-extrabold tracking-tight text-slate-950 tabular-nums">
                <AnimatedNumber value={total} />
                <span className="text-xs font-medium text-slate-500">道题</span>
              </p>
            </div>
            <Link
              className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
              href={listHref({ isMastered: "false" })}
            >
              待巩固 {data.unmastered} 道
            </Link>
            <Link
              className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
              href={listHref({ isMastered: "true" })}
            >
              已掌握 {data.mastered} 道 · 攻克率 {masteredPct}%
            </Link>
            {topWeakType && topWeakType.unmastered > 0 ? (
              <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700">
                高频薄弱：{topWeakType.label}（{topWeakType.unmastered}{" "}
                道待巩固）
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
              href="/student/wrong-questions?view=favorites"
            >
              <Bookmark aria-hidden="true" className="size-3.5" />
              我的收藏（{data.favoritesCount}）
            </Link>
            <Link
              className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition"
              href={listHref({ isMastered: "false" })}
            >
              进入错题列表
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>

        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold text-slate-800">
                按题型分类汇总
              </h2>
              <span className="text-xs text-slate-500">
                · 点击任意题型卡片直接进入对应错题列表
              </span>
            </div>
            {data.courses.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {data.courses.slice(0, 3).map((course) => (
                  <Link
                    key={course.id}
                    href={listHref({ courseId: course.id, isMastered: "all" })}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  >
                    {course.name} · {course.total} 题
                  </Link>
                ))}
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {typeRows.map((row) => (
              <Link
                key={row.type}
                href={listHref({ type: row.type, isMastered: "all" })}
                className="group rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-sky-300 hover:bg-sky-50/50"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-700">
                    {row.label}
                  </span>
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-1">
                  <strong className="text-2xl font-bold tracking-tight text-slate-950 tabular-nums">
                    <AnimatedNumber value={row.count} />
                  </strong>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {row.pct}%
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 tabular-nums">
                    待巩固 {row.unmastered}
                  </span>
                  <span className="font-medium text-sky-700 group-hover:underline">
                    查看 →
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 下方双图可视化驾驶舱：左侧攻克率环形图 + 右侧题型分布横向条形图 */}
      <div className="grid items-stretch gap-4 lg:grid-cols-[0.92fr_1.28fr]">
        <section
          aria-label="错题攻克结构"
          className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">错题攻克结构</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                已掌握与待巩固错题实时占比
              </p>
            </div>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
              攻克率 {masteredPct}%
            </span>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-5 py-1">
            <svg
              aria-label={`错题攻克环形图：已掌握 ${data.mastered} 题，待巩固 ${data.unmastered} 题`}
              className="size-36 shrink-0"
              role="img"
              viewBox="0 0 140 140"
            >
              <circle
                cx="70"
                cy="70"
                fill="none"
                r="52"
                stroke="#e2e8f0"
                strokeWidth="16"
              />
              {data.unmastered > 0 ? (
                <circle
                  cx="70"
                  cy="70"
                  fill="none"
                  pathLength="100"
                  r="52"
                  stroke="#f59e0b"
                  strokeDasharray={`${unmasteredPct} 100`}
                  strokeWidth="16"
                  transform="rotate(-90 70 70)"
                />
              ) : null}
              {data.mastered > 0 ? (
                <circle
                  cx="70"
                  cy="70"
                  data-chart-motion="true"
                  fill="none"
                  pathLength="100"
                  r="52"
                  stroke="#0d9488"
                  strokeDasharray={`${masteredPct} 100`}
                  strokeWidth="16"
                  style={{
                    animation:
                      "chartRingDraw 750ms cubic-bezier(0.22, 1, 0.36, 1) both",
                  }}
                  transform={`rotate(${unmasteredPct * 3.6 - 90} 70 70)`}
                />
              ) : null}
              <text
                fill="#0f172a"
                fontSize="22"
                fontWeight="700"
                textAnchor="middle"
                x="70"
                y="67"
              >
                {masteredPct}%
              </text>
              <text
                fill="#64748b"
                fontSize="11"
                fontWeight="500"
                textAnchor="middle"
                x="70"
                y="84"
              >
                已攻克比例
              </text>
            </svg>

            <div className="min-w-[160px] flex-1 space-y-2.5">
              <Link
                href={listHref({ isMastered: "false" })}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 transition hover:border-amber-300 hover:bg-amber-50/50"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span className="size-2.5 rounded-full bg-amber-500" />
                  待巩固错题
                </span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  {data.unmastered} 题
                </span>
              </Link>
              <Link
                href={listHref({ isMastered: "true" })}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 transition hover:border-emerald-300 hover:bg-emerald-50/50"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span className="size-2.5 rounded-full bg-teal-600" />
                  已掌握错题
                </span>
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  {data.mastered} 题
                </span>
              </Link>
              <Link
                href="/student/recommendations?view=generate"
                className="st-btn-cta bg-brand hover:bg-brand-strong flex items-center justify-between gap-2 rounded-xl border border-transparent px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles aria-hidden="true" className="size-3.5" />
                  按薄弱点生成巩固练习
                </span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>
        </section>

        <section
          aria-label="题型分布统计"
          className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-900/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">题型错题分布</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                各题型错题数量对比，点击行直接筛选对应题目
              </p>
            </div>
            {total === 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                暂无错题
              </span>
            ) : (
              <Link
                className="text-xs font-semibold text-sky-700 hover:underline"
                href={listHref({ isMastered: "all" })}
              >
                全部 {total} 题 →
              </Link>
            )}
          </div>

          <div className="space-y-3">
            {typeRows.map((row) => {
              const barPct =
                row.count > 0
                  ? Math.max(6, Math.round((row.count / maxTypeCount) * 100))
                  : 0;
              return (
                <Link
                  key={row.type}
                  href={listHref({ type: row.type, isMastered: "all" })}
                  className="group block space-y-1.5 rounded-lg px-1.5 py-1 transition hover:bg-slate-50"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 font-semibold text-slate-700 group-hover:text-sky-700">
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        style={{ backgroundColor: row.color }}
                      />
                      {row.label}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      <strong className="font-bold text-slate-900">
                        {row.count}
                      </strong>{" "}
                      题 · {row.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{
                        width: `${barPct}%`,
                        backgroundColor: row.color,
                      }}
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
