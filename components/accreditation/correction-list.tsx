"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Crosshair, ClipboardList } from "lucide-react";
import { adminPrompt } from "@/components/ui/admin-dialog";
import {
  correctionRows,
  correctionTargetValid,
} from "@/services/accreditation/corrections";
import { stepLabels } from "@/services/accreditation/review-guidance";
import type {
  Cycle,
  Plan,
  ReturnIssue,
} from "@/services/accreditation/schemas";

export const ActiveCorrection = createContext<ReturnIssue | undefined>(
  undefined,
);
const button =
  "inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
const primary = button + " !border-sky-700 !bg-sky-700 !text-white";

export function CorrectionMarker({
  step,
  course,
  pointId,
}: {
  step: number;
  course?: string;
  pointId?: string;
}) {
  const issue = useContext(ActiveCorrection);
  const ref = useRef<HTMLDivElement>(null);
  const matched =
    !!issue &&
    issue.step === step &&
    issue.course === course &&
    (step !== 4 || issue.pointId === pointId);
  // Course rows mount after filters are applied. Wait for that specific row,
  // rather than measuring the default row before React switches selection.
  useEffect(() => {
    if (!matched) return;
    const node = ref.current;
    if (!node) return;
    const row = node.closest<HTMLElement>(
      '[id^="review-row-"],[id^="review-point-"],[id^="report-course-"],[id^="report-row-"],#syllabus-detail',
    );
    if (!row) return;
    const timer = window.setTimeout(() => {
      if (!row.isConnected || document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        !row.contains(active) &&
        active.matches("input,textarea,select,[contenteditable=true]")
      )
        return;
      const field =
        step === 4 && course
          ? row.querySelector<HTMLElement>(
              issue.reason.includes("权重")
                ? "input:not(:disabled)"
                : "select:not(:disabled)",
            )
          : null;
      if (!field) row.tabIndex = -1;
      (field ?? row).focus({ preventScroll: true });
      row.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: "instant",
      });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [matched, step, course, issue?.reason]);
  if (!matched) return null;
  return (
    <div
      ref={ref}
      data-correction-target
      className="my-2 min-w-0 rounded-lg border-l-4 border-sky-600 bg-sky-50 px-3 py-2 text-xs leading-5 font-normal wrap-anywhere text-sky-950"
    >
      <strong className="mr-2 text-sky-800">
        本轮补正{issue.pointId && " · 指标点 " + issue.pointId}
      </strong>
      {issue.reason}
    </div>
  );
}

export type ExplainCorrection = (
  index: number,
  version: number,
  reason: string,
) => Promise<boolean>;

export function CorrectionList({
  cycle,
  plan,
  disabled,
  locate,
  onExplain,
  onPreview,
  step,
}: {
  cycle: Cycle;
  plan: Plan;
  disabled: boolean;
  locate: (item: ReturnIssue) => void;
  onExplain?: ExplainCorrection;
  onPreview: () => void;
  step: number;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const rows = correctionRows(cycle);
  const todo = rows.filter((r) => r.status === "待处理");
  const version = cycle.attainment?.version;
  if (!version || !rows.length) return null;
  async function explain(index: number) {
    if (!version || !onExplain || disabled || asking) return;
    const row = rows[index];
    setAsking(true);
    setError("");
    try {
      const result = await adminPrompt({
        title: "保留原值并说明",
        message:
          [
            cycle.name,
            plan.name,
            plan.version + "培养方案",
            "达成度报告 V" + version,
          ].join(" · ") +
          "\n" +
          [
            stepLabels[row.issue.step - 1],
            row.issue.pointId && "指标点 " + row.issue.pointId,
            row.issue.course,
            row.issue.reason,
          ]
            .filter(Boolean)
            .join(" · "),
        label: "核对依据及保留原因（2 至 500 字）",
        defaultValue: row.response?.reason,
        inputType: "textarea",
        required: true,
        confirmLabel: "保存说明",
      });
      if (result === null || result === undefined) return;
      const value = result.trim();
      if (value.length < 2 || value.length > 500) {
        setError("请填写 2 至 500 字的核对依据。");
        return;
      }
      if (!(await onExplain(index, version, value)))
        setError("说明未保存，请检查当前批次与版本后重试。");
    } finally {
      setAsking(false);
    }
  }
  const locked = disabled || asking;
  return (
    <section
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-xs text-slate-700"
      aria-label="本轮补正清单"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <ClipboardList size={16} className="text-sky-700" />
          本轮补正清单 · V{version}
        </h3>
        <span role="status" className="font-semibold text-sky-800">
          已处理 {rows.length - todo.length} / {rows.length} 项
        </span>
      </div>
      <ol className="max-h-[28rem] divide-y divide-slate-100 overflow-auto border-t border-slate-100">
        {rows.map(({ issue, index, response, status }) => {
          const valid = correctionTargetValid(plan, issue);
          return (
            <li
              key={index}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
            >
              <div className="flex w-36 items-center gap-2 font-semibold text-slate-900">
                <span className="rounded-lg bg-sky-50 px-2 py-1.5 text-sky-800">
                  0{issue.step}
                </span>
                {stepLabels[issue.step - 1]}
              </div>
              <div className="min-w-0 flex-1 basis-52 leading-5 wrap-anywhere">
                <b>
                  {[issue.course, issue.pointId && "指标点 " + issue.pointId]
                    .filter(Boolean)
                    .join(" · ")}
                </b>
                <p>{issue.reason}</p>
                {response?.reason && (
                  <p className="text-emerald-800">
                    专业说明　{response.reason}
                  </p>
                )}
                {!valid && (
                  <p className="text-amber-800">
                    原定位项当前不可用，请核查本批次材料并说明。
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={
                    status === "待处理" ? "text-amber-800" : "text-emerald-700"
                  }
                >
                  {status}
                </span>
                {onExplain && status !== "已保存" && (
                  <button
                    type="button"
                    className={button}
                    disabled={locked}
                    onClick={() => void explain(index)}
                  >
                    {response ? "修改说明" : "保留原值并说明"}
                  </button>
                )}
                {valid && (
                  <button
                    type="button"
                    className={button}
                    disabled={locked}
                    onClick={() => locate(issue)}
                  >
                    <Crosshair size={14} />
                    {
                      ["", "定位方案", "定位大纲", "定位成绩", "定位权重"][
                        issue.step
                      ]
                    }
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert" className="px-4 py-2 text-rose-700">
          {error}
        </p>
      )}
      {((!todo.length && step !== 5) || todo.length > 1) && (
        <div className="flex justify-end border-t border-slate-100 px-4 py-2">
          {!todo.length ? (
            <button
              type="button"
              className={primary}
              disabled={locked}
              onClick={onPreview}
            >
              第 5 步 · 核对并重新送审 →
            </button>
          ) : (
            correctionTargetValid(plan, todo[0].issue) && (
              <button
                type="button"
                className={primary}
                disabled={locked}
                onClick={() => locate(todo[0].issue)}
              >
                继续补正 →
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
