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
      className="workspace-panel st-home-panel st-wrongbook-panel min-w-0"
    >
      <header className="st-panel-header flex items-center justify-between gap-2">
        <h2 id="student-wrongbook-heading">错题本</h2>
        <StudentPageLink
          className={`st-section-link ${FOCUS_RING}`}
          href="/student/wrong-questions"
        >
          {open > 0 ? "开始复习" : "查看错题本"}
          <ArrowRight aria-hidden="true" className="size-3" />
        </StudentPageLink>
      </header>
      <div className="st-wrongbook-summary">
        <BookmarkCheck aria-hidden="true" className="size-5 text-orange-700" />
        <div>
          <p className="text-xs font-medium text-slate-600">
            <span className="st-wrongbook-count">
              <AnimatedNumber value={open} />
            </span>
            道待复习
          </p>
          <p className="st-wrongbook-detail">
            {lastReviewedAt
              ? `上次复习 ${relativeTime(lastReviewedAt, now)}`
              : "尚未开始复习"}
          </p>
        </div>
        <span className="st-wrongbook-new">近 7 天新增 {newInWeek} 道</span>
      </div>
    </section>
  );
}
