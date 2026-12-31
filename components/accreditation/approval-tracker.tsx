"use client";
import { useState } from "react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { approvalFlow } from "@/services/accreditation/approval-flow";
import type { Cycle, State } from "@/services/accreditation/schemas";

export type Flow = ReturnType<typeof approvalFlow>;

const btn =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
export function ApprovalTracker({
  state,
  cycle,
  flow,
  busy,
  userId,
  save,
  allowSubmit,
  locate,
}: {
  state: State;
  cycle: Cycle;
  flow: Flow;
  busy: boolean;
  userId: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  allowSubmit: boolean;
  locate: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const review = cycle.attainment;
  async function act(withdraw = false) {
    if (busy || asking) return;
    setAsking(true);
    try {
      let reason = withdraw
        ? "学院受理前撤回送审"
        : "核对毕业要求、指标点及支撑材料后提交审核";
      if (flow.reportReturned) {
        const message = await adminPrompt({
          title: "补正后重新提交",
          message: `${cycle.name} · ${state.name} · ${state.version}培养方案 · 达成度报告 V${(review?.version??0)+1}。退回意见${review?.returnPoint?"（指标点 "+review.returnPoint+"）":""}　${cycle.reportReturnReason??"请核对材料"}。重新提交后保留历次记录，学院会重新核对全部毕业要求。`,
          label: "补正说明",
          inputType: "textarea",
          required: true,
          confirmLabel: "提交补正版本",
        });
        if (!message?.trim()) return;
        reason = message.trim();
      } else if (
        !(await adminConfirm({
          title: withdraw ? "撤回本次达成度送审？" : "提交毕业要求达成度审核？",
          message: withdraw
            ? `撤回「${cycle.name} · ${state.name} · ${state.version}培养方案」的达成度送审申请，原始成绩与送审记录保留。`
            : state.name +
              " · " +
              cycle.name +
              " · "+state.version+"培养方案，共 " +
              state.requirements.length +
              " 项毕业要求、" +
              state.points.length +
              " 个指标点。送审后材料锁定，学院受理前可撤回。",
          confirmLabel: withdraw ? "确认撤回" : "确认提交",
          focusCancel: true,
        }))
      )
        return;
      await save({
        action: "workflow",
        cycleId: cycle.id,
        step: withdraw ? "withdraw" : "submit",
        reason,
      });
    } finally {
      setAsking(false);
    }
  }
  const canWithdraw =
    flow.submitted &&
    review &&
    !review.acceptedAt &&
    cycle.submittedBy === userId;
  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs " +
        (flow.reportReturned
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-sky-100 bg-sky-50 text-sky-900")
      }
    >
      <div className="min-w-0 flex-1 basis-60">
        <strong className="text-sm">
          {flow.stage} {flow.reportReturned && review?.returnPoint}
        </strong>
        <p className="mt-1 leading-5 break-words">
          {flow.reportReturned
            ? cycle.reportReturnReason
            : flow.submitted
              ? canWithdraw
                ? "已锁定本次送审材料，学院受理前可撤回。"
                : "审核进度自动更新，学院复核后可直接发布。"
              : flow.published
                ? "本版结果和审核记录已保留。"
                : flow.canSubmit
                  ? "请核对试算结果后提交学院复核，未达标项按实保留。"
                  : flow.issues.join("、")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {flow.reportReturned && (
          <button className={btn} onClick={locate}>
            定位问题
          </button>
        )}
        {canWithdraw && (
          <button
            disabled={busy || asking}
            className={btn}
            onClick={() => void act(true)}
          >
            撤回送审
          </button>
        )}
        {flow.canSubmit && allowSubmit && (
          <button
            className="rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 px-4 py-2.5 font-bold text-white disabled:opacity-50"
            disabled={busy || asking}
            onClick={() => void act()}
          >
            {flow.reportReturned
              ? "补充说明并重新提交"
              : "提交毕业要求达成度审核"}
          </button>
        )}
      </div>
    </div>
  );
}
