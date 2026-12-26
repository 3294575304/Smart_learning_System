"use client";

import { BarChart3, ClipboardCheck, FileText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  examMonitorHref,
  examWorkspaceHref,
  teacherAssessmentHref,
} from "@/services/exams/classroom-navigation";

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function TeacherAssignmentNav({
  assignmentId,
  active,
  examSessionId,
  classroomId,
  listContext,
  hint,
  label,
  localExamReview = false,
}: {
  assignmentId: string;
  active: "content" | "submissions" | "results" | "monitor";
  examSessionId?: string | null;
  classroomId?: string;
  listContext?: string;
  hint?: ReactNode;
  label?: string;
  localExamReview?: boolean;
}) {
  const base = teacherAssessmentHref(assignmentId, examSessionId);
  const items = useMemo(
    () =>
      [
        {
          key: "content" as const,
          itemLabel: examSessionId ? "查看试卷" : "作业内容",
          href: base,
          Icon: FileText,
        },
        {
          key: "submissions" as const,
          itemLabel: examSessionId ? "答卷与批改" : "提交与批改",
          href: `${base}/submissions`,
          Icon: ClipboardCheck,
        },
        {
          key: "results" as const,
          itemLabel: "成绩统计",
          href: `${base}/results`,
          Icon: BarChart3,
        },
        ...(examSessionId && classroomId
          ? [
              {
                key: "monitor" as const,
                itemLabel: "监考与公布",
                href: examMonitorHref(examSessionId, classroomId),
                Icon: ShieldCheck,
              },
            ]
          : []),
      ] as const,
    [base, classroomId, examSessionId],
  );

  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLAnchorElement>>(new Map());
  const [optimisticActive, setOptimisticActive] = useState<string | null>(null);
  const [indicator, setIndicator] = useState<IndicatorRect | null>(null);
  const [enableTransition, setEnableTransition] = useState(false);

  const currentKey = optimisticActive ?? active;

  useEffect(() => {
    setOptimisticActive(null);
  }, [active]);

  const measure = useCallback(() => {
    const nav = navRef.current;
    const el = itemRefs.current.get(currentKey);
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
  }, [currentKey]);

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
  }, [measure, items.length]);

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
        aria-label={label ?? (examSessionId ? "当前考试导航" : "当前作业导航")}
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
        {items.map(({ key, itemLabel, href, Icon }) => {
          const isCurrent = key === currentKey;
          const isLocal =
            localExamReview && (key === "submissions" || key === "results");
          return (
            <Link
              ref={(el) => setItemRef(key, el)}
              data-local-navigation={isLocal ? true : undefined}
              key={key}
              href={examWorkspaceHref(href, listContext)}
              aria-current={key === active ? "page" : undefined}
              onClick={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  event.button !== 0
                ) {
                  return;
                }
                if (!isLocal && key !== active) {
                  setOptimisticActive(key);
                }
              }}
              className={`relative z-10 inline-flex min-h-8 items-center gap-1.5 rounded-[7px] px-3.5 py-1.5 text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                isCurrent
                  ? "font-semibold text-sky-700"
                  : "font-medium text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon
                aria-hidden="true"
                className={`size-3.5 shrink-0 transition-colors ${
                  isCurrent ? "text-sky-700" : "text-slate-400"
                }`}
              />
              {itemLabel}
            </Link>
          );
        })}
      </nav>
      {hint ? (
        <p className="px-1 text-xs leading-5 text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}
