"use client";
import { useState, type ReactNode } from "react";
import {
  ChevronUp,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ListChecks,
} from "lucide-react";
import type { Plan } from "@/services/accreditation/schemas";

const action =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border bg-white px-3 py-2 text-xs font-semibold transition disabled:opacity-50";

export function CourseReportGuide({
  count,
  open,
  onToggle,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/70 p-4">
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-3 sm:items-center">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-sky-100 text-sky-700 sm:size-10">
          <ListChecks aria-hidden className="size-4 sm:size-5" />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            待报送课程清单 <span className="text-sky-700">· {count} 门</span>
          </h3>
          <p className="mt-1 text-xs leading-5 text-slate-600">
            清单根据培养方案自动生成，成绩尚未录入。可上传报告或逐门补录。
          </p>
        </div>
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? "course-report-details" : undefined}
        className={action + " border-sky-200 text-sky-800 hover:bg-sky-50"}
        onClick={onToggle}
      >
        {open ? "收起课程清单" : "查看课程清单"}
        <ChevronDown
          aria-hidden
          className={open ? "size-4 rotate-180" : "size-4"}
        />
      </button>
    </div>
  );
}

// 只列出当前需要补录的课程，不为尚未报送的课程显示空白 OBJ 成绩。
export function MissingCourseList({
  points,
  courses,
  disabled,
  onFill,
}: {
  points: Plan["points"];
  courses: Plan["courses"];
  disabled: boolean;
  onFill: (name: string) => void;
}) {
  if (!courses.length) return null;
  const columns =
    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2.5 sm:grid-cols-[1.6fr_1fr_0.7fr_6rem]";
  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-xs">
      <div
        className={
          columns +
          " hidden rounded-t-xl bg-slate-100 font-semibold text-slate-600 sm:grid"
        }
      >
        <span>课程名称</span>
        <span>支撑指标点</span>
        <span>报送状态</span>
        <span className="text-right">操作</span>
      </div>
      {courses.map(({ name }) => {
        const ids = points
          .filter((p) => p.supports.some((s) => s.course === name))
          .map((p) => p.id);
        return (
          <div key={name} id={"report-course-" + name} className={columns}>
            <strong className="wrap-anywhere text-slate-900">{name}</strong>
            <span className="col-start-1 row-start-2 text-slate-500 sm:col-auto sm:row-auto">
              {ids.length ? ids.join("、") : "尚未关联指标点"}
            </span>
            <span className="justify-self-end rounded-md bg-slate-100 px-2 py-1 text-slate-600 sm:justify-self-start">
              待补录
            </span>
            <button
              type="button"
              className="inline-flex min-h-8 items-center gap-1 justify-self-end font-semibold text-sky-700 hover:underline disabled:opacity-50"
              aria-label={"单课补录 · " + name}
              onClick={() => onFill(name)}
              disabled={disabled}
            >
              单课补录 <ChevronRight aria-hidden className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function ReviewAction({
  issue,
  count,
  disabled,
  onResolve,
  children,
  points,
}: {
  issue: { message: string; label: string; cool?: boolean } | null;
  count: number;
  disabled: boolean;
  onResolve: () => void;
  children?: ReactNode;
  points?: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const Icon = issue ? CircleAlert : CheckCircle2;
  if (!issue && collapsed)
    return (
      <div className="flex justify-end">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-50"
          onClick={() => setCollapsed(false)}
        >
          <CheckCircle2 size={14} />
          查看核对状态
          <ChevronDown size={14} />
        </button>
      </div>
    );
  return (
    <div
      data-review-notice
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[13px] " +
        (!issue
          ? "border-emerald-200/70 bg-emerald-50/70 text-emerald-800"
          : issue.cool
            ? "border-sky-200 bg-sky-50/70 text-sky-900"
            : "border-amber-200/70 bg-amber-50/70 text-amber-900")
      }
    >
      <span
        role="status"
        className="inline-flex min-w-0 items-center gap-2 leading-5"
      >
        <Icon aria-hidden className="size-4 shrink-0" />
        {issue?.message ??
          `全部 ${count} 门支撑课程均已报送` +
            (points ? `，${points} 个指标点均已出分。` : "。")}
      </span>
      <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
        {children}
        {(!issue || issue.label) && (
          <button
            type="button"
            disabled={disabled}
            onClick={onResolve}
            className={[
              action,
              "w-full sm:w-auto",
              issue && !issue.cool
                ? "border-amber-200 hover:bg-amber-50"
                : "border-slate-200 hover:bg-slate-50",
            ].join(" ")}
          >
            {issue?.label ?? "返回第三步查看报告"}
            <ArrowRight aria-hidden className="size-3.5" />
          </button>
        )}
        {!issue && (
          <button
            type="button"
            className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-emerald-100"
            onClick={() => setCollapsed(true)}
          >
            收起
            <ChevronUp size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
