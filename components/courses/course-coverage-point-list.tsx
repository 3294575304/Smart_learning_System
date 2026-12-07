"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { ContentCoveragePoint } from "@/services/courses/content-coverage";

const quietLink =
  "inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-ink-body hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

function chapterLabelOf(point: ContentCoveragePoint) {
  return point.chapterTitle ?? point.chapterName ?? "未归章";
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
  const chapters = useMemo(() => {
    const names = new Set<string>();
    for (const point of points) {
      names.add(chapterLabelOf(point));
    }
    return [...names];
  }, [points]);

  const effectiveFilter =
    chapterFilter && chapters.includes(chapterFilter) ? chapterFilter : "";

  const filtered = useMemo(
    () =>
      effectiveFilter
        ? points.filter((point) => chapterLabelOf(point) === effectiveFilter)
        : points,
    [effectiveFilter, points],
  );

  return (
    <div className="mt-2">
      {chapters.length > 1 ? (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <span className="shrink-0">按章节筛选</span>
            <select
              aria-label="按章节筛选知识点"
              className="min-h-8 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900"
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
          </label>
          {effectiveFilter ? (
            <span className="text-xs text-slate-500 tabular-nums">
              已筛出 {filtered.length} 个
            </span>
          ) : null}
        </div>
      ) : null}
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
                <span className="font-medium text-slate-900">{point.name}</span>
                <p className="text-ink-soft mt-0.5 text-xs">
                  {chapterLabelOf(point)}
                  {create ? null : ` · ${point.questionCount} 道有效题目`}
                </p>
              </div>
              <Link
                aria-label={`${label}（${point.name}）`}
                className={quietLink}
                href={href}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
