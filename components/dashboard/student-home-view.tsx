import { ArrowRight, CalendarClock, PlayCircle } from "lucide-react";
import React, { type ReactNode } from "react";

import { StudentPageLink } from "./student-page-link";
import { FOCUS_RING } from "./ui-focus";
import { greeting, kickerDate, relativeTime } from "./student-time";
import type { StudentHomePulse } from "@/services/dashboard/student-home-pulse";
import type { StudentTaskOverview } from "@/services/dashboard/student-task-overview";

export function StudentHomeView({
  name,
  overview,
  pulse,
  week = null,
  now = new Date(),
  insights,
}: {
  name: string;
  overview: StudentTaskOverview;
  pulse?: StudentHomePulse;
  week?: number | null;
  now?: Date;
  insights?: ReactNode;
}) {
  const pendingAssignments = overview.pendingItems.filter(
    (item) => item.kind === "assignment",
  );
  const lastActive = pulse?.lastActiveAt ?? null;
  const continueHref =
    pulse?.inProgress[0]?.href ?? pulse?.finished[0]?.href ?? "/student/tasks";

  return (
    <section className="workspace-home text-foreground @container flex min-w-0 flex-col gap-4">
      <header
        className="workspace-page-header !mb-0 flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-slate-900/[0.075] !px-6 !py-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
        data-chart-motion="true"
        style={{
          background:
            "radial-gradient(circle at 90% 14%, rgba(14, 165, 233, 0.13), transparent 48%), radial-gradient(circle at 10% 94%, rgba(20, 184, 166, 0.10), transparent 44%), #ffffff",
          animation: "slFadeSlide 380ms cubic-bezier(0.22, 1, 0.36, 1) both",
        }}
      >
        <div className="min-w-0">
          <p className="st-kicker">
            {kickerDate(now)}
            {week ? <em>· 第 {week} 周</em> : null}
          </p>
          <h1 className="min-w-0 text-[25px] leading-tight font-extrabold tracking-[-0.025em] text-slate-900 [overflow-wrap:anywhere]">
            {greeting(now)}，{name}
          </h1>
          <p className="mt-1.5 text-[13px] text-slate-500">
            {pendingAssignments.length > 0
              ? `今天还有 ${pendingAssignments.length} 份作业没交`
              : overview.total > 0
                ? `还有 ${overview.total} 项待办要处理`
                : "今天的作业都交齐了"}
            {lastActive
              ? `，最近一次学习在${relativeTime(lastActive, now)}。`
              : "，可以从一次练习开始。"}
          </p>
        </div>
        <p className="sr-only">
          先处理临近截止的任务，再看学习进展。首页最多展示 4 项待办。
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <StudentPageLink
            href="/student/recommendations"
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-white hover:text-sky-700 ${FOCUS_RING}`}
          >
            <CalendarClock aria-hidden="true" className="size-3.5" />
            学习计划
          </StudentPageLink>
          <StudentPageLink
            href={continueHref}
            className={`st-btn-cta inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-4.5 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(2,132,199,0.45)] transition hover:-translate-y-0.5 hover:bg-brand-strong ${FOCUS_RING}`}
          >
            <PlayCircle aria-hidden="true" className="size-3.5" />
            继续学习
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </StudentPageLink>
        </div>
      </header>
      {insights ?? null}
    </section>
  );
}
