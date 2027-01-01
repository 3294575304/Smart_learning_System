import "server-only";
import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { planSchema, type Cycle } from "./schemas";
import { evaluate, validatePlan } from "./calculation.mjs";
import { isCourseApproved } from "./helpers";

// 模拟快照独立保存在私有目录，不加入正式批次、审批记录或校级统计。
export function simulationPath(workspaceId: string, cycleId: string) {
  const key = createHash("sha256")
    .update(JSON.stringify([workspaceId, cycleId]))
    .digest("hex");
  return join(
    process.cwd(),
    ".data",
    "accreditation-simulations",
    key + ".json",
  );
}

export async function hasSimulation(workspaceId: string, cycleId: string) {
  // 工作台入口和模拟详情页共用此判断，正式环境不探测演示快照。
  if (process.env.NODE_ENV === "production") return false;
  return access(simulationPath(workspaceId, cycleId)).then(
    () => true,
    () => false,
  );
}

const simulationSchema = z.object({
  kind: z.literal("publication-simulation-v1"),
  workspaceId: z.string(),
  cycleId: z.string(),
  name: z.string(),
  generatedAt: z.string().datetime(),
  plan: planSchema,
  scores: z.record(z.record(z.number().min(0).max(1))),
});

export function parseSimulation(
  input: unknown,
  workspaceId: string,
  cycleId: string,
) {
  const data = simulationSchema.parse(input);
  if (data.workspaceId !== workspaceId || data.cycleId !== cycleId)
    throw Error("模拟批次不匹配");
  const { plan, scores, generatedAt } = data;
  validatePlan(plan);
  if (
    !plan.confirmed ||
    Object.keys(scores).length !== plan.courses.length ||
    plan.courses.some(
      (c) =>
        c.teacherId ||
        c.sourceCourseId ||
        !c.goals.length ||
        Object.keys(scores[c.name] ?? {}).length !== c.goals.length ||
        c.goals.some((g) => !Number.isFinite(scores[c.name]?.[g.id])),
    )
  )
    throw Error("模拟课程或目标分值不完整");
  const cycle: Cycle = {
    id: "simulation-" + cycleId,
    name: data.name + "（模拟发布）",
    locked: false,
    phase: "已发布",
    plan,
    scores,
    bindings: {},
    submitted: Object.fromEntries(
      plan.courses.map((c) => [c.name, generatedAt]),
    ),
  };
  const report = evaluate({ ...plan, cycles: [cycle] }, cycle.id);
  if (!report.ready || report.issues) throw Error("模拟达成度未完整计算");
  const statuses = Object.fromEntries(
    plan.courses.map((c) => [
      c.name,
      isCourseApproved(cycle, c.name) ? "通过" : "待复核",
    ]),
  );
  return { cycle, report, statuses, generatedAt };
}

// 调用方必须先通过 readAccreditation 校验当前用户对专业和届次的权限。
export async function readSimulation(workspaceId: string, cycleId: string) {
  const raw = await readFile(simulationPath(workspaceId, cycleId), "utf8");
  return parseSimulation(JSON.parse(raw), workspaceId, cycleId);
}
