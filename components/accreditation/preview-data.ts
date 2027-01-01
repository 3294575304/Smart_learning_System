import {
  createPlan,
  evaluate,
  validatePlan,
} from "@/services/accreditation/calculation.mjs";
import seed from "@/services/accreditation/seed.json";
import { createEvaluationCycle } from "@/services/accreditation/evaluation-cycles";
import { applyComparisonMapping } from "@/services/accreditation/cohort-results";
import { archivePaused } from "@/services/accreditation/attainment-review";
import { actionSchema, planSchema } from "@/services/accreditation/schemas";
export const dynamic = "force-dynamic";
function initial() {
  const s = createPlan(seed);
  s.name = "计算机科学与技术";
  s.version = "2026版 · 演示";
  const sample = s.points.find((p) => p.id === "5-3");
  if (sample) sample.supports[3].weight = 0.3;
  s.courses.forEach((c, i) => {
    c.teacherId = i < 2 ? "demo-teacher" : "demo-other";
    c.teacher = i < 2 ? "王老师" : "李老师";
    c.goals = [
      { id: "G1", name: "知识理解与应用" },
      { id: "G2", name: "分析与解决问题" },
    ];
    s.cycles[0].scores[c.name] = {
      G1: 0.72 + (i % 5) * 0.03,
      G2: i === 0 ? 0.35 : 0.64 + (i % 4) * 0.04,
    };
    s.cycles[0].submitted[c.name] = "演示填报";
  });
  s.points.forEach((p) =>
    p.supports.forEach((c) => {
      c.goals = [
        { id: "G1", weight: 0.4 },
        { id: "G2", weight: 0.6 },
      ];
    }),
  );
  s.confirmed = true;
  s.cycles[0].bindings = {};
  return s;
}
// 演示只在当前页面内存中运行，不提供匿名写入接口。
export function createPreview(role: string) {
  const state = initial();
  let revision = 0;
  const events: {
    id: string;
    actorId: string;
    action: string;
    reason: string;
    createdAt: string;
  }[] = [];
  const collegeManager = role === "college";
  const teachers = [
    { id: "demo-teacher", name: "王老师" },
    { id: "demo-other", name: "李老师" },
  ];
  const workspace = {
    id: "demo-major",
    collegeId: "demo-college",
    collegeName: "计算机学院",
    name: state.name,
  };
  return async (cycleId: string, raw?: Record<string, unknown>) => {
    const id = cycleId || state.cycles[0].id;
    const active = state.cycles.find((c) => c.id === id);
    if (!raw)
      return Response.json({
        success: true,
        data: {
          user: { id: "demo-teacher", role: "TEACHER", name: "演示账号" },
          colleges: collegeManager
            ? [
                {
                  id: workspace.collegeId,
                  name: workspace.collegeName,
                  managerIds: ["demo-teacher"],
                },
              ]
            : [],
          workspaces: [workspace],
          teachers,
          gradebooks: [],
          sourceCourses: [],
          workspace: {
            ...workspace,
            revision,
            managerIds: ["demo-teacher"],
            collegeManager,
            manager: true,
            state: active?.plan
              ? {
                  ...state,
                  ...active.plan,
                  approval: active.planApproval,
                  cycles: state.cycles.map((c) =>
                    c.plan
                      ? c
                      : {
                          ...c,
                          plan: planSchema.parse(state),
                          planApproval: state.approval,
                        },
                  ),
                }
              : state,
            cycleId: id,
            report: evaluate(state, id),
            sourceProblems: [],
            events,
          },
        },
      });
    try {
      const input = actionSchema.parse(raw);
      const cycle = state.cycles.find((c) => c.id === id);
      if (!cycle) throw Error("演示批次不存在");
      if (input.action === "export")
        return Response.json({
          success: true,
          data: {
            id: workspace.id,
            report: cycle.archivedReport ?? evaluate(state, id),
            comparisonReport: input.comparisonCycleId
              ? state.cycles.find(c => c.id === input.comparisonCycleId)?.archivedReport ?? evaluate(state, input.comparisonCycleId)
              : undefined,
          },
        });
      let createdCycleId: string | undefined;
      if (input.action === "saveComparisonMapping") {
        applyComparisonMapping(state, input);
      } else if (input.action === "cycle") {
        if (collegeManager) throw Error("仅专业管理员可新建评价");
        const created = createEvaluationCycle(state, input);
        state.cycles.push(created);
        createdCycleId = created.id;
      } else if (input.action === "plan" && !cycle.locked) {
        validatePlan(input.plan);
        cycle.plan = input.plan;
        cycle.planVersion = input.plan.version;
        delete cycle.copiedFromCycleId;
      } else if (input.action === "manual" && !cycle.locked) {
        const target = (cycle.plan ?? state).courses.find(
          (c) => c.name === input.targetCourse,
        );
        if (
          !target?.goals.length ||
          !target.goals.every((g) => typeof input.scores[g.id] === "number")
        )
          throw Error("请填写全部目标结果");
        cycle.scores[target.name] = input.scores;
        cycle.submitted[target.name] = new Date().toISOString();
      } else if (
        input.action === "archive" &&
        collegeManager &&
        !archivePaused(cycle) &&
        !cycle.locked &&
        evaluate(state, id).ready
      ) {
        cycle.locked = true;
      } else throw Error("本操作需要正式工作区或未归档的完整批次。");
      revision++;
      events.unshift({
        id: crypto.randomUUID(),
        actorId: "demo-teacher",
        action: input.action,
        reason: input.reason,
        createdAt: new Date().toISOString(),
      });
      return Response.json({
        success: true,
        data: { id: workspace.id, createdCycleId },
      });
    } catch (error) {
      return Response.json(
        {
          success: false,
          error: error instanceof Error ? error.message : "演示操作失败",
        },
        { status: 422 },
      );
    }
  };
}
