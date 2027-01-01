import { courseMaterials, requiredCourses } from "./course-scope";
import type { Cycle, Plan } from "./schemas";

export type CourseDataFilter =
  "全部" | "已收齐" | "待补齐" | "需补正" | "非支撑课";

export function reportStatus(cycle: Cycle) {
  if (cycle.phase === "历史补录") return "历史补录";
  if (cycle.locked) return "已归档";
  if (cycle.phase === "已发布" || cycle.phase === "已退回") return cycle.phase;
  if (cycle.phase === "院级审核") return "院级审核中";
  if (cycle.attainment?.revocationReason) return "已撤销发布";
  if (cycle.attainment?.withdrawn) return "已撤回";
  return "未送审";
}

// 只把第三步指明课程的意见计入数据补正。整份报告退回、大纲或权重问题另在向导处理。
export function courseCorrections(
  cycle: Cycle,
  statuses: Record<string, string>,
) {
  const reasons = new Map<string, string>();
  if (cycle.locked || (cycle.phase && cycle.phase !== "已退回")) return reasons;
  for (const [name, status] of Object.entries(statuses)) {
    if (status === "退回")
      reasons.set(name, cycle.reviews?.[name]?.reason || "请核对课程数据");
  }
  if (cycle.phase === "已退回") {
    const saved = new Set(cycle.attainment?.correctedCourses);
    for (const { step, course, reason } of cycle.attainment?.returnIssues ??
      []) {
      if (step !== 3 || !course || saved.has(course)) continue;
      const before = reasons.get(course);
      reasons.set(
        course,
        before && before !== reason ? before + "；" + reason : reason,
      );
    }
  }
  return reasons;
}

// 只标记本轮明确重新保存的课程。保留原退回清单和报告状态，重新送审时产生新一轮记录。
export function recordCourseCorrection(cycle: Cycle, name: string) {
  const review = cycle.attainment;
  if (
    cycle.phase !== "已退回" ||
    !review?.returnIssues?.some(
      (issue) => issue.step === 3 && issue.course === name,
    ) ||
    review.correctedCourses?.includes(name)
  )
    return;
  (review.correctedCourses ??= []).push(name);
}

export function courseDataSummary(
  inputPlan: Plan,
  cycle: Cycle,
  statuses: Record<string, string>,
  prepared?: ReturnType<typeof courseMaterials>,
) {
  const historical = cycle.phase === "历史补录";
  const plan = historical
    ? { ...inputPlan, courses: [], points: [] }
    : inputPlan;
  const materials = prepared ?? courseMaterials(plan, cycle);
  const required = new Set(requiredCourses(plan));
  const missing = new Set([
    ...materials.missingReportCourses,
    ...materials.invalidReportCourses,
  ]);
  const corrections = courseCorrections(cycle, statuses);
  for (const name of corrections.keys())
    if (!required.has(name)) corrections.delete(name);
  const counts = {
    全部: required.size,
    已收齐: materials.reportCount,
    待补齐: missing.size,
    需补正: corrections.size,
    非支撑课: plan.courses.filter(
      (c) => c.name !== "待配置支撑课程" && !required.has(c.name),
    ).length,
  };
  function matches(name: string, filter: CourseDataFilter) {
    if (historical) return false;
    if (!required.has(name))
      return name !== "待配置支撑课程" && filter === "非支撑课";
    switch (filter) {
      case "全部":
        return true;
      case "已收齐":
        return !missing.has(name);
      case "待补齐":
        return missing.has(name);
      case "需补正":
        return corrections.has(name);
      default:
        return false;
    }
  }
  function label(name: string) {
    if (!required.has(name)) return "非支撑课";
    if (missing.has(name)) return "待补齐";
    if (corrections.has(name)) return "需补正";
    return "已收齐";
  }
  function note(name: string) {
    const reason = corrections.get(name);
    const gap = !missing.has(name)
      ? ""
      : !cycle.submitted[name]
        ? cycle.bindings?.[name]
          ? "等待平台成绩同步"
          : "缺少课程质量报告或成绩"
        : "课程目标（OBJ）达成度不完整或无效";
    return [gap, reason].filter(Boolean).join("。");
  }
  return {
    materials,
    counts,
    required,
    missing,
    corrections,
    matches,
    label,
    note,
  };
}

export type CourseDataSummary = ReturnType<typeof courseDataSummary>;
