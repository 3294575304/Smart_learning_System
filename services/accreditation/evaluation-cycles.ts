import { courseMaterials } from "./course-scope";
import { AccreditationError } from "./errors";
import {
  courseProgress,
  resolveCyclePlan,
} from "./helpers";
import type { Action, Cycle, Plan, State } from "./schemas";

// 届次按入学年识别，避免把“2026级（2024版）”中的版本号当成年级。
export function cohortYear(name: string) {
  const text = name.normalize("NFKC").replace(/\s/g, "");
  const year =
    text.match(/(?:^|\D)((?:19|20)?\d{2})(?:级|届)/u)?.[1] ??
    text.match(/^((?:19|20)?\d{2})$/u)?.[1];
  return year ? Number(year.length === 2 ? "20" + year : year) : undefined;
}
// Never guess between parallel batches of one cohort. Keep distinct rounds separate.
export function sameBatchCandidates<T extends {id:string; name:string}>(items:T[],workspaceId:string,name:string) {
  return batchCandidates(items.filter(item=>item.id===workspaceId), name);
}

export function batchCandidates<T extends {name:string}>(pool:T[], name:string) {
  const exact = pool.filter(item=>item.name===name);
  if (exact.length) return exact;
  return pool.filter(item=>normalizedBatchName(item.name)===normalizedBatchName(name));
}

export function normalizedBatchName(name:string) {
  return name.normalize("NFKC").replace(/\s/g,"").replace(/^((?:19|20)?\d{2}级)本科$/u,"$1");
}
export function newestFirst(a: Pick<Cycle,"name">, b: Pick<Cycle,"name">) {
  return (cohortYear(b.name) ?? 0) - (cohortYear(a.name) ?? 0);
}

export function blankEvaluationPlan(name: string, version: string): Plan {
  return {
    name,
    version,
    source:
      "空白初始方案（请前往专业端「毕业要求达成度评价」上传本专业培养方案 PDF / Word 自动解析）",
    threshold: 0.6,
    confirmed: false,
    requirements: ["1. 工程知识（待上传本专业培养方案后自动解析填充）"],
    points: [
      {
        id: "1-1",
        description:
          "待上传本专业培养方案 PDF / Word 后自动解析各毕业要求指标点。",
        supports: [
          {
            course: "待配置支撑课程",
            weight: 1,
            originalWeight: 1,
            goals: [],
          },
        ],
      },
    ],
    courses: [
      {
        name: "待配置支撑课程",
        teacher: "",
        teacherId: "",
        goals: [],
      },
    ],
  };
}

export function awaitingPlan(plan: Plan) {
  return (
    plan.source.startsWith("空白初始方案") &&
    plan.courses.length === 1 &&
    plan.courses[0].name === "待配置支撑课程"
  );
}

export function reusablePlan(state: State, cycle: Cycle, targetYear: number) {
  const year = cohortYear(cycle.name);
  if (!year || year >= targetYear || cycle.phase === "历史补录") return;
  const plan = cycle.snapshot?.plan ?? resolveCyclePlan(state, cycle);
  if (awaitingPlan(plan) || !plan.points.length || !plan.courses.length) return;
  return plan;
}

export function isEvaluationReadOnly(cycle: Cycle) {
  return !!(
    cycle.locked ||
    cycle.archivedReport ||
    cycle.snapshot ||
    cycle.phase === "院级审核" ||
    cycle.phase === "已发布" ||
    cycle.phase === "历史补录"
  );
}

export function resumeEvaluationStep(state: State, cycle: Cycle) {
  if (
    isEvaluationReadOnly(cycle) ||
    cycle.phase === "已退回"
  )
    return 5;
  const plan = resolveCyclePlan(state, cycle);
  if (awaitingPlan(plan)) return 1;
  const progress = courseProgress(plan, cycle);
  if (progress.complete) return 4;
  if (progress.received || (progress.total && !courseMaterials(plan,cycle).missingSyllabusCourses.length))
    return 3;
  if (
    cycle.copiedFromCycleId ||
    /\.(pdf|docx?)($|[（(])/iu.test(plan.source) ||
    plan.confirmed ||
    plan.courses.some((c) => c.syllabusTargets?.length)
  )
    return 2;
  return 1;
}

// 只保留培养方案结构。用白名单隔离大纲、教师绑定、OBJ、实测值及原表 6。
function copyStructure(source: Plan, name: string): Plan {
  return {
    name,
    version: source.version,
    source: source.source,
    threshold: source.threshold,
    confirmed: false,
    requirements: [...source.requirements],
    courses: source.courses.map(({ name, category }) => ({
      name,
      category,
      teacher: "",
      teacherId: "",
      goals: [],
    })),
    points: source.points.map(({ supports, ...point }) => ({
      ...point,
      supports: supports.map(
        ({ course, weight, originalWeight, level, page }) => ({
          course,
          weight,
          originalWeight,
          level,
          page,
          goals: [],
        }),
      ),
    })),
  };
}

export function createEvaluationCycle(
  state: State,
  input: Extract<Action, { action: "cycle" }>,
): Cycle {
  const year = cohortYear(input.name);
  if (
    state.cycles.some(
      (c) => c.name === input.name || (year && year === cohortYear(c.name)),
    )
  )
    throw new AccreditationError("该届次已有评价，请直接打开已有评价", 409);
  if (input.copyFromCycleId && input.plan)
    throw new AccreditationError("请选择一种培养方案来源", 422);
  let plan: Plan;
  if (input.copyFromCycleId) {
    const source = state.cycles.find((c) => c.id === input.copyFromCycleId);
    if (!source) throw new AccreditationError("来源届次不存在", 404);
    const template = reusablePlan(state, source, year ?? Infinity);
    if (!template)
      throw new AccreditationError("请选择已有培养方案的往届评价", 422);
    plan = copyStructure(template, state.name);
  } else if (input.plan) {
    // 兼容已解析完成的旧版客户端请求。
    plan = {
      ...structuredClone(input.plan),
      name: state.name,
      confirmed: false,
    };
  } else {
    if (!year) throw new AccreditationError("请选择有效的评价届次", 422);
    plan = blankEvaluationPlan(state.name, year + "版");
  }
  if (input.planVersion) plan.version = input.planVersion;
  return {
    id: crypto.randomUUID(),
    name: input.name,
    plan,
    planVersion: plan.version,
    copiedFromCycleId: input.copyFromCycleId,
    locked: false,
    scores: {},
    submitted: {},
    bindings: {},
  };
}
