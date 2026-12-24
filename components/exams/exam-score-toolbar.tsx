"use client";

import { Eraser, ListOrdered } from "lucide-react";

export type ExamScoreAction = "typed" | "weights" | "byType" | "even";
export type ExamScoreMode = ExamScoreAction | "custom";

const MODE_LABELS: Record<ExamScoreMode, string> = {
  typed: "按题型设总分",
  weights: "按权重推荐",
  byType: "各题型等额",
  even: "全卷均分",
  custom: "自定义配分",
};

const DISTRIBUTE_MODES: Array<{
  value: ExamScoreAction;
  label: string;
  hint: string;
}> = [
  {
    value: "weights",
    label: "按权重推荐",
    hint: "根据题型权重填入可编辑的配分方案",
  },
  {
    value: "typed",
    label: "按题型设总分",
    hint: "设置各题型总分，预览每题分值后应用",
  },
  {
    value: "byType",
    label: "各题型等额",
    hint: "各题型平分总分，题型内按题数均分",
  },
  {
    value: "even",
    label: "全卷均分",
    hint: "所有题目平均分，不区分题型",
  },
];

const CONTROL =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:opacity-50 disabled:hover:bg-white";

function formatPoints(value: number) {
  return Number(value.toFixed(2));
}

export function ExamScoreToolbar({
  questionCount,
  busy,
  totalPoints,
  targetPoints,
  fixedTarget,
  mode,
  message,
  onTargetChange,
  onOrganize,
  onDistribute,
  onClear,
}: {
  questionCount: number;
  busy: boolean;
  totalPoints: number;
  targetPoints: number;
  fixedTarget: boolean;
  mode: ExamScoreMode;
  message: { text: string; tone: "info" | "warn" } | null;
  onTargetChange: (value: number) => void;
  onOrganize: () => void;
  onDistribute: (mode: ExamScoreAction) => void;
  onClear: () => void;
}) {
  const disabled = questionCount === 0 || busy;
  const mismatch =
    questionCount > 0 && Math.abs(totalPoints - targetPoints) > 0.005;
  const tone = message?.tone ?? (mismatch ? "warn" : "info");
  const statusText =
    message?.text ??
    (mismatch
      ? `当前 ${formatPoints(totalPoints)} / 目标 ${formatPoints(targetPoints)} 分`
      : null);

  return (
    <div className="border-border bg-muted/30 mt-3 space-y-2.5 rounded-xl border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600">
          <span className="whitespace-nowrap">
            {fixedTarget ? "固定满分" : "目标总分"}
          </span>
          <input
            type="number"
            min="0.01"
            max="10000"
            step="0.01"
            inputMode="decimal"
            aria-label={fixedTarget ? "固定满分" : "目标总分"}
            className="!h-7 w-16 border-0 bg-transparent px-1 text-right text-sm font-semibold text-slate-900 tabular-nums focus:outline-none"
            value={Number.isFinite(targetPoints) ? targetPoints : ""}
            readOnly={fixedTarget}
            onChange={(event) => onTargetChange(Number(event.target.value))}
          />
        </label>
        <div
          role="group"
          aria-label="配分方式"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/85 p-0.5"
        >
          {DISTRIBUTE_MODES.map((item) => (
            <button
              key={item.value}
              id={
                item.value === "typed" ? "exam-type-score-trigger" : undefined
              }
              type="button"
              aria-pressed={mode === item.value}
              title={item.hint}
              aria-label={`${item.label}：${item.hint}`}
              disabled={disabled}
              onClick={() => onDistribute(item.value)}
              className={`h-8 shrink-0 rounded-md px-3 text-xs font-medium whitespace-nowrap transition-all active:scale-[0.98] disabled:opacity-50 ${
                mode === item.value
                  ? "bg-sky-700 font-semibold text-white shadow-xs"
                  : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            className={CONTROL}
            disabled={disabled}
            onClick={onOrganize}
          >
            <ListOrdered aria-hidden="true" className="size-3.5" />
            按题型整理
          </button>
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-50 disabled:hover:bg-white"
            disabled={disabled}
            onClick={onClear}
          >
            <Eraser aria-hidden="true" className="size-3.5" />
            清空
          </button>
        </div>
      </div>
      {statusText ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600">
            {MODE_LABELS[mode]}
          </span>
          <span
            role="status"
            className={tone === "warn" ? "text-amber-800" : "text-slate-600"}
          >
            {statusText}
          </span>
        </div>
      ) : null}
    </div>
  );
}
