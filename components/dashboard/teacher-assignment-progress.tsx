"use client";

import { ArrowRight, BarChart3 } from "lucide-react";
import Link from "next/link";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import {
  summarizeAssignmentRates,
  summarizeAssignmentRatesByClass,
} from "@/services/dashboard/teacher-assignment-metrics";
import type { TeacherDashboardData } from "@/services/dashboard/teacher-dashboard";
import styles from "./teacher-workspace.module.css";

type Workspace = NonNullable<TeacherDashboardData["workspace"]>;

const percentText = (value: number | null) =>
  value === null ? "暂无数据" : `${value}%`;

function RateRingCard({
  title,
  rate,
  numerator,
  denominator,
  subtitle,
  color,
}: {
  title: string;
  rate: number | null;
  numerator: number;
  denominator: number;
  subtitle: string;
  color: string;
}) {
  return (
    <figure className="flex min-w-0 flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-3 text-center">
      <svg
        aria-label={`${title}：${percentText(rate)}，${numerator}/${denominator}`}
        className="size-20 max-w-full"
        role="img"
        viewBox="0 0 110 110"
      >
        <circle
          cx="55"
          cy="55"
          fill="none"
          r="42"
          stroke="#e2e8f0"
          strokeWidth="9"
        />
        {rate !== null && rate > 0 ? (
          <circle
            cx="55"
            cy="55"
            data-chart-motion="true"
            fill="none"
            pathLength="100"
            r="42"
            stroke={color}
            strokeDasharray={`${Math.min(100, Math.max(0, rate))} 100`}
            strokeLinecap="round"
            strokeWidth="9"
            style={{
              animation:
                "chartRingDraw 750ms cubic-bezier(0.22, 1, 0.36, 1) both",
            }}
            transform="rotate(-90 55 55)"
          />
        ) : null}
        <text
          fill={rate === null ? "#64748b" : color}
          fontSize={rate === null ? "13" : "18"}
          fontWeight="700"
          textAnchor="middle"
          x="55"
          y="60"
        >
          {rate === null ? "暂无数据" : `${rate}%`}
        </text>
      </svg>
      <figcaption className="mt-2 text-xs font-bold text-slate-900">
        {title}
      </figcaption>
      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
        {subtitle}
      </p>
      {rate !== null ? (
        <span className="sr-only">
          <AnimatedNumber suffix="%" value={rate} />
        </span>
      ) : null}
    </figure>
  );
}

export function TeacherAssignmentProgress({
  workspace,
  className,
}: {
  workspace: Workspace;
  className?: string;
}) {
  const rows = summarizeAssignmentRatesByClass(
    workspace.classrooms,
    workspace.assignmentProgress,
  );
  const totals = summarizeAssignmentRates(rows);
  const assignmentCount = rows.reduce(
    (sum, row) => sum + row.assignmentCount,
    0,
  );

  return (
    <section
      aria-labelledby="assignment-progress-title"
      className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4 ${className ?? ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="assignment-progress-title"
          className={`${styles.heading} shrink-0 font-semibold whitespace-nowrap`}
        >
          作业完成与正确率
        </h2>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
          {assignmentCount} 份已发布
        </span>
      </div>

      {!assignmentCount ? (
        <div className="mt-3 flex min-h-40 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-full bg-violet-50 text-violet-700"
          >
            <BarChart3 className="size-4" />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-slate-900">
            暂无统计数据
          </p>
          <p className="mt-1 text-xs text-slate-500">
            学生提交后自动计算完成率与正确率
          </p>
          <Link
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-sky-700 shadow-2xs transition hover:border-sky-300 hover:bg-sky-50"
            href={withTeacherReturnOrigin(
              workspace.metrics.questionCount > 0
                ? `/teacher/assignments/new?courseId=${encodeURIComponent(workspace.course.id)}`
                : `/teacher/questions?courseId=${encodeURIComponent(workspace.course.id)}`,
              { type: "workbench", courseId: workspace.course.id },
            )}
          >
            {workspace.metrics.questionCount > 0 ? "去布置作业" : "去题库备题"}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      ) : (
        <div className="mt-3 grid flex-1 grid-cols-2 gap-2.5">
          <RateRingCard
            color="var(--tt-brand, #0d9488)"
            denominator={totals.expectedCount}
            numerator={totals.completedCount}
            rate={totals.completionRate}
            subtitle={`${totals.completedCount} / ${totals.expectedCount} 人次已提交`}
            title="作业完成率"
          />
          <RateRingCard
            color="var(--tt-ink-2, #4f46e5)"
            denominator={totals.judgedCount}
            numerator={totals.correctCount}
            rate={totals.accuracyRate}
            subtitle={`${totals.correctCount} / ${totals.judgedCount} 已判定答对`}
            title="作业正确率"
          />
        </div>
      )}
    </section>
  );
}
