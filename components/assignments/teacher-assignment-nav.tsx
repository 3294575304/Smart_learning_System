import Link from "next/link";
import type { ReactNode } from "react";
import {
  examMonitorHref,
  examWorkspaceHref,
  teacherAssessmentHref,
} from "@/services/exams/classroom-navigation";

export function TeacherAssignmentNav({
  assignmentId,
  active,
  examSessionId,
  classroomId,
  listContext,
  hint,
}: {
  assignmentId: string;
  active: "content" | "submissions" | "results" | "monitor";
  examSessionId?: string | null;
  classroomId?: string;
  listContext?: string;
  hint?: ReactNode;
}) {
  const base = teacherAssessmentHref(assignmentId, examSessionId);
  // Match the exam classroom entry: use browser navigation for all exam tabs.
  const TabLink = examSessionId ? "a" : Link;
  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
      <nav
        aria-label={examSessionId ? "当前考试导航" : "当前作业导航"}
        className="tt-seg-tabs"
      >
        {[
          ["content", examSessionId ? "查看试卷" : "作业内容", base],
          [
            "submissions",
            examSessionId ? "答卷与批改" : "提交与批改",
            `${base}/submissions`,
          ],
          ["results", "成绩统计", `${base}/results`],
          ...(examSessionId && classroomId
            ? [
                [
                  "monitor",
                  "监考与公布",
                  examMonitorHref(examSessionId, classroomId),
                ],
              ]
            : []),
        ].map(([key, label, href]) => (
          <TabLink
            key={key}
            href={examWorkspaceHref(href, listContext)}
            aria-current={key === active ? "page" : undefined}
            className="tt-seg-tab focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
          >
            {label}
          </TabLink>
        ))}
      </nav>
      {hint ? <p className="text-xs leading-5 text-slate-500">{hint}</p> : null}
    </div>
  );
}
