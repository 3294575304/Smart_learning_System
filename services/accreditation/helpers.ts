import type { Cycle, Plan, State } from "./schemas";

/**
 * 统一届次有效培养方案解析：优先读取届次独立方案，未物化时回退至工作区顶层方案。
 */
export function resolveCyclePlan(state: State, cycle?: Cycle | null): Plan {
  return cycle?.plan ?? state;
}

/**
 * 统一届次有效方案审批状态解析。
 */
export function resolveCycleApproval(
  state: State,
  cycle?: Cycle | null,
): State["approval"] {
  return cycle?.plan ? cycle.planApproval : state.approval;
}

/**
 * 课程名称规范化（用于 CSV 导入与 AI 报告识别容错）：
 * - NFKC 统一全半角字符
 * - 统一中英文括号与顿号/短横
 * - 去除多余空白并转小写
 */
export function normalizeCourseName(name: string): string {
  return name
    .normalize("NFKC")
    .replaceAll("（", "(")
    .replaceAll("）", ")")
    .replaceAll("【", "[")
    .replaceAll("】", "]")
    .replaceAll("、", ",")
    .replaceAll("，", ",")
    .replaceAll("—", "-")
    .replaceAll("－", "-")
    .replace(/[()[\]\s]+/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * 课程名称匹配：精确匹配优先；否则按规范化名称唯一命中（避免歧义）。
 */
export function matchCourseName(
  rawName: string,
  courseNames: readonly string[],
): { matched: string | null; fuzzy: boolean } {
  const trimmed = rawName.trim();
  if (!trimmed) return { matched: null, fuzzy: false };
  if (courseNames.includes(trimmed)) {
    return { matched: trimmed, fuzzy: false };
  }
  const norm = normalizeCourseName(trimmed);
  if (!norm) return { matched: null, fuzzy: false };
  const hits = courseNames.filter((name) => normalizeCourseName(name) === norm);
  if (hits.length === 1) {
    return { matched: hits[0]!, fuzzy: true };
  }
  return { matched: null, fuzzy: false };
}

/**
 * 全站统一达成度数值格式：明细与导出统一 4 位，图表与卡片统一 3 位。
 */
export function formatAttainment(
  value: number | null | undefined,
  digits: 3 | 4 = 4,
  fallback = "待完成",
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value.toFixed(digits);
}

export interface CoursePointMappingEntry {
  pointId: string;
  pointDescription: string;
  courseWeight: number;
  level?: string;
  goals: Array<{ id: string; weight: number }>;
  alphaSum: number;
  alphaValid: boolean;
  weightedScore: number | null;
}

export interface CoursePointMappingSummary {
  pointIds: string[];
  totalPoints: number;
  configuredPoints: number;
  allConfigured: boolean;
  entries: CoursePointMappingEntry[];
}

/**
 * 按「指标点 × 课程」二维关系汇总课程的所有指标点支撑与 α 核定状态，
 * 避免多指标点课程因强行取单一 α 而误报“待完成”。
 */
export function summarizeCoursePointMappings(
  plan: Plan,
  courseName: string,
  scores?: Record<string, number | null>,
): CoursePointMappingSummary {
  const entries: CoursePointMappingEntry[] = [];
  for (const pt of plan.points) {
    const sup = pt.supports.find((s) => s.course === courseName);
    if (!sup) continue;
    const alphaSum = sup.goals.reduce((acc, g) => acc + g.weight, 0);
    const alphaValid = sup.goals.length > 0 && Math.abs(alphaSum - 1) <= 1e-6;
    let weightedScore: number | null = null;
    if (alphaValid && scores) {
      let sum = 0;
      let complete = true;
      for (const g of sup.goals) {
        const val = scores[g.id];
        if (typeof val !== "number" || !Number.isFinite(val)) {
          complete = false;
          break;
        }
        sum += g.weight * val;
      }
      if (complete) weightedScore = sum;
    }
    entries.push({
      pointId: pt.id,
      pointDescription: pt.description,
      courseWeight: sup.weight,
      level: sup.level,
      goals: sup.goals,
      alphaSum,
      alphaValid,
      weightedScore,
    });
  }
  const configuredPoints = entries.filter((e) => e.alphaValid).length;
  return {
    pointIds: entries.map((e) => e.pointId),
    totalPoints: entries.length,
    configuredPoints,
    allConfigured: entries.length > 0 && configuredPoints === entries.length,
    entries,
  };
}

export type CourseDataSourceKind =
  | "DIRECT_GRADEBOOK"
  | "COLLABORATION"
  | "REPORT_OR_MANUAL"
  | "PENDING";

export interface DataSourceBreakdown {
  directCount: number;
  collaborationCount: number;
  manualOrReportCount: number;
  pendingCount: number;
  total: number;
}

export function getCourseDataSourceKind(
  cycle: Cycle,
  courseName: string,
): CourseDataSourceKind {
  if (!cycle.submitted[courseName]) return "PENDING";
  if (cycle.bindings?.[courseName]) return "DIRECT_GRADEBOOK";
  if (
    cycle.collaborations?.some(
      (col) => col.course === courseName && col.status === "已通过",
    )
  ) {
    return "COLLABORATION";
  }
  return "REPORT_OR_MANUAL";
}

export function summarizeDataSourceBreakdown(
  plan: Plan,
  cycle: Cycle,
): DataSourceBreakdown {
  let directCount = 0;
  let collaborationCount = 0;
  let manualOrReportCount = 0;
  let pendingCount = 0;
  for (const c of plan.courses) {
    const kind = getCourseDataSourceKind(cycle, c.name);
    if (kind === "DIRECT_GRADEBOOK") directCount += 1;
    else if (kind === "COLLABORATION") collaborationCount += 1;
    else if (kind === "REPORT_OR_MANUAL") manualOrReportCount += 1;
    else pendingCount += 1;
  }
  return {
    directCount,
    collaborationCount,
    manualOrReportCount,
    pendingCount,
    total: plan.courses.length,
  };
}
