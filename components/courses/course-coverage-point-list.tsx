"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { ContentCoveragePoint } from "@/services/courses/content-coverage";

const quietLink =
  "inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md border border-line bg-card px-2.5 text-xs font-medium text-ink-body hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

export function CoveragePointList({
  points,
  courseId,
  mode,
}: {
  points: ContentCoveragePoint[];
  courseId: string;
  mode: "create" | "view";
}) {
  const [chapterFilter, setChapterFilter] = useState("");
  const chapters = useMemo(() => {
    const names = new Set<string>();
    for (const point of points) {
      names.add(point.chapterName ?? "未归章");
    }
    return [...names];
  }, [points]);

  const filtered = useMemo(
    () =>
      chapterFilter
        ? points.filter(
            (point) => (point.chapterName ?? "未归章") === chapterFilter,
          )
        : points,
    [chapterFilter, points],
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
              value={chapterFilter}
            >
              <option value="">全部章节（{points.length} 个）</option>
              {chapters.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {chapterFilter ? (
            <span className="text-xs text-slate-500 tabular-nums">
              已筛出 {filtered.length} 个
            </span>
          ) : null}
        </div>
      ) : null}
      <ul className="divide-y">
        {filtered.map((point) => {
          const create = mode === "create";
          const href = create
            ? `/teacher/questions/new?${new URLSearchParams({ courseId, conceptId: point.conceptId })}`
            : `/teacher/courses/${courseId}/knowledge-graph?${new URLSearchParams({ conceptId: point.conceptId })}`;
          const label = create ? "创建题目" : "查看已绑题目";

          return (
            <li
              className="flex flex-wrap items-center justify-between gap-2 py-2"
              key={point.conceptId}
            >
              <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                <span className="text-ink-soft mr-1.5 text-xs">
                  {point.code}
                </span>
                <span>{point.name}</span>
                <p className="text-ink-soft mt-0.5 text-xs">
                  {point.chapterName ?? "未归章"}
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
