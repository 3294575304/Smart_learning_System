"use client";
import { moveTabFocus } from "@/components/ui/tab-list-keys";

import Link from "next/link";
import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export interface SegmentedTabItem<T extends string = string> {
  value: T;
  label: ReactNode;
  href?: string;
  count?: number | null;
  icon?: ReactNode;
  accent?: "default" | "ai";
  title?: string;
}

interface IndicatorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function SegmentedTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = "sm",
  asNav = false,
  className = "",
}: {
  items: ReadonlyArray<SegmentedTabItem<T>>;
  value: T;
  onChange?: (value: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  asNav?: boolean;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [optimisticValue, setOptimisticValue] = useState<T | null>(null);
  const [indicator, setIndicator] = useState<IndicatorRect | null>(null);
  const [enableTransition, setEnableTransition] = useState(false);

  const activeValue = optimisticValue ?? value;

  useEffect(() => {
    setOptimisticValue(null);
  }, [value]);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeEl = itemRefs.current.get(activeValue);
    if (!container || !activeEl) {
      setIndicator(null);
      return;
    }
    const nextRect: IndicatorRect = {
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
    };
    setIndicator((prev) => {
      if (
        prev &&
        prev.left === nextRect.left &&
        prev.top === nextRect.top &&
        prev.width === nextRect.width &&
        prev.height === nextRect.height
      ) {
        return prev;
      }
      return nextRect;
    });
  }, [activeValue]);

  useEffect(() => {
    measure();
    const rafId = window.requestAnimationFrame(() => {
      setEnableTransition(true);
    });
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(rafId);
    }
    const observer = new ResizeObserver(() => measure());
    observer.observe(container);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [measure, items.length]);

  const setItemRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      itemRefs.current.set(key, el);
    } else {
      itemRefs.current.delete(key);
    }
  }, []);

  const itemSizeClass =
    size === "md"
      ? "min-h-9 rounded-[8px] px-4 py-1.5 text-sm"
      : "min-h-8 rounded-[7px] px-3 py-1 text-xs";

  const containerClass = `relative inline-flex max-w-full flex-wrap items-center gap-1 rounded-[10px] bg-slate-100/90 p-1 ${className}`;

  const content = (
    <>
      {indicator ? (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 bg-white shadow-[0_1px_3px_rgb(15_23_42/0.09),0_1px_1px_rgb(15_23_42/0.04)] ${
            size === "md" ? "rounded-[8px]" : "rounded-[7px]"
          } ${
            enableTransition
              ? "transition-[transform,width,height] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              : ""
          }`}
          style={{
            width: `${indicator.width}px`,
            height: `${indicator.height}px`,
            transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
          }}
        />
      ) : null}

      {items.map((item) => {
        const isActive = item.value === activeValue;
        const activeTextClass =
          item.accent === "ai"
            ? "font-semibold text-violet-700"
            : "font-semibold text-slate-900";
        const fallbackActiveBg = !indicator && isActive
          ? "bg-white shadow-[0_1px_3px_rgb(15_23_42/0.09)]"
          : "";
        const sharedClass = `relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 ${itemSizeClass} ${
          isActive
            ? `${activeTextClass} ${fallbackActiveBg}`
            : "font-medium text-slate-600 hover:text-slate-900"
        }`;

        const inner = (
          <>
            {item.icon}
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span
                className={`text-[11px] tabular-nums ${
                  isActive ? "text-slate-500" : "text-slate-400"
                }`}
              >
                {item.count}
              </span>
            ) : null}
          </>
        );

        if (item.href) {
          return (
            <Link
              key={item.value}
              ref={(el) => setItemRef(item.value, el)}
              href={item.href}
              prefetch
              aria-current={isActive ? "page" : undefined}
              title={item.title}
              onClick={() => {
                if (item.value !== value) {
                  setOptimisticValue(item.value);
                }
              }}
              className={sharedClass}
            >
              {inner}
            </Link>
          );
        }

        return (
          <button
            key={item.value}
            ref={(el) => setItemRef(item.value, el)}
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={asNav || isActive || !items.some(entry => entry.value === activeValue) && item === items[0] ? 0 : -1}
            title={item.title}
            onClick={() => {
              if (item.value !== activeValue) {
                onChange?.(item.value);
              }
            }}
            className={sharedClass}
          >
            {inner}
          </button>
        );
      })}
    </>
  );

  if (asNav) {
    return (
      <nav aria-label={ariaLabel} className="inline-flex max-w-full">
        <div ref={containerRef} className={containerClass}>
          {content}
        </div>
      </nav>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label={ariaLabel}
      className={containerClass}
      role="tablist" onKeyDown={moveTabFocus}
    >
      {content}
    </div>
  );
}
