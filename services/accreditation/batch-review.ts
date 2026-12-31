import type { Cycle, State } from "./schemas";
import { resolveCycleApproval, resolveCyclePlan } from "./helpers";
import { awaitingPlan } from "./evaluation-cycles";

// A joint submission is one report to review, not a second standalone plan task.
export function planReviewLabel(approval: string | undefined, phase?: string) {
  if (phase === "历史补录") return "历史补录";
  if (phase === "院级审核") return "随报告复核";
  if (phase === "已退回") return "随报告补正";
  if (approval === "已通过") return "已定版";
  if (approval === "待审核") return "院级审核中";
  return approval || "草稿";
}
export function pendingReportLabel(cycle: Cycle, count: number) {
  if (!cycle.attainment?.acceptedAt) return "待学院受理";
  return cycle.attainment.confirmed.length === count ? "待发布" : "学院复核中";
}

// The selected plan is projected onto state. A different cohort with its own
// plan and no decision must never inherit the selected cohort's approval.
export function batchReview(state: State, cycle: Cycle) {
  const plan = cycle.snapshot?.plan ?? resolveCyclePlan(state, cycle);
  const approval = cycle.snapshot
    ? cycle.snapshot.approval
    : resolveCycleApproval(state, cycle);
  const legacy = approval?.status === "已通过" && !approval.submittedBy;
  const report = !!(
    cycle.phase ||
    cycle.snapshot ||
    cycle.archivedReport ||
    cycle.locked
  );
  const subject = report ? "达成度" : "培养方案";
  const identity = [cycle.name, state.name, plan.version + "培养方案"].join(
    " · ",
  );
  const status = () => {
    if (cycle.locked || cycle.phase === "历史补录")
      return {
        key: "LOCKED",
        label: cycle.phase === "历史补录" ? "历史补录" : "已归档",
      } as const;
    if (cycle.phase === "已发布" || cycle.snapshot || cycle.archivedReport)
      return { key: "APPROVED", label: "已发布" } as const;
    if (cycle.phase === "院级审核")
      return {
        key: "PENDING",
        label: pendingReportLabel(cycle, plan.requirements.length),
      } as const;
    if (cycle.phase === "已退回" || approval?.status === "已退回" || legacy)
      return {
        key: "RETURNED",
        label: legacy && !report ? "待重新核对" : "已退回",
      } as const;
    if (approval?.status === "待审核")
      return { key: "PENDING", label: "院级审核中" } as const;
    if (plan.confirmed && approval?.status === "已通过")
      return { key: "APPROVED", label: "已定版" } as const;
    return {
      key: "DRAFT",
      label: awaitingPlan(plan)
        ? "待上传"
        : cycle.attainment?.withdrawn
          ? "已撤回"
          : "草稿修订",
    } as const;
  };
  const { key, label } = status();
  const reason =
    key !== "RETURNED"
      ? undefined
      : report
        ? cycle.reportReturnReason
        : legacy
          ? "旧版定版记录缺少独立审批依据，请核对后重新提交。"
          : approval?.reason;
  const canUnlock = !report && (key === "PENDING" || plan.confirmed);
  return {
    plan,
    approval,
    subject,
    report,
    key,
    label,
    reason,
    identity,
    canUnlock,
    planLabel:
      legacy && !report
        ? "待重新核对"
        : planReviewLabel(approval?.status, cycle.phase),
    reportLabel: report
      ? label
      : cycle.attainment?.withdrawn
        ? "已撤回"
        : "待专业提交",
  };
}
export type BatchReview = ReturnType<typeof batchReview>;
