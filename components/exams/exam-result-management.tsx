"use client";

import { PublishResultsButton } from "@/components/assignment-results/publish-results-button";
import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { teacherAssessmentHref } from "@/services/exams/classroom-navigation";
import type { getExamResultManagement } from "@/services/exams/result-management";
import { ArrowRight, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

type Management = Awaited<ReturnType<typeof getExamResultManagement>>;

const modes = {
  MANUAL: "手动公布",
  SCHEDULED: "定时公布",
  WHEN_READY: "批改完成后自动公布",
} as const;

const chinaTime = (value: Date) =>
  value.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });

export function ExamResultManagement({
  examId,
  assignmentId,
  data,
}: {
  examId: string;
  assignmentId: string;
  endpoint: string;
  data: Management;
  canConfigure: boolean;
  monitorHref: string;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const { publication, policy } = data;
  const autoPending = Boolean(policy && !policy.completedAt);

  useEffect(() => {
    if (!autoPending) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoPending, router]);

  const allPublished =
    publication.pendingCount === 0 &&
    publication.gradedCount === 0 &&
    publication.publishedCount > 0;

  const submissionsHref = `${teacherAssessmentHref(assignmentId, examId)}/submissions`;

  return (
    <section
      aria-label="成绩公布状态"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${
            allPublished ? "bg-emerald-500" : "bg-amber-500"
          }`}
        />
        {allPublished ? (
          <>
            <strong className="text-[13px] font-semibold text-slate-900 tabular-nums">
              成绩已全部公布（{publication.publishedCount} 份）
            </strong>
            <span className="text-slate-500 tabular-nums">
              {publication.individualGrading
                ? "每份答卷批改完成后自动出分"
                : modes[policy?.mode ?? "MANUAL"]}
              {policy?.completedAt
                ? ` · 已于 ${chinaTime(policy.completedAt)} 公布`
                : ""}
            </span>
          </>
        ) : (
          <>
            <strong className="text-[13px] font-semibold text-slate-900">
              成绩尚未全部公布
            </strong>
            <span className="text-slate-600 tabular-nums">
              待批改{" "}
              <strong
                className={
                  publication.pendingCount > 0
                    ? "text-amber-700"
                    : "text-slate-900"
                }
              >
                {publication.pendingCount}
              </strong>{" "}
              份 · 已批改待公布{" "}
              <strong className="text-sky-700">
                {publication.gradedCount}
              </strong>{" "}
              份 · 已公布{" "}
              <strong className="text-emerald-700">
                {publication.publishedCount}
              </strong>{" "}
              份
            </span>
            {policy ? (
              <span className="text-slate-500">（{modes[policy.mode]}）</span>
            ) : null}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <RefreshFeedback active={refreshing} />
        {publication.pendingCount > 0 ? (
          <Link className="tt-btn-line text-xs" href={submissionsHref}>
            去审阅待批改（{publication.pendingCount}）
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        ) : null}
        {!autoPending && publication.canPublish ? (
          <PublishResultsButton
            assignmentId={assignmentId}
            publication={publication}
          />
        ) : null}
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          disabled={refreshing}
          aria-busy={refreshing}
          onClick={() => startRefresh(() => router.refresh())}
        >
          <RefreshCw
            aria-hidden="true"
            className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          刷新
        </button>
      </div>
    </section>
  );
}
