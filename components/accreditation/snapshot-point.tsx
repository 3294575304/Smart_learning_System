"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { CoursePointMappingEntry } from "@/services/accreditation/helpers";

const percent = new Intl.NumberFormat("zh-CN", {
  style: "percent",
  maximumFractionDigits: 4,
});

export function formatSupportWeight(weight: number) {
  return percent.format(weight);
}

export function SnapshotPoint({
  course,
  point,
  requirement,
}: {
  course: string;
  point: CoursePointMappingEntry;
  requirement?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    const popup = panel.current;
    const button = trigger.current;
    if (!open || !popup || !button) return;
    // 进入浏览器顶层，避免说明被表格滚动区域截断。
    popup.showPopover?.();
    const anchor = button.getBoundingClientRect();
    const above = anchor.top - 14;
    const below = window.innerHeight - anchor.bottom - 14;
    const flip = below < popup.offsetHeight && above > below;
    popup.style.maxHeight = Math.max(0, flip ? above : below) + "px";
    popup.style.top =
      (flip ? anchor.top - popup.offsetHeight - 6 : anchor.bottom + 6) + "px";
    popup.style.left =
      Math.max(
        8,
        Math.min(anchor.left, window.innerWidth - popup.offsetWidth - 8),
      ) + "px";

    function dismiss(event: Event) {
      if (
        event.target instanceof Node &&
        (popup?.contains(event.target) || button?.contains(event.target))
      )
        return;
      setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (popup?.contains(document.activeElement))
        button?.focus({ preventScroll: true });
      setOpen(false);
    }
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      popup.hidePopover?.();
    };
  }, [open]);

  return (
    <span
      onPointerEnter={(event) => {
        clearTimeout(timer.current);
        if (event.pointerType === "mouse" && !open)
          timer.current = setTimeout(() => setOpen(true), 180);
      }}
      onPointerLeave={(event) => {
        clearTimeout(timer.current);
        if (event.pointerType === "mouse")
          timer.current = setTimeout(() => setOpen(false), 160);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={course + " 指标点 " + point.pointId + " 说明和课程支撑权重"}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => {
          clearTimeout(timer.current);
          setOpen(true);
        }}
        className={
          "min-h-6 max-w-full min-w-10 rounded-md px-2 py-0.5 text-xs font-semibold wrap-anywhere tabular-nums hover:ring-1 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none md:min-w-11 " +
          (point.alphaValid
            ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
            : "bg-amber-50 text-amber-800 hover:bg-amber-100")
        }
      >
        {point.pointId} · {formatSupportWeight(point.courseWeight)}
      </button>
      {open && (
        <span
          id={id}
          ref={panel}
          popover="manual"
          role="tooltip"
          className="fixed inset-auto z-[120] m-0 w-80 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-xs leading-5 font-normal wrap-anywhere text-slate-700 shadow-lg"
        >
          <strong className="block text-slate-900">
            指标点 {point.pointId}
            {requirement && " · " + requirement}
          </strong>
          <span className="mt-1 block whitespace-pre-line">
            {point.pointDescription.trim() || "暂无指标点说明"}
          </span>
          <span className="mt-1.5 block font-semibold text-sky-800">
            {course} · 课程支撑权重 {percent.format(point.courseWeight)}
          </span>
        </span>
      )}
    </span>
  );
}
