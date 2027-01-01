"use client";

import type { ReactNode } from "react";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import type { BatchReportItem } from "@/services/accreditation/report-aliases";
import type { WizardIssue } from "@/services/accreditation/wizard-issues";
import {
  MergeDetails,
  RecognitionFeedback,
  type MergeOrigin,
} from "./recognition-feedback";
import { UploadFeedback, type UploadStatus } from "./upload-feedback";

export function ReportFeedback({
  items,
  rawCount,
  missing,
  plan,
  cycle,
  status,
  problems,
  children,
}: {
  items: BatchReportItem[];
  rawCount: number;
  missing?: number;
  plan: Plan;
  cycle: Cycle;
  status: UploadStatus | null;
  problems: WizardIssue[];
  children?: ReactNode;
}) {
  const preview = !!items.length && (!status || status.phase === "review");
  const origins: MergeOrigin[] = [];
  const blocked = new Set(problems.map((p) => p.rowId));
  const matched = items.filter(
    (item) => item.matchedCourse && !blocked.has(item.localId),
  );
  for (const course of plan.courses) {
    const row = items.find(
      (item) => item.matchedCourse === course.name && item.sources,
    );
    if (preview ? !row : !cycle.submitted[course.name]) continue;
    const targets = (course.syllabusTargets ?? []).filter(
      (t) => t.originalCourse && t.originalId,
    );
    if (!targets.length) continue;
    origins.push({
      id: course.name,
      name: course.name,
      targets: targets.map((t) => {
        const index = row?.objectives.findIndex((o) => o.id === t.id) ?? -1;
        const source = row?.sources?.[index];
        return {
          ...t,
          originalCourse: source?.originalCourse ?? t.originalCourse,
          originalId: source?.originalId ?? t.originalId,
          score: row
            ? row.objectives[index]?.score
            : (cycle.scores[course.name]?.[t.id] ?? undefined),
        };
      }),
    });
  }
  const details = !!origins.length && (
    <MergeDetails origins={origins} report saved={!preview} />
  );
  if (!preview && !status) return <>{children}</>;
  if (!preview)
    return (
      <UploadFeedback status={status}>
        {status?.phase === "saved" && details}
        {children}
      </UploadFeedback>
    );
  const count = matched.reduce((sum, r) => sum + r.objectives.length, 0);
  const summary = [
    "原始识别 " + rawCount + " 条课程记录",
    origins.length &&
      "已按前两步确认结果合并 " + origins.length + " 组重复课程",
    count && count + " 项 OBJ 达成值已匹配",
    missing && "还有 " + missing + " 门课程可补传报告或手动补录",
  ]
    .filter(Boolean)
    .join("，");
  return (
    <RecognitionFeedback
      success={matched.length > 0 && !problems.length}
      matched={matched.length}
      summary={summary}
      status={status ?? { phase: "review", repeat: false, detail: "" }}
      details={details}
    >
      {children}
    </RecognitionFeedback>
  );
}
