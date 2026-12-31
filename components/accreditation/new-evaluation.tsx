"use client";

import { useState } from "react";
import { Building2, Info, Plus } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import {
  cohortYear,
  isEvaluationReadOnly,
  newestFirst,
  reusablePlan,
} from "@/services/accreditation/evaluation-cycles";
import type { Cycle, State } from "@/services/accreditation/schemas";

const field =
  "mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const primary =
  "inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50";
const choices = [
  ["upload", "上传新培养方案", "从第 1 步上传文件开始"],
  ["copy", "沿用往届培养方案", "从第 2 步上传教学大纲开始"],
] as const;

export function NewEvaluation({
  state,
  collegeName,
  busy,
  error,
  onCreate,
  onOpen,
}: {
  state: State;
  collegeName: string;
  busy: boolean;
  error: string;
  onCreate: (name: string, source?: Cycle) => Promise<boolean>;
  onOpen: (cycle: Cycle) => void;
}) {
  const [year, setYear] = useState<number>();
  const [copy, setCopy] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [failed, setFailed] = useState(false);
  const sorted = [...state.cycles].sort(newestFirst);
  const years = sorted
    .map((c) => cohortYear(c.name))
    .filter((y): y is number => !!y);
  const currentYear = new Date().getFullYear();
  const suggested = Math.max(currentYear, (years[0] ?? currentYear - 1) + 1);
  const existing = sorted.find((c) => cohortYear(c.name) === year);
  const sources =
    year && copy
      ? sorted.flatMap((c) => {
          const plan = reusablePlan(state, c, year);
          return plan ? [{ cycle: c, plan }] : [];
        })
      : [];
  const selected = sources.find((s) => s.cycle.id === sourceId) ?? sources[0];
  const options = Array.from(
    new Set([
      ...years,
      ...Array.from(
        { length: suggested + 3 - 1900 },
        (_, i) => suggested + 2 - i,
      ),
    ]),
  ).sort((a, b) => b - a);
  async function confirm() {
    if (!year || busy) return;
    if (existing) {
      setYear(undefined);
      onOpen(existing);
      return;
    }
    if (copy && !selected) return;
    setFailed(false);
    if (await onCreate(year + "级", copy ? selected.cycle : undefined))
      setYear(undefined);
    else setFailed(true);
  }
  return (
    <>
      <button
        type="button"
        className={primary}
        disabled={busy}
        onClick={() => {
          setFailed(false);
          setCopy(false);
          setSourceId("");
          setYear(suggested);
        }}
      >
        <Plus size={15} />
        新建评价
      </button>
      <AdminModal
        open={year !== undefined}
        title="新建评价"
        busy={busy}
        onClose={() => setYear(undefined)}
        footer={
          <>
            <button
              type="button"
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              onClick={() => setYear(undefined)}
              disabled={busy}
            >
              取消
            </button>
            <button
              type="button"
              className={primary}
              disabled={busy || (!existing && copy && !selected)}
              onClick={() => void confirm()}
            >
              {busy
                ? "正在处理…"
                : existing
                  ? isEvaluationReadOnly(existing)
                    ? "查看已有评价"
                    : "继续评价"
                  : "创建并开始评价"}
            </button>
          </>
        }
      >
        <div className="space-y-5 text-sm font-semibold text-slate-800">
          <div className="flex items-center gap-2 text-slate-600">
            <Building2 size={17} />
            {collegeName} / {state.name}
          </div>
          <label className="block">
            评价届次
            <select
              className={field}
              value={year}
              disabled={busy}
              onChange={(e) => {
                setYear(Number(e.target.value));
                setSourceId("");
                setFailed(false);
              }}
            >
              {options.map((y) => (
                <option key={y} value={y}>
                  {y}级{years.includes(y) ? " · 已有评价" : ""}
                </option>
              ))}
            </select>
          </label>
          {!existing && (
            <>
              <fieldset disabled={busy}>
                <legend className="mb-2">培养方案来源</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {choices.map(([value, title, hint]) => {
                    const active = copy === (value === "copy");
                    return (
                      <label
                        key={value}
                        className={
                          "flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 " +
                          (active
                            ? "border-sky-600 bg-sky-50/70 text-sky-800"
                            : "border-slate-200 hover:border-sky-300")
                        }
                      >
                        <input
                          type="radio"
                          name="evaluation-source"
                          checked={active}
                          value={value}
                          onChange={() => setCopy(value === "copy")}
                          className="mt-1 size-4 shrink-0 accent-sky-700"
                        />
                        <span>
                          {title}
                          <span className="mt-1 block text-xs font-normal text-slate-500">
                            {hint}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              {copy && selected && (
                <label className="block">
                  选择来源届次
                  <select
                    className={field}
                    value={selected.cycle.id}
                    disabled={busy}
                    onChange={(e) => setSourceId(e.target.value)}
                  >
                    {sources.map(({ cycle, plan }) => (
                      <option key={cycle.id} value={cycle.id}>
                        {cycle.name} · {plan.version}培养方案 ·{" "}
                        {plan.courses.length} 门课程
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          )}
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-5 font-normal text-slate-600"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-sky-700" />
            {existing
              ? state.name +
                " " +
                existing.name +
                " 已有评价，可直接打开，无需重复创建。"
              : copy
                ? selected
                  ? "仅复制毕业要求、指标点、课程支撑权重和达标阈值。教学大纲、成绩和审核记录均不带入。"
                  : "暂无可沿用的往届培养方案，请选择上传新培养方案。"
                : "创建后进入「上传培养方案」。新届次独立保存，不影响已有届次的材料和成绩。"}
          </div>
          {failed && (
            <p role="alert" className="text-xs text-rose-700">
              {error || "提交未完成，请刷新后重试。"}
            </p>
          )}
        </div>
      </AdminModal>
    </>
  );
}
