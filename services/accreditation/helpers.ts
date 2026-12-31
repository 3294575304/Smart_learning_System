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

// 只将实际上传的文件或已有评价数据视为替换，初始模板无需确认。
export function needsPlanReplacement(state: State, cycle: Cycle) {
  const plan = resolveCyclePlan(state, cycle);
  return Boolean(
    cycle.copiedFromCycleId ||
      /\.(pdf|docx?)($|[（(])/iu.test(plan.source) ||
      plan.confirmed ||
      plan.referenceReport?.length ||
      resolveCycleApproval(state, cycle) ||
      plan.courses.some(
        (c) => c.syllabusName || c.syllabusUploadedAt || c.syllabusTargets?.length,
      ) ||
      cycle.phase ||
      cycle.tasks?.length ||
      cycle.exceptions?.length ||
      cycle.cohort?.length ||
      [cycle.scores, cycle.submitted, cycle.bindings, cycle.reviews, cycle.checks,
        cycle.authors].some((rows) => rows && Object.keys(rows).length),
  );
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

// 只在导入时允许省略罗马数字。存量方案合并仍须严格区分分册。
function importKey(name: string) {
  const normalized = normalizeCourseName(
    name.replace(/\.(pdf|docx?|xlsx?|csv)$/iu, "").replace(/[《》]/gu, ""),
  );
  // 限定课程后缀位置，避免删除 AI、Java 等英文名称中的字母。
  const base = normalized.replace(
    /(?<=\p{Script=Han})[-_]?(?:viii|vii|vi|iv|v|iii|ii|ix|i|x)(?=$|\d+$|实践$|实验$|课程设计$|实训$)/u,
    "",
  );
  return {
    full: normalized.replace(/[_-]/gu, ""),
    base: base.replace(/[_-]/gu, ""),
    numbered: base !== normalized,
  };
}

export function matchImportedCourseName(
  rawName: string,
  courseNames: readonly string[],
  fileName = "",
): { matched: string | null; fuzzy: boolean } {
  const strict = matchCourseName(rawName, courseNames);
  if (strict.matched) return strict;
  const source = importKey(rawName);
  const entries = courseNames.map((name) => ({ name, ...importKey(name) }));
  const same = entries.filter((entry) => source.full && entry.full === source.full);
  const family = entries.filter((entry) => source.base && entry.base === source.base);
  const hits = same.length ? same : family;
  if (hits.length === 1) {
    const hit = hits[0];
    if (same.length || hit.numbered !== source.numbered)
      return { matched: hit.name, fuzzy: true };
  }
  // 文件名只为单课报告兜底，不能覆盖歧义或明确不同的分册编号。
  if (!hits.length && fileName)
    return matchImportedCourseName(fileName, courseNames);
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
    const alphaValid = sup.goals.length === 1 && sup.goals[0].weight === 1 && !!plan.courses.find(c=>c.name===courseName)?.goals.some(g=>g.id===sup.goals[0].id);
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

/** 仅供预览。正式汇总、导出和发布仍使用 evaluate 的 minimum 和 ready。 */
export function previewMinimum(report: Pick<import("./calculation.mjs").Report, "minimum" | "requirements">): number | null {
  if (report.minimum != null) return report.minimum;
  const values = report.requirements.map(r => r.value);
  if (!values.length || !values.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return null;
  return Math.min(...values);
}

export function courseProgress(plan: Pick<Plan,"courses">, cycle: Pick<Cycle,"submitted"|"bindings">) {
  const total = plan.courses.length;
  let received = 0, waitingSource = 0;
  for (const {name} of plan.courses) {
    if (cycle.submitted[name]) received++;
    else if (cycle.bindings?.[name]) waitingSource++;
  }
  return { total, received, waitingSource, missing: total - received - waitingSource, complete: total > 0 && received === total };
}

// 早期批次只有整批发布结果，没有逐课审核记录。重新开放后，旧通过记录只供追溯。
export function isCourseApproved(
  cycle: Pick<Cycle, "phase" | "locked" | "submitted">,
  name: string,
) {
  return Boolean(cycle.submitted[name]) && (cycle.locked || cycle.phase === "已发布");
}

// 保持旧接口状态值兼容，页面统一使用院级审核文案。
export function courseStatusLabel(status: string) {
  if (status === "待复核") return "待院级审核";
  if (status === "通过") return "已通过";
  if (status === "退回") return "已退回";
  return status;
}

export function publicationChecks(plan: State, cycle: Cycle, report: import("./calculation.mjs").Report, statuses: Record<string,string>, sourceProblems: string[]) {
  const open = (cycle.collaborations ?? []).filter(t => t.status === "待本院确认" || t.status === "待审批");
  const pending = (cycle.exceptions ?? []).filter(e => !cycle.checks?.[e.key]?.confirmed);
  const required = new Set(plan.points.flatMap(p => p.supports.map(s => s.course)));
  const coursesReady = required.size > 0 && [...required].every(name => ["待复核", "通过"].includes(statuses[name]));
  const reviewReady = coursesReady && !pending.length && !open.length && !sourceProblems.length;
  const issues = [
    !coursesReady && "支撑课程未报送齐全或已退回",
    pending.length > 0 && "特殊学籍待核对",
    open.length > 0 && "跨院协作待确认",
    sourceProblems.length > 0 && "成绩来源异常",
    plan.points.some(p => p.supports.some(s => s.level === "待核对")) && "支撑等级待核对",
    (!plan.approval?.submittedBy || plan.approval.status !== "已通过") && "方案待审批",
    !report.ready && "正式评价结果未就绪",
  ].filter(Boolean);
  return {reviewReady, issues, ready: issues.length === 0};
}
