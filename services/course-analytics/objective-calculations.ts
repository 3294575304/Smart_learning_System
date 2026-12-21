import { roundHalfUp } from "@/services/gradebook/live-table-calculation";

export type ObjectiveMetricMode = "blended" | "process" | "formal";

export type StudentUnmetCause = "cognitive" | "effort";

export type SurveyGapKind =
  "overconfident" | "conservative" | "aligned" | "suppressed" | "missing";

export interface ObjectiveDefinition {
  code: string;
  title: string;
  description: string;
  /** 0..1 达标阈值（例如 0.65） */
  thresholdIndex: number;
}

export interface ProcessEvidenceUnit {
  /** 去重键：studentAnswerId 或 direct-task 的 submissionId */
  evidenceKey: string;
  studentId: string;
  classroomId: string;
  assignmentId: string;
  assignmentTitle: string;
  assignmentDate: string;
  earnedScore: number;
  maxScore: number;
  /** 本题/本次任务关联的 OBJ 列表（支持多 OBJ，默认等权 weight=1） */
  objectives: Array<{ code: string; weight: number }>;
}

export interface StudentBehaviorMetrics {
  studentId: string;
  name: string;
  studentNo: string;
  classroomId: string;
  classroomName: string;
  /** 已结束考勤场次总数 */
  closedAttendanceCount: number;
  /** 缺勤次数 */
  absentCount: number;
  /** 迟到/早退次数 */
  lateLeaveCount: number;
  /** 出勤率（0..100，无考勤场次为 null） */
  attendanceRate: number | null;
  /** 已截止正式作业缺交次数 */
  missingSubmissionCount: number;
  /** 正式作业迟交次数 */
  lateSubmissionCount: number;
  /** 该课程未掌握错题数 */
  totalUnmasteredWrongCount: number;
  /** 按 OBJ 统计的未掌握错题数 */
  wrongCountByObjective: Record<string, number>;
}

export interface ObjectiveClassroomMetric {
  classroomId: string;
  classroomName: string;
  studentCount: number;
  /** 0..1 达成指数，证据不足时为 null */
  blended: number | null;
  process: number | null;
  formal: number | null;
  surveyIndex: number | null;
  surveyResponseCount: number;
  surveySuppressed: boolean;
  participantCount: {
    blended: number;
    process: number;
    formal: number;
  };
}

export interface ObjectiveTrendPoint {
  assignmentId: string;
  label: string;
  title: string;
  date: string;
  value: number;
  participantCount: number;
}

export interface ObjectiveDistribution {
  fail: number;
  warn: number;
  pass: number;
  excellent: number;
  unassessed: number;
  assessedTotal: number;
}

export interface ObjectiveAssessmentBreakdown {
  id: string;
  name: string;
  weightLabel: string;
  allocationRate: number | null;
  averageScore: number | null;
  belowThreshold: boolean;
  gradebookHref: string | null;
}

export interface ObjectiveWeakConcept {
  conceptId: string;
  code: string;
  name: string;
  averageMastery: number | null;
  lowStudentCount: number;
  wrongStudentCount: number;
}

export interface ObjectiveUnmetStudentItem {
  studentId: string;
  name: string;
  studentNo: string;
  classroomId: string;
  classroomName: string;
  attainmentIndex: number;
  cause: StudentUnmetCause;
  unmetObjectiveCount: number;
  scopeLabel: string;
  attendanceSummary: string;
  submissionSummary: string;
  wrongSummary: string;
}

export function objectiveEvidence(
  formal: number | null | undefined,
  process: number | null | undefined,
) {
  const valid = (score: number | null | undefined) =>
    score != null && Number.isFinite(score) && score >= 0 ? score : null;
  const f = valid(formal),
    p = valid(process);
  return { formal: f, process: p, blended: f ?? p };
}
export function objectiveSources(
  students: Iterable<string>,
  code: string,
  formal: ReadonlyMap<string, Map<string, number>>,
  process: ReadonlyMap<string, Map<string, number>>,
) {
  const counts = { formal: 0, supplement: 0, blended: 0, unassessed: 0 };
  for (const id of new Set(students)) {
    const evidence = objectiveEvidence(
      formal.get(id)?.get(code),
      process.get(id)?.get(code),
    );
    if (evidence.formal !== null) counts.formal++;
    else if (evidence.process !== null) counts.supplement++;
    else counts.unassessed++;
  }
  counts.blended = counts.formal + counts.supplement;
  return counts;
}
export interface ObjectiveDiagnosticDetail {
  sourceCounts: ReturnType<typeof objectiveSources>;
  courseWeight: number;
  code: string;
  title: string;
  description: string;
  thresholdIndex: number;
  byMode: {
    blended: { all: number | null; byClassroom: Record<string, number | null> };
    process: { all: number | null; byClassroom: Record<string, number | null> };
    formal: { all: number | null; byClassroom: Record<string, number | null> };
  };
  spreadByMode: {
    blended: number | null;
    process: number | null;
    formal: number | null;
  };
  survey: {
    all: number | null;
    byClassroom: Record<string, number | null>;
    responseCount: number;
    suppressed: boolean;
    suppressedByClassroom: Record<string, boolean>;
  };
  trend: ObjectiveTrendPoint[];
  trendByClassroom: Record<string, ObjectiveTrendPoint[]>;
  distributionByMode: Record<ObjectiveMetricMode, ObjectiveDistribution>;
  distributionByClassroom: Record<
    string,
    Record<ObjectiveMetricMode, ObjectiveDistribution>
  >;
  assessments: ObjectiveAssessmentBreakdown[];
  weakConcepts: ObjectiveWeakConcept[];
  unmetStudentsByMode: Record<ObjectiveMetricMode, ObjectiveUnmetStudentItem[]>;
  causeSummaryByMode: Record<
    ObjectiveMetricMode,
    { cognitive: number; effort: number }
  >;
  correlationTip: string;
}

export function objectiveRollup(
  rows: { value: number | null; weight: number }[],
) {
  const valid = rows.filter(
    (row): row is { value: number; weight: number } =>
      row.value !== null && Number.isFinite(row.value),
  );
  const weighted =
    valid.length > 0 &&
    valid.every((row) => Number.isFinite(row.weight) && row.weight > 0);
  let numerator = 0,
    denominator = 0;
  for (const row of valid) {
    const weight = weighted ? row.weight : 1;
    numerator += row.value * weight;
    denominator += weight;
  }
  return {
    value: denominator ? roundHalfUp(numerator / denominator, 4) : null,
    weighted,
  };
}

export function objectivePassRate(dist: ObjectiveDistribution) {
  return dist.assessedTotal
    ? ((dist.assessedTotal - dist.fail) * 100) / dist.assessedTotal
    : null;
}

export interface CourseObjectiveAnalytics {
  studentCount: number;
  assessedCounts: Record<ObjectiveMetricMode, number>;
  hasObjectives: boolean;
  surveySummary: {
    hasSurvey: boolean;
    responseCount: number;
    eligibleCount: number;
    suppressed: boolean;
    label: string;
  };
  classrooms: Array<{
    id: string;
    name: string;
    studentCount: number;
    gradebookId: string | null;
  }>;
  objectives: ObjectiveDiagnosticDetail[];
  defaultFocusCode: string | null;
}

export interface MultiCourseObjectiveSummaryRow {
  courseId: string;
  courseName: string;
  courseNo: string;
  term: string;
  classroomCount: number;
  studentCount: number;
  objectiveCount: number;
  attainedObjectiveCount: number;
  thresholdIndex: number | null;
  weakestObjective: {
    code: string;
    title: string;
    directIndex: number | null;
    surveyIndex: number | null;
    surveySuppressed: boolean;
    delta: number | null;
  } | null;
  maxClassroomSpread: number | null;
  causeSummary: {
    cognitive: number;
    effort: number;
  };
}

export function normalizeThresholdIndex(
  raw: number | null | undefined,
): number {
  if (raw === null || raw === undefined || !Number.isFinite(raw) || raw <= 0) {
    return 0.65;
  }
  const normalized = raw > 1 ? raw / 100 : raw;
  return roundHalfUp(Math.max(0.1, Math.min(1, normalized)), 4);
}

export function classifyStudentCause(
  behavior: Pick<
    StudentBehaviorMetrics,
    | "absentCount"
    | "attendanceRate"
    | "missingSubmissionCount"
    | "lateSubmissionCount"
  >,
): StudentUnmetCause {
  if (
    behavior.missingSubmissionCount >= 1 ||
    behavior.absentCount >= 2 ||
    behavior.lateSubmissionCount >= 2 ||
    (behavior.attendanceRate !== null && behavior.attendanceRate < 75)
  ) {
    return "effort";
  }
  return "cognitive";
}

export function evaluateSurveyGap(
  directIndex: number | null,
  surveyIndex: number | null,
  thresholdIndex: number,
  suppressed = false,
): { kind: SurveyGapKind; gap: number | null; label: string } {
  if (suppressed) {
    return { kind: "suppressed", gap: null, label: "答卷不足5份(保护隐藏)" };
  }
  if (surveyIndex === null) {
    return { kind: "missing", gap: null, label: "问卷未收集" };
  }
  if (directIndex === null) {
    return {
      kind: "aligned",
      gap: null,
      label: `自评 ${surveyIndex.toFixed(2)}`,
    };
  }
  const gap = roundHalfUp(surveyIndex - directIndex, 2);
  if (gap >= 0.12 && directIndex < thresholdIndex + 0.05) {
    return {
      kind: "overconfident",
      gap,
      label: `虚高 +${gap.toFixed(2)}（盲目自信）`,
    };
  }
  if (gap <= -0.1) {
    return {
      kind: "conservative",
      gap,
      label: `偏保守 ${gap.toFixed(2)}`,
    };
  }
  return {
    kind: "aligned",
    gap,
    label: `主客观一致 (${gap >= 0 ? "+" : ""}${gap.toFixed(2)})`,
  };
}

export function aggregateProcessEvidence(
  units: readonly ProcessEvidenceUnit[],
): {
  /** studentId -> objectiveCode -> 0..1 */
  studentIndex: Map<string, Map<string, number>>;
  /** objectiveCode -> chronological trend points (all classrooms) */
  trendByObjective: Map<string, ObjectiveTrendPoint[]>;
  /** classroomId -> objectiveCode -> chronological trend points */
  trendByClassroomObjective: Map<string, Map<string, ObjectiveTrendPoint[]>>;
} {
  const seen = new Set<string>();
  const studentTotals = new Map<
    string,
    Map<string, { earned: number; max: number }>
  >();

  type AssignmentBucket = {
    assignmentId: string;
    title: string;
    date: string;
    earned: number;
    max: number;
    students: Set<string>;
  };
  const allTrendBuckets = new Map<string, Map<string, AssignmentBucket>>();
  const classTrendBuckets = new Map<
    string,
    Map<string, Map<string, AssignmentBucket>>
  >();

  for (const unit of units) {
    if (!Number.isFinite(unit.maxScore) || unit.maxScore <= 0) continue;
    if (!Number.isFinite(unit.earnedScore) || unit.earnedScore < 0) continue;
    const validObjectives = unit.objectives.filter(
      (obj) => obj.code.trim() && Number.isFinite(obj.weight) && obj.weight > 0,
    );
    if (!validObjectives.length) continue;

    // 按 objectiveCode 去重同一条作答证据，支持多 OBJ 按权重同步折算分子分母
    const uniqueObjectives = new Map<string, number>();
    for (const obj of validObjectives) {
      const code = obj.code.trim();
      uniqueObjectives.set(
        code,
        (uniqueObjectives.get(code) ?? 0) + obj.weight,
      );
    }
    const totalWeight = [...uniqueObjectives.values()].reduce(
      (sum, w) => sum + w,
      0,
    );
    if (totalWeight <= 0) continue;

    const clampedEarned = Math.min(unit.earnedScore, unit.maxScore);

    for (const [code, weight] of uniqueObjectives) {
      const dedupKey = `${unit.evidenceKey}::${code}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const share = weight / totalWeight;
      const earnedShare = clampedEarned * share;
      const maxShare = unit.maxScore * share;

      let byObj = studentTotals.get(unit.studentId);
      if (!byObj) {
        byObj = new Map();
        studentTotals.set(unit.studentId, byObj);
      }
      const prev = byObj.get(code) ?? { earned: 0, max: 0 };
      prev.earned += earnedShare;
      prev.max += maxShare;
      byObj.set(code, prev);

      // 全课趋势桶
      let objTrend = allTrendBuckets.get(code);
      if (!objTrend) {
        objTrend = new Map();
        allTrendBuckets.set(code, objTrend);
      }
      let bucket = objTrend.get(unit.assignmentId);
      if (!bucket) {
        bucket = {
          assignmentId: unit.assignmentId,
          title: unit.assignmentTitle,
          date: unit.assignmentDate,
          earned: 0,
          max: 0,
          students: new Set(),
        };
        objTrend.set(unit.assignmentId, bucket);
      }
      bucket.earned += earnedShare;
      bucket.max += maxShare;
      bucket.students.add(unit.studentId);

      // 分班趋势桶
      let classMap = classTrendBuckets.get(unit.classroomId);
      if (!classMap) {
        classMap = new Map();
        classTrendBuckets.set(unit.classroomId, classMap);
      }
      let classObjTrend = classMap.get(code);
      if (!classObjTrend) {
        classObjTrend = new Map();
        classMap.set(code, classObjTrend);
      }
      let classBucket = classObjTrend.get(unit.assignmentId);
      if (!classBucket) {
        classBucket = {
          assignmentId: unit.assignmentId,
          title: unit.assignmentTitle,
          date: unit.assignmentDate,
          earned: 0,
          max: 0,
          students: new Set(),
        };
        classObjTrend.set(unit.assignmentId, classBucket);
      }
      classBucket.earned += earnedShare;
      classBucket.max += maxShare;
      classBucket.students.add(unit.studentId);
    }
  }

  const studentIndex = new Map<string, Map<string, number>>();
  for (const [studentId, objMap] of studentTotals) {
    const out = new Map<string, number>();
    for (const [code, totals] of objMap) {
      if (totals.max > 0) {
        out.set(code, roundHalfUp(totals.earned / totals.max, 4));
      }
    }
    studentIndex.set(studentId, out);
  }

  const toTrendPoints = (
    buckets: Map<string, AssignmentBucket>,
  ): ObjectiveTrendPoint[] =>
    [...buckets.values()]
      .filter((b) => b.max > 0)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.assignmentId.localeCompare(b.assignmentId),
      )
      .slice(-8)
      .map((b) => ({
        assignmentId: b.assignmentId,
        label: b.title.length > 8 ? `${b.title.slice(0, 7)}…` : b.title,
        title: b.title,
        date: b.date,
        value: roundHalfUp(b.earned / b.max, 4),
        participantCount: b.students.size,
      }));

  const trendByObjective = new Map<string, ObjectiveTrendPoint[]>();
  for (const [code, buckets] of allTrendBuckets) {
    trendByObjective.set(code, toTrendPoints(buckets));
  }

  const trendByClassroomObjective = new Map<
    string,
    Map<string, ObjectiveTrendPoint[]>
  >();
  for (const [classroomId, objMap] of classTrendBuckets) {
    const out = new Map<string, ObjectiveTrendPoint[]>();
    for (const [code, buckets] of objMap) {
      out.set(code, toTrendPoints(buckets));
    }
    trendByClassroomObjective.set(classroomId, out);
  }

  return { studentIndex, trendByObjective, trendByClassroomObjective };
}

export function computeDistributionBuckets(
  values: readonly (number | null)[],
  thresholdIndex: number,
): ObjectiveDistribution {
  let fail = 0;
  let warn = 0;
  let pass = 0;
  let excellent = 0;
  let unassessed = 0;
  const warnUpper = Math.min(0.85, roundHalfUp(thresholdIndex + 0.08, 4));

  for (const value of values) {
    if (value === null || !Number.isFinite(value)) {
      unassessed += 1;
      continue;
    }
    if (value < thresholdIndex) {
      fail += 1;
    } else if (value < warnUpper) {
      warn += 1;
    } else if (value < 0.85) {
      pass += 1;
    } else {
      excellent += 1;
    }
  }

  return {
    fail,
    warn,
    pass,
    excellent,
    unassessed,
    assessedTotal: fail + warn + pass + excellent,
  };
}

export function averageNumbers(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sum = values.reduce((acc, value) => acc + value, 0);
  return roundHalfUp(sum / values.length, 4);
}

export function computeSpread(
  values: readonly (number | null)[],
): number | null {
  const valid = values.filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  if (valid.length < 2) return null;
  return roundHalfUp(Math.max(...valid) - Math.min(...valid), 4);
}
