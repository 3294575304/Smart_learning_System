import { courseMaterials } from "./course-scope";
import { preparation } from "./approval-flow";
import { inspectMappings } from "./goal-matching";
import { resolveCyclePlan } from "./helpers";
import type { Cycle, State } from "./schemas";

// Frozen results use their own evidence. A grade ledger binding is not a submitted report.
export function getFiveStepSummary(state: State, cycle: Cycle) {
  const reportPublished =
    cycle.phase !== "历史补录" && (cycle.locked || cycle.phase === "已发布");
  const plan =
    (reportPublished && cycle.snapshot?.plan) || resolveCyclePlan(state, cycle);
  const mappings = inspectMappings(plan);
  const invalidMappings = mappings
    .filter((m) => !m.valid)
    .map(({ point, support }) => ({
      pointId: point.id,
      course: support.course,
    }));
  const materials = courseMaterials(plan,cycle);
  const {totalCourses, reportCount} = materials;
  const [planUploaded, syllabusReady] = preparation(
    { ...state, ...plan },
    cycle,
    invalidMappings.length,
  );
  const planReady =
    planUploaded &&
    plan.requirements.length > 0 &&
    totalCourses > 0 &&
    plan.points.every(
      (p) =>
        p.supports.length > 0 &&
        Math.abs(p.supports.reduce((n, s) => n + s.weight, 0) - 1) <= 1e-6 &&
        p.supports.every((s) => s.level !== "待核对"),
    );
  const reportsReady = totalCourses > 0 && reportCount === totalCourses;
  const checksReady =
    planReady &&
    syllabusReady &&
    reportsReady &&
    !invalidMappings.length &&
    !cycle.exceptions?.some((e) => !cycle.checks?.[e.key]?.confirmed) &&
    !cycle.collaborations?.some((t) =>
      ["待本院确认", "待审批"].includes(t.status),
    );
  const reviewStage =
    cycle.phase === "历史补录"
      ? "历史补录"
      : cycle.locked
        ? "已归档"
        : reportPublished
          ? "已发布"
          : cycle.phase === "已退回"
            ? "已退回"
            : cycle.phase === "院级审核"
              ? !cycle.attainment?.acceptedAt
                ? "待受理"
                : cycle.attainment.confirmed.length === plan.requirements.length
                  ? "待发布"
                  : "复核中"
              : cycle.attainment?.revocationReason
                ? "已撤销发布"
                : cycle.attainment?.withdrawn
                  ? "已撤回"
                  : "待送审";
  return {
    planUploaded,
    planReady,
    syllabusReady,
    reportsReady,
    checksReady,
    reportPublished,
    reviewStage,
    ...materials,
    validMappingCount: mappings.length - invalidMappings.length,
    supportCount: mappings.length,
    invalidMappings,
  };
}

export type FiveStepSummary = ReturnType<typeof getFiveStepSummary>;
