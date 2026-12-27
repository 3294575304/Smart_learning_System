import React from "react";
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  FileText,
  MessageSquareText,
} from "lucide-react";
import { StudentPageLink } from "./student-page-link";
import { TaskEntryArt } from "./task-entry-art";
import type { StudentTaskItem } from "@/services/dashboard/student-task-overview";

const captions = {
  assignment: ["作答与批改记录", "份已提交"],
  exam: ["考试安排与成绩", "场已出分"],
  attendance: ["签到与出勤记录", "次出勤"],
  survey: ["填写与提交记录", "份已填写"],
};

const COMPACT_STYLES = {
  attendance: {
    card: "border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 to-emerald-50/40 hover:border-emerald-300",
    iconBox: "bg-emerald-100/90 text-emerald-700",
    stat: "text-emerald-700",
    go: "text-emerald-700",
    Icon: CalendarCheck,
  },
  assignment: {
    card: "border-blue-200/80 bg-gradient-to-br from-blue-50/90 to-sky-50/40 hover:border-blue-300",
    iconBox: "bg-blue-100/90 text-blue-700",
    stat: "text-blue-700",
    go: "text-blue-700",
    Icon: FileText,
  },
  exam: {
    card: "border-violet-200/80 bg-gradient-to-br from-violet-50/90 to-purple-50/40 hover:border-violet-300",
    iconBox: "bg-violet-100/90 text-violet-700",
    stat: "text-violet-700",
    go: "text-violet-700",
    Icon: Clock,
  },
  survey: {
    card: "border-amber-200/80 bg-gradient-to-br from-amber-50/90 to-orange-50/40 hover:border-amber-300",
    iconBox: "bg-amber-100/90 text-amber-700",
    stat: "text-amber-700",
    go: "text-amber-700",
    Icon: MessageSquareText,
  },
} as const;

export function TaskEntryCard({
  href,
  kind,
  label,
  count,
  completed,
  variant = "default",
}: {
  href: string;
  kind: StudentTaskItem["kind"];
  label: string;
  count?: number;
  completed?: number;
  variant?: "default" | "compact";
}) {
  const [caption, unit] = captions[kind];

  if (variant === "compact") {
    const theme = COMPACT_STYLES[kind];
    const Icon = theme.Icon;
    return (
      <StudentPageLink
        href={href}
        data-task-kind={kind}
        className={`group flex h-[112px] flex-col justify-between rounded-[14px] border px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[0_6px_16px_rgba(15,23,42,0.06)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${theme.card}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] ${theme.iconBox}`}
            >
              <Icon aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] leading-tight font-bold text-slate-900">
                {label}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-slate-500">
                {caption}
              </div>
            </div>
          </div>
          {count ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200/90 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-amber-500"
              />
              {count} 项待办
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-200/80 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              ✓ 已清零
            </span>
          )}
        </div>

        <div className="flex items-baseline justify-between gap-2 border-t border-slate-900/[0.06] pt-2">
          <span className="flex items-baseline gap-1 text-xs text-slate-600 tabular-nums">
            {count ? (
              <>
                <strong
                  className={`text-[20px] leading-none font-extrabold ${theme.stat}`}
                >
                  {count}
                </strong>
                项待办
              </>
            ) : completed ? (
              <>
                <strong
                  className={`text-[20px] leading-none font-extrabold ${theme.stat}`}
                >
                  {completed}
                </strong>
                {unit}
              </>
            ) : count === undefined ? (
              "查看记录"
            ) : (
              "暂无待办"
            )}
          </span>
          <span
            className={`inline-flex items-center gap-0.5 text-xs font-semibold transition-transform group-hover:translate-x-0.5 ${theme.go}`}
          >
            进入 <ArrowRight aria-hidden="true" className="size-3.5" />
          </span>
        </div>
      </StudentPageLink>
    );
  }

  return (
    <StudentPageLink
      href={href}
      data-task-kind={kind}
      className="st-entry focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="st-entry-title">{label}</span>
      <TaskEntryArt kind={kind} />
      <span className="st-entry-stat">
        {count ? (
          <>
            <strong>{count}</strong>项待办
          </>
        ) : completed ? (
          <>
            <strong>{completed}</strong>
            {unit}
          </>
        ) : count === undefined ? (
          "查看记录"
        ) : (
          "暂无待办"
        )}
      </span>
      <span className="st-entry-foot">
        <span>{caption}</span>
        <b>
          进入 <ArrowRight aria-hidden="true" className="size-4" />
        </b>
      </span>
    </StudentPageLink>
  );
}
