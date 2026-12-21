import React, { type ReactNode } from "react";
import Link from "next/link";

export function StudyCard({
  id,
  course,
  kind,
  status,
  leading,
  extra,
  children,
  footerLeft,
  controls,
  detail,
  href,
  action,
  selected = false,
}: {
  id: string;
  course?: string;
  kind: string;
  status: string;
  leading?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  footerLeft?: ReactNode;
  controls?: ReactNode;
  detail: ReactNode;
  href: string;
  action: string;
  selected?: boolean;
}) {
  const tone: Record<string, string> = {
    已完成: "done",
    已掌握: "done",
    待巩固: "todo",
    进行中: "active",
    待批改: "grading",
  };
  return (
    <article
      id={id}
      className={`study-card relative rounded-[14px] border bg-white px-5 py-4 transition-colors duration-150 hover:border-sky-300 ${
        selected ? "border-sky-500 bg-sky-50/25" : "border-slate-200/90"
      }`}
    >
      <div className="study-head">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {leading}
          <div className="study-tags">
            {course && (
              <span title={course} data-tone="course">
                {course}
              </span>
            )}
            <span>{kind}</span>
            <span data-tone={tone[status] ?? "neutral"}>{status}</span>
          </div>
        </div>
        {extra ? (
          <div className="flex shrink-0 items-center gap-1.5">{extra}</div>
        ) : null}
      </div>
      <div className="study-copy">{children}</div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <div className="min-w-0 flex-1">{footerLeft}</div>
        <div className="flex shrink-0 items-center gap-2">
          {controls}
          {detail}
          <Link
            className="bg-brand hover:bg-brand-strong inline-flex h-9 min-w-[92px] items-center justify-center rounded-[10px] px-3.5 text-[13.5px] font-semibold text-white transition"
            href={href}
          >
            {action}
          </Link>
        </div>
      </div>
    </article>
  );
}
