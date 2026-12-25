"use client";

import {
  ArrowRight,
  Check,
  ChevronDown,
  Info,
  Lock,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  markCourseJustGraduated,
  rememberCourseEntryKind,
  type CourseEntryKind,
} from "@/lib/course-entry-transition";
import type {
  CourseSetupProgress,
  CourseSetupStep,
} from "@/services/courses/setup-progress";

export function CourseEntryKindSync({
  courseId,
  kind,
}: {
  courseId: string;
  kind: CourseEntryKind;
}) {
  useEffect(() => {
    rememberCourseEntryKind(courseId, kind);
  }, [courseId, kind]);
  return null;
}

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
              onClick={() => {
                const match = action.href.match(
                  /^\/teacher\/courses\/([^/?#]+)$/u,
                );
                if (match?.[1] && progressPercent >= 100) {
                  markCourseJustGraduated(match[1]);
                }
              }}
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
  {
    id: "syllabus",
    num: "01",
    label: "教学大纲",
    desc: "上传 PDF 解析目标与章节结构",
    path: "syllabus",
  },
  {
    id: "classrooms",
    num: "02",
    label: "授课班级",
    desc: "创建或关联本学期教学班",
    path: "classrooms",
  },
  {
    id: "assessment",
    num: "03",
    label: "考核方案",
    desc: "核对平时、实验与考试权重",
    path: "assessment-scheme",
  },
  {
    id: "graph",
    num: "04",
    label: "知识图谱",
    desc: "基于大纲生成课程知识图谱",
    path: "knowledge-graph",
  },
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
  const [expanded, setExpanded] = useState(false);
  const byId = new Map(progress.steps.map((step) => [step.id, step]));
  const totalCount = Math.max(progress.totalCount, 1);
  const completedCount = progress.completedCount;
  const ringCircumference = 75.4;
  const ringOffset = ringCircumference * (1 - completedCount / totalCount);
  const currentStep = byId.get(currentStepId);
  const currentMeta =
    STEPPER_META.find((item) => item.id === currentStepId) ?? STEPPER_META[0];
  const nextStep =
    progress.nextStep && progress.nextStep.id !== currentStepId
      ? progress.nextStep
      : null;
  const nextMeta = nextStep
    ? STEPPER_META.find((item) => item.id === nextStep.id)
    : null;
  const allCompleted = completedCount >= totalCount;
  const showNextBanner =
    currentStep?.state === "complete" && (Boolean(nextStep) || allCompleted);

  useEffect(() => {
    rememberCourseEntryKind(courseId, allCompleted ? "ready" : "onboarding");
  }, [courseId, allCompleted]);

  return (
    <nav
      aria-label="课程建设步骤"
      className="tt-stepper-morph overflow-hidden rounded-[14px] border border-sky-200/80 bg-white shadow-[0_8px_22px_-16px_rgb(3_105_161/0.16)]"
    >
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
        style={{
          background:
            "radial-gradient(460px 140px at 8% 0%, rgba(14,165,233,0.1), transparent 72%), linear-gradient(135deg, #eef7ff 0%, #f8fbff 55%, #ffffff 100%)",
        }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-sky-700 text-white"
          >
            <Sparkles className="size-4" />
          </span>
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
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 font-semibold transition-all duration-200 ${
                      isCurrent
                        ? "border-sky-600 bg-sky-700 text-white shadow-[0_6px_14px_-6px_rgb(3_105_161/0.55),0_0_0_3px_rgb(56_189_248/0.18)]"
                        : isDone
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-300 hover:bg-emerald-100/70"
                          : isBlocked
                            ? "border-dashed border-slate-200 bg-slate-50/80 text-slate-400 hover:border-slate-300 hover:text-slate-600"
                            : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                    }`}
                    href={`/teacher/courses/${courseId}/${item.path}`}
                    prefetch
                  >
                    {isDone && !isCurrent ? (
                      <Check aria-hidden="true" className="size-3.5" />
                    ) : isBlocked && !isCurrent ? (
                      <Lock aria-hidden="true" className="size-3" />
                    ) : (
                      <span className="tabular-nums opacity-85">
                        {item.num}
                      </span>
                    )}
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-lg border border-sky-200/80 bg-white/90 px-2.5 py-1">
            <svg
              aria-hidden="true"
              className="size-6 -rotate-90"
              viewBox="0 0 30 30"
            >
              <circle
                cx="15"
                cy="15"
                r="12"
                fill="none"
                stroke="#e2e8f0"
                strokeWidth="3.2"
              />
              <circle
                cx="15"
                cy="15"
                r="12"
                fill="none"
                stroke={completedCount >= totalCount ? "#10b981" : "#0284c7"}
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <span className="text-xs font-bold text-slate-800 tabular-nums">
              {completedCount} / {totalCount}
            </span>
          </div>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
          >
            <span>{expanded ? "收起总览" : "展开总览"}</span>
            <ChevronDown
              aria-hidden="true"
              className={`size-3.5 transition-transform duration-300 ${
                expanded ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>
      </div>

      {/* 当前步骤已完成时，直接衔接下一步 */}
      {showNextBanner ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-emerald-200/70 bg-gradient-to-r from-emerald-50/90 to-sky-50/70 px-4 py-2.5"
        >
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
              <Check aria-hidden="true" className="size-3" />
            </span>
            <strong className="font-semibold text-emerald-900">
              {allCompleted
                ? "4 项开课准备已全部就绪"
                : `${currentMeta.num} ${currentMeta.label}已完成`}
            </strong>
          </div>
          <Link
            href={
              allCompleted
                ? `/teacher/courses/${courseId}`
                : (nextStep?.href ?? `/teacher/courses/${courseId}`)
            }
            onClick={() => {
              if (allCompleted) {
                markCourseJustGraduated(courseId);
              }
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
          >
            <span>
              {allCompleted
                ? "进入课程工作区"
                : nextMeta
                  ? `继续 ${nextMeta.num} ${nextMeta.label}`
                  : "前往下一步"}
            </span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      ) : null}

      {/* 原地丝滑展开/收起四步总览卡片 */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
          expanded
            ? "grid-rows-[1fr] border-t border-sky-100 opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <div className="grid grid-cols-1 gap-3 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPPER_META.map((item) => {
              const step = byId.get(item.id);
              const isCurrent = item.id === currentStepId;
              const isDone = step?.state === "complete";
              const isBlocked = step?.state === "blocked";
              return (
                <Link
                  key={item.id}
                  href={`/teacher/courses/${courseId}/${item.path}`}
                  onClick={() => setExpanded(false)}
                  className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 transition-all ${
                    isCurrent
                      ? "border-sky-400 bg-sky-50/70 shadow-[0_0_0_2px_rgb(56_189_248/0.16)]"
                      : isDone
                        ? "border-emerald-200 bg-emerald-50/35 hover:border-emerald-300"
                        : isBlocked
                          ? "border-dashed border-slate-200 bg-slate-50/70 opacity-75"
                          : "border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        isCurrent
                          ? "text-sky-700"
                          : isDone
                            ? "text-emerald-700"
                            : "text-slate-400"
                      }`}
                    >
                      {item.num} {item.label}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        isCurrent
                          ? "bg-sky-100 text-sky-800"
                          : isDone
                            ? "bg-emerald-100 text-emerald-700"
                            : isBlocked
                              ? "bg-slate-100 text-slate-500"
                              : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {isCurrent
                        ? "当前页"
                        : isDone
                          ? "已完成"
                          : isBlocked
                            ? "待前置"
                            : "可前往"}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs leading-5 text-slate-500">
                    {isBlocked
                      ? "需先发布 01 教学大纲"
                      : step?.detail || item.desc}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}
