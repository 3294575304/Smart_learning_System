"use client";

import type { ReactNode } from "react";
import { UploadFeedback, type UploadStatus } from "./upload-feedback";
import { syllabusSummary, type SyllabusPreview } from "./syllabus-preview";
import { MergeDetails, RecognitionFeedback } from "./recognition-feedback";

export function SyllabusFeedback({
  data,
  rawCount,
  status,
  children,
}: {
  data: SyllabusPreview;
  rawCount: number;
  status: UploadStatus | null;
  children?: ReactNode;
}) {
  const {
    matched,
    origins,
    merged,
    renamed,
    skipped,
    unresolved,
    ready,
    total,
  } = syllabusSummary(data);
  const details = origins.length > 0 && <MergeDetails origins={origins} />;
  if (status?.phase !== "review" || !rawCount) {
    return (
      <UploadFeedback status={status}>
        {status?.phase === "saved" && details}
        {children}
      </UploadFeedback>
    );
  }
  const summary = [
    "原始识别 " + rawCount + " 份大纲",
    merged && "已按第一步确认结果合并 " + merged + " 组重复课程",
    renamed && "已更正 " + renamed + " 门课名",
    skipped && "已跳过 " + skipped + " 份",
    unresolved && "另有 " + unresolved + " 份待处理",
    total &&
      (ready === total
        ? total + " 条支撑关系全部匹配"
        : "支撑关系已匹配 " + ready + " / " + total + " 条"),
  ]
    .filter(Boolean)
    .join("，");
  return (
    <RecognitionFeedback
      status={status}
      matched={matched}
      summary={summary}
      details={details}
    >
      {children}
    </RecognitionFeedback>
  );
}
