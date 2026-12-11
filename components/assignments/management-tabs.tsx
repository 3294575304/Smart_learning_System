"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";

type Props = {
  view: "ASSIGNMENTS" | "STUDENTS";
  section: "ALL" | "CURRENT" | "HISTORY";
  courseId?: string;
  classroomId?: string;
  category?: string;
  onSelectSection?: (section: "CURRENT" | "HISTORY", href: string) => void;
};

export function AssignmentManagementTabs({
  view,
  section,
  courseId,
  classroomId,
  category,
  onSelectSection,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? "";
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setPendingLabel(null);
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, [searchKey, view, section]);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
      }
    };
  }, []);

  const tabs = [
    { label: "当前作业", view: "ASSIGNMENTS", section: "CURRENT" },
    { label: "历史作业", view: "ASSIGNMENTS", section: "HISTORY" },
    { label: "学生作业查询", view: "STUDENTS", section: "ALL" },
  ] as const;

  return (
    <nav aria-label="作业分区" className="tt-seg-tabs tt-underline-tabs">
      {tabs.map((tab) => {
        const isCurrent =
          view === tab.view && (view === "STUDENTS" || section === tab.section);
        const active = pendingLabel ? pendingLabel === tab.label : isCurrent;
        const params = new URLSearchParams({ section: tab.section });
        if (courseId) params.set("courseId", courseId);
        if (category && tab.view === "ASSIGNMENTS")
          params.set("category", category);
        if (tab.view === "STUDENTS") {
          params.set("view", "STUDENTS");
          if (classroomId) params.set("classroomId", classroomId);
        }
        const href = `/teacher/assignments?${params}`;
        return (
          <Link
            key={tab.label}
            href={href}
            prefetch={false}
            scroll={false}
            aria-current={active ? "page" : undefined}
            className="tt-seg-tab inline-flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-none"
            onClick={(event) => {
              if (
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey ||
                event.button !== 0 ||
                isCurrent
              ) {
                return;
              }
              event.preventDefault();
              // 当前作业 <-> 历史作业：直接在前端内存中 0ms 秒切，彻底告别卡顿
              if (
                onSelectSection &&
                view === "ASSIGNMENTS" &&
                tab.view === "ASSIGNMENTS"
              ) {
                onSelectSection(tab.section, href);
                return;
              }
              setPendingLabel(tab.label);
              window.dispatchEvent(
                new CustomEvent(workspaceNavigationEvent, { detail: href }),
              );
              router.push(href, { scroll: false });
              if (fallbackTimerRef.current !== null) {
                window.clearTimeout(fallbackTimerRef.current);
              }
              fallbackTimerRef.current = window.setTimeout(() => {
                window.location.assign(href);
              }, 1400);
            }}
          >
            <span>{tab.label}</span>
            {pendingLabel === tab.label ? (
              <Loader2
                aria-hidden="true"
                className="size-3 animate-spin text-slate-400"
              />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
