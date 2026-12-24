"use client";

import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { PaperUpload } from "./paper-upload";
import type { DraftSummary } from "./paper-draft-list";

export function ExamCreateShell({
  courses,
  drafts,
  children,
}: {
  courses: Array<{ id: string; name: string; term: string }>;
  drafts: DraftSummary[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const inOnlineSubStep =
    pathname.endsWith("/questions") || pathname.endsWith("/review");
  const [mode, setMode] = useState<"online" | "upload">("online");
  const activeMode = inOnlineSubStep ? "online" : mode;
  const pendingDraftsCount = drafts.filter(
    (item) => item.status !== "PUBLISHED",
  ).length;

  return (
    <div className="space-y-4">
      {!inOnlineSubStep ? (
        <SegmentedTabs
          ariaLabel="创建考试方式"
          items={[
            { value: "online", label: "在线组卷" },
            {
              value: "upload",
              label: "上传试卷",
              count: pendingDraftsCount > 0 ? pendingDraftsCount : null,
            },
          ]}
          onChange={setMode}
          size="md"
          value={activeMode}
        />
      ) : null}
      <div key={activeMode} className="sl-fade-slide">
        {activeMode === "upload" ? (
          <PaperUpload courses={courses} drafts={drafts} />
        ) : (
          children
        )}
      </div>
    </div>
  );
}
