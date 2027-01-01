import type { Cycle, State, ReturnIssue } from "./schemas";
import {correctionRows} from "./corrections";
import type { FiveStepSummary } from "./five-step-summary";
import type { Report } from "./calculation.mjs";
import type { approvalFlow } from "./approval-flow";

export type ReviewFocus = { course?: string; pointId?: string };
export const stepLabels = [
  "培养方案",
  "教学大纲",
  "课程质量报告",
  "评价数据核对",
  "达成度报告",
];
export function locationLabel(i: ReviewFocus & { step: number }) {
  return [stepLabels[i.step - 1], i.pointId && "指标点 " + i.pointId, i.course]
    .filter(Boolean)
    .join(" · ");
}
export type ReviewItem = ReviewFocus & {
  step: ReturnIssue["step"] | 5;
  reason: string;
  status?: string;
  explanation?: string;
  kind:
    "check" | "material" | "return" | "improve" | "coordination" | "reviewer";
};
export function asReturn(item: ReviewItem): ReturnIssue | undefined {
  const { step, pointId, course, reason } = item;
  if (
    step === 1 ||
    step === 5 ||
    (step === 4 ? !pointId : !course) ||
    item.kind === "reviewer" ||
    item.kind === "coordination" ||
    item.kind === "return"
  )
    return;
  return { step, pointId, course, reason: reason.slice(0, 300) };
}

// The report and its audit entries can contain both a generated summary and the
// structured reasons. Preserve additional free-form remarks on legacy records.
export function returnSummary(issues: ReturnIssue[]) {
  return issues.length === 1
    ? issues[0].reason
    : issues
        .map((i, j) => j + 1 + ". " + locationLabel(i) + "：" + i.reason)
        .join("；")
        .slice(0, 500);
}

export function reviewFindings(
  state: State,
  s: FiveStepSummary,
  problems: string[],
  blocks: Map<string, string>,
  cycle: Cycle,
  flow: ReturnType<typeof approvalFlow>,
  report: Report,
): ReviewItem[] {
  const items: ReviewItem[] = [];
  if (flow.historical) return items;
  if (flow.reportReturned) {
    const returned = cycle.attainment?.returnIssues;
    if (returned?.length)
      return correctionRows(cycle).map(({issue,status,response})=>({...issue,kind:"return",status,explanation:response?.reason}));
    const pointId = cycle.attainment?.returnPoint;
    return [
      {
        step: pointId ? 4 : 5,
        pointId,
        kind: "return",
        reason: cycle.reportReturnReason || "请查看本批次审核记录。",
      },
    ];
  }
  if (!s.planUploaded && !flow.published)
    return [{ step: 1, kind: "check", reason: "等待专业管理员上传培养方案。" }];
  if (!flow.published) {
    for (const point of state.points) {
      const pointId = point.id;
      const sum = point.supports.reduce((n, r) => n + r.weight, 0);
      if (Math.abs(sum - 1) > 1e-6)
        items.push({
          step: 4,
          pointId,
          kind: "check",
          reason:
            "课程权重合计 " +
            Number((sum * 100).toFixed(4)) +
            "%，请核对至 100%。",
        });
      for (const row of point.supports)
        if (row.level === "待核对")
          items.push({
            step: 4,
            pointId,
            course: row.course,
            kind: "check",
            reason: "支撑等级待核对",
          });
    }
    if (!s.syllabusReady)
      for (const course of s.missingSyllabusCourses)
        items.push({
          step: 2,
          course,
          kind: "material",
          reason: "缺少大纲目标与指标点对应关系",
        });
    for (const { course, pointId } of s.invalidMappings)
      items.push({
        step: 4,
        pointId,
        course,
        kind: "check",
        reason: "OBJ 映射无效或缺失",
      });

    // Merge generic course blockers and their detailed source errors at the same location.
    const source = new Map<string, Set<string>>();
    for (const problem of problems) {
      const course =
        state.courses.find((c) => problem.startsWith(c.name + "："))?.name ??
        "";
      if (!source.has(course)) source.set(course, new Set());
      source
        .get(course)!
        .add(course ? problem.slice(course.length + 1) : problem);
    }
    for (const [course, details] of source)
      items.push({
        step: 3,
        course: course || undefined,
        kind: "check",
        reason: [...details].join("；") || "成绩来源待核对",
      });
    for (const course of flow.required) {
      if (!source.has(course)) {
        const reason = s.missingReportCourses.includes(course)
          ? cycle.bindings?.[course]
            ? "平台正式成绩待同步"
            : "课程质量报告待补齐"
          : s.invalidReportCourses.includes(course)
            ? "课程目标达成度待核对"
            : flow.returned.includes(course)
              ? cycle.reviews?.[course]?.reason || "课程数据需补正"
              : "";
        if (reason) items.push({ step: 3, course, kind: "check", reason });
      }
      const block = blocks.get(course);
      if (block === "需其他管理员复核")
        items.push({ step: 3, course, kind: "reviewer", reason: block });
    }
    const coordination = new Map<string, Set<string>>();
    for (const entry of cycle.exceptions ?? [])
      if (!cycle.checks?.[entry.key]?.confirmed) {
        coordination.set(entry.course, new Set(["特殊学籍待核对"]));
      }
    for (const t of cycle.collaborations ?? [])
      if (["待审批", "待本院确认"].includes(t.status)) {
        if (!coordination.has(t.course)) coordination.set(t.course, new Set());
        coordination.get(t.course)!.add("跨院协作待确认");
      }
    for (const [course, reasons] of coordination)
      items.push({
        step: 3,
        course,
        kind: "coordination",
        reason: [...reasons].join("、"),
      });
    if (
      flow.issues.length &&
      !items.some((i) => i.kind === "check" || i.kind === "coordination")
    ) {
      const point = report.points.find((p) => p.issues.length);
      items.push({
        step: 4,
        pointId: point?.id,
        kind: "check",
        reason: flow.issues.join("、"),
      });
    }
  }
  if (flow.published || (flow.submitted && cycle.attainment?.acceptedAt)) {
    for (const row of report.requirements) {
      if (
        row.value == null ||
        row.value >= state.threshold ||
        (!flow.published && cycle.attainment?.confirmed.includes(row.id))
      )
        continue;
      items.push({
        step: 5,
        pointId: row.minimum[0],
        kind: "improve",
        reason:
          "GR" +
          row.id +
          " " +
          row.name +
          " 达成度 " +
          row.value.toFixed(4) +
          "，低于达标线 " +
          state.threshold +
          "。" +
          (flow.published
            ? "请跟进持续改进，正式结果保持不变。"
            : "需由学院逐项复核并填写改进意见。"),
      });
    }
  }
  return items.sort(
    (a, b) =>
      Number(a.kind === "material") - Number(b.kind === "material") ||
      a.step - b.step,
  );
}

export function focusMatches(state: State, step: number, focus: ReviewFocus) {
  const { pointId, course } = focus;
  const point = pointId && state.points.find((p) => p.id === pointId);
  if (pointId && !point) return false;
  if (course && !state.courses.some((c) => c.name === course)) return false;
  if (point && course && !point.supports.some((r) => r.course === course))
    return false;
  return step === 2 || step === 3 ? !!course : !!point;
}
