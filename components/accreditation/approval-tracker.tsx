"use client";
import { useState } from "react";
import {
  ClipboardCheck,
  Download,
  FileChartColumn,
  FilePlus2,
  LockKeyhole,
  MessageSquareWarning,
} from "lucide-react";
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
  const low = report.requirements.filter(
    (r) => r.value != null && r.value < threshold,
  ).length;
  const instructions = low
    ? low + " 项毕业要求未达标，请按实际结果送审。"
    : "请核对达成度结果后提交学院复核。";
  return {
    variant: "draft" as const,
    Icon: ClipboardCheck,
    title: ready ? "达成度结果已核对" : "评价材料待完善",
    status: review?.withdrawn ? "已撤回" : ready ? "待送审" : "草稿",
    hint: ready
      ? instructions + "报告草稿仅供核对。"
      : flow.issues.join("、") || "请先完成材料核对，确认试算结果后再送审。",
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
          message: `${cycle.name} · ${state.name} · ${state.version}培养方案 · 达成度报告 V${(review?.version ?? 0) + 1}。退回意见${review?.returnPoint ? "（指标点 " + review.returnPoint + "）" : ""}　${cycle.reportReturnReason ?? "请核对材料"}。重新提交后保留历次记录，学院会重新核对全部毕业要求。`,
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
  const ready = flow.canSubmit && allowSubmit;
  const { variant, Icon, title, status, hint } = approvalSummary(
    flow,
    cycle,
    report,
    state.threshold,
    ready,
    canWithdraw,
  );
  const final = variant === "published" || variant === "historical";

  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs " +
        (flow.reportReturned
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-sky-200/80 bg-linear-to-r from-sky-50 to-white text-slate-600")
      }
    >
      <div className="flex min-w-0 flex-1 basis-80 items-center gap-3">
        <div
          className={
            "hidden size-12 shrink-0 place-items-center rounded-xl sm:grid " +
            (flow.reportReturned
              ? "bg-amber-100 text-amber-800"
              : "bg-sky-100 text-sky-700")
          }
        >
          <Icon className="size-6" aria-hidden />
        </div>
        <div className="min-w-0" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <span
              className={
                "rounded-md px-2 py-1 text-[11px] font-semibold " +
                (final
                  ? "bg-emerald-50 text-emerald-800"
                  : flow.reportReturned
                    ? "bg-amber-100 text-amber-900"
                    : "bg-sky-100 text-sky-800")
              }
            >
              {status}
            </span>
          </div>
          <p className="mt-1 leading-5 wrap-anywhere">{hint}</p>
        </div>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {flow.reportReturned && (
          <button type="button" className={btn} onClick={()=>locate()}>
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
