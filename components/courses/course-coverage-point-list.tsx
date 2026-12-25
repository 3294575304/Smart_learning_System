"use client";

import { ChevronLeft, ChevronRight, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { ContentCoveragePoint } from "@/services/courses/content-coverage";

const quietLink =
  "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-ink-body hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

const aiLink =
  "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2.5 text-xs font-semibold text-violet-700 transition-colors hover:border-violet-300 hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700";

function chapterLabelOf(point: ContentCoveragePoint) {
  return point.chapterTitle ?? point.chapterName ?? "未归章";
}

function buildAiGenerateHref(courseId: string, conceptIds: string[]) {
  const params = new URLSearchParams({
    courseId,
    conceptIds: conceptIds.join(","),
    from: "content-coverage",
  });
  return `/teacher/questions/ai?${params.toString()}`;
}

function buildPageItems(
  current: number,
  total: number,
): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: (number | "ellipsis")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function CoveragePointList({
  points,
  courseId,
  mode,
  initialChapter = "",
  pageSize = 0,
}: {
  points: ContentCoveragePoint[];
  courseId: string;
  mode: "create" | "view";
  initialChapter?: string;
  pageSize?: number;
}) {
  const [chapterFilter, setChapterFilter] = useState(initialChapter);
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const chapters = useMemo(() => {
    const names = new Set<string>();
    for (const point of points) {
      names.add(chapterLabelOf(point));
    }
    return [...names];
  }, [points]);

  const effectiveFilter =
    chapterFilter && chapters.includes(chapterFilter) ? chapterFilter : "";

  const filtered = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase();
    return points.filter((point) => {
      if (effectiveFilter && chapterLabelOf(point) !== effectiveFilter)
        return false;
      if (
        q &&
        !point.name.toLocaleLowerCase().includes(q) &&
        !point.code.toLocaleLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [effectiveFilter, keyword, points]);

  const batchAiConceptIds = useMemo(
    () => filtered.slice(0, 10).map((point) => point.conceptId),
    [filtered],
  );

  const isPaginated = pageSize > 0 && filtered.length > pageSize;
  const totalPages = isPaginated ? Math.ceil(filtered.length / pageSize) : 1;
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = isPaginated ? (safePage - 1) * pageSize : 0;
  const displayed = isPaginated
    ? filtered.slice(startIndex, startIndex + pageSize)
    : filtered;
  const endIndex = startIndex + displayed.length;
  const pageItems = isPaginated ? buildPageItems(safePage, totalPages) : [];

  return (
    <div className="mt-2">
      {chapters.length > 1 || (mode === "create" && points.length > 0) ? (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {points.length > 5 ? (
              <div className="relative flex items-center">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400"
                />
                <input
                  aria-label="搜索知识点"
                  className="h-8 w-44 rounded-lg border border-slate-200 bg-white pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none sm:w-52"
                  onChange={(event) => {
                    setKeyword(event.target.value);
                    setPage(1);
                  }}
                  placeholder="搜索知识点或编号…"
                  type="search"
                  value={keyword}
                />
                {keyword ? (
                  <button
                    aria-label="清空知识点搜索"
                    className="absolute right-2 text-slate-400 hover:text-slate-700"
                    onClick={() => {
                      setKeyword("");
                      setPage(1);
                    }}
                    type="button"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                ) : null}
              </div>
            ) : null}
            {chapters.length > 1 ? (
              <select
                aria-label="按章节筛选知识点"
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900"
                onChange={(event) => {
                  setChapterFilter(event.target.value);
                  setPage(1);
                }}
                value={effectiveFilter}
              >
                <option value="">全部章节（{points.length} 个）</option>
                {chapters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : null}
            {effectiveFilter || keyword ? (
              <span className="text-xs text-slate-500 tabular-nums">
                已筛出 {filtered.length} 个
              </span>
            ) : null}
          </div>
          {mode === "create" && batchAiConceptIds.length > 0 ? (
            <Link
              className={aiLink}
              href={buildAiGenerateHref(courseId, batchAiConceptIds)}
            >
              <Sparkles aria-hidden="true" className="size-3.5" />
              {effectiveFilter
                ? `AI 批量补齐本章（${batchAiConceptIds.length} 个知识点）`
                : `AI 批量补齐前 ${batchAiConceptIds.length} 个缺口`}
            </Link>
          ) : null}
        </div>
      ) : null}
      {filtered.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">
          没有匹配当前搜索或章节条件的知识点。
        </p>
      ) : (
        <>
          <ul
            key={isPaginated ? `page-${safePage}` : "all"}
            className="sl-fade-slide divide-y divide-slate-100"
          >
            {displayed.map((point) => {
            const create = mode === "create";
            const rawHref = create
              ? `/teacher/questions/new?${new URLSearchParams({ courseId, conceptId: point.conceptId })}`
              : `/teacher/courses/${courseId}/knowledge-graph?${new URLSearchParams({ conceptId: point.conceptId })}`;
            const href = create
              ? rawHref
              : withTeacherReturnOrigin(rawHref, {
                  type: "course-subpage",
                  courseId,
                  subpage: "content-coverage",
                });
            const label = create ? "创建题目" : "查看已绑题目";

            return (
              <li
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                key={point.conceptId}
              >
                <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                  <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                    {point.code}
                  </span>
                  <span className="font-medium text-slate-900">
                    {point.name}
                  </span>
                  <p className="text-ink-soft mt-0.5 text-xs">
                    {chapterLabelOf(point)}
                    {create ? null : ` · ${point.questionCount} 道有效题目`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {create ? (
                    <Link
                      aria-label={`AI 定向补题（${point.name}）`}
                      className={aiLink}
                      href={buildAiGenerateHref(courseId, [point.conceptId])}
                    >
                      <Sparkles aria-hidden="true" className="size-3" />
                      AI 补题
                    </Link>
                  ) : null}
                  <Link
                    aria-label={`${label}（${point.name}）`}
                    className={quietLink}
                    href={href}
                  >
                    {label}
                  </Link>
                </div>
              </li>
            );
          })}
          </ul>
          {isPaginated ? (
            <nav
              aria-label="知识点分页"
              className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3"
            >
              <p className="text-xs text-slate-500 tabular-nums">
                显示第{" "}
                <strong className="font-semibold text-slate-700">
                  {startIndex + 1}–{endIndex}
                </strong>{" "}
                条，共{" "}
                <strong className="font-semibold text-slate-700">
                  {filtered.length}
                </strong>{" "}
                个知识点 · 第 {safePage} / {totalPages} 页
              </p>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  type="button"
                >
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  上一页
                </button>
                {pageItems.map((item, idx) =>
                  item === "ellipsis" ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="inline-flex h-8 min-w-6 items-center justify-center text-xs text-slate-400 select-none"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      aria-current={item === safePage ? "page" : undefined}
                      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium tabular-nums transition-colors ${
                        item === safePage
                          ? "border-sky-700 bg-sky-700 text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                      key={item}
                      onClick={() => setPage(item)}
                      type="button"
                    >
                      {item}
                    </button>
                  ),
                )}
                <button
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  type="button"
                >
                  下一页
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
