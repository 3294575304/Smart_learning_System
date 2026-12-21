import React from "react";
import { ArrowRight } from "lucide-react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { StudentPageLink } from "./student-page-link";
import { FOCUS_RING } from "./ui-focus";
import { monthDay } from "./student-time";
import type { StudentHomePulse } from "@/services/dashboard/student-home-pulse";

function scoreToneClass(score: number, maxScore: number | null): string {
  const ratio = maxScore && maxScore > 0 ? score / maxScore : score / 100;
  if (ratio >= 0.8) return "bg-emerald-50 text-emerald-700";
  if (ratio >= 0.6) return "bg-amber-50 text-amber-700";
  return "bg-rose-50 text-rose-600";
}

export function StudentRecentLearning({
  finished,
}: {
  finished: StudentHomePulse["finished"];
}) {
  return (
    <section
      className="workspace-panel st-home-panel st-recent-panel flex h-full min-w-0 flex-col"
      aria-labelledby="student-recent-heading"
    >
      <header className="st-panel-header flex items-center justify-between gap-2">
        <h2 id="student-recent-heading">最近学习</h2>
        <StudentPageLink
          className={`st-section-link ${FOCUS_RING}`}
          href="/student/analytics"
        >
          学习分析 <ArrowRight aria-hidden="true" className="size-3" />
        </StudentPageLink>
      </header>
      {finished.length ? (
        <ul className="mt-3 space-y-2">
          {finished.slice(0, 3).map((item, idx) => (
            <li
              className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 transition hover:border-sky-200 hover:bg-white hover:shadow-xs"
              data-chart-motion="true"
              key={item.submissionId}
              style={{
                animation: `slFadeSlide 360ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 55}ms both`,
              }}
            >
              <time
                className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-600 tabular-nums"
                dateTime={item.submittedAt.toISOString()}
              >
                {monthDay(item.submittedAt)}
              </time>
              <div className="min-w-0 flex-1">
                <StudentPageLink
                  className={`st-agenda-title ${FOCUS_RING}`}
                  href={item.href}
                >
                  {item.title}
                </StudentPageLink>
                <p className="st-agenda-meta">
                  {item.courseName} ·{" "}
                  {item.score !== null
                    ? "成绩已发布"
                    : item.graded
                      ? "已批改，待发布"
                      : "已交，等待批改"}
                </p>
              </div>
              {item.graded && item.score !== null ? (
                <p
                  className={`inline-flex shrink-0 items-baseline gap-0.5 rounded-lg px-2.5 py-1 text-base font-extrabold tabular-nums ${scoreToneClass(item.score, item.maxScore)}`}
                >
                  <AnimatedNumber
                    decimals={Number.isInteger(item.score) ? 0 : 1}
                    value={item.score}
                  />
                  <span className="text-[11px] font-medium opacity-75">
                    {item.maxScore ? ` / ${item.maxScore}` : " 分"}
                  </span>
                </p>
              ) : (
                <span className="st-course-tag">
                  {item.graded ? "待发布" : "待批改"}
                </span>
              )}
              <StudentPageLink
                className={`st-section-link ${FOCUS_RING}`}
                href={item.href}
                aria-label={`查看${item.title}`}
              >
                <ArrowRight aria-hidden="true" className="size-4" />
              </StudentPageLink>
            </li>
          ))}
        </ul>
      ) : (
        <p className="st-panel-empty">
          还没有已提交的学习记录。完成作业后，可以在这里查看结果。
        </p>
      )}
    </section>
  );
}
