import React from "react";
import Link from "next/link";
import { CalendarDays, Timer, GraduationCap } from "lucide-react";
import { TeachingCategoryCards } from "@/components/dashboard/teaching-category-cards";
import { examTypeLabel } from "@/services/exams/exam-types";
import {
  examListStatus,
  type ExamListItem,
} from "@/services/exams/list-filter";
export function ExamOverview({
  exams,
  now,
  drafts,
}: {
  exams: Pick<ExamListItem, "type" | "startsAt" | "endsAt" | "cancelledAt">[];
  now: number;
  drafts: number;
}) {
  const records = exams.map((item) => ({
    type: item.type,
    status: examListStatus(item, now),
  }));
  const statuses = (
    [
      ["IN_PROGRESS", "进行中"],
      ["UPCOMING", "未开始"],
      ["ENDED", "已结束"],
      ["CANCELLED", "已取消"],
    ] as const
  ).map(([status, label]) => ({
    label,
    href: "/teacher/exams?status=" + status,
    count: records.filter((r) => r.status === status).length,
  }));
  const cards = (["REGULAR", "MIDTERM", "FINAL"] as const).map((type) => {
    const group = records.filter((r) => r.type === type);
    const Icon = {
      REGULAR: Timer,
      MIDTERM: CalendarDays,
      FINAL: GraduationCap,
    }[type];
    return {
      label: examTypeLabel(type),
      href: "/teacher/exams?type=" + type,
      count: group.length,
      active: group.filter((r) => r.status === "IN_PROGRESS").length,
      secondary: group.filter((r) => r.status === "UPCOMING").length,
      illustration: (
        <g transform="rotate(10 80 65)">
          <Icon
            x={32}
            y={18}
            width={100}
            height={100}
            strokeWidth={1.1}
            fill="none"
            opacity={0.8}
          />
        </g>
      ),
    };
  });
  return (
    <TeachingCategoryCards
      kind="考试"
      allHref="/teacher/exams?page=1"
      cards={cards}
      statuses={statuses.filter((s) => s.label !== "已取消" || s.count)}
      focus={statuses[1]}
      newHref="/teacher/exams/new"
      actions={
        <>
          <Link className="tt-btn-line" href="/teacher/exams/drafts">
            试卷草稿箱 ({drafts})
          </Link>
          <Link className="tt-btn-line" href="/teacher/exams/import">
            上传试卷
          </Link>
        </>
      }
    />
  );
}
