import { planStatusLabel } from "@/services/accreditation/plan-status";
import type { State } from "./schemas";

export type GrantStatus = "ACTIVE" | "EXPIRING" | "EXPIRED" | "VACANT";

export type ComplianceSeverity = "BLOCKING" | "WARNING" | "GOVERNANCE";

export type ComplianceKind =
  | "WEIGHT_SUM_INVALID"
  | "LEVEL_CHECK_REQUIRED"
  | "PLAN_UNCONFIRMED"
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
  confirmed: boolean;
  approvalStatus: string;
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
    return { status: "ACTIVE", daysUntilExpiry: null };
  }
  const diffDays = Math.ceil((endMs - nowMs) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) {
    return { status: "EXPIRED", daysUntilExpiry: diffDays };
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
  plan?: import("./schemas").Plan;
  approvalStatus?: string;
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
  const approvalStatus = input.approvalStatus ?? state.approval?.status ?? "草稿";
  const anomalies: SchoolComplianceAnomaly[] = [];

  for (const pt of effPlan.points) {
    const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
    if (!pt.supports.length || Math.abs(sum - 1) > 1e-6) {
      const pct = Math.round(sum * 1000) / 10;
      const diff = Math.round(Math.abs(1 - sum) * 1000) / 10;
      anomalies.push({
        id: `${workspaceId}:weight:${pt.id}`,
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
        detail: `原始培养方案该指标点下各支撑课程权重合计为 ${pct}%（与 100% 相差 ${diff}%）。系统已保留原始数据，阻断该专业正式发布，需专业端修订并经学院审核。`,
        sourceLabel: pt.page
          ? `${effPlan.version} 培养方案 · 第 ${pt.page} 页`
          : `${effPlan.version} 培养方案`,
      });
    }

    for (const sup of pt.supports) {
      if (sup.level === "待核对") {
        anomalies.push({
          id: `${workspaceId}:level:${pt.id}:${sup.course}`,
          severity: "WARNING",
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
            sup.page ?? pt.page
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
      severity: "BLOCKING",
      kind: "ATTAINMENT_BELOW_THRESHOLD",
      collegeId,
      collegeName,
      workspaceId,
      majorName,
      cycleId,
      title: `${majorName} · 毕业要求最低达成度 ${minimumAttainment.toFixed(3)} 未达标`,
      detail: `当前评价批次最低达成度低于设定达标线（${effPlan.threshold.toFixed(2)}），建议校级发起持续改进督办并下钻核查薄弱指标点。`,
      sourceLabel: `${effPlan.version} · 达成度评价`,
    });
  }

  if (!effPlan.confirmed && !state.cycles.find(c=>c.id===cycleId)?.phase) {
    anomalies.push({
      id: `${workspaceId}:unconfirmed`,
      severity: "WARNING",
      kind: "PLAN_UNCONFIRMED",
      collegeId,
      collegeName,
      workspaceId,
      majorName,
      cycleId,
      title: `${majorName} · 评价资料待核对`,
      detail: `当前方案审批状态为「${planStatusLabel(approvalStatus)}」，请核对权重、教师分配与 OBJ 映射后，提交毕业要求达成度审核。`,
      sourceLabel: `${effPlan.version} 培养方案`,
    });
  }

  return anomalies;
}
