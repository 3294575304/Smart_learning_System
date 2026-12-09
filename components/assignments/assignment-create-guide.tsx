"use client";

import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  HelpCircle,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface GuideStep {
  title: string;
  description: string;
  targetSelector: string;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    title: "先填作业名称，再在右侧确认班级与截止时间",
    description:
      "作业说明为选填，默认收起不占空间；右侧选定课程后，下方题库会自动同步该课程题目。",
    targetSelector: '[data-guide-target="assignment-basic"]',
  },
  {
    title: "用单行筛选与题型胶囊挑题，或点「智能组卷」",
    description:
      "每道题直接展示题干摘要并支持原地预览；勾选后右侧「已选题目速览」会实时同步。",
    targetSelector: '[data-guide-target="assignment-picker"]',
  },
  {
    title: "核对总分后，点击「发布作业」即可发给学生",
    description:
      "可在「已选题目」中按题型批量设单题分或一键推荐整数配分，也可先保存草稿稍后发布。",
    targetSelector: '[data-guide-target="assignment-footer"]',
  },
];

const STORAGE_KEY = "zhixue.assignment-create-guide.dismissed.v1";

export function AssignmentCreateGuide({
  autoShow = true,
}: {
  autoShow?: boolean;
}) {
  const [hydrated, setHydrated] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [isTargeted, setIsTargeted] = useState(false);
  const highlightedElRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      setDismissed(false);
    }
    setHydrated(true);
  }, []);

  const isOpen = manualOpen || (hydrated && !dismissed && autoShow);
  const currentStep = GUIDE_STEPS[stepIndex] ?? GUIDE_STEPS[0];

  const clearSpotlight = useCallback(() => {
    if (highlightedElRef.current) {
      highlightedElRef.current.classList.remove("ui-guide-spotlight");
      highlightedElRef.current = null;
    }
  }, []);

  const closeGuide = useCallback(
    (persist = true) => {
      clearSpotlight();
      setManualOpen(false);
      if (persist) {
        setDismissed(true);
        try {
          window.localStorage.setItem(STORAGE_KEY, "1");
        } catch {
          // Ignore storage errors.
        }
      }
    },
    [clearSpotlight],
  );

  useEffect(() => {
    clearSpotlight();
    if (!isOpen) return;
    const target = document.querySelector<HTMLElement>(
      currentStep.targetSelector,
    );
    if (target) {
      target.classList.add("ui-guide-spotlight");
      highlightedElRef.current = target;
      setIsTargeted(true);
      target.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      setIsTargeted(false);
    }
    return () => clearSpotlight();
  }, [isOpen, currentStep.targetSelector, clearSpotlight]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setStepIndex(0);
          setManualOpen(true);
        }}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50/85 px-3 py-1 text-xs font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100/80"
      >
        <HelpCircle aria-hidden="true" className="size-3.5" />
        <span>创建作业使用引导</span>
      </button>

      {isOpen && typeof document !== "undefined"
        ? createPortal(
            <aside
              aria-label="创建作业使用引导"
              className="fixed bottom-6 left-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-sky-200 bg-white p-4 shadow-2xl sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 tabular-nums">
                    步骤 {stepIndex + 1} / {GUIDE_STEPS.length}
                  </span>
                  {isTargeted ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-sky-200/70 bg-sky-50 px-2 py-0.5 text-xs text-sky-700">
                      <Crosshair aria-hidden="true" className="size-3" />
                      已定位
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => closeGuide(true)}
                  className="inline-flex items-center gap-0.5 text-xs text-slate-500 hover:text-slate-800"
                >
                  跳过
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>

              <div className="mt-3 space-y-1.5">
                <h3 className="text-base leading-snug font-bold text-slate-900">
                  {currentStep.title}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  {currentStep.description}
                </p>
              </div>

              <div className="mt-3 flex items-center gap-1.5">
                {GUIDE_STEPS.map((_, idx) => (
                  <span
                    key={idx}
                    className={
                      idx === stepIndex
                        ? "h-1.5 w-5 rounded-full bg-blue-600 transition-all"
                        : "h-1.5 w-1.5 rounded-full bg-slate-200 transition-all"
                    }
                  />
                ))}
              </div>

              <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={stepIndex === 0}
                  onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  上一步
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (stepIndex >= GUIDE_STEPS.length - 1) {
                      closeGuide(true);
                    } else {
                      setStepIndex((prev) => prev + 1);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  {stepIndex >= GUIDE_STEPS.length - 1 ? (
                    "完成引导"
                  ) : (
                    <>
                      下一步
                      <ChevronRight aria-hidden="true" className="size-3.5" />
                    </>
                  )}
                </button>
              </div>
            </aside>,
            document.body,
          )
        : null}
    </>
  );
}
