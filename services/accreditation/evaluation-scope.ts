import type { Cycle } from "./schemas";
import { completionPercent } from "./course-scope";

export function evaluationPhase(cycle: Cycle) {
  if (cycle.phase === "历史补录") return "历史补录";
  return cycle.locked ? "已归档" : (cycle.phase ?? "采集中");
}

// 这里的进度是已核对的毕业要求数，只对送审中的达成度报告显示。
export function reportReviewProgress(cycle: Cycle, requirementCount: number) {
  if (evaluationPhase(cycle) !== "院级审核") return undefined;
  const review = cycle.attainment;
  if (!review?.acceptedAt) return "待学院受理";
  return review.confirmed.length === requirementCount
    ? "待发布"
    : "复核中 " + review.confirmed.length + "/" + requirementCount;
}

export function reportStageLabel(stage: string, progress?: string) {
  if (progress) return progress;
  return stage === "待送审" || stage === "采集中" ? "未送审" : stage;
}

type ScopeRow = {
  phase: string;
  total: number;
  received: number;
  returnedCourses?: number;
};

// 每一行代表已唯一匹配到批次的一个专业。专业内课程去重，跨专业按门次合计。
// 历史补录只提供毕业要求汇总值，不能推断原来的支撑课或审核进度。
export function evaluationScopeTotals(rows: readonly ScopeRow[]) {
  const participating = rows.filter((r) => r.phase !== "历史补录");
  const totalCourses = participating.reduce((n, r) => n + r.total, 0);
  const receivedCourses = participating.reduce((n, r) => n + r.received, 0);
  const archivedCount = participating.filter(
    (r) => r.phase === "已归档",
  ).length;
  return {
    participatingCount: participating.length,
    historicalCount: rows.length - participating.length,
    totalCourses,
    receivedCourses,
    missingCourses: totalCourses - receivedCourses,
    correctionCourses: participating.reduce(
      (n, r) => n + (r.returnedCourses ?? 0),
      0,
    ),
    courseReportPercent: completionPercent(receivedCourses, totalCourses),
    pendingReports: participating.filter((r) => r.phase === "院级审核").length,
    returnedReports: participating.filter((r) => r.phase === "已退回").length,
    archivedCount,
    publishedCount:
      archivedCount + participating.filter((r) => r.phase === "已发布").length,
  };
}
