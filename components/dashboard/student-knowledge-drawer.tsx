"use client";

import { ArrowRight, X } from "lucide-react";
import React, { useEffect, useState } from "react";

import {
  HomeKnowledgeMatrix,
  type HomeKnowledgeChapter,
} from "./home-knowledge-matrix";
import { FOCUS_RING } from "./ui-focus";

export function StudentKnowledgeDrawer({
  chapters,
  courseName,
  profileHref,
}: {
  chapters: HomeKnowledgeChapter[];
  courseName?: string | null;
  profileHref: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!chapters.length) return null;

  const totalConcepts = new Set(
    chapters.flatMap((chapter) => chapter.concepts.map((c) => c.key)),
  ).size;

  return (
    <>
      <button
        className={`inline-flex items-center gap-1 text-xs font-semibold text-sky-700 transition hover:text-sky-800 hover:underline ${FOCUS_RING}`}
        onClick={() => setOpen(true)}
        type="button"
      >
        查看全部 {chapters.length} 章明细
        <ArrowRight aria-hidden="true" className="size-3.5" />
      </button>

      {open ? (
        <div
          aria-modal="true"
          aria-label="全部章节与知识点明细"
          data-dialog-backdrop=""
          className="fixed inset-0 z-50 flex justify-end"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
          role="dialog"
        >
          <div
            data-dialog-panel="right"
            className="flex h-full w-[460px] max-w-[92vw] flex-col border-l"
          >
            <header
              data-dialog-header=""
              className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4"
            >
              <div className="min-w-0">
                <h3 className="text-base font-semibold [overflow-wrap:anywhere]">
                  {courseName
                    ? `${courseName} · 全部章节与知识点明细`
                    : "全部章节与知识点明细"}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  共 {chapters.length} 章 · {totalConcepts} 个知识点
                </p>
              </div>
              <button
                aria-label="关闭知识点明细"
                className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 ${FOCUS_RING}`}
                onClick={() => setOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <HomeKnowledgeMatrix
                chapters={chapters}
                dashboard
                generatedAt={null}
                profileHref={profileHref}
                profileRevision={null}
                scroll={false}
              />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
