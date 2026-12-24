import React from "react";
import { ClipboardCheck } from "lucide-react";
import type { ExamType } from "@prisma/client";
import { examTypeLabel } from "@/services/exams/exam-types";

const typeStyles = {
  MIDTERM: "border-amber-200 bg-amber-50 text-amber-800",
  REGULAR: "border-sky-200 bg-sky-50 text-sky-800",
  FINAL: "border-violet-200 bg-violet-50 text-violet-800",
} satisfies Record<ExamType, string>;

export function ExamTypeBadge({ type }: { type?: ExamType }) {
  const color = type
    ? typeStyles[type]
    : "border-slate-200 bg-slate-100 text-slate-700";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${color}`}
    >
      <ClipboardCheck
        aria-hidden="true"
        className="size-3.5"
        strokeWidth={1.75}
      />
      {examTypeLabel(type)}
    </span>
  );
}
