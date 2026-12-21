"use client";
import { retainReviewOrigin } from "@/services/wrong-questions/filter-url";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { SystemSelect } from "@/components/ui/system-select";
import { withStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import { QuestionType } from "@prisma/client";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";
import type { WrongQuestionListQuery } from "@/services/wrong-questions/schemas";
import type { WrongQuestionListResult } from "@/services/wrong-questions/types";
import { wrongQuestionFilterUrl } from "@/services/wrong-questions/filter-url";

interface Props {
  origin?: string;
  query: WrongQuestionListQuery;
  filterOptions: WrongQuestionListResult["filterOptions"];
  chapters?: Array<{ id: string; name: string }>;
  total?: number;
  counts?: WrongQuestionListResult["summary"];
  analysisReturn?: string;
}

const MASTERY_SEGMENTS = [
  { value: "all", label: "全部" },
  { value: "false", label: "待巩固" },
  { value: "true", label: "已掌握" },
] as const;

const RECENT_DAY_CHIPS = [
  { value: "", label: "全部时间" },
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
] as const;

export function WrongQuestionFilters({
  origin,
  query,
  filterOptions,
  chapters = [],
  counts,
  analysisReturn,
}: Props) {
  const hasAdvanced = Boolean(
    query.type ||
    query.chapterId ||
    query.knowledgePointId ||
    query.recentDays ||
    query.classroomId,
  );
  const [delta, setDelta] = useState(0);
  useEffect(() => {
    const update = (event: Event) =>
      setDelta((event as CustomEvent<number>).detail);
    window.addEventListener("study-mastery-delta", update);
    return () => window.removeEventListener("study-mastery-delta", update);
  }, []);
  const [pending, setPending] = useState(false);
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [moreOpen, setMoreOpen] = useState(hasAdvanced);

  useEffect(() => {
    setKeyword(query.keyword ?? "");
    setDraft({});
    setPending(false);
  }, [query]);

  function value(name: keyof WrongQuestionListQuery) {
    return (
      draft[name] ??
      (name === "isMastered" && query.isMastered === undefined
        ? "all"
        : String(query[name] ?? ""))
    );
  }

  function update(name: keyof WrongQuestionListQuery, next: string) {
    if (pending) return;
    setDraft({ ...draft, [name]: next });
    setPending(true);
    window.location.assign(
      withStudentAnalysisReturn(
        retainReviewOrigin(
          wrongQuestionFilterUrl(query, name, next, keyword),
          origin,
        ),
        analysisReturn,
      ),
    );
  }

  const courseOptions = [
    { value: "", label: "全部课程" },
    ...filterOptions.courses
      .filter((c) => c.id !== "LEGACY")
      .map((c) => ({ value: c.id, label: c.name })),
  ];

  const active = Boolean(
    query.source ||
    query.keyword ||
    query.courseId ||
    query.type ||
    query.chapterId ||
    query.knowledgePointId ||
    query.recentDays ||
    query.classroomId,
  );

  const currentMastery = value("isMastered");
  const currentType = value("type");
  const currentRecent = value("recentDays");
  const currentChapter = value("chapterId");
  const currentConcept = value("knowledgePointId");

  return (
    <section
      aria-label="错题筛选"
      aria-busy={pending}
      className="st-review-filter st-study-filter rounded-2xl border border-slate-900/[0.08] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
    >
      <fieldset disabled={pending} className="space-y-3 disabled:opacity-70">
        {/* 主工具栏：掌握状态分段 + 课程/来源选择 + 搜索 + 更多筛选 */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            aria-label="掌握状态"
            className="inline-flex shrink-0 items-center rounded-xl bg-slate-100 p-1"
            role="group"
          >
            {MASTERY_SEGMENTS.map((seg) => {
              const selected = currentMastery === seg.value;
              return (
                <button
                  key={seg.value}
                  aria-pressed={selected}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    selected
                      ? "bg-white text-sky-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  onClick={() => {
                    if (!selected) update("isMastered", seg.value);
                  }}
                  type="button"
                >
                  {seg.label}
                  {counts &&
                    " " +
                      (seg.value === "all"
                        ? counts.total
                        : seg.value === "true"
                          ? counts.mastered + delta
                          : counts.unmastered - delta)}
                </button>
              );
            })}
          </div>

          <div className="w-full shrink-0 sm:w-48">
            <SystemSelect
              ariaLabel="课程"
              disabled={pending}
              name="courseId"
              onChange={(next) => update("courseId", next)}
              options={courseOptions}
              prefixLabel="课程"
              value={value("courseId")}
            />
          </div>

          <div className="w-full shrink-0 sm:w-40">
            <SystemSelect
              ariaLabel="来源"
              name="source"
              disabled={pending}
              value={value("source")}
              onChange={(next) => update("source", next)}
              options={[
                { value: "", label: "全部来源" },
                { value: "assignment", label: "课程作业" },
                { value: "exam", label: "课程考试" },
                { value: "practice", label: "自主练习" },
                { value: "recommended", label: "推荐练习" },
              ]}
            />
          </div>

          <form
            className="flex min-w-[220px] flex-1 items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              update("keyword", keyword.trim());
            }}
          >
            <input
              aria-label="关键词"
              className="h-9 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15"
              maxLength={120}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索题目标题或内容..."
            />
            <button className="study-btn shrink-0" type="submit">
              搜索
            </button>
          </form>

          <button
            aria-expanded={moreOpen}
            className="study-btn shrink-0"
            data-active={moreOpen || hasAdvanced}
            onClick={() => setMoreOpen((open) => !open)}
            type="button"
          >
            <SlidersHorizontal aria-hidden="true" className="size-3.5" />
            {moreOpen ? "收起筛选" : "更多筛选"}
          </button>

          {active ? (
            <Link
              className="inline-flex h-9 shrink-0 items-center rounded-xl px-2.5 text-xs font-medium text-sky-700 transition hover:bg-sky-50"
              href={withStudentAnalysisReturn(
                retainReviewOrigin(
                  "/student/wrong-questions?view=list",
                  origin,
                ),
                analysisReturn,
              )}
            >
              重置
            </Link>
          ) : null}
          <RefreshFeedback active={pending} />
        </div>

        {/* 展开区：用快捷胶囊替代多个下拉框 */}
        {moreOpen ? (
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-slate-400">
                题型
              </span>
              <button
                className={`rounded-full border px-3 py-1 text-xs transition ${
                  currentType === ""
                    ? "border-sky-700 bg-sky-700 font-semibold text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                }`}
                onClick={() => {
                  if (currentType !== "") update("type", "");
                }}
                type="button"
              >
                全部题型
              </button>
              {Object.values(QuestionType).map((t) => {
                const selected = currentType === t;
                return (
                  <button
                    key={t}
                    className={`rounded-full border px-3 py-1 text-xs transition ${
                      selected
                        ? "border-sky-700 bg-sky-700 font-semibold text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                    }`}
                    onClick={() => update("type", selected ? "" : t)}
                    type="button"
                  >
                    {QUESTION_TYPE_LABELS[t]}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-slate-400">
                时间
              </span>
              {RECENT_DAY_CHIPS.map((chip) => {
                const selected = currentRecent === chip.value;
                return (
                  <button
                    key={chip.value || "all"}
                    className={`rounded-full border px-3 py-1 text-xs transition ${
                      selected
                        ? "border-sky-700 bg-sky-700 font-semibold text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                    }`}
                    onClick={() => {
                      if (!selected) update("recentDays", chip.value);
                    }}
                    type="button"
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            {query.courseId && chapters.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-400">
                  章节
                </span>
                <button
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    currentChapter === ""
                      ? "border-sky-700 bg-sky-700 font-semibold text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  }`}
                  onClick={() => {
                    if (currentChapter !== "") update("chapterId", "");
                  }}
                  type="button"
                >
                  全部章节
                </button>
                {chapters.map((c) => {
                  const selected = currentChapter === c.id;
                  return (
                    <button
                      key={c.id}
                      className={`rounded-full border px-3 py-1 text-xs transition ${
                        selected
                          ? "border-sky-700 bg-sky-700 font-semibold text-white"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                      }`}
                      onClick={() => update("chapterId", selected ? "" : c.id)}
                      type="button"
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {query.courseId && filterOptions.knowledgePoints.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-400">
                  知识点
                </span>
                <button
                  className={`rounded-full border px-3 py-1 text-xs transition ${
                    currentConcept === ""
                      ? "border-sky-700 bg-sky-700 font-semibold text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                  }`}
                  onClick={() => {
                    if (currentConcept !== "") update("knowledgePointId", "");
                  }}
                  type="button"
                >
                  全部知识点
                </button>
                {filterOptions.knowledgePoints.slice(0, 12).map((p) => {
                  const selected = currentConcept === p.id;
                  return (
                    <button
                      key={p.id}
                      className={`rounded-full border px-3 py-1 text-xs transition ${
                        selected
                          ? "border-sky-700 bg-sky-700 font-semibold text-white"
                          : "border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                      }`}
                      onClick={() =>
                        update("knowledgePointId", selected ? "" : p.id)
                      }
                      type="button"
                    >
                      {p.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </fieldset>
    </section>
  );
}
