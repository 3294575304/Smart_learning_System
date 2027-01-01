"use client";

import { Archive, ClipboardList, Loader2, UserSearch } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";
import { assignmentListHref } from "@/services/assignments/list-filter";
import type { AssignmentListQuery } from "@/services/assignments/schemas";

type Props = {
  view: "ASSIGNMENTS" | "STUDENTS";
  section: "ALL" | "CURRENT" | "HISTORY";
  courseId?: string;
  classroomId?: string;
  category?: string;
  listQuery?: AssignmentListQuery;
  onSelectSection?: (href: string) => void;
};

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const TABS = [
  {
    key: "CURRENT",
    label: "当前作业",
    view: "ASSIGNMENTS" as const,
    section: "CURRENT" as const,
    Icon: ClipboardList,
  },
  {
    key: "HISTORY",
    label: "历史作业",
    view: "ASSIGNMENTS" as const,
    section: "HISTORY" as const,
    Icon: Archive,
  },
  {
    key: "STUDENTS",
    label: "学生作业查询",
    view: "STUDENTS" as const,
    section: "ALL" as const,
    Icon: UserSearch,
  },
] as const;

export function AssignmentManagementTabs({
  view,
  section,
  courseId,
  classroomId,
  category,
  listQuery,
  onSelectSection,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? "";
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const [indicator, setIndicator] = useState<IndicatorRect | null>(null);
  const [enableTransition, setEnableTransition] = useState(false);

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

  const activeKey = pendingLabel
    ? (TABS.find((t) => t.label === pendingLabel)?.key ?? "CURRENT")
    : view === "STUDENTS"
      ? "STUDENTS"
      : section === "HISTORY"
        ? "HISTORY"
        : "CURRENT";

  const measure = useCallback(() => {
    const nav = navRef.current;
    const el = itemRefs.current.get(activeKey);
    if (!nav || !el) {
      setIndicator(null);
      return;
    }
    const next: IndicatorRect = {
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    };
    setIndicator((prev) =>
      prev &&
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, [activeKey]);

  useEffect(() => {
    measure();
    const rafId = window.requestAnimationFrame(() => setEnableTransition(true));
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(rafId);
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(nav);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [measure]);

  const setItemRef = useCallback(
    (key: string, el: HTMLAnchorElement | null) => {
      if (el) itemRefs.current.set(key, el);
      else itemRefs.current.delete(key);
    },
    [],
  );

  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-xs">
      <nav
        ref={navRef}
        aria-label="作业分区"
        className="tt-seg-tabs relative inline-flex max-w-full flex-wrap items-center gap-1 rounded-[10px] bg-slate-100/90 p-1"
      >
        {indicator ? (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 left-0 rounded-[7px] bg-white shadow-xs ring-1 ring-slate-900/5 ${
              enableTransition
                ? "transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                : ""
            }`}
            style={{
              width: `${indicator.width}px`,
              height: `${indicator.height}px`,
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
            }}
          />
        ) : null}
        {TABS.map((tab) => {
          const isCurrent =
            view === tab.view &&
            (view === "STUDENTS" || section === tab.section);
          const active = tab.key === activeKey;
          const params = new URLSearchParams({ section: tab.section });
          if (courseId) params.set("courseId", courseId);
          if (category && tab.view === "ASSIGNMENTS")
            params.set("category", category);
          if (tab.view === "STUDENTS") {
            params.set("view", "STUDENTS");
            if (classroomId) params.set("classroomId", classroomId);
          }
          // 普通点击、在新标签中打开与刷新均按同一组筛选条件展示。
          const href =
            tab.view === "ASSIGNMENTS" && listQuery
              ? assignmentListHref(
                  tab.section === listQuery.section
                    ? listQuery
                    : {
                        ...listQuery,
                        section: tab.section,
                        status: undefined,
                        classroomId: undefined,
                        pendingOnly: false,
                        page: 1,
                      },
                )
              : `/teacher/assignments?${params}`;
          const { Icon } = tab;
          return (
            <Link
              ref={(el) => setItemRef(tab.key, el)}
              key={tab.label}
              href={href}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={`relative z-10 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                active
                  ? "font-semibold text-sky-700"
                  : "font-medium text-slate-600 hover:text-slate-900"
              }`}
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
                  onSelectSection(href);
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
              <Icon
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-colors ${
                  active ? "text-sky-700" : "text-slate-400"
                }`}
              />
              <span>{tab.label}</span>
              {pendingLabel === tab.label ? (
                <Loader2
                  aria-hidden="true"
                  className="size-3 animate-spin text-sky-600"
                />
              ) : null}
            </Link>
          );
        })}
      </nav>
      <p className="px-1 text-xs leading-5 text-slate-500">
        {view === "STUDENTS"
          ? "按学生维度检索跨班作业提交与得分明细"
          : section === "HISTORY"
            ? "含已结课班级作业（可续批与公布成绩）与已撤销作业（可复制重发），均不可作答"
            : "管理本学期授课班级的草稿与进行中作业"}
      </p>
    </div>
  );
}
