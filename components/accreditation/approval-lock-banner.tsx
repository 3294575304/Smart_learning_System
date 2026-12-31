"use client";

import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Clock,
  Lock,
  RotateCcw,
  ShieldAlert,
  Unlock,
} from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { pendingPlanHint } from "@/services/accreditation/wizard-progress";
import type { Cycle, State } from "@/services/accreditation/schemas";

interface ApprovalLockBannerProps {
  state: State;
  cycle: Cycle;
  roleView?: "major" | "college" | "school";
  busy?: boolean;
  onWithdrawPlan?: () => Promise<boolean> | void;
  onNavigate?: (section: string, options?: { step?: string }) => void;
}

/**
 * 统一三端审核锁定与流程阻塞定位提示条。
 * 只要当前培养方案处于「待审核 / 已退回」或当前届次处于「院级审核 / 已发布 / 已归档」，
 * 立即在页面顶部明确告知：
 * 1) 当前停在哪个审批节点、由谁处理；
 * 2) 哪些操作当前被锁定、哪些操作仍可并行；
 * 3) 提供一键撤回送审、前往审批或新建独立届次的直达按钮。
 */
export function ApprovalLockBanner({
  state,
  cycle,
  roleView = "major",
  busy = false,
  onWithdrawPlan,
  onNavigate,
}: ApprovalLockBannerProps) {
  const isArchived = Boolean(cycle.locked);
  const isPublished = cycle.phase === "已发布";
  const isReportInReview = cycle.phase === "院级审核";
  const isPlanPending = state.approval?.status === "待审核";
  const isPlanReturned = state.approval?.status === "已退回";

  // 1. 最高优先级：当前届次已归档冻结
  if (isArchived) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Archive className="mt-0.5 size-4 shrink-0 text-slate-600" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-800">
                当前定位 · 届次已归档冻结
              </span>
              <strong className="text-slate-900">
                「{cycle.name}」评价档案已归档只读，上传替换与编辑按钮已自动锁定
              </strong>
            </div>
            <p className="mt-1 text-slate-600">
              归档届次仅供查阅和对比。{roleView === "major" && "如需开始下一届，请在「毕业要求达成度评价」中选择「新建评价」。"}
            </p>
          </div>
        </div>
        {onNavigate && roleView === "major" && (
          <button
            type="button"
            onClick={() => onNavigate("wizard")}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
          >
            前往毕业要求达成度评价
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // 2. 当前届次报告已正式发布（只读锁定）
  if (isPublished) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Lock className="mt-0.5 size-4 shrink-0 text-emerald-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-200/80 px-2 py-0.5 text-[10.5px] font-bold text-emerald-900">
                当前定位 · 已正式发布锁定
              </span>
              <strong>
                「{cycle.name}
                」毕业要求达成度报告已正式发布，当前页面处于只读保护状态
              </strong>
            </div>
            <p className="mt-1 text-emerald-800/90">
              本届结果已发布，可继续查看和导出报告。{roleView === "major" && "请在「毕业要求达成度评价」中开启下一届评价。"}
            </p>
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() =>
              onNavigate(
                roleView === "college" ? "approval" : "overview",
                roleView === "college" ? { step: "4" } : undefined,
              )
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 transition hover:bg-emerald-100"
          >
            {roleView === "college"
              ? "前往归档与持续改进"
              : "查看正式达成度报告"}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // 3. 报告已提交院级终审（全部写操作锁定）
  if (isReportInReview) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Clock className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-950">
                学院复核中
              </span>
              <strong>
                「{cycle.name}」毕业要求达成度已送审，材料与成绩已锁定
              </strong>
            </div>
            <p className="mt-1 text-amber-900/90">
              {roleView === "college"
                ? "请进入「毕业要求达成度审核」审定并正式发布，或退回专业补正。"
                : roleView === "major" &&
                    cycle.attainment &&
                    !cycle.attainment.acceptedAt
                  ? "提交人可在学院受理前撤回送审。"
                  : "如需调整材料，请联系学院退回补正。"}
            </p>
          </div>
        </div>
        {onNavigate && roleView !== "school" && (
          <button
            type="button"
            onClick={() =>
              roleView === "major"
                ? onNavigate("wizard", { step: "5" })
                : onNavigate("approval")
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-700 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-800"
          >
            {roleView === "major" ? "查看送审进度" : "前往达成度审核"}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // 4. 培养方案已提交院级审核（待审核）
  if (isPlanPending) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/90 bg-gradient-to-r from-amber-50/95 via-amber-50/60 to-white px-4 py-3 text-xs text-amber-950 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-amber-200/90 px-2 py-0.5 text-[10.5px] font-bold text-amber-950">
                当前卡点 · 培养方案待复核
              </span>
              <strong>
                「{state.name} · {state.version}」已送审，等待院级管理员审核
              </strong>
            </div>
            <p className="mt-1 leading-5 text-amber-900/90">
              {roleView === "college"
                ? "该专业已提交培养方案审核申请，请前往「培养方案与大纲」处理历史记录。"
                : roleView === "school"
                  ? "请等待学院复核，审核通过后方案生效。"
                  : pendingPlanHint(state, cycle).message +
                    (onWithdrawPlan
                      ? " 如需修改方案或权重，请先撤回送审。"
                      : "")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {roleView === "college" && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate("approval", { step: "1" })}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-700 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-800"
            >
              前往步骤 01 审定方案
              <ArrowRight className="size-3.5" />
            </button>
          )}
          {roleView === "major" && onWithdrawPlan && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const confirmed = await adminConfirm({
                  title: "撤回院级审核以继续修改",
                  message: `确认将「${state.name} · ${state.version}」撤回至待报送状态？撤回后即可重新上传替换培养方案或微调权重，完成后需提交毕业要求达成度审核。`,
                  confirmLabel: "确认撤回送审",
                  focusCancel: true,
                  tone: "warning",
                });
                if (confirmed) {
                  await onWithdrawPlan();
                }
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-40"
            >
              <Unlock className="size-3.5" />
              撤回送审
            </button>
          )}
        </div>
      </div>
    );
  }

  // 5. 培养方案已被院级退回修订
  if (isPlanReturned) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-xs text-rose-900 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <RotateCcw className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[10.5px] font-bold text-rose-900">
                当前定位 · 培养方案已被院级退回
              </span>
              <strong>院级审核未通过，请按退回意见修订后重新提交审核</strong>
            </div>
            <p className="mt-1 text-rose-800">
              退回说明：
              {state.approval?.reason ||
                "请核对指标点权重与支撑课程配置后重新送审。"}
            </p>
          </div>
        </div>
        {onNavigate && roleView === "major" && (
          <button
            type="button"
            onClick={() => onNavigate("wizard", { step: "4" })}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white transition hover:bg-rose-700"
          >
            <AlertTriangle className="size-3.5" />
            前往评价数据核对
          </button>
        )}
      </div>
    );
  }

  return null;
}
