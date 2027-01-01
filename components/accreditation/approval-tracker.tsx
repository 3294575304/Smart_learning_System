"use client";
import {correctionRows,correctionStats} from "@/services/accreditation/corrections";
import { useState } from "react";
import {
  ClipboardCheck,
  Download,
  FileChartColumn,
  FilePlus2,
  LockKeyhole,
  MessageSquareWarning,
} from "lucide-react";
import { ReviewProgress } from "./review-progress";
import { EvaluationBadge } from "./evaluation-status";
import { EvaluationReportEntry } from "./evaluation-report-entry";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { approvalFlow } from "@/services/accreditation/approval-flow";
import type { Cycle, State } from "@/services/accreditation/schemas";

export type Flow = ReturnType<typeof approvalFlow>;

const btn =
  "rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50";
function approvalSummary(
  flow: Flow,
  cycle: Cycle,
  report: Report,
  threshold: number,
  ready: boolean,
  canWithdraw: boolean,
) {
  const review = cycle.attainment;
  const version = review?.version ? " · V" + review.version : "";
  if (flow.historical)
    return {
      variant: "historical" as const,
      Icon: FileChartColumn,
      title: "历史补录评价报告",
      status: "历史补录",
      hint: "本届仅保留历史汇总，未补录的指标点和课程明细不作推算。",
    };
  if (flow.published)
    return {
      variant: "published" as const,
      Icon: FileChartColumn,
      title: "毕业要求达成度评价报告",
      status: (flow.archived ? "已归档" : "已发布") + version,
      hint:
        (flow.archived
          ? "可查阅本届归档结果。"
          : "可按学院发布的本届结果预览正式报告。") +
        "报告生成与下载暂未开放。",
    };
  if (flow.submitted) {
    let hint = "等待学院受理，送审材料只读。";
    if (flow.reviewDone) hint = "学院已完成复核，发布后可预览正式报告。";
    else if (review?.acceptedAt)
      hint = `学院已确认 ${flow.reviewCount} / ${report.requirements.length} 项毕业要求，送审材料只读。`;
    else if (canWithdraw) hint = "已锁定本次送审材料，学院受理前可撤回。";
    return {
      variant: "submitted" as const,
      Icon: LockKeyhole,
      title: flow.stage,
      status: "送审稿" + version,
      hint,
    };
  }
  if (flow.reportReturned)
    return {
      variant: "draft" as const,
      Icon: MessageSquareWarning,
      title:
        "请补正达成度结果" +
        (review?.returnPoint ? " · 指标点 " + review.returnPoint : ""),
      status: "已退回" + version,
      hint: cycle.reportReturnReason || "请根据学院意见补正后重新提交。",
    };
  if (review?.revocationReason)
    return {
      variant: "draft" as const,
      Icon: MessageSquareWarning,
      title: "学院已撤销发布",
      status: "可编辑",
      hint:
        review.revocationReason +
        "。原成绩和审核记录已保留。可在第一、二步重新上传培养方案和教学大纲，修改后请重新送审。",
    };
  const low = report.requirements.filter(
    (r) => r.value != null && r.value < threshold,
  ).length;
  const instructions = low
    ? low + " 项毕业要求未达标，请按实际结果送审。"
    : "请核对达成度结果后提交学院复核。";
  // 课程报送、来源、权重和出分问题由当前步骤统一提示。审批区保留独立的送审限制。
  const reviewBlocks = flow.issues.filter(
    (text) =>
      ![
        "支撑课程未报送齐全",
        "成绩来源待核对",
        "支撑等级待核对",
        "毕业要求尚未全部出分",
      ].includes(text),
  );
  return {
    variant: "draft" as const,
    Icon: ClipboardCheck,
    title: ready ? "达成度结果已核对" : "评价材料待完善",
    status: review?.withdrawn ? "已撤回" : ready ? "待送审" : "草稿",
    hint: ready
      ? instructions + "报告草稿仅供核对。"
      : reviewBlocks.join("、") || "完成材料核对后，可在第五步提交学院复核。",
  };
}

export function ApprovalTracker({
  state,
  cycle,
  report,
  flow,
  busy,
  userId,
  save,
  allowSubmit,
  locate,
  workbench,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  flow: Flow;
  busy: boolean;
  userId: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  allowSubmit: boolean;
  locate: () => void;
  workbench?: {
    step: number;
    onReview: () => void;
    connected: boolean;
    preview: () => void;
    blocked: boolean;
  };
}) {
  const [asking, setAsking] = useState(false);
  const review = cycle.attainment;
  const corrections=correctionStats(cycle);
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
          message: [cycle.name+" · "+state.name+" · "+state.version+"培养方案 · 达成度报告 V"+((review?.version??0)+1),
            corrections.total?correctionRows(cycle).map(({issue,index,status,response})=>
              (index+1)+". "+[issue.course,issue.pointId&&"指标点 "+issue.pointId,status,response?.reason].filter(Boolean).join(" · ")).join("\n")
              :cycle.reportReturnReason||"请核对材料",
            "重新提交后保留历次记录，学院将重新核对全部毕业要求。"].join("\n"),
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
              " · " +
              state.version +
              "培养方案，共 " +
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
    !flow.published &&
    !!review &&
    !review.acceptedAt &&
    cycle.submittedBy === userId;
  const ready = flow.canSubmit && allowSubmit && !corrections.next;
  const { variant, Icon, title, status, hint } = approvalSummary(
    flow,
    cycle,
    report,
    state.threshold,
    ready,
    canWithdraw,
  );
  const final = variant === "published" || variant === "historical";
  const actions = (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {flow.reportReturned && review?.returnPoint && !review.returnIssues?.length && (
        <button
          type="button"
          disabled={busy || workbench?.blocked}
          className={btn}
          onClick={() => locate()}
        >
          定位问题
        </button>
      )}
      {(final || flow.submitted || ready) && (
        <EvaluationReportEntry
          state={state}
          cycle={cycle}
          report={report}
          variant={variant}
          primary={final || flow.submitted}
        />
      )}
      {variant === "published" && (
        <>
          <button
            type="button"
            disabled
            title="报告生成功能暂未开放"
            className={
              btn +
              " inline-flex min-h-9 cursor-not-allowed items-center gap-1.5"
            }
          >
            <FilePlus2 aria-hidden className="size-4" />
            生成评价报告
          </button>
          <button
            type="button"
            disabled
            title="报告下载功能暂未开放"
            className={
              btn +
              " inline-flex min-h-9 cursor-not-allowed items-center gap-1.5"
            }
          >
            <Download aria-hidden className="size-4" />
            下载报告
          </button>
        </>
      )}
      {canWithdraw && (
        <button
          type="button"
          disabled={busy || asking}
          className={btn}
          onClick={() => void act(true)}
        >
          撤回送审
        </button>
      )}
      {ready && (
        <button
          type="button"
          className="rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          disabled={busy || asking}
          onClick={() => void act()}
        >
          {flow.reportReturned
            ? "补充说明并重新提交"
            : "提交毕业要求达成度审核"}
        </button>
      )}
    </div>
  );
  if (workbench && !flow.historical) {
    const showPreview =
      workbench.step !== 5 && (ready || flow.submitted || flow.published);
    const instruction =
      flow.reportReturned && review?.returnIssues?.length
        ? corrections.next
          ? "共 "+corrections.total+" 条退回意见，剩余 "+(corrections.total-corrections.done)+" 项待处理。"
          : "本轮补正已处理，请在第 5 步核对并重新提交。"
        : flow.submitted && review?.acceptedAt && !flow.reviewDone
          ? "学院已确认 " +
            flow.reviewCount +
            " / " +
            report.requirements.length +
            " 项毕业要求。"
          : hint;
    return (
      <ReviewProgress
        cycle={cycle}
        flow={flow}
        connected={workbench.connected}
        onReview={workbench.onReview}
        hint={instruction}
      >
        {workbench.step === 5 ? (
          actions
        ) : showPreview ? (
          <button
            type="button"
            disabled={workbench.blocked || busy}
            className={btn}
            onClick={workbench.preview}
          >
            查看达成度报告
          </button>
        ) : null}
      </ReviewProgress>
    );
  }

  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs " +
        (flow.reportReturned
          ? "border-rose-200 bg-rose-50 text-rose-900"
          : "border-sky-200/80 bg-linear-to-r from-sky-50 to-white text-slate-600")
      }
    >
      <div className="flex min-w-0 flex-1 basis-80 items-center gap-3">
        <div
          className={
            "hidden size-12 shrink-0 place-items-center rounded-xl sm:grid " +
            (flow.reportReturned
              ? "bg-rose-100 text-rose-800"
              : "bg-sky-100 text-sky-700")
          }
        >
          <Icon className="size-6" aria-hidden />
        </div>
        <div className="min-w-0" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <EvaluationBadge status={status} />
          </div>
          <p className="mt-1 leading-5 wrap-anywhere">{hint}</p>
        </div>
      </div>
      {actions}
    </div>
  );
}
