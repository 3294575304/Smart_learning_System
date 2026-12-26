"use client";

import { Trash2, Users } from "lucide-react";
import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState } from "react";

import {
  teacherClassroomListHref,
  type TeacherClassroomFilters,
} from "@/lib/teacher-classroom-list-route";

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function TeacherClassroomListNavigation({
  filters,
  history = false,
}: {
  filters: TeacherClassroomFilters;
  history?: boolean;
}) {
  const activeKey = history ? "DELETED" : "LIST";
  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const [indicator, setIndicator] = useState<IndicatorRect | null>(null);
  const [enableTransition, setEnableTransition] = useState(false);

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

  const tabs = [
    {
      key: "LIST",
      label: "班级列表",
      href: teacherClassroomListHref(filters),
      active: !history,
      Icon: Users,
    },
    {
      key: "DELETED",
      label: "已删除班级",
      href: teacherClassroomListHref(filters, true),
      active: history,
      Icon: Trash2,
    },
  ] as const;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <nav
        ref={navRef}
        aria-label="班级视图"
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
        {tabs.map((tab) => {
          const Icon = tab.Icon;
          return (
            <Link
              key={tab.key}
              ref={(node) => {
                if (node) itemRefs.current.set(tab.key, node);
                else itemRefs.current.delete(tab.key);
              }}
              aria-current={tab.active ? "page" : undefined}
              className={`relative z-10 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                tab.active
                  ? "font-semibold text-sky-700"
                  : "font-medium text-slate-600 hover:text-slate-900"
              }`}
              href={tab.href}
            >
              <Icon
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-colors ${
                  tab.active ? "text-sky-700" : "text-slate-400"
                }`}
              />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
      <p className="px-1 text-xs leading-5 text-slate-500">
        {history
          ? "仅保留已删除或解散的班级追溯记录；已结课班级请在「班级列表」中筛选查看"
          : "含授课中与已结课/归档班级；已结课班级保留完整教学数据，可按状态筛选"}
      </p>
    </div>
  );
}
