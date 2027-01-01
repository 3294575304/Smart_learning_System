"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useTransition } from "react";

import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherAiPromoToast } from "@/components/dashboard/teacher-ai-promo-toast";
import { QuestionFilters } from "@/components/questions/question-filters";
import { QuestionListWorkspace } from "@/components/questions/question-list-workspace";
import { type QuestionListQuery } from "@/services/questions/schemas";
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
  const query = initialQuery;
  const result = initialResult;
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  function navigate(href: string) {
    startTransition(() => router.replace(href, { scroll: false }));
  }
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
  const pageHref = buildPageHref(
    query,
    result.pagination.page,
    returnOriginParams,
  );
  const showFilters = hasFilters || result.pagination.total > 0;

  const tc = result.typeCounts ?? {};
  const programmingCount = tc.PYTHON_PROGRAMMING ?? 0;
  const objectiveCount =
    (tc.SINGLE_CHOICE ?? 0) +
    (tc.MULTIPLE_CHOICE ?? 0) +
    (tc.TRUE_FALSE ?? 0) +
    (tc.FILL_BLANK ?? 0);
  // 接口按除题型以外的筛选条件统计各类题数，点击题型后仍用同一个分母。
  const shortAnswerCount = tc.SHORT_ANSWER ?? 0;
  const totalInScope = objectiveCount + shortAnswerCount + programmingCount;
  const typeGroups = [
    { label: "客观与填空题", count: objectiveCount, color: "bg-slate-900" },
    { label: "简答题", count: shortAnswerCount, color: "bg-sky-600" },
    { label: "编程实践题", count: programmingCount, color: "bg-emerald-500" },
  ];
  return (
    <>
      {showFilters ? (
        <QuestionFilters
          courses={courses}
          legacyScopeLabel={legacyScopeLabel}
          query={query}
          typeCounts={result.typeCounts}
          loading={loading}
          onNavigate={navigate}
        />
      ) : null}

      <div className="tt-split-b">
        <div
          aria-busy={loading}
          inert={loading}
          className={`tt-split-b-main transition-opacity duration-150 ${
            loading ? "opacity-60" : "opacity-100"
          }`}
        >
          <QuestionListWorkspace
            key={pageHref}
            returnQuery={pageHref.slice(pageHref.indexOf("?") + 1)}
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
                navigate(anchor.pathname + anchor.search);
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
                {selectedCourseOption?.name ?? legacyScopeLabel ?? "全部课程"}
              </span>
            </div>
            <div className="tt-side-kpi-grid">
              <div className="tt-side-kpi">
                <div className="tt-side-kpi-num">{result.pagination.total}</div>
                <div className="tt-side-kpi-lbl">当前题目数</div>
              </div>
              <div className="tt-side-kpi">
                <div className="tt-side-kpi-num">
                  {selectedCourseOption ? 1 : courses.length}
                </div>
                <div className="tt-side-kpi-lbl">
                  {selectedCourseOption ? "已选课程" : "可选课程"}
                </div>
              </div>
            </div>
            {totalInScope > 0 ? (
              <div className="mt-3.5 space-y-2.5 text-xs">
                {query.type && (
                  <p className="text-slate-500">
                    全部题型合计 {totalInScope} 题
                  </p>
                )}
                {typeGroups.map(({ label, count, color }) => {
                  const percentage = Math.round((count / totalInScope) * 100);
                  return (
                    <div key={label}>
                      <div className="mb-1 flex items-center justify-between text-slate-600">
                        <span>{label}</span>
                        <strong className="font-semibold text-slate-900 tabular-nums">
                          {count} 题 ({percentage}%)
                        </strong>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${color}`}
                          style={{ width: `${percentage}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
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

          <TeacherAiPromoToast
            badge="智能扩充题库"
            ctaLabel="去 AI 出题 →"
            description="自动绑定课程知识点，均衡覆盖课程目标，审核通过后一键入库。"
            href={
              query.courseId
                ? `/teacher/questions/ai?courseId=${encodeURIComponent(query.courseId)}`
                : "/teacher/questions/ai"
            }
            storageKey="zhixue:teacher-questions-tip-toast-dismissed"
            title="按章节与知识点批量 AI 出题"
          />
        </aside>
      </div>
    </>
  );
}
