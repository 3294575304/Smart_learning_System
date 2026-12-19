"use client";

import { ArrowRight, Check, Info, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import type {
  CourseSetupProgress,
  CourseSetupStep,
} from "@/services/courses/setup-progress";

const STEP_NUMBERS: Record<string, number> = {
  syllabus: 1,
  classrooms: 2,
  assessment: 3,
  graph: 4,
};

const STEP_NEXT_HINTS: Record<string, string> = {
  syllabus:
    "发布正式教学大纲后，即可继续创建「02 课程班级」，并开放「03 考核方案」与「04 知识图谱」。",
  classrooms:
    "建好课程班级后，可按班导入名单、布置作业并继续配置「03 考核方案」。",
  assessment:
    "确认成绩构成（权重合计 100%）后，即可在形成性评价数据中自动汇总总评并进入「04 知识图谱」。",
  graph: "发布正式知识图谱后，题目关联、学情画像与练习推荐才会生效。",
};

function storageKey(courseId: string, stepId: string) {
  return `zhixue.course-guide.muted.${courseId}.${stepId}`;
}

export function CourseSetupNextStepPopover({
  courseId,
  nextStep,
  completedCount,
  totalCount,
}: {
  courseId: string;
  nextStep: CourseSetupStep;
  completedCount: number;
  totalCount: number;
}) {
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    try {
      setMuted(
        window.localStorage.getItem(storageKey(courseId, nextStep.id)) === "1",
      );
    } catch {
      setMuted(false);
    }
  }, [courseId, nextStep.id]);

  function dismiss(persist: boolean) {
    setMuted(true);
    if (persist) {
      try {
        window.localStorage.setItem(storageKey(courseId, nextStep.id), "1");
      } catch {
        // Ignore storage quota / privacy mode errors.
      }
    }
  }

  function reopen() {
    setMuted(false);
    try {
      window.localStorage.removeItem(storageKey(courseId, nextStep.id));
    } catch {
      // Ignore storage errors.
    }
  }

  const stepNum = STEP_NUMBERS[nextStep.id] ?? completedCount + 1;
  const nextHint = STEP_NEXT_HINTS[nextStep.id] ?? nextStep.detail;

  if (muted) {
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs">
        <span className="text-slate-600">
          下一步：
          <strong className="font-semibold text-slate-900">
            {nextStep.title}
          </strong>
        </span>
        <div className="flex items-center gap-2">
          <button
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800"
            onClick={reopen}
            type="button"
          >
            <Info aria-hidden="true" className="size-3.5 text-sky-700" />
            显示引导
          </button>
          <Link className="tt-btn" href={nextStep.href}>
            {nextStep.action}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-label="当前步骤引导"
      className="tt-guide-popover mt-3.5 p-4"
      role="region"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-800 tabular-nums">
              第 {stepNum} / {totalCount} 步
            </span>
            <p className="text-sm font-semibold text-slate-900">
              下一步：{nextStep.title}
            </p>
          </div>
          <p className="text-xs leading-5 text-slate-600">{nextStep.detail}</p>
          {nextStep.detail !== nextHint ? (
            <p className="text-xs leading-5 text-slate-500">{nextHint}</p>
          ) : null}
        </div>
        <button
          aria-label="关闭步骤引导"
          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          onClick={() => dismiss(false)}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button
          className="text-xs text-slate-500 transition-colors hover:text-slate-800"
          onClick={() => dismiss(true)}
          type="button"
        >
          暂不提示此步骤
        </button>
        <Link className="tt-btn" href={nextStep.href}>
          {nextStep.action}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function CourseSetupBlockedHint({
  courseId,
  stepTitle,
  stepNumber,
}: {
  courseId: string;
  stepTitle: string;
  stepNumber: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900"
        onClick={() => setOpen((prev) => !prev)}
        type="button"
      >
        <Info aria-hidden="true" className="size-3 text-slate-400" />
        {open ? "收起前置说明" : "查看前置条件"}
      </button>
      {open ? (
        <div className="tt-guide-toast mt-2 space-y-2.5 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">
              01 教学大纲
            </span>
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 text-slate-400"
            />
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
              {stepNumber} {stepTitle}
            </span>
          </div>
          <p className="leading-5 text-slate-600">
            请先上传并发布正式教学大纲，系统才能基于大纲章节与课程目标生成对应的
            {stepTitle}。
          </p>
          <div className="flex justify-end">
            <Link
              className="tt-btn"
              href={`/teacher/courses/${courseId}/syllabus`}
            >
              先去发布教学大纲
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CourseSetupCompletionToast({
  open,
  onClose,
  title,
  stepLabel,
  progressPercent,
  description,
  primaryAction,
  primaryActionFirst = false,
  secondaryAction,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  stepLabel: string;
  progressPercent: number;
  description: string;
  primaryAction: { label: string; href: string };
  primaryActionFirst?: boolean;
  secondaryAction?: { label: string; href: string };
}) {
  if (!open) return null;
  const actions = primaryActionFirst
    ? [primaryAction, secondaryAction]
    : [secondaryAction, primaryAction];
  return (
    <aside
      aria-label="步骤完成引导"
      aria-live="polite"
      className="tt-guide-toast fixed right-5 bottom-5 z-40 w-[min(420px,calc(100vw-2.5rem))] overflow-hidden"
    >
      <div className="flex items-start gap-3 p-4">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"
        >
          <Check className="size-4" strokeWidth={2.4} />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 tabular-nums">
                {stepLabel}
              </span>
            </div>
            <button
              aria-label="关闭完成引导"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              onClick={onClose}
              type="button"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <p className="text-xs leading-5 text-slate-600">{description}</p>
          <div className="h-1 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="bg-brand h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${Math.min(100, Math.max(0, progressPercent))}%`,
              }}
            />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
        {actions.map((action) =>
          action ? (
            <Link
              className={action === primaryAction ? "tt-btn" : "tt-btn-line"}
              href={action.href}
              key={action.href}
            >
              {action.label}
              {action === primaryAction ? (
                <ArrowRight aria-hidden="true" className="size-3.5" />
              ) : null}
            </Link>
          ) : null,
        )}
      </div>
    </aside>
  );
}

const STEPPER_META = [
  { id: "syllabus", num: "01", label: "教学大纲", path: "syllabus" },
  { id: "classrooms", num: "02", label: "课程班级", path: "classrooms" },
  { id: "assessment", num: "03", label: "考核方案", path: "assessment-scheme" },
  { id: "graph", num: "04", label: "知识图谱", path: "knowledge-graph" },
] as const;

export function CourseSetupSubpageStepper({
  courseId,
  currentStepId,
  progress,
}: {
  courseId: string;
  currentStepId: "classrooms" | "syllabus" | "graph" | "assessment";
  progress: CourseSetupProgress;
}) {
  const byId = new Map(progress.steps.map((step) => [step.id, step]));
  return (
    <nav
      aria-label="课程建设步骤"
      className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-2.5"
    >
      <ol className="flex flex-wrap items-center gap-1.5 text-xs">
        {STEPPER_META.map((item, idx) => {
          const step = byId.get(item.id);
          const isCurrent = item.id === currentStepId;
          const isDone = step?.state === "complete";
          const isBlocked = step?.state === "blocked";
          return (
            <li key={item.id} className="inline-flex items-center gap-1.5">
              {idx > 0 ? (
                <ArrowRight
                  aria-hidden="true"
                  className="size-3 text-slate-300"
                />
              ) : null}
              <Link
                aria-current={isCurrent ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors ${
                  isCurrent
                    ? "bg-brand text-white"
                    : isDone
                      ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80"
                      : isBlocked
                        ? "bg-slate-50 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                        : "bg-slate-100/80 text-slate-700 hover:bg-sky-50 hover:text-sky-800"
                }`}
                href={`/teacher/courses/${courseId}/${item.path}`}
              >
                {isDone && !isCurrent ? (
                  <Check aria-hidden="true" className="size-3.5" />
                ) : (
                  <span className="tabular-nums opacity-80">{item.num}</span>
                )}
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ol>
      <span className="text-xs font-medium text-slate-500 tabular-nums">
        基础建设 {progress.completedCount} / {progress.totalCount}
      </span>
    </nav>
  );
}
