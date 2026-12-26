import React from "react";
import { ArrowRight } from "lucide-react";
import { StudentPageLink } from "./student-page-link";
import { TaskEntryArt } from "./task-entry-art";
import type { StudentTaskItem } from "@/services/dashboard/student-task-overview";

const captions = {
  assignment: ["作答与批改记录", "份已提交"],
  exam: ["考试安排与成绩", "场已出分"],
  attendance: ["签到与出勤记录", "次出勤"],
  survey: ["填写与提交记录", "份已填写"],
};

export function TaskEntryCard({
  href,
  kind,
  label,
  count,
  completed,
}: {
  href: string;
  kind: StudentTaskItem["kind"];
  label: string;
  count?: number;
  completed?: number;
}) {
  const [caption, unit] = captions[kind];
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
