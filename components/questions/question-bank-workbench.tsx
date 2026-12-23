"use client";

import { ObjectiveCards } from "./objective-cards";
import type { QuestionType } from "@prisma/client";
import {
  ArrowRight,
  FileUp,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import React, { useRef, useState } from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { SystemSelect } from "@/components/ui/system-select";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { QuestionListResult } from "@/services/questions/types";

const questionTypes: QuestionType[] = [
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

export function QuestionBankWorkbench({
  result: initialResult,
  returnOriginParams,
  courses = [],
  selectedCourseId: initialCourseId = "",
}: {
  result: QuestionListResult;
  returnOriginParams: Record<string, string>;
  courses?: Array<{ id: string; name: string; term?: string }>;
  selectedCourseId?: string;
}) {
  const [selectedCourseId, setSelectedCourseId] = useState(initialCourseId);
  const [result, setResult] = useState<QuestionListResult>(initialResult);
  const [loading, setLoading] = useState(false);
  const [swapTick, setSwapTick] = useState(0);
  const cacheRef = useRef<Map<string, QuestionListResult>>(
    new Map([[initialCourseId, initialResult]]),
  );
  const abortRef = useRef<AbortController | null>(null);

  async function handleSelectCourse(nextCourseId: string) {
    if (nextCourseId === selectedCourseId) return;
    setSelectedCourseId(nextCourseId);

    // 同步 URL，刷新页面仍保留当前所选课程
    const url = new URL(window.location.href);
    url.searchParams.set("view", "workbench");
    if (nextCourseId) url.searchParams.set("courseId", nextCourseId);
    else url.searchParams.delete("courseId");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);

    const cached = cacheRef.current.get(nextCourseId);
    if (cached) {
      abortRef.current?.abort();
      setLoading(false);
      setResult(cached);
      setSwapTick((n) => n + 1);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const apiParams = new URLSearchParams({ summaryOnly: "1" });
      if (nextCourseId) apiParams.set("courseId", nextCourseId);
      const response = await fetch(
        `/api/teacher/questions?${apiParams.toString()}`,
        {
          method: "GET",
          signal: controller.signal,
          headers: { Accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as {
        success?: boolean;
        data?: QuestionListResult;
      };
      if (!controller.signal.aborted && payload.success && payload.data) {
        cacheRef.current.set(nextCourseId, payload.data);
        setResult(payload.data);
        setSwapTick((n) => n + 1);
      }
    } catch (error) {
      if ((error as { name?: string })?.name !== "AbortError") {
        window.location.assign(`${url.pathname}${url.search}`);
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const selectedCourseName = courses.find(
    (c) => c.id === selectedCourseId,
  )?.name;

  function manageHref(type?: QuestionType, origin?: "AI" | "MANUAL") {
    const params = new URLSearchParams({
      view: "manage",
      ...returnOriginParams,
    });
    if (selectedCourseId) params.set("courseId", selectedCourseId);
    if (origin) params.set("origin", origin);
    if (type) params.set("type", type);
    return `/teacher/questions?${params.toString()}`;
  }

  const total = result.pagination.total;
  const aiCount =
    (result.originCounts?.AI_GENERATED ?? 0) +
    (result.originCounts?.AI_ASSISTED ?? 0);
  const nonAiCount = result.originCounts?.MANUAL ?? 0;
  const originTotal = Math.max(1, aiCount + nonAiCount);
  const aiPct = Math.round((aiCount / originTotal) * 100);
  const manualPct = 100 - aiPct;

  const typeRows = questionTypes.map((type) => {
    const count = result.typeCounts?.[type] ?? 0;
    return {
      type,
      label: QUESTION_TYPE_LABELS[type],
      count,
      color: TYPE_COLORS[type],
      pct: total > 0 ? ((count / total) * 100).toFixed(1) : "0.0",
      pctInt: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  });

  const maxTypeCount = Math.max(1, ...typeRows.map((row) => row.count));
  const coveredTypeCount = typeRows.filter((row) => row.count > 0).length;
  const minTypeRow = [...typeRows].sort((a, b) => a.count - b.count)[0];

  return (
    <div className="space-y-4">
      {/* 顶部一体化卡片：左上角课程胶囊切换 + 右侧高频操作 + 数据汇总 */}
      <section
        aria-label="题库分类数据汇总"
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:px-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {courses.length > 0 ? (
              courses.length <= 4 ? (
                <div
                  aria-label="按课程切换题库工作台"
                  className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1"
                  role="tablist"
                >
                  <button
                    aria-selected={selectedCourseId === ""}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                      selectedCourseId === ""
                        ? "bg-white text-sky-800 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                    onClick={() => void handleSelectCourse("")}
                    role="tab"
                    type="button"
                  >
                    全部课程
                  </button>
                  {courses.map((course) => {
                    const active = selectedCourseId === course.id;
                    return (
                      <button
                        aria-selected={active}
                        className={`inline-flex max-w-[180px] items-center gap-1.5 truncate rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                          active
                            ? "bg-white text-sky-800 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                        key={course.id}
                        onClick={() => void handleSelectCourse(course.id)}
                        role="tab"
                        title={course.name}
                        type="button"
                      >
                        <span className="truncate">{course.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="w-56 shrink-0">
                  <SystemSelect
                    ariaLabel="按课程切换题库工作台"
                    disabled={loading}
                    onChange={(next) => void handleSelectCourse(next)}
                    options={[
                      { value: "", label: "全部课程" },
                      ...courses.map((c) => ({
                        value: c.id,
                        label: c.name,
                        sublabel: c.term,
                      })),
                    ]}
                    prefixLabel="课程"
                    value={selectedCourseId}
                  />
                </div>
              )
            ) : null}
            {loading ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700">
                <Loader2 aria-hidden="true" className="size-3 animate-spin" />
                切换中…
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link className="tt-btn-line" href="/teacher/questions/import">
              <FileUp className="size-3.5" aria-hidden="true" />
              批量导入
            </Link>
            <Link className="tt-btn-line" href={manageHref()}>
              <Pencil className="size-3.5" aria-hidden="true" />
              创建 / 编辑题目
            </Link>
            <Link className="tt-btn-ai" href="/teacher/questions/ai">
              <Sparkles className="size-3.5" aria-hidden="true" />
              AI 出题
            </Link>
            <Link className="tt-btn-cta" href="/teacher/questions/new">
              <Plus className="size-3.5" aria-hidden="true" />
              创建题目
            </Link>
            <Link className="tt-btn-line" href={manageHref()}>
              查看全部题目{" "}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div
          key={swapTick}
          className={`space-y-4 transition-all duration-200 ${
            loading ? "opacity-55" : "opacity-100"
          }`}
          style={{
            animation: "slStateSwap 220ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-xs font-medium text-slate-500">
                {selectedCourseName
                  ? `${selectedCourseName} · 题目总量`
                  : "全部课程 · 题目总量"}
              </span>
              <span className="flex items-baseline gap-1 text-3xl font-bold tracking-tight text-slate-950 tabular-nums">
                <AnimatedNumber value={total} />
                <span className="text-xs font-medium text-slate-500">
                  道题目
                </span>
              </span>
              <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
                已覆盖 {coveredTypeCount}/{questionTypes.length} 种题型
              </span>
              {total > 0 && minTypeRow ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  {minTypeRow.count === 0
                    ? `${minTypeRow.label}尚未覆盖 · 建议补充`
                    : `${minTypeRow.label}仅 ${minTypeRow.count} 道 · 建议补充`}
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              <Link
                href={manageHref(undefined, "AI")}
                className="hover:underline"
              >
                AI 生成 <strong className="text-violet-700">{aiCount}</strong>{" "}
                题
              </Link>{" "}
              ·{" "}
              <Link
                href={manageHref(undefined, "MANUAL")}
                className="hover:underline"
              >
                人工创建/导入{" "}
                <strong className="text-slate-900">{nonAiCount}</strong> 题
              </Link>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            {typeRows.map((row) => (
              <Link
                key={row.type}
                href={manageHref(row.type)}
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
                <div className="mt-1 text-[11px] font-medium text-sky-700 group-hover:underline">
                  查看题目 →
                </div>
              </Link>
            ))}
          </div>
          <ObjectiveCards
            courses={result.objectiveCourses ?? []}
            origin={returnOriginParams}
            selectedCourseId={selectedCourseId}
          />
        </div>
      </section>

      {/* 下方双图驾驶舱：左侧来源结构环形图 + 右侧题型分布条形图 */}
      <div className="grid items-stretch gap-4 lg:grid-cols-[0.92fr_1.28fr]">
        <section
          aria-label="题目来源结构"
          className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">题目来源结构</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                AI 辅助入库与人工创建导入占比
              </p>
            </div>
            <span className="rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700 tabular-nums">
              AI 占比 {aiPct}%
            </span>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-5 py-1">
            <svg
              aria-label={`题目来源环形图：AI 生成 ${aiCount} 题，非 AI 生成 ${nonAiCount} 题`}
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
              {nonAiCount > 0 ? (
                <circle
                  cx="70"
                  cy="70"
                  fill="none"
                  pathLength="100"
                  r="52"
                  stroke="#0369a1"
                  strokeDasharray={`${manualPct} 100`}
                  strokeWidth="16"
                  transform="rotate(-90 70 70)"
                />
              ) : null}
              {aiCount > 0 ? (
                <circle
                  cx="70"
                  cy="70"
                  data-chart-motion="true"
                  fill="none"
                  pathLength="100"
                  r="52"
                  stroke="#7c3aed"
                  strokeDasharray={`${aiPct} 100`}
                  strokeWidth="16"
                  style={{
                    animation:
                      "chartRingDraw 750ms cubic-bezier(0.22, 1, 0.36, 1) both",
                  }}
                  transform={`rotate(${manualPct * 3.6 - 90} 70 70)`}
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
                {total}
              </text>
              <text
                fill="#64748b"
                fontSize="11"
                textAnchor="middle"
                x="70"
                y="85"
              >
                总题数
              </text>
            </svg>

            <div className="flex min-w-44 flex-1 flex-col gap-2.5 text-xs">
              <Link
                href={manageHref(undefined, "AI")}
                className="rounded-xl border border-violet-200 bg-violet-50/75 p-3 transition hover:border-violet-400 hover:bg-violet-100"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-violet-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    AI 生成题目
                  </span>
                  <span className="tabular-nums">
                    <AnimatedNumber value={aiCount} /> 题 ({aiPct}%)
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-violet-700">
                  含 AI 生成与 AI 辅助并已入库的题目
                </p>
              </Link>
              <Link
                href={manageHref(undefined, "MANUAL")}
                className="rounded-xl border border-slate-200 bg-slate-50/75 p-3 transition hover:border-sky-400 hover:bg-sky-50"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Pencil className="size-3.5" aria-hidden="true" />非 AI
                    生成题目
                  </span>
                  <span className="tabular-nums">
                    <AnimatedNumber value={nonAiCount} /> 题 ({manualPct}%)
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  人工创建或通过 Excel / Word 导入
                </p>
              </Link>
            </div>
          </div>

          <Link
            href="/teacher/questions/ai"
            className="group flex flex-wrap items-center justify-between gap-3 rounded-xl bg-linear-to-br from-violet-700 to-indigo-700 p-4 text-white transition hover:brightness-110"
          >
            <div className="min-w-44 flex-1">
              <strong className="block text-sm font-semibold text-white">
                想快速扩充题库？
              </strong>
              <p className="mt-1 text-xs leading-5 text-violet-100">
                按课程内容生成候选题，逐题审核后再入库。
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-sm font-bold text-violet-800">
              <Sparkles className="size-4" aria-hidden="true" />
              立即 AI 出题
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </Link>
        </section>

        <section
          aria-labelledby="question-type-heading"
          className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h2
                className="text-sm font-bold text-slate-900"
                id="question-type-heading"
              >
                题型分布与题量对比
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                横向对比各类题量，点击任意条形直达题目列表
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              按题型统计
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-center gap-2">
            {typeRows.map((row, idx) => {
              const barWidth =
                row.count > 0
                  ? Math.max(4, Math.round((row.count / maxTypeCount) * 100))
                  : 0;
              return (
                <Link
                  key={row.type}
                  href={manageHref(row.type)}
                  className="group grid grid-cols-[6.75rem_minmax(0,1fr)_5.75rem_1rem] items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/75 px-3 py-2 text-xs transition hover:border-sky-300 hover:bg-sky-50/60"
                >
                  <span className="truncate font-semibold text-slate-800">
                    {row.label}
                  </span>
                  <span className="h-2.5 overflow-hidden rounded-full bg-slate-200/80">
                    {barWidth > 0 ? (
                      <span
                        data-chart-motion="true"
                        className="block h-full rounded-full"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: row.color,
                          transformOrigin: "left",
                          animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
                        }}
                      />
                    ) : null}
                  </span>
                  <span className="text-right text-slate-700 tabular-nums">
                    <strong className="font-bold text-slate-900">
                      <AnimatedNumber value={row.count} />
                    </strong>{" "}
                    题 · {row.pctInt}%
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-sky-700"
                  />
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
