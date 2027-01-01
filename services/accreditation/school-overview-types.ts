import { completionPercent } from "./course-scope";
import { newestFirst, normalizedBatchName } from "./evaluation-cycles";
import type { getFiveStepSummary } from "./five-step-summary";
import type { Cycle, State } from "./schemas";

export type GrantStatus = "ACTIVE" | "EXPIRING" | "EXPIRED" | "VACANT";

export type ComplianceSeverity = "BLOCKING" | "WARNING" | "GOVERNANCE";

export type ComplianceKind =
  | "SYLLABUS_MISSING"
  | "REPORT_MISSING"
  | "OPTIONAL_MATERIALS"
  | "REPORT_INVALID"
  | "MAPPING_INVALID"
  | "PLAN_MISSING"
  | "WEIGHT_SUM_INVALID"
  | "LEVEL_CHECK_REQUIRED"
  | "ATTAINMENT_BELOW_THRESHOLD"
  | "GRANT_VACANT"
  | "GRANT_EXPIRING"
  | "GRANT_EXPIRED";

export interface TeacherRef {
  id: string;
  name: string;
  username: string;
}

export interface SchoolComplianceAnomaly {
  id: string;
  severity: ComplianceSeverity;
  kind: ComplianceKind;
  collegeId: string;
  collegeName: string;
  workspaceId?: string;
  majorName?: string;
  cycleId?: string;
  cycleName?: string;
  step?: number;
  pointId?: string;
  courseName?: string;
  page?: number;
  title: string;
  detail: string;
  sourceLabel: string;
}

export interface SchoolMajorPointDetail {
  id: string;
  description: string;
  page?: number;
  sum: number;
  value: number | null;
  issues: string[];
  supports: Array<{
    course: string;
    weight: number;
    originalWeight?: number;
    level?: string;
    page?: number;
    value: number | null;
    validMapping: boolean;
    goals: Array<{ id: string; weight: number; score: number | null }>;
  }>;
}

export interface SchoolMajorRequirementSummary {
  id: number;
  name: string;
  value: number | null;
  minimum: string[];
  points: string[];
}

export interface SchoolMajorCycleSummary {
  id: string;
  name: string;
  locked: boolean;
  phase: string;
  reviewProgress?: string;
  steps: ReturnType<typeof getFiveStepSummary>;
  reportVersion?: number;
  totalCourses: number;
  receivedCourses: number;
  reviewedCourses: number;
  boundCourses?: number;
  directCourses?: number;
  manualOrReportCourses?: number;
  ready: boolean;
  minimumAttainment: number | null;
  issueCount: number;
}

export interface SchoolMajorOverview {
  id: string;
  revision: number;
  collegeId: string;
  collegeName: string;
  name: string;
  version: string;
  source: string;
  threshold: number;
  planStatus: string;
  managerIds: string[];
  managers: TeacherRef[];
  expires: string;
  grantStatus: GrantStatus;
  daysUntilExpiry: number | null;
  requirementCount: number;
  pointCount: number;
  supportCount: number;
  courseCount: number;
  blockingAnomalyCount: number;
  warningAnomalyCount: number;
  ambiguousBatch?: boolean;
  cycles: SchoolMajorCycleSummary[];
  activeCycle: SchoolMajorCycleSummary | null;
  requirements: SchoolMajorRequirementSummary[];
  points: SchoolMajorPointDetail[];
}

export interface SchoolCollegeOverview {
  id: string;
  name: string;
  managerIds: string[];
  managers: TeacherRef[];
  staffIds: string[];
  expires: string;
  grantStatus: GrantStatus;
  daysUntilExpiry: number | null;
  majors: SchoolMajorOverview[];
}

export interface SchoolGovernanceEventItem {
  id: string;
  workspaceId: string;
  majorName: string;
  collegeName: string;
  actorName: string;
  action: string;
  reason: string;
  createdAt: string;
}

export interface SchoolGovernanceOverview {
  generatedAt: string;
  schoolName: string;
  userName: string;
  availableCycleNames: string[];
  selectedCycleName: string | null;
  colleges: SchoolCollegeOverview[];
  anomalies: SchoolComplianceAnomaly[];
  teachers: TeacherRef[];
  recentEvents: SchoolGovernanceEventItem[];
  totals: {
    collegeCount: number;
    majorCount: number;
    missingCount: number;
    publishedCount: number;
    pendingReports: number;
    returnedReports: number;
    teacherCount: number;
    grantSlotsTotal: number;
    grantSlotsFilled: number;
    grantCoveragePercent: number;
    expiringOrVacantGrantCount: number;
    totalSupports: number;
    receivedCourses: number;
    totalCourses: number;
    directCourses: number;
    manualOrReportCourses: number;
    courseReportPercent: number;
    blockingAnomalyCount: number;
    warningAnomalyCount: number;
    belowThresholdMajorCount: number;
  };
}

const EXPIRING_SOON_DAYS = 14;

export function classifyGrantStatus(
  managerIds: string[],
  expires: string,
  nowMs: number = Date.now(),
): { status: GrantStatus; daysUntilExpiry: number | null } {
  if (!managerIds.length) {
    return { status: "VACANT", daysUntilExpiry: null };
  }
  if (!expires) {
    return { status: "ACTIVE", daysUntilExpiry: null };
  }
  const endMs = Date.parse(`${expires}T23:59:59.999+08:00`);
  if (!Number.isFinite(endMs)) {
    return { status: "EXPIRED", daysUntilExpiry: null };
  }
  const diffDays = Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000));
  if (nowMs > endMs) {
    return { status: "EXPIRED", daysUntilExpiry: Math.min(-1, diffDays) };
  }
  if (diffDays <= EXPIRING_SOON_DAYS) {
    return { status: "EXPIRING", daysUntilExpiry: diffDays };
  }
  return { status: "ACTIVE", daysUntilExpiry: diffDays };
}

/**
 * 纯函数：扫描单专业培养方案与达成度数据中的合规异常（严格只读，绝不篡改原始方案数据）。
 */
export function scanMajorComplianceAnomalies(input: {
  collegeId: string;
  collegeName: string;
  workspaceId: string;
  majorName: string;
  state: State;
  steps?: ReturnType<typeof getFiveStepSummary>;
  plan?: import("./schemas").Plan;
  cycleId?: string;
  minimumAttainment: number | null;
}): SchoolComplianceAnomaly[] {
  const {
    collegeId,
    collegeName,
    workspaceId,
    majorName,
    state,
    cycleId,
    minimumAttainment,
  } = input;
  const effPlan = input.plan ?? state;
  const anomalies: SchoolComplianceAnomaly[] = [];

  const steps = input.steps;
  const cycle = state.cycles.find((c) => c.id === cycleId);
  const key = JSON.stringify([workspaceId, cycleId]);
  const optional = steps?.optionalMaterials;
  if (optional?.length && steps?.planUploaded && cycle?.phase !== "历史补录") {
    anomalies.push({
      id:key+":optional", severity:"WARNING",kind:"OPTIONAL_MATERIALS",
      collegeId,collegeName,workspaceId,majorName,cycleId,step:3,
      title:majorName+" · "+optional.length+" 门非支撑课程材料不完整",
      detail:"仅作提示，不影响送审和发布。"+optional.slice(0,4).map(r=>r.course+"缺少"+r.missing.join("、")).join("；")+(optional.length>4?"等。":"。"),
      sourceLabel:effPlan.version+" · 非支撑课程",
    });
  }
  if (steps && !steps.reportPublished && cycle?.phase !== "历史补录") {
    const add = (
      kind: ComplianceKind,
      step: number,
      title: string,
      detail: string,
      pointId?: string,
      courseName?: string,
    ) =>
      anomalies.push({
        id: key + ":" + kind + ":" + (pointId ?? ""),
        severity: "BLOCKING",
        kind,
        collegeId,
        collegeName,
        workspaceId,
        majorName,
        cycleId,
        pointId,
        courseName,
        step,
        title: majorName + " · " + title,
        detail,
        sourceLabel: effPlan.version + " · 第 " + step + " 步",
      });
    function list(names: string[]) {
      return (
        names.slice(0, 4).join("、") +
        (names.length > 4 ? "等 " + names.length + " 门" : "")
      );
    }
    if (!steps.planUploaded) {
      add(
        "PLAN_MISSING",
        1,
        "尚未上传培养方案",
        "请由专业管理员上传并核对本批次培养方案。",
      );
      return anomalies.map((a) => ({ ...a, cycleName: cycle?.name }));
    }
    if (!steps.syllabusReady && steps.missingSyllabusCourses.length)
      add(
        "SYLLABUS_MISSING",
        2,
        "教学大纲缺 " + steps.missingSyllabusCourses.length + " 门",
        list(steps.missingSyllabusCourses),
        undefined,
        steps.missingSyllabusCourses[0],
      );
    if (steps.missingReportCourses.length)
      add(
        "REPORT_MISSING",
        3,
        "课程报告缺 " + steps.missingReportCourses.length + " 门",
        list(steps.missingReportCourses),
        undefined,
        steps.missingReportCourses[0],
      );
    if (steps.invalidReportCourses.length)
      add(
        "REPORT_INVALID",
        3,
        "课程目标成绩不完整",
        list(steps.invalidReportCourses),
        undefined,
        steps.invalidReportCourses[0],
      );
    const groups = new Map<string, string[]>();
    for (const { pointId, course } of steps.invalidMappings) {
      if (!steps.syllabusReady && steps.missingSyllabusCourses.includes(course))
        continue;
      const names = groups.get(pointId) ?? [];
      names.push(course);
      groups.set(pointId, names);
    }
    for (const [id, names] of groups)
      add(
        "MAPPING_INVALID",
        4,
        "指标点 " + id + " 的 OBJ 映射无效",
        "请核对课程目标编号与唯一映射。涉及 " + list(names),
        id,
        names[0],
      );
  }

  for (const pt of effPlan.points) {
    const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
    if (!pt.supports.length || Math.abs(sum - 1) > 1e-6) {
      const pct = Math.round(sum * 1000) / 10;
      const diff = Math.round(Math.abs(1 - sum) * 1000) / 10;
      anomalies.push({
        id: `${key}:weight:${pt.id}`,
        severity: "BLOCKING",
        kind: "WEIGHT_SUM_INVALID",
        collegeId,
        collegeName,
        workspaceId,
        majorName,
        cycleId,
        pointId: pt.id,
        page: pt.page,
        title: `${majorName} · 指标点 ${pt.id} 权重合计 ${pct}%`,
        detail: `原始培养方案该指标点下各支撑课程权重合计为 ${pct}%（与 100% 相差 ${diff}%）。请专业管理员核对并修正权重后再提交达成度报告，原始数据已保留。`,
        sourceLabel: pt.page
          ? `${effPlan.version} 培养方案 · 第 ${pt.page} 页`
          : `${effPlan.version} 培养方案`,
      });
    }

    for (const sup of pt.supports) {
      if (sup.level === "待核对") {
        anomalies.push({
          id: `${key}:level:${pt.id}:${sup.course}`,
          severity: "BLOCKING",
          kind: "LEVEL_CHECK_REQUIRED",
          collegeId,
          collegeName,
          workspaceId,
          majorName,
          cycleId,
          pointId: pt.id,
          courseName: sup.course,
          page: sup.page ?? pt.page,
          title: `${majorName} · 指标点 ${pt.id} 附表支撑标记待核对`,
          detail: `课程《${sup.course}》存在定量权重（${Math.round(sup.weight * 100)}%），但对应矩阵支撑等级为「待核对」，需人工复核原始两张附表并留痕。`,
          sourceLabel:
            (sup.page ?? pt.page)
              ? `${effPlan.version} 培养方案 · 第 ${sup.page ?? pt.page} 页`
              : `${effPlan.version} 培养方案`,
        });
      }
    }
  }

  if (
    minimumAttainment !== null &&
    Number.isFinite(minimumAttainment) &&
    minimumAttainment < effPlan.threshold
  ) {
    anomalies.push({
      id: `${workspaceId}:attainment:${cycleId ?? "latest"}`,
      severity: "WARNING",
      step: 5,
      kind: "ATTAINMENT_BELOW_THRESHOLD",
      collegeId,
      collegeName,
      workspaceId,
      majorName,
      cycleId,
      title: `${majorName} · 毕业要求最低达成度 ${minimumAttainment.toFixed(3)} 未达标`,
      detail: `已发布结果需持续改进，不影响发布状态。最低达成度低于设定达标线（${effPlan.threshold.toFixed(2)}），建议校级发起持续改进督办并下钻核查薄弱指标点。`,
      sourceLabel: `${effPlan.version} · 达成度评价`,
    });
  }

  return anomalies.map((a) => ({
    ...a,
    cycleName: cycle?.name,
    step: a.step ?? 4,
    ...(a.severity === "BLOCKING" &&
    (steps?.reportPublished || cycle?.phase === "历史补录")
      ? {
          severity: "WARNING" as const,
          detail:
            "历史材料需核查，不改变原结果。" +
            a.detail.replace("阻断该专业正式发布，", ""),
        }
      : {}),
  }));
}

/** 指定批次时严禁借用其他年级的评价结果。 */
export function selectSchoolCycle(cycles: Cycle[], name: string | null) {
  if (name) {
    const exact = cycles.filter((c) => c.name === name);
    const matches = exact.length
      ? exact
      : cycles.filter(
          (c) => normalizedBatchName(c.name) === normalizedBatchName(name),
        );
    return matches.length === 1 ? matches[0] : null;
  }
  const sorted = [...cycles].sort(newestFirst);
  return (
    sorted.find((c) => !c.locked && c.phase !== "历史补录") ?? sorted[0] ?? null
  );
}

export function schoolScopeTotals(
  colleges: SchoolCollegeOverview[],
  anomalies: SchoolComplianceAnomaly[],
) {
  const majors = colleges.flatMap((c) => c.majors);
  const active = majors.flatMap((m) => (m.activeCycle ? [m.activeCycle] : []));
  const grants = [...colleges, ...majors];
  const grantSlotsFilled = grants.filter(
    (g) => g.grantStatus === "ACTIVE" || g.grantStatus === "EXPIRING",
  ).length;
  const totalCourses = active.reduce((n, c) => n + c.totalCourses, 0);
  const receivedCourses = active.reduce((n, c) => n + c.receivedCourses, 0);
  return {
    collegeCount: colleges.length,
    majorCount: majors.length,
    missingCount: majors.length - active.length,
    publishedCount: active.filter(
      (c) => c.phase === "已发布" || c.phase === "已归档",
    ).length,
    grantSlotsTotal: grants.length,
    grantSlotsFilled,
    grantCoveragePercent: grants.length
      ? Math.round((100 * grantSlotsFilled) / grants.length)
      : 100,
    expiringOrVacantGrantCount: grants.filter((g) => g.grantStatus !== "ACTIVE")
      .length,
    receivedCourses,
    totalCourses,
    totalSupports: majors.reduce(
      (n, m) => n + (m.activeCycle ? m.supportCount : 0),
      0,
    ),
    directCourses: active.reduce((n, c) => n + (c.directCourses ?? 0), 0),
    manualOrReportCourses: active.reduce(
      (n, c) => n + (c.manualOrReportCourses ?? 0),
      0,
    ),
    courseReportPercent: completionPercent(receivedCourses,totalCourses),
    pendingReports: active.filter(c=>c.phase==="院级审核").length,
    returnedReports: active.filter(c=>c.phase==="已退回").length,
    blockingAnomalyCount: anomalies.filter((a) => a.severity === "BLOCKING")
      .length,
    warningAnomalyCount: anomalies.filter((a) => a.severity === "WARNING")
      .length,
    belowThresholdMajorCount: anomalies.filter(
      (a) => a.kind === "ATTAINMENT_BELOW_THRESHOLD",
    ).length,
  };
}
