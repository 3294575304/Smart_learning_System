import React from "react";

import { ArrowRight, BookmarkCheck } from "lucide-react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { relativeTime } from "./student-time";
import { StudentPageLink } from "./student-page-link";
import { FOCUS_RING } from "./ui-focus";

/**
 * 错题本只报三个事实：还欠几道、这一周新进来几道、上次复习是什么时候。
 */
export function StudentWrongBookCard({
  open,
  newInWeek,
  lastReviewedAt,
  now,
}: {
  open: number;
  newInWeek: number;
  lastReviewedAt: Date | null;
  now: Date;
}) {
  return (
    <section
      aria-labelledby="student-wrongbook-heading"
      className="workspace-panel st-home-panel st-wrongbook-panel flex h-full min-w-0 flex-col"
    >
      <header className="st-panel-header flex items-center justify-between gap-2">
        <h2
          id="student-wrongbook-heading"
          className="text-[15px] font-bold text-slate-900"
        >
          错题本
        </h2>
        {newInWeek > 0 ? (
          <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold text-orange-700 tabular-nums">
            本周 +{newInWeek}
          </span>
        ) : null}
      </header>
      <div
        className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-orange-200/70 px-4 py-3.5"
        style={{
          background: "linear-gradient(135deg, #fffaf5 0%, #fff5f5 100%)",
        }}
      >
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-600">
            <span className="st-wrongbook-count text-3xl font-extrabold text-slate-900 tabular-nums">
              <AnimatedNumber value={open} />
            </span>{" "}
            道待复习
          </p>
          <p className="mt-1.5 text-[11.5px] text-slate-500">
            {newInWeek > 0
              ? `最近 7 天新增 ${newInWeek} 道`
              : "最近 7 天没有新增"}
            {" · "}
            {lastReviewedAt
              ? `${relativeTime(lastReviewedAt, now)}复习`
              : "尚未开始复习"}
          </p>
        </div>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-orange-100/90 text-orange-700">
          <BookmarkCheck aria-hidden="true" className="size-5" />
        </span>
      </div>
      <div className="mt-auto pt-3.5">
        <StudentPageLink
          className={`st-wrongbook-cta inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-sky-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/70 ${FOCUS_RING}`}
          href="/student/wrong-questions"
        >
          开始复习
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </StudentPageLink>
      </div>
    </section>
  );
}
