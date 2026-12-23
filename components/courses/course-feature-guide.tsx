"use client";

import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Crosshair,
  HelpCircle,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  withTeacherReturnOrigin,
  type CourseSubpageKey,
} from "@/lib/teacher-return-origin";

export interface CourseFeaturePrerequisite {
  label: string;
  ready: boolean;
  actionLabel?: string;
  actionHref?: string;
}

export interface CourseFeatureGuideStepObject {
  title: string;
  description?: string;
  /** 可选 CSS 选择器（如 `[data-guide-target="..."]`），匹配到可见元素时自动高亮并锚定小卡片。 */
  targetSelector?: string;
}

export type CourseFeatureGuideStep = string | CourseFeatureGuideStepObject;

export interface CourseFeatureGuideProps {
  courseId: string;
  featureKey: CourseSubpageKey;
  classroomId?: string;
  title: string;
  steps: CourseFeatureGuideStep[];
  prerequisites?: CourseFeaturePrerequisite[];
  /** 是否在首次进入或数据为空时自动展开引导（默认 true）。 */
  autoShow?: boolean;
  /** 是否内联展示（用于放入页头右侧与返回按钮平行）。 */
  inline?: boolean;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  placement: "bottom" | "top";
  arrowLeft: number;
  isTargeted: boolean;
}

const POPOVER_MAX_WIDTH = 332;
const VIEWPORT_MARGIN = 12;
const ANCHOR_GAP = 10;

function isElementVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

export function CourseFeatureGuide({
  courseId,
  featureKey,
  classroomId,
  title,
  steps,
  prerequisites = [],
  autoShow = true,
  inline = false,
}: CourseFeatureGuideProps) {
  const storageKey = `course-feature-guide-dismissed:${courseId}:${featureKey}`;
  const normalizedSteps = useMemo<CourseFeatureGuideStepObject[]>(
    () =>
      steps.map((step) => (typeof step === "string" ? { title: step } : step)),
    [steps],
  );
  const unmetCount = useMemo(
    () => prerequisites.filter((item) => !item.ready).length,
    [prerequisites],
  );
  const hasUnmet = unmetCount > 0;

  const [dismissed, setDismissed] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const highlightedElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setDismissed(false);
    }
    setHydrated(true);
  }, [storageKey]);

  const safeStepIndex = Math.min(
    stepIndex,
    Math.max(0, normalizedSteps.length - 1),
  );
  const currentStep = normalizedSteps[safeStepIndex];
  const isOpen =
    manualOpen || (hydrated && !dismissed && (autoShow || hasUnmet));

  const clearSpotlight = useCallback(() => {
    if (highlightedElRef.current) {
      highlightedElRef.current.classList.remove("ui-guide-spotlight");
      highlightedElRef.current = null;
    }
  }, []);

  const handleDismiss = useCallback(() => {
    clearSpotlight();
    setManualOpen(false);
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // ignore storage errors
    }
  }, [clearSpotlight, storageKey]);

  const handleOpenToggle = useCallback(() => {
    if (isOpen) {
      handleDismiss();
      return;
    }
    setStepIndex(0);
    setManualOpen(true);
  }, [handleDismiss, isOpen]);

  const resolveAnchorElement = useCallback((): {
    element: HTMLElement | null;
    isTargeted: boolean;
  } => {
    if (currentStep?.targetSelector) {
      const target = document.querySelector<HTMLElement>(
        currentStep.targetSelector,
      );
      if (target && isElementVisible(target)) {
        return { element: target, isTargeted: true };
      }
    }
    return { element: triggerRef.current, isTargeted: false };
  }, [currentStep?.targetSelector]);

  const computePosition = useCallback(
    (scrollTargetIntoView = false) => {
      const { element: anchorEl, isTargeted } = resolveAnchorElement();

      // 切换高亮目标元素
      if (highlightedElRef.current !== (isTargeted ? anchorEl : null)) {
        clearSpotlight();
        if (isTargeted && anchorEl) {
          anchorEl.classList.add("ui-guide-spotlight");
          highlightedElRef.current = anchorEl;
        }
      }

      if (!anchorEl) {
        setCoords(null);
        return;
      }

      if (scrollTargetIntoView && isTargeted) {
        const initialRect = anchorEl.getBoundingClientRect();
        const outOfView =
          initialRect.top < 72 || initialRect.bottom > window.innerHeight - 160;
        if (outOfView) {
          anchorEl.scrollIntoView({
            behavior: "smooth",
            block: "center",
            inline: "nearest",
          });
        }
      }

      const rect = anchorEl.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const width = Math.min(
        POPOVER_MAX_WIDTH,
        viewportW - VIEWPORT_MARGIN * 2,
      );
      const measuredHeight = popoverRef.current?.offsetHeight ?? 210;

      // 默认优先放在目标下方，底部空间不足且上方更宽裕时翻转至上方
      const spaceBelow = viewportH - rect.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
      const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_MARGIN;
      const placement: "bottom" | "top" =
        spaceBelow < measuredHeight && spaceAbove > spaceBelow
          ? "top"
          : "bottom";

      const rawTop =
        placement === "bottom"
          ? rect.bottom + ANCHOR_GAP
          : rect.top - ANCHOR_GAP - measuredHeight;
      const top = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rawTop, viewportH - measuredHeight - VIEWPORT_MARGIN),
      );

      // 水平方向以目标中心为参考，贴近右边界时自动左移，同时保持箭头指向锚点中心
      const anchorCenterX = rect.left + rect.width / 2;
      const preferredLeft = isTargeted ? rect.left : rect.right - width;
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(preferredLeft, viewportW - width - VIEWPORT_MARGIN),
      );
      const arrowLeft = Math.max(
        18,
        Math.min(anchorCenterX - left - 5, width - 28),
      );

      setCoords({
        top,
        left,
        width,
        placement,
        arrowLeft,
        isTargeted,
      });
    },
    [clearSpotlight, resolveAnchorElement],
  );

  // 打开或切换步骤时定位并高亮目标
  useEffect(() => {
    if (!isOpen || !hydrated) {
      clearSpotlight();
      return;
    }

    let rafId = 0;
    const scheduleUpdate = (scroll = false) => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => computePosition(scroll));
    };

    scheduleUpdate(true);
    // 平滑滚动结束后再次校准位置
    const settleTimer = window.setTimeout(() => scheduleUpdate(false), 280);

    const onScrollOrResize = () => scheduleUpdate(false);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      clearSpotlight();
    };
  }, [clearSpotlight, computePosition, hydrated, isOpen, safeStepIndex]);

  // Esc 快捷键关闭引导气泡
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleDismiss();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleDismiss, isOpen]);

  const handleRelocate = useCallback(() => {
    const { element, isTargeted } = resolveAnchorElement();
    if (isTargeted && element) {
      element.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
      window.setTimeout(() => computePosition(false), 260);
    }
  }, [computePosition, resolveAnchorElement]);

  const isLastStep = safeStepIndex >= normalizedSteps.length - 1;

  return (
    <div
      className={
        inline
          ? "inline-flex items-center"
          : "flex items-center justify-end"
      }
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={isOpen}
        onClick={handleOpenToggle}
        className={`inline-flex items-center gap-1.5 border text-xs font-medium transition ${
          inline ? "h-9 rounded-[10px] px-3" : "rounded-[4px] px-2.5 py-1"
        } ${
          isOpen
            ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
            : "border-slate-200 bg-white text-slate-600 hover:border-[#1b56e8]/40 hover:text-[#1b56e8]"
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5 text-[#1b56e8]" />
        <span>{title}使用引导</span>
        {hasUnmet ? (
          <span className="py-0.2 inline-flex items-center gap-1 rounded-[3px] border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-700">
            待补 {unmetCount}
          </span>
        ) : null}
      </button>

      {isOpen && hydrated && coords && currentStep
        ? createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-modal="false"
              aria-label={`${title}引导步骤 ${safeStepIndex + 1}`}
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: coords.width,
                zIndex: 55,
              }}
              className="ui-guide-popover rounded-[6px] border border-[#bfd4ff] bg-white p-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.16)]"
            >
              {/* 指向锚点的小三角 */}
              <span
                aria-hidden="true"
                style={{ left: coords.arrowLeft }}
                className={`pointer-events-none absolute h-2.5 w-2.5 rotate-45 bg-white ${
                  coords.placement === "bottom"
                    ? "-top-[6px] border-t border-l border-[#bfd4ff]"
                    : "-bottom-[6px] border-r border-b border-[#bfd4ff]"
                }`}
              />

              {/* 头部：步骤进度 + 定位提示 + 跳过 */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-[3px] bg-[#eef4ff] px-1.5 py-0.5 text-[11px] font-semibold text-[#1b56e8] tabular-nums">
                    步骤 {safeStepIndex + 1} / {normalizedSteps.length}
                  </span>
                  {coords.isTargeted ? (
                    <button
                      type="button"
                      onClick={handleRelocate}
                      title="重新定位到高亮区域"
                      className="inline-flex items-center gap-1 rounded-[3px] border border-[#bfd4ff] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#1b56e8] hover:bg-[#eef4ff]"
                    >
                      <Crosshair className="h-3 w-3" />
                      已定位
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="inline-flex items-center gap-0.5 rounded-[3px] px-1 py-0.5 text-[11px] text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <span>跳过</span>
                  <X className="h-3 w-3" />
                </button>
              </div>

              {/* 当前步骤内容 */}
              <div className="mt-2 space-y-1">
                <p className="text-[13px] leading-snug font-semibold text-slate-900">
                  {currentStep.title}
                </p>
                {currentStep.description ? (
                  <p className="text-xs leading-relaxed text-slate-600">
                    {currentStep.description}
                  </p>
                ) : null}
              </div>

              {/* 步骤快速切换点 */}
              {normalizedSteps.length > 1 ? (
                <div
                  className="mt-2.5 flex items-center gap-1.5"
                  role="tablist"
                  aria-label="切换引导步骤"
                >
                  {normalizedSteps.map((step, index) => (
                    <button
                      key={`${step.title}-${index}`}
                      type="button"
                      role="tab"
                      aria-selected={index === safeStepIndex}
                      aria-label={`第 ${index + 1} 步：${step.title}`}
                      onClick={() => setStepIndex(index)}
                      className={`h-1.5 rounded-full transition-all ${
                        index === safeStepIndex
                          ? "w-5 bg-[#1b56e8]"
                          : "w-1.5 bg-slate-200 hover:bg-slate-300"
                      }`}
                    />
                  ))}
                </div>
              ) : null}

              {/* 前置条件精简自检（带返回闭环跳转） */}
              {prerequisites.length > 0 ? (
                <div className="mt-3 space-y-1.5 rounded-[4px] border border-slate-200 bg-[#f8fbff] px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-600">
                      前置条件检查
                    </span>
                    <span className="text-[10px] text-slate-400">
                      补齐后可一键返回
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {prerequisites.map((item) => {
                      const targetHref = item.actionHref
                        ? withTeacherReturnOrigin(item.actionHref, {
                            type: "course-subpage",
                            courseId,
                            subpage: featureKey,
                            classroomId,
                          })
                        : null;
                      return (
                        <div
                          key={item.label}
                          className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            {item.ready ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            ) : (
                              <Circle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                            )}
                            <span
                              className={
                                item.ready
                                  ? "text-slate-500"
                                  : "font-medium text-slate-800"
                              }
                            >
                              {item.label}
                            </span>
                          </span>
                          {!item.ready && targetHref && item.actionLabel ? (
                            <Link
                              href={targetHref}
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-[3px] border border-[#bfd4ff] bg-[#eef4ff] px-2 py-0.5 text-[11px] font-medium text-[#1b56e8] hover:bg-[#e1ecff]"
                            >
                              {item.actionLabel}
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* 底部导航操作 */}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <button
                  type="button"
                  disabled={safeStepIndex === 0}
                  onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  className="inline-flex items-center gap-0.5 rounded-[4px] border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  上一步
                </button>
                {isLastStep ? (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="inline-flex items-center gap-1 rounded-[4px] bg-[#1b56e8] px-3 py-1 text-xs font-medium text-white hover:bg-[#1546c4]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    完成引导
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setStepIndex((prev) =>
                        Math.min(normalizedSteps.length - 1, prev + 1),
                      )
                    }
                    className="inline-flex items-center gap-0.5 rounded-[4px] bg-[#1b56e8] px-3 py-1 text-xs font-medium text-white hover:bg-[#1546c4]"
                  >
                    下一步
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
