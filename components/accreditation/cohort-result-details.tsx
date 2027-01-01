"use client";
import { EvaluationBadge } from "./evaluation-status";

import { useState } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import { formatAttainment } from "@/services/accreditation/helpers";
import {
  comparisonDelta,
  comparisonLabels,
  distanceToThreshold,
  reservedRequirements,
  scoreState,
  type Requirement,
  type ResultSide,
  type MappingChoice,
} from "@/services/accreditation/cohort-results";
import {
  requirementTitle,
  type ComparisonRow,
} from "@/services/accreditation/requirement-comparison";
import { RequirementEvidence } from "./evaluation-result-list";

const input =
  "min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus-visible:outline-sky-600";
const primary =
  "rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50";

export type ResultRow =
  | ComparisonRow
  | {
      kind: "single";
      left: Requirement[];
      right: Requirement[];
      delta: null;
      reason: string;
    };

function ResultEvidence({
  side,
  items,
}: {
  side: ResultSide;
  items: Requirement[];
}) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
        <b className="text-sm text-sky-800">
          {side.name} · {side.version}
        </b>
        <span>
          <EvaluationBadge status={side.status} compact />{" "}{side.status === "历史补录" ? "参考线" : "达标线"}{" "}
          {side.threshold}
        </span>
      </div>
      {!items.length && (
        <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
          本届无对应项。
        </p>
      )}
      {items.map((item) => {
        const warn = item.value !== null && item.value < side.threshold;
        return (
          <div key={item.id} className="min-w-0 space-y-2">
            <div
              className={
                "rounded-lg p-3 text-xs " +
                (warn
                  ? "bg-amber-50 text-amber-900"
                  : "bg-sky-50 text-slate-700")
              }
            >
              <p className="leading-relaxed font-semibold wrap-anywhere">
                GR{item.id}　{item.name}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <strong className="text-lg tabular-nums">
                  {formatAttainment(item.value)}
                </strong>
                {item.value !== null && (
                  <span>
                    {scoreState(item.value, side.threshold)} ·{" "}
                    {distanceToThreshold(item.value, side.threshold)}
                  </span>
                )}
              </div>
            </div>
            {!!item.minimum.length && (
              <div className="text-xs text-slate-600">
                最低指标点 {item.minimum.join("、")}，取最低值作为该项达成度。
              </div>
            )}
            <RequirementEvidence
              requirement={item}
              points={side.report.points}
            />
          </div>
        );
      })}
    </div>
  );
}

function ImprovementAction({
  current,
  item,
  assign,
  busy,
}: {
  current: ResultSide;
  item: Requirement;
  assign: (course: string) => void;
  busy: boolean;
}) {
  const courses = item.minimum
    .flatMap(
      (id) => current.report.points.find((p) => p.id === id)?.details ?? [],
    )
    .sort(
      (a, b) =>
        (a.value ?? Infinity) - (b.value ?? Infinity) || b.weight - a.weight,
    );
  const available = [...new Set(courses.map((c) => c.course))].filter((name) =>
    current.plan?.courses.some(
      (c) =>
        c.name === name && c.teacherId && c.sourceCourseId && c.goals.length,
    ),
  );
  const [selected, setSelected] = useState("");
  if (!courses.length) return null;
  const course = available.includes(selected) ? selected : available[0];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs">
      <b>GR{item.id} · 改进任务</b>
      {course ? (
        <>
          <select
            className={input}
            aria-label="改进课程"
            value={course}
            onChange={(e) => setSelected(e.target.value)}
          >
            {available.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            className={primary}
            onClick={() => assign(course)}
          >
            分派改进任务
          </button>
        </>
      ) : (
        <span className="text-slate-600">
          请先为最低指标点的支撑课程关联教师、教学课程和课程目标。
        </span>
      )}
    </div>
  );
}

export function CohortResultDetails({
  row,
  current,
  baseline,
  rows,
  onConfirm,
  savedChoice,
  mappingError,
  onAssign,
  busy,
  onClose,
}: {
  row: ResultRow;
  current: ResultSide;
  baseline?: ResultSide;
  rows: ResultRow[];
  onConfirm?: (choice: MappingChoice, reset: boolean) => Promise<boolean>;
  savedChoice?: MappingChoice;
  mappingError?: string;
  onAssign?: (course: string) => void;
  busy: boolean;
  onClose: () => void;
}) {
  const [target, setTarget] = useState(row.right[0]?.id ?? 0);
  const [failed, setFailed] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const canEdit =
    onConfirm && baseline && row.left.length === 1 && row.kind !== "split";
  const matched = row.kind === "direct" || row.kind === "refer";
  const editable = canEdit && (!matched || adjusting);
  const reserved = reservedRequirements(rows, row);
  async function save(choice: MappingChoice, reset = false) {
    if (!onConfirm || busy) return;
    setFailed(false);
    if (!(await onConfirm(choice, reset))) setFailed(true);
  }
  const right =
    editable && baseline
      ? baseline.report.requirements.filter((x) => x.id === target)
      : row.right;
  const first = row.left[0] ?? row.right[0];
  const changing = editable && target !== (row.right[0]?.id ?? 0);
  const selectedTitle = requirementTitle(first.name);
  return (
    <AdminModal
      open
      busy={busy}
      title={
        (baseline ? "毕业要求对应明细" : "毕业要求达成明细") +
        " · " +
        selectedTitle
      }
      size={baseline ? "2xl" : "xl"}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={input}
            disabled={busy}
            onClick={onClose}
          >
            关闭
          </button>
          {savedChoice && onConfirm && (
            <button
              type="button"
              disabled={busy}
              className={input}
              onClick={() => save(savedChoice, true)}
            >
              恢复自动对应
            </button>
          )}
          {canEdit && !editable && (
            <button
              type="button"
              className={input}
              disabled={busy}
              onClick={() => setAdjusting(true)}
            >
              调整对应
            </button>
          )}
          {editable && (
            <button
              type="button"
              disabled={busy || reserved.has(target) || (matched && !changing)}
              className={primary}
              onClick={() =>
                save({ left: row.left[0].id, right: target || null })
              }
            >
              {target ? "确认对应" : "确认无对应项"}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {baseline && row.kind !== "single" && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-xs leading-relaxed text-slate-700">
            {changing ? (
              <b>正在预览所选对应项，确认后将重新判断可比性。</b>
            ) : (
              <>
                <strong className="text-sm text-slate-900">
                  {comparisonLabels[row.kind]}
                </strong>
                <span className="ml-2">
                  {row.reason}。
                  {row.delta === null
                    ? "不计算差值。"
                    : current.name +
                      "比" +
                      baseline.name +
                      comparisonDelta(row.delta) +
                      "。"}
                </span>
              </>
            )}
            {editable && (
              <>
                <label className="flex flex-wrap items-center gap-2">
                  {baseline.name}对应项
                  <select
                    className={input + " flex-1"}
                    disabled={busy}
                    value={target}
                    onChange={(e) => setTarget(Number(e.target.value))}
                  >
                    <option value="0">无对应项</option>
                    {baseline.report.requirements.map((r) => (
                      <option
                        key={r.id}
                        value={r.id}
                        disabled={reserved.has(r.id)}
                      >
                        GR{r.id}　{requirementTitle(r.name)}
                        {reserved.has(r.id) ? "（已关联）" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-slate-500">
                  确认后自动保存，再次选择或交换这两届时沿用。成绩和培养方案保持不变。
                </p>
              </>
            )}
            {failed && (
              <p role="alert" className="font-medium text-red-700">
                {mappingError || "核对结果未保存，请重试。"}
              </p>
            )}
          </div>
        )}
        <div
          className={baseline ? "grid min-w-0 gap-4 lg:grid-cols-2" : "min-w-0"}
        >
          <ResultEvidence side={current} items={row.left} />
          {baseline && (
            <ResultEvidence key={target} side={baseline} items={right} />
          )}
        </div>
        {!changing &&
          onAssign &&
          row.left
            .filter(
              (x) =>
                x.value !== null &&
                (x.value < current.threshold || (row.delta ?? 0) < 0),
            )
            .map((x) => (
              <ImprovementAction
                key={x.id}
                current={current}
                item={x}
                busy={busy}
                assign={(course) => {
                  onClose();
                  onAssign(course);
                }}
              />
            ))}
      </div>
    </AdminModal>
  );
}
