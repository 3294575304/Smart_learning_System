"use client";

import { useState } from "react";
import { Eye } from "lucide-react";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";
import {
  EvaluationReportPreview,
  type ReportPreviewVariant,
} from "./evaluation-report-preview";

const labels = {
  draft: "预览报告草稿",
  submitted: "查看送审稿",
  published: "预览评价报告",
  historical: "预览历史报告",
};

export function EvaluationReportEntry({
  state,
  cycle,
  report,
  variant,
  primary = false,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  variant: ReportPreviewVariant;
  primary?: boolean;
}) {
  // 审核进度推送更新后，旧预览不能沿用新版本的标题或正文。
  const version = [
    cycle.id,
    variant,
    cycle.attainment?.version,
    cycle.snapshot?.publishedAt,
    cycle.phase,
  ].join("/");
  const [openVersion, setOpenVersion] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={
          "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold " +
          (primary
            ? "border-transparent bg-linear-to-r from-indigo-600 to-sky-600 text-white hover:from-indigo-700 hover:to-sky-700"
            : "border-slate-200 bg-white text-sky-800 hover:border-sky-300 hover:bg-sky-50")
        }
        onClick={() => setOpenVersion(version)}
      >
        <Eye className="size-4" aria-hidden />
        {labels[variant]}
      </button>
      {openVersion === version && (
        <EvaluationReportPreview
          state={state}
          cycle={cycle}
          report={report}
          variant={variant}
          onClose={() => setOpenVersion(null)}
        />
      )}
    </>
  );
}
