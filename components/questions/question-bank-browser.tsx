"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";

import { PageIndex } from "@/components/dashboard/page-index";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionListWorkspace } from "@/components/questions/question-list-workspace";
import {
  questionListQuerySchema,
  type QuestionListQuery,
} from "@/services/questions/schemas";
import type { QuestionListResult } from "@/services/questions/types";

type CourseOption = React.ComponentProps<
  typeof QuestionFilters
>["courses"][number];

function buildPageHref(
  query: QuestionListQuery,
  page: number,
  returnOriginParams: Record<string, string>,
): string {
  const params = new URLSearchParams({
    view: "manage",
    page: String(page),
    pageSize: String(query.pageSize),
  });
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.origin) params.set("origin", query.origin);
  if (query.type) params.set("type", query.type);
  if (query.status) params.set("status", query.status);
  if (query.defaultObjectiveKind)
    params.set("defaultObjectiveKind", query.defaultObjectiveKind);
  if (query.objectiveCode) params.set("objectiveCode", query.objectiveCode);
  if (query.knowledgePointId)
    params.set("knowledgePointId", query.knowledgePointId);
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.courseConceptId)
    params.set("courseConceptId", query.courseConceptId);
  for (const [key, value] of Object.entries(returnOriginParams)) {
    if (value) params.set(key, value);
  }
  return `/teacher/questions?${params.toString()}`;
}

export function QuestionBankBrowser({
  initialResult,
  initialQuery,
  courses,
  legacyScopeLabel,
  returnOriginParams,
}: {
  initialResult: QuestionListResult;
  initialQuery: QuestionListQuery;
  courses: CourseOption[];
  legacyScopeLabel?: string;
  returnOriginParams: Record<string, string>;
}) {
  const [query, setQuery] = useState<QuestionListQuery>(initialQuery);
  const [result, setResult] = useState<QuestionListResult>(initialResult);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
    setResult(initialResult);
  }, [initialQuery, initialResult]);

  const fetchFiltered = useCallback(
    async (href: string, pushHistory = true) => {
      const url = new URL(href, window.location.origin);
      const raw = Object.fromEntries(url.searchParams.entries());
      if (raw.courseId) delete raw.categoryId;
      const parsed = questionListQuerySchema.safeParse(raw);
      const nextQuery = parsed.success
        ? parsed.data
        : questionListQuerySchema.parse({});

      setQuery(nextQuery);
      if (pushHistory) {
        window.history.replaceState(null, "", `${url.pathname}${url.search}`);
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      try {
        const apiParams = new URLSearchParams(url.searchParams);
        for (const key of ["from", "fromCourseId", "fromClassroomId"]) {
          apiParams.delete(key);
        }
        const response = await fetch(
          `/api/teacher/questions?${apiParams.toString()}`,
          {
            method: "GET",
            signal: controller.signal,
            headers: { Accept: "application/json" },
          },
        );
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const payload = (await response.json()) as {
          success?: boolean;
          data?: QuestionListResult;
        };
        if (!controller.signal.aborted && payload.success && payload.data) {
          setResult(payload.data);
        }
      } catch (error) {
        if ((error as { name?: string })?.name !== "AbortError") {
          window.location.assign(href);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    function onPopState() {
      void fetchFiltered(window.location.href, false);
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      abortRef.current?.abort();
    };
  }, [fetchFiltered]);

  const hasFacetFilters = Boolean(
    query.keyword ||
    query.origin ||
    query.type ||
    query.status ||
    query.knowledgePointId ||
    query.courseConceptId ||
    query.defaultObjectiveKind ||
    query.objectiveCode,
  );
  const hasScopeFilters = Boolean(query.courseId || query.categoryId);
  const hasFilters = hasFacetFilters || hasScopeFilters;
  const selectedCourseOption = query.courseId
    ? (courses.find((course) =>
        course.courseIds.some((id) => id === query.courseId),
      ) ?? null)
    : null;
  const scopeLabel = !hasFacetFilters
    ? (selectedCourseOption?.name ?? legacyScopeLabel ?? null)
    : null;
  const showFilters = hasFilters || result.pagination.total > 0;

  const tc = result.typeCounts ?? {};
  const programmingCount = tc.PYTHON_PROGRAMMING ?? 0;
  const objectiveCount =
    (tc.SINGLE_CHOICE ?? 0) +
    (tc.MULTIPLE_CHOICE ?? 0) +
    (tc.TRUE_FALSE ?? 0) +
    (tc.FILL_BLANK ?? 0);
  const totalInScope = Math.max(
    result.pagination.total,
    objectiveCount + programmingCount,
  );
  const objPct =
    totalInScope > 0 ? Math.round((objectiveCount / totalInScope) * 100) : 0;
  const progPct =
    totalInScope > 0 ? Math.round((programmingCount / totalInScope) * 100) : 0;

  return (
    <>
      {showFilters ? (
        <QuestionFilters
          courses={courses}
          legacyScopeLabel={legacyScopeLabel}
          query={query}
          typeCounts={result.typeCounts}
          loading={loading}
          onNavigate={(href) => void fetchFiltered(href, true)}
        />
      ) : null}

      <div className="tt-split-b">
        <div
          className={`tt-split-b-main transition-opacity duration-150 ${
            loading ? "opacity-60" : "opacity-100"
          }`}
        >
          <QuestionListWorkspace
            items={result.items}
            courseId={query.courseId}
            hasFilters={hasFilters}
            scopeLabel={scopeLabel}
            total={result.pagination.total}
            page={result.pagination.page}
            totalPages={result.pagination.totalPages}
          />
          {result.pagination.totalPages > 1 ? (
            <div
              onClick={(event) => {
                if (
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return;
                }
                const anchor = (event.target as Element).closest("a");
                if (!anchor) return;
                event.preventDefault();
                void fetchFiltered(anchor.href, true);
              }}
            >
              <PageIndex
                ariaLabel="题库分页"
                hrefForPage={(page) =>
                  buildPageHref(query, page, returnOriginParams)
                }
                page={result.pagination.page}
                totalPages={result.pagination.totalPages}
              />
            </div>
          ) : null}
        </div>

        <aside aria-label="题库结构概览" className="tt-split-b-side">
          <div className="tt-side-card">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13.5px] font-bold text-slate-900">
                题库结构概览
              </h2>
              <span className="text-[11.5px] text-slate-400">
                {scopeLabel ?? "全部课程"}
              </span>
            </div>
            <div className="tt-side-kpi-grid">
              <div className="tt-side-kpi">
                <div className="tt-side-kpi-num">{result.pagination.total}</div>
                <div className="tt-side-kpi-lbl">当前题目数</div>
              </div>
              <div className="tt-side-kpi">
                <div className="tt-side-kpi-num">{courses.length}</div>
                <div className="tt-side-kpi-lbl">关联课程</div>
              </div>
            </div>
            {totalInScope > 0 ? (
              <div className="mt-3.5 space-y-2.5 text-xs">
                <div>
                  <div className="mb-1 flex items-center justify-between text-slate-600">
                    <span>客观与填空题</span>
                    <strong className="font-semibold text-slate-900 tabular-nums">
                      {objectiveCount} 题 ({objPct}%)
                    </strong>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-slate-900 transition-all duration-300"
                      style={{ width: `${objPct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-slate-600">
                    <span>编程实践题</span>
                    <strong className="font-semibold text-slate-900 tabular-nums">
                      {programmingCount} 题 ({progPct}%)
                    </strong>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${progPct}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="tt-side-card">
            <h2 className="text-[13px] font-bold text-slate-900">
              题库快捷操作
            </h2>
            <div className="tt-side-list">
              <Link className="tt-side-list-item" href="/teacher/questions/new">
                <span>手动新建一道题目</span>
                <span className="font-semibold text-slate-900">前往 →</span>
              </Link>
              <Link
                className="tt-side-list-item"
                href="/teacher/questions/import"
              >
                <span>Excel / Word 批量导入</span>
                <span className="font-semibold text-slate-900">前往 →</span>
              </Link>
              <Link
                className="tt-side-list-item"
                href="/teacher/assignments/new"
              >
                <span>从当前题库选题组卷</span>
                <span className="font-semibold text-slate-900">组卷 →</span>
              </Link>
            </div>
          </div>

          <div className="tt-side-obsidian">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-300">
              <Sparkles aria-hidden="true" className="size-3.5" />
              智能扩充题库
            </span>
            <div className="text-[14.5px] leading-snug font-bold text-white">
              按章节与知识点批量 AI 出题
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              自动绑定课程知识点，均衡覆盖课程目标，审核通过后一键入库。
            </p>
            <Link
              className="tt-side-obsidian-btn mt-1"
              href={
                query.courseId
                  ? `/teacher/questions/ai?courseId=${encodeURIComponent(query.courseId)}`
                  : "/teacher/questions/ai"
              }
            >
              去 AI 出题 →
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
