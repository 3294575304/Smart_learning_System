import type { ReactNode } from "react";
import {
  gradeDistribution,
  type GradeSummary,
} from "@/services/quality-reports/grade-summary";

export function ReportSteps({
  course,
  step,
  onStepClick,
  canAdvanceStep2 = false,
  canAdvanceStep3 = false,
}: {
  course: boolean;
  step: number;
  onStepClick?: (nextStep: number) => void;
  canAdvanceStep2?: boolean;
  canAdvanceStep3?: boolean;
}) {
  const labels = course
    ? ["核对成绩与达成度", "确认配置并生成", "审核并下载正式 DOCX"]
    : ["上传教学材料", "信息与考核配置", "成绩核对与预览", "生成与审核"];
  return (
    <ol
      aria-label="报告生成步骤"
      className="mb-4 inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5"
    >
      {labels.map((label, i) => {
        const targetStep = i + 1;
        const active = targetStep === step;
        const completed = targetStep < step;
        const clickable =
          Boolean(onStepClick) &&
          !active &&
          (targetStep === 1 ||
            (targetStep === 2 && canAdvanceStep2) ||
            (targetStep === 3 && canAdvanceStep3));
        const inner = (
          <>
            <span
              className={
                "grid size-6 shrink-0 place-items-center rounded-full text-xs " +
                (active
                  ? "bg-sky-700 text-white"
                  : completed
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-100 text-slate-500")
              }
            >
              {completed ? "✓" : targetStep}
            </span>
            <span>{label}</span>
          </>
        );
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-2"
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onStepClick?.(targetStep)}
                className={
                  "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (completed
                    ? "text-emerald-800 hover:bg-emerald-50"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")
                }
              >
                {inner}
              </button>
            ) : (
              <span
                className={
                  "inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold " +
                  (active
                    ? "bg-sky-50 text-sky-800"
                    : "cursor-not-allowed text-slate-400")
                }
              >
                {inner}
              </span>
            )}
            {i < labels.length - 1 && (
              <span className="h-4 w-px bg-slate-200" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function GradeBars({ scores }: { scores: number[] }) {
  return (
    <div className="space-y-3">
      {gradeDistribution(scores).map(({ label, count, ratio }, index) => (
        <div
          key={label}
          className="flex items-center gap-2 text-xs tabular-nums"
        >
          <span className="w-20">{label} 分</span>
          <span className="h-2 flex-1 overflow-hidden rounded bg-slate-100">
            <span
              data-chart-motion="true"
              className={
                "block h-full rounded transition-all " +
                (label === "<60" ? "bg-amber-500" : "bg-sky-600")
              }
              style={{
                width: ratio * 100 + "%",
                transformOrigin: "left",
                animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${index * 65}ms both`,
              }}
            />
          </span>
          <strong className="w-12 text-right">{count} 人</strong>
        </div>
      ))}
    </div>
  );
}

export function ReportFlow({
  course,
  step,
  summary,
  basis,
  template,
  survey,
  notice,
  children,
  onLocate,
  onStepClick,
  canAdvanceStep2,
  canAdvanceStep3,
}: {
  course: boolean;
  step: number;
  summary: GradeSummary | null;
  basis?: string;
  template: boolean;
  survey: boolean;
  notice: string;
  children: ReactNode;
  onLocate?: (kind: "missing" | "differences") => void;
  onStepClick?: (nextStep: number) => void;
  canAdvanceStep2?: boolean;
  canAdvanceStep3?: boolean;
}) {
  const scores = summary?.scores.map(Math.round) ?? [];
  const avg = scores.length
    ? (scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(2)
    : "—";
  const rate = scores.length
    ? ((100 * scores.filter((v) => v >= 60).length) / scores.length).toFixed(
        1,
      ) + "%"
    : "—";
  return (
    <div className="@container min-w-0 text-slate-800">
      <ReportSteps
        course={course}
        step={step}
        onStepClick={onStepClick}
        canAdvanceStep2={canAdvanceStep2}
        canAdvanceStep3={canAdvanceStep3}
      />
      <div className="grid min-w-0 items-start gap-4 @min-[980px]:grid-cols-[minmax(0,1fr)_300px]">
        <div className="order-2 min-w-0 space-y-4 @min-[980px]:order-1">
          {children}
        </div>
        <aside className="order-1 min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 @min-[980px]:sticky @min-[980px]:top-16 @min-[980px]:order-2 @min-[980px]:max-h-[calc(100dvh-5rem)] @min-[980px]:overflow-y-auto">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">数据核对</h2>
              <span className="rounded bg-emerald-50 px-2 py-1 text-xs text-emerald-700">
                ● 自动更新
              </span>
            </div>
            {basis && <p className="mt-1 text-xs text-slate-500">{basis}</p>}
          </div>
          {summary && (
            <div className="grid gap-4 @min-[560px]:grid-cols-2 @min-[980px]:grid-cols-1">
              <div
                aria-live="polite"
                className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-sky-100 bg-sky-100 text-xs text-slate-600 tabular-nums"
              >
                <div className="col-span-2 bg-sky-50 p-3">
                  有效成绩
                  <strong className="ml-3 text-xl text-sky-800">
                    {scores.length} / {summary.total} 人
                  </strong>
                </div>
                {(
                  [
                    ["平均分", avg],
                    ["及格率", rate],
                  ] as const
                ).map(([name, v]) => (
                  <div key={name} className="bg-slate-50 p-3">
                    {name}
                    <strong className="block text-lg text-slate-900">
                      {v}
                    </strong>
                  </div>
                ))}
                {(["missing", "differences"] as const).map((key) => (
                  <button
                    type="button"
                    key={key}
                    disabled={!onLocate || !summary[key]}
                    onClick={() => onLocate?.(key)}
                    className="bg-slate-50 p-3 text-left enabled:hover:bg-sky-50"
                  >
                    {key === "missing" ? "待补分" : "总评有差异"}
                    {onLocate && summary[key] > 0 ? " ↗" : ""}
                    <strong
                      className={
                        summary[key]
                          ? "block text-lg text-amber-700"
                          : "block text-lg text-emerald-700"
                      }
                    >
                      {summary[key]} 人
                    </strong>
                  </button>
                ))}
              </div>
              <div>
                <h3 className="mb-3 text-sm font-semibold">总评分段人数</h3>
                <GradeBars scores={scores} />
              </div>
            </div>
          )}
          {notice && (
            <p className="rounded-lg bg-sky-50 p-3 text-xs leading-5 text-sky-900">
              {notice}
            </p>
          )}
          <div className="divide-y divide-slate-100 text-xs">
            {[
              ["成绩权重", summary?.weights || "待核对"],
              ["报告模板", template ? "自定义模板" : "系统默认"],
              ["学生评价", survey ? "已选择" : "未纳入"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-2">
                <span className="shrink-0 text-slate-500">{k}</span>
                <span className="text-right">{v}</span>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
