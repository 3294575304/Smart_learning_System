import type { Cycle, Plan } from "./schemas";

// 同一批次内，一门课支撑多个指标点也只计一门。空白方案中的占位课不参与统计。
export function requiredCourses(plan: Pick<Plan, "points">) {
  return [
    ...new Set(plan.points.flatMap((p) => p.supports.map((s) => s.course))),
  ].filter((name) => name !== "待配置支撑课程");
}

type MaterialPlan = Pick<Plan, "courses"> & Partial<Pick<Plan, "points">>;
type MaterialCycle = Pick<Cycle, "submitted" | "bindings"> &
  Partial<Pick<Cycle, "scores">>;

export function courseMaterials(plan: MaterialPlan, cycle: MaterialCycle) {
  const byName = new Map(plan.courses.map((c) => [c.name, c]));
  const required = new Set(
    plan.points ? requiredCourses({ points: plan.points }) : byName.keys(),
  );
  const missingSyllabusCourses: string[] = [],
    missingReportCourses: string[] = [],
    invalidReportCourses: string[] = [];
  const optionalMaterials: { course: string; missing: string[] }[] = [];
  let waitingSource = 0;
  const valid = (name: string) => {
    // 旧调用只传课程列表时无评价方案，只统计已有报送标记。
    if (!plan.points || !cycle.scores) return true;
    const goals = byName.get(name)?.goals;
    return (
      !!goals?.length &&
      goals.every(({ id }) => {
        const score = cycle.scores?.[name]?.[id];
        return (
          typeof score === "number" &&
          Number.isFinite(score) &&
          score >= 0 &&
          score <= 1
        );
      })
    );
  };
  for (const name of required) {
    if (!byName.get(name)?.syllabusTargets?.length)
      missingSyllabusCourses.push(name);
    if (!cycle.submitted[name]) {
      missingReportCourses.push(name);
      if (cycle.bindings?.[name]) waitingSource++;
    } else if (!valid(name)) invalidReportCourses.push(name);
  }
  for (const [course, c] of byName) {
    if (required.has(course) || course === "待配置支撑课程") continue;
    const missing: string[] = [];
    if (!c.syllabusTargets?.length) missing.push("教学大纲");
    if (!cycle.submitted[course]) missing.push("课程报告");
    else if (!valid(course)) missing.push("完整的 OBJ 成绩");
    if (missing.length) optionalMaterials.push({ course, missing });
  }
  const totalCourses = required.size;
  const reportCount =
    totalCourses - missingReportCourses.length - invalidReportCourses.length;
  return {
    totalCourses,
    reportCount,
    syllabusCount: totalCourses - missingSyllabusCourses.length,
    missingSyllabusCourses,
    missingReportCourses,
    invalidReportCourses,
    optionalMaterials,
    waitingSource,
  };
}

// 跨专业合计按门次加权。分母不为零且全部完成时才显示 100%。
export function completionPercent(count: number, total: number) {
  if (!total) return 0;
  return count >= total
    ? 100
    : Math.min(99.9, Math.round((count * 1000) / total) / 10);
}
export function completionLabel(count: number, total: number) {
  return total ? completionPercent(count, total) + "%" : "—";
}
