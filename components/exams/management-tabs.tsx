"use client";

import { Archive, ClipboardList, Loader2, UserSearch } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";

type Props = {
  view: "EXAMS" | "STUDENTS";
  section: "CURRENT" | "HISTORY";
  courseId?: string;
  classroomId?: string;
  currentCount?: number;
  historyCount?: number;
  onSelectSection?: (section: "CURRENT" | "HISTORY", href: string) => void;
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
    label: "当前考试",
    view: "EXAMS" as const,
    section: "CURRENT" as const,
    Icon: ClipboardList,
  },
  {
    key: "HISTORY",
    label: "历史考试",
    view: "EXAMS" as const,
    section: "HISTORY" as const,
    Icon: Archive,
  },
  {
    key: "STUDENTS",
    label: "学生考试查询",
    view: "STUDENTS" as const,
    section: "CURRENT" as const,
    Icon: UserSearch,
  },
] as const;

export function ExamManagementTabs({
  view,
  section,
  courseId,
  classroomId,
  currentCount,
  historyCount,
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
    const ro = new ResizeObserver(() => measure());
    ro.observe(nav);
    for (const el of itemRefs.current.values()) ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [measure]);

  const buildHref = (tab: (typeof TABS)[number]) => {
    const params = new URLSearchParams();
    if (tab.view === "STUDENTS") {
      params.set("view", "STUDENTS");
      if (courseId) params.set("courseId", courseId);
      if (classroomId) params.set("classroomId", classroomId);
      return `/teacher/exams?${params.toString()}`;
    }
    params.set("section", tab.section);
    if (courseId) params.set("courseId", courseId);
    return `/teacher/exams?${params.toString()}`;
  };

  const countFor = (key: (typeof TABS)[number]["key"]) => {
    if (key === "CURRENT" && typeof currentCount === "number") {
      return currentCount;
    }
    if (key === "HISTORY" && typeof historyCount === "number") {
      return historyCount;
    }
    return undefined;
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <nav
        ref={navRef}
        aria-label="考试管理视图"
        className="tt-seg-tabs relative inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[10px] border border-slate-200/80 bg-slate-100/90 p-1"
      >
        {indicator ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-0 rounded-[7px] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.08),0_0_0_1px_rgba(14,116,144,0.12)]"
            style={{
              width: indicator.width,
              height: indicator.height,
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
              transition: enableTransition
                ? "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1), height 280ms cubic-bezier(0.22, 1, 0.36, 1)"
                : "none",
            }}
          />
        ) : null}
        {TABS.map((tab) => {
          const isCurrent =
            tab.view === "STUDENTS"
              ? view === "STUDENTS"
              : view === "EXAMS" && section === tab.section;
          const active = pendingLabel ? pendingLabel === tab.label : isCurrent;
          const href = buildHref(tab);
          const Icon = tab.Icon;
          const count = countFor(tab.key);

          return (
            <Link
              key={tab.key}
              ref={(node) => {
                if (node) itemRefs.current.set(tab.key, node);
                else itemRefs.current.delete(tab.key);
              }}
              href={href}
              prefetch={false}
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
                if (
                  onSelectSection &&
                  view === "EXAMS" &&
                  tab.view === "EXAMS"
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
              <Icon
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-colors ${
                  active ? "text-sky-700" : "text-slate-400"
                }`}
              />
              <span>{tab.label}</span>
              {typeof count === "number" ? (
                <span
                  className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold tabular-nums ${
                    active
                      ? "bg-sky-100/90 text-sky-700"
                      : "bg-slate-200/75 text-slate-500"
                  }`}
                >
                  {count}
                </span>
              ) : null}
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
          ? "按学生姓名或学号检索跨场次考试成绩、缺考与切屏明细"
          : section === "HISTORY"
            ? "含已结课班级考试（可续批与查成绩）与已取消考试，学生均不可作答"
            : "管理本学期授课班级的考试安排、监考与批改"}
      </p>
    </div>
  );
}
