"use client";

import { Search, Sparkles, X } from "lucide-react";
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

export function CoveragePointList({
  points,
  courseId,
  mode,
  initialChapter = "",
}: {
  points: ContentCoveragePoint[];
  courseId: string;
  mode: "create" | "view";
  initialChapter?: string;
}) {
  const [chapterFilter, setChapterFilter] = useState(initialChapter);
  const [keyword, setKeyword] = useState("");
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
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索知识点或编号…"
                  type="search"
                  value={keyword}
                />
                {keyword ? (
                  <button
                    aria-label="清空知识点搜索"
                    className="absolute right-2 text-slate-400 hover:text-slate-700"
                    onClick={() => setKeyword("")}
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
                onChange={(event) => setChapterFilter(event.target.value)}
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
        <ul className="divide-y divide-slate-100">
          {filtered.map((point) => {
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
      )}
    </div>
  );
}
