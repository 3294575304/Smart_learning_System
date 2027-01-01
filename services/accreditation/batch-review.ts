import type { Cycle, State } from "./schemas";
import { resolveCyclePlan } from "./helpers";
import { awaitingPlan } from "./evaluation-cycles";

export function pendingReportLabel(cycle: Cycle, count: number) {
  if (!cycle.attainment?.acceptedAt) return "待学院受理";
  return cycle.attainment.confirmed.length === count ? "待发布" : "学院复核中";
}

// 仅达成度报告进入院级审核，历史方案审批不改变本批次的报告进度。
export function batchReview(state: State, cycle: Cycle) {
  const plan = cycle.snapshot?.plan ?? resolveCyclePlan(state, cycle);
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
    if (cycle.phase === "已退回")
      return { key: "RETURNED", label: "已退回" } as const;
    return {
      key: "DRAFT",
      label: cycle.attainment?.revocationReason
        ? "已撤销发布"
        : cycle.attainment?.withdrawn
          ? "已撤回"
          : awaitingPlan(plan)
            ? "资料准备中"
            : "待专业提交",
    } as const;
  };
  const { key, label } = status();
  return {
    plan,
    key,
    label,
    identity,
    reason: key === "RETURNED" ? cycle.reportReturnReason : undefined,
  };
}
export type BatchReview = ReturnType<typeof batchReview>;
