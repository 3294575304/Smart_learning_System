"use client";

import { useState } from "react";
import { BookOpen, ChartColumn, CircleCheck, List, Target } from "lucide-react";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  formatAttainment,
  previewMinimum,
} from "@/services/accreditation/helpers";
import { EvaluationResultList } from "./evaluation-result-list";
import { AttainmentVisualizations } from "./attainment-visualizations";

const toggle =
  "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50";

export function EvaluationResults({
  state,
  cycle,
  report,
  submittedCount,
  published,
  missingCourses,
  busy,
  onFillCourse,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  submittedCount: number;
  published: boolean;
  missingCourses: { name: string }[];
  busy: boolean;
  onFillCourse: (course: string) => void;
}) {
  const [charts, setCharts] = useState(false);
  const { requirements, points } = report;
  const minimum = previewMinimum(report);
  const supportCount = new Set(
    points.flatMap((p) => p.details.map((d) => d.course)),
  ).size;
  const passed = requirements.filter(
    (r) => r.value != null && r.value >= state.threshold,
  ).length;
  const pending = requirements.filter((r) => r.value == null).length;
  const stats = [
    {
      label: "达标毕业要求",
      icon: CircleCheck,
      value: passed,
      unit: "/ " + requirements.length + " 项",
      color: "text-emerald-700",
    },
    {
      label: "指标点已出分",
      icon: Target,
      value: points.filter((p) => p.value != null).length,
      unit: "/ " + points.length + " 个",
    },
    {
      label: published ? "支撑课程" : "课程已报送",
      icon: BookOpen,
      value: published ? supportCount : submittedCount,
      unit: published ? "门" : "/ " + state.courses.length + " 门",
    },
    {
      label: published ? "最低达成度" : "最低达成度 · 试算",
      icon: ChartColumn,
      value: formatAttainment(minimum, 4, "—"),
      unit: pending ? pending + " 项待出分" : "",
      color:
        minimum != null && minimum < state.threshold
          ? "text-amber-700"
          : "text-slate-900",
    },
  ];
  return (
    <div className="@container min-w-0 space-y-4">
      <dl className="grid grid-cols-2 gap-y-4 border-b border-slate-100 pb-4 @2xl:grid-cols-4">
        {stats.map(({ label, icon: Icon, value, unit, color }) => (
          <div
            key={label}
            className="min-w-0 border-slate-200 px-3 odd:pl-0 even:border-l @2xl:not-first:border-l @2xl:not-first:pl-4"
          >
            <dt className="flex items-center gap-1.5 text-xs text-slate-600">
              <Icon aria-hidden className="size-4 shrink-0" />
              {label}
            </dt>
            <dd className="mt-1 flex flex-wrap items-baseline gap-1 text-xs text-slate-500">
              <strong
                className={
                  "text-xl font-bold tabular-nums @3xl:text-2xl " +
                  (color ?? "text-slate-900")
                }
              >
                {value}
              </strong>
              {unit}
            </dd>
          </div>
        ))}
      </dl>
      {missingCourses.length > 0 && (
        <details className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <summary className="cursor-pointer font-semibold">
            待补报课程（{missingCourses.length} 门）
          </summary>
          <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto">
            {missingCourses.map((c) => (
              <button
                key={c.name}
                type="button"
                disabled={busy}
                className={toggle}
                onClick={() => onFillCourse(c.name)}
              >
                补录《{c.name}》
              </button>
            ))}
          </div>
        </details>
      )}
      {charts ? (
        <>
          <div className="flex justify-end">
            <button
              type="button"
              className={toggle}
              onClick={() => setCharts(false)}
            >
              <List className="size-4" />
              按要求查看指标点
            </button>
          </div>
          <AttainmentVisualizations
            state={state}
            cycle={cycle}
            report={report}
          />
        </>
      ) : (
        <EvaluationResultList
          report={report}
          threshold={state.threshold}
          actions={
            <button
              type="button"
              className={toggle}
              onClick={() => setCharts(true)}
            >
              <ChartColumn className="size-4" aria-hidden />
              查看达成图表
            </button>
          }
        />
      )}
    </div>
  );
}
