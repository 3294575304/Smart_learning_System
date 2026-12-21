import { ArrowLeft } from "lucide-react";
import { readStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import { StudentAnalyticsLink } from "./student-analytics-link";

export const studentAnalysisActionClass =
  "inline-flex h-9 w-fit max-w-full items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600";

export function StudentAnalysisReturnLink({ href }: { href: unknown }) {
  const back = readStudentAnalysisReturn(href);
  if (!back) return null;
  return (
    <StudentAnalyticsLink href={back} className={studentAnalysisActionClass}>
      <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
      返回学习分析
    </StudentAnalyticsLink>
  );
}
