import type { FiveStepSummary } from "./five-step-summary";

// 配置状态只描述当前批次的材料完整性，不读取历史审批决定。
export function planStatusLabel(
  steps: Pick<
    FiveStepSummary,
    "planUploaded" | "planReady" | "invalidMappings"
  >,
  phase?: string,
) {
  if (phase === "历史补录") return "历史补录";
  if (!steps.planUploaded) return "待上传";
  return steps.planReady && !steps.invalidMappings.length ? "已配置" : "待核对";
}
