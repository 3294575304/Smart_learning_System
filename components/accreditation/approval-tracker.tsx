"use client";
import { useState } from "react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { AdminModal } from "@/components/ui/admin-modal";
import type {
  ApprovalEntry,
  approvalFlow,
} from "@/services/accreditation/approval-flow";
import type { Cycle, State } from "@/services/accreditation/schemas";

export type Flow = ReturnType<typeof approvalFlow>;

export function ApprovalTracker({
  state,
  cycle,
  flow,
  entries,
  teachers,
  submit,
  open,
  busy,
  compact = false,
  onOpenCoordination,
  coordinationPendingCount = 0,
  summaryExtra,
}: {
  state: State;
  cycle: Cycle;
  flow: Flow;
  entries: ApprovalEntry[];
  teachers: { id: string; name: string }[];
  submit?: () => Promise<boolean>;
  open?: (section: string, step?: string) => void;
  busy: boolean;
  compact?: boolean;
  onOpenCoordination?: () => void;
  coordinationPendingCount?: number;
  summaryExtra?: string;
}) {
  const [history, setHistory] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (flow.historical) return null;
  const reportReturn =
    flow.reportReturned &&
    entries.find((e) => ["报告退回", "课程及报告退回"].includes(e.label));
  const planReturn =
    state.approval?.status === "已退回" && state.approval.reason;
  const name = (id: string) =>
    teachers.find((t) => t.id === id)?.name ?? "管理员";
  async function send() {
    if (!submit || busy || confirming || !flow.canSubmit) return;
    setConfirming(true);
    try {
      if (
        await adminConfirm({
          title: flow.reportReturned
            ? "重新提交评价报告终审"
            : "提交评价报告终审",
          message: `请核对「${state.name} · ${cycle.name}」的 ${state.requirements.length} 项毕业要求。支撑课程已复核 ${flow.fraction} 门。提交后方案与成绩将锁定，需由学院退回后才能补正。`,
          confirmLabel: "确认提交终审",
          cancelLabel: "继续核对",
          focusCancel: true,
        })
      )
        await submit();
    } finally {
      setConfirming(false);
    }
  }
  const button =
    "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
  return (
    <section
      aria-label="本批次审批进度"
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <strong role="status" className="text-sm text-slate-900">
            {flow.stage}
          </strong>
          <p>
            {summaryExtra ? `${summaryExtra} · ` : ""}
            已复核 {flow.fraction} 门 · {state.points.length} 个指标点 ·{" "}
            {state.requirements.length} 项毕业要求 · 阈值{" "}
            {state.threshold.toFixed(2)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenCoordination && (
            <button
              type="button"
              className={
                "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 " +
                (coordinationPendingCount > 0
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                  : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800")
              }
              onClick={onOpenCoordination}
            >
              <span>协作与学籍核对</span>
              <span
                className={
                  "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums " +
                  (coordinationPendingCount > 0
                    ? "bg-amber-200/80 text-amber-900"
                    : "bg-slate-100 text-slate-500")
                }
              >
                {coordinationPendingCount > 0
                  ? `${coordinationPendingCount} 待办`
                  : "0"}
              </span>
            </button>
          )}
          <button
            type="button"
            className={button}
            onClick={() => setHistory(true)}
          >
            审批记录
          </button>
          {open && flow.returned.length > 0 && !flow.submitted && (
            <button
              type="button"
              className={button}
              onClick={() => open("courses")}
            >
              补正退回课程
            </button>
          )}
          {open && planReturn && (
            <button
              type="button"
              className={button}
              onClick={() => open("wizard", "4")}
            >
              修订培养方案
            </button>
          )}
          {compact && open && flow.approved && (
            <button type="button" className={button} onClick={()=>open("improvement")}>查看评价报告</button>
          )}
          {submit && flow.canSubmit && (
            <button
              type="button"
              disabled={busy || confirming}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-sky-700 px-4 py-2 font-semibold text-white disabled:opacity-50"
              onClick={() => void send()}
            >
              {flow.reportReturned
                ? "重新提交评价报告终审"
                : "提交评价报告终审"}
            </button>
          )}
        </div>
      </div>
      {!compact && (
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            ["数据准备", flow.dataPercent],
            ["审批流程", flow.percent],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="mb-1 flex justify-between font-semibold">
                {label}
                <span>{value}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={
                    label === "数据准备"
                      ? "h-full bg-sky-600"
                      : "h-full bg-indigo-600"
                  }
                  style={{ width: value + "%" }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {["方案通过", "课程复核", "终审发布", "归档"].map((label, i) => (
          <li
            className={
              "rounded-lg px-2 py-1.5 text-center font-semibold " +
              (i < flow.completed
                ? "bg-emerald-50 text-emerald-800"
                : i === flow.completed
                  ? "bg-sky-50 text-sky-800"
                  : "bg-slate-50 text-slate-500")
            }
            key={label}
          >
            {i < flow.completed ? "✓ " : i + 1 + " · "}
            {label}
          </li>
        ))}
      </ol>
      {(planReturn ||
        reportReturn ||
        flow.returned.length > 0 ||
        flow.reportReturned) && (
        <div className="max-h-44 space-y-1 overflow-auto rounded-xl bg-amber-50 p-3 leading-5 break-words whitespace-pre-wrap text-amber-900">
          {planReturn && <p>方案退回意见　{planReturn}</p>}
          {flow.reportReturned && (
            <p>
              报告退回意见　
              {cycle.reportReturnReason ||
                (reportReturn
                  ? reportReturn.reason
                  : "请查看本批次审批记录并核对后重新提交。")}
            </p>
          )}
          {flow.returned.map((n) => (
            <p key={n}>
              <b>{n}</b>　{cycle.reviews?.[n]?.reason}
            </p>
          ))}
        </div>
      )}
      <AdminModal
        open={history}
        title="审批记录"
        size="xl"
        description={state.name + " · " + cycle.name + " · 最近 150 条批次记录"}
        onClose={() => setHistory(false)}
      >
        {!entries.length && <p>暂无可关联到本批次的记录。</p>}
        <ol className="space-y-4 border-l border-sky-200 pl-4">
          {entries.map((e) => (
            <li key={e.id} className="space-y-1 break-words">
              <strong className="text-sm text-slate-900">{e.label}</strong>{" "}
              <span className="text-xs text-slate-500">
                {name(e.actorId)} ·{" "}
                {new Date(e.createdAt).toLocaleString("zh-CN")}
              </span>
              <p className="text-sm whitespace-pre-wrap">{e.reason}</p>
              {e.courses?.length ? (
                <details>
                  <summary className="cursor-pointer text-sky-700">
                    涉及 {e.courses.length} 门课程
                  </summary>
                  {e.courses.join("、")}
                </details>
              ) : null}
            </li>
          ))}
        </ol>
      </AdminModal>
    </section>
  );
}
