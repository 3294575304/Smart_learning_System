"use client";

import { ArrowRight, ArrowUpRight, HelpCircle } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { StudentPageLink } from "@/components/dashboard/student-page-link";

export interface WeakConceptChip {
  key: string;
  conceptId: string | null;
  name: string;
  masteryScore: number | null;
}

const actionBtn =
  "inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

function segmentFlex(count: number, total: number): number {
  if (count <= 0 || total <= 0) return 0;
  // 让极小占比（如 1/57）在进度条上依然清晰可见，同时保持直观比例
  const rawPercent = (count / total) * 100;
  return Math.max(rawPercent, 3.5);
}

export function CourseMasteryOverviewCard({
  totalConcepts,
  masteredCount,
  needsConsolidateCount,
  insufficientCount,
  notEvaluatedCount,
  weakConcepts,
  chaptersHref,
  analyticsHref,
  practiceBase,
  readOnly,
}: {
  totalConcepts: number;
  masteredCount: number;
  needsConsolidateCount: number;
  insufficientCount: number;
  notEvaluatedCount: number;
  weakConcepts: WeakConceptChip[];
  chaptersHref: string;
  analyticsHref: string;
  practiceBase: string | null;
  readOnly: boolean;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!helpOpen) return;
    const onDown = (event: MouseEvent) => {
      if (helpRef.current && !helpRef.current.contains(event.target as Node)) {
        setHelpOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHelpOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [helpOpen]);

  const evaluatedCount = masteredCount + needsConsolidateCount;
  const visibleWeak = weakConcepts.slice(0, 6);
  const hiddenWeakCount = Math.max(0, weakConcepts.length - visibleWeak.length);

  const mWeight = segmentFlex(masteredCount, totalConcepts);
  const wWeight = segmentFlex(needsConsolidateCount, totalConcepts);
  const iWeight = segmentFlex(insufficientCount, totalConcepts);
  const remainingWeight = Math.max(
    0,
    100 - mWeight - wWeight - iWeight,
  );

  return (
    <section
      className="min-w-0 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-5"
      aria-labelledby="course-mastery"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3
              className="text-[15px] font-bold text-slate-900"
              id="course-mastery"
            >
              我的知识掌握
            </h3>
            <div ref={helpRef} className="relative inline-flex">
              <button
                type="button"
                aria-expanded={helpOpen}
                aria-label="查看知识掌握评估规则"
                onClick={() => setHelpOpen((prev) => !prev)}
                className="inline-flex size-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-sky-700"
              >
                <HelpCircle aria-hidden="true" className="size-4" />
              </button>
              {helpOpen && (
                <div
                  role="tooltip"
                  className="absolute top-7 left-0 z-30 w-72 rounded-xl bg-slate-900 px-3.5 py-3 text-xs leading-relaxed text-slate-100 shadow-lg"
                >
                  <p className="font-semibold text-white">如何判断“已掌握”？</p>
                  <p className="mt-1 text-slate-300">
                    每个知识点通过作业、考试或练习累计做满{" "}
                    <strong className="text-white">3 道题</strong>{" "}
                    后自动算出掌握度；达到{" "}
                    <strong className="text-emerald-300">80%</strong>{" "}
                    即为已掌握，低于 80% 会归入「需巩固」。
                  </p>
                </div>
              )}
            </div>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {totalConcepts > 0
              ? `全课共 ${totalConcepts} 个知识点，当前已评估 ${evaluatedCount} 个`
              : "本课程暂未发布知识点结构"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StudentPageLink className={actionBtn} href={chaptersHref}>
            章节详情
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </StudentPageLink>
          <StudentPageLink className={actionBtn} href={analyticsHref}>
            我的学习分析
            <ArrowUpRight aria-hidden="true" className="size-4" />
          </StudentPageLink>
        </div>
      </header>

      {totalConcepts > 0 ? (
        <div className="mt-4 space-y-3.5">
          {/* 4 格大白话状态卡片（四项总和 === 全课知识点总数） */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div
              className={`rounded-xl border px-3.5 py-3 ${
                masteredCount > 0
                  ? "border-emerald-200/80 bg-gradient-to-b from-emerald-50/60 to-white"
                  : "border-slate-200/80 bg-white"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-emerald-600"
                />
                已掌握
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-2xl leading-none font-extrabold text-emerald-700 tabular-nums">
                {masteredCount}
                <span className="text-xs font-medium text-slate-400">个</span>
              </div>
              <p className="mt-1.5 text-[11.5px] text-slate-500">
                掌握度已达 80%
              </p>
            </div>

            <div
              className={`rounded-xl border px-3.5 py-3 ${
                needsConsolidateCount > 0
                  ? "border-amber-200/90 bg-gradient-to-b from-amber-50/70 to-white"
                  : "border-slate-200/80 bg-white"
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-amber-500"
                />
                需巩固
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-2xl leading-none font-extrabold text-amber-700 tabular-nums">
                {needsConsolidateCount}
                <span className="text-xs font-medium text-slate-400">个</span>
              </div>
              <p className="mt-1.5 text-[11.5px] text-slate-500">
                低于 80%，优先练习
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-sky-500"
                />
                做题较少
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-2xl leading-none font-extrabold text-sky-700 tabular-nums">
                {insufficientCount}
                <span className="text-xs font-medium text-slate-400">个</span>
              </div>
              <p className="mt-1.5 text-[11.5px] text-slate-500">
                再练几题即可出评估
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full bg-slate-300"
                />
                暂未测过
              </div>
              <div className="mt-1.5 flex items-baseline gap-1 text-2xl leading-none font-extrabold text-slate-500 tabular-nums">
                {notEvaluatedCount}
                <span className="text-xs font-medium text-slate-400">个</span>
              </div>
              <p className="mt-1.5 text-[11.5px] text-slate-500">
                随后续作业与练习解锁
              </p>
            </div>
          </div>

          {/* 单条统一占比进度条 */}
          <div
            role="img"
            aria-label={`共 ${totalConcepts} 个知识点：已掌握 ${masteredCount} 个，需巩固 ${needsConsolidateCount} 个，做题较少 ${insufficientCount} 个，暂未测过 ${notEvaluatedCount} 个`}
            className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-slate-200/90"
          >
            {mWeight > 0 && (
              <span
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${mWeight}%` }}
              />
            )}
            {wWeight > 0 && (
              <span
                className="h-full rounded-full bg-amber-500 transition-all duration-300"
                style={{ width: `${wWeight}%` }}
              />
            )}
            {iWeight > 0 && (
              <span
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{ width: `${iWeight}%` }}
              />
            )}
            {remainingWeight > 0 && (
              <span
                className="h-full bg-transparent"
                style={{ width: `${remainingWeight}%` }}
              />
            )}
          </div>

          {/* 底部行动区：直接点名需巩固知识点并支持一键去练 */}
          {visibleWeak.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-3">
              <span className="text-xs font-bold text-slate-700">
                需优先巩固：
              </span>
              {visibleWeak.map((item) => {
                const targetHref =
                  !readOnly && practiceBase && item.conceptId
                    ? `${practiceBase}&conceptId=${encodeURIComponent(item.conceptId)}`
                    : chaptersHref;
                return (
                  <StudentPageLink
                    key={item.key}
                    href={targetHref}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 transition hover:-translate-y-0.5 hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-sky-700"
                  >
                    <span className="max-w-[16rem] truncate">{item.name}</span>
                    {item.masteryScore !== null && (
                      <span className="tabular-nums opacity-80">
                        · {Math.round(item.masteryScore)}%
                      </span>
                    )}
                    <ArrowRight aria-hidden="true" className="size-3 shrink-0" />
                  </StudentPageLink>
                );
              })}
              {hiddenWeakCount > 0 && (
                <StudentPageLink
                  href={chaptersHref}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                >
                  其余 {hiddenWeakCount} 个 →
                </StudentPageLink>
              )}
            </div>
          ) : evaluatedCount > 0 ? (
            <p className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              当前已评估的 {evaluatedCount} 个知识点均已达到掌握标准，可继续通过作业与练习解锁其余章节。
            </p>
          ) : (
            <p className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs text-slate-500">
              完成本课程的作业、考试或自主练习后，系统会自动评估每个知识点的掌握状态。
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
