/**
 * 浏览器与服务端通用的形成性评价数据表内实时计算模块（不依赖 Prisma Decimal 运行时）。
 *
 * 口径与以下正式模块严格一致：
 * - 总评计算：`services/gradebook/calculation.ts`
 * - 课程目标达成度：`services/outcome-attainment/calculation.ts`
 * - 导出《完整成绩单.xlsx》：`services/quality-reports/xlsx-writer.ts`
 */

export type LiveComponentStatus = "COMPLETE" | "INCOMPLETE" | "EXEMPT";

export interface LiveComponentDefinition {
  id: string;
  code?: string;
  name: string;
  /** 百分比权重（如 "10" 表示 10%，之和为 100） */
  weight: string | number;
  enabled: boolean;
}

export interface LiveOutcomeDefinition {
  id: string;
  code: string;
  title: string;
  /** 百分制达标阈值（如 "65" 表示 65 分 / 0.65 达成度） */
  attainmentThreshold: string | number;
}

export interface LiveOutcomeMappingDefinition {
  componentId: string;
  outcomeId: string;
  /** 百分比分配比例（如 "50" 表示该考核项对本目标贡献比例 50%） */
  allocationRate: string | number;
}

export interface LiveItemEntryInput {
  gradeItemId: string;
  maxScore: string | number;
  itemWeight?: string | number;
  status: string;
  score: string | number | null;
}

export interface LiveComponentScoreSnapshot {
  componentId: string;
  status: LiveComponentStatus;
  /** 百分制分项原始汇总分（0-100，保留最多 4 位小数） */
  score: number | null;
  /** 形成性评价数据展示/总评加权使用的向上取整整数分 */
  displayScore: number | null;
}

export interface LiveStudentGradePreview {
  calculationStatus: "COMPLETE" | "INCOMPLETE" | "EXEMPT";
  effectiveStatus: string;
  effectiveScore: number | null;
  specialLabel: string;
  components: Record<string, LiveComponentScoreSnapshot>;
}

export interface LiveStudentOutcomeCell {
  status: "INCLUDED" | "EXCLUDED_MISSING" | "EXCLUDED_EXEMPT";
  /** 百分制目标得分（0-100，4 位小数） */
  score: number | null;
  /** 达成度（0-1，4 位小数，对应导出 Excel「达成度」列） */
  attainmentIndex: number | null;
  /** 目标加权得分（达成度 × 该目标加权满分，2 位小数，对应导出 Excel「加权得分」列） */
  weightedScore: number | null;
  attained: boolean | null;
}

export interface LiveOutcomeColumnSummary {
  outcomeId: string;
  code: string;
  displayLabel: string;
  title: string;
  /** 该目标的加权满分（Σ 考核权重 × 分配比例 / 100） */
  maximum: number;
  /** 0-1 阈值（如 0.65） */
  thresholdIndex: number;
  /** 0-100 班级目标均分 */
  meanScore: number | null;
  /** 0-1 班级整体达成度（4 位小数） */
  attainmentIndex: number | null;
  /** 班级平均加权得分（2 位小数） */
  meanWeightedScore: number | null;
  attained: boolean | null;
  participantCount: number;
  excludedCount: number;
}

export interface LiveOutcomeReadiness {
  ready: boolean;
  reasonCode: "SYLLABUS_OUTCOMES_REQUIRED" | "OUTCOME_MAPPING_REQUIRED" | null;
  missingOutcomeCodes: string[];
}

export interface LiveGradebookOutcomeTableResult {
  readiness: LiveOutcomeReadiness;
  outcomes: LiveOutcomeColumnSummary[];
  studentOutcomes: Record<string, Record<string, LiveStudentOutcomeCell>>;
}

const ZERO_VALUE_STATUSES = new Set(["ABSENT", "CHEATING"]);

const SPECIAL_STATUS_LABELS: Record<string, string> = {
  SCORED: "",
  NOT_ENTERED: "未录入",
  ABSENT: "缺考",
  DEFERRED: "缓考",
  LEAVE: "请假",
  EXEMPT: "免修",
  CHEATING: "作弊",
  OTHER: "其他",
};

/** 四舍五入（ROUND_HALF_UP，正数与 Prisma.Decimal ROUND_HALF_UP 一致） */
export function roundHalfUp(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.floor(Math.abs(value) * factor + 0.5 + 1e-12)) / factor;
}

function toFiniteNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return Number.NaN;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : Number.NaN;
}

export function formatOutcomeDisplayLabel(code: string): string {
  const cleaned = code.trim().replace(/^OBJ-/iu, "");
  return `课程目标 ${cleaned}`;
}

export function specialStatusDisplayLabel(status: string): string {
  return SPECIAL_STATUS_LABELS[status] ?? "其他";
}

/**
 * 根据学生的分项成绩项列表（含未保存的行内编辑草稿）实时计算各分项汇总与课程总评。
 */
export function computeLiveStudentGrade(input: {
  components: LiveComponentDefinition[];
  entriesByComponentId: Record<string, LiveItemEntryInput[]>;
  bonusByComponentId?: Record<string, number>;
  fallbackComponentResults?: Array<{
    componentId: string;
    score: string | null;
    status: string;
  }>;
  fallbackImportedScoresByType?: Record<string, string | undefined>;
  componentTypeById?: Record<string, string>;
  finalOverride?: { status: string; score: number | null } | null;
}): LiveStudentGradePreview {
  const enabledComponents = input.components.filter((item) => item.enabled);
  const componentMap: Record<string, LiveComponentScoreSnapshot> = {};
  let hasIncomplete = false;
  let courseNumerator = 0;
  let courseDenominator = 0;
  const itemSpecialStatuses: string[] = [];

  for (const component of enabledComponents) {
    const entries = input.entriesByComponentId[component.id] ?? [];
    const weight = toFiniteNumber(component.weight);

    if (entries.length === 0) {
      // 兼容旧导入仅存在 latestGrade 或 legacy importedComponentScores 的场景
      const fallback = input.fallbackComponentResults?.find(
        (row) => row.componentId === component.id,
      );
      const compType = input.componentTypeById?.[component.id];
      const legacyScoreStr = compType
        ? input.fallbackImportedScoresByType?.[compType]
        : undefined;
      if (fallback?.status === "EXEMPT") {
        componentMap[component.id] = {
          componentId: component.id,
          status: "EXEMPT",
          score: null,
          displayScore: null,
        };
        continue;
      }
      const fallbackNum =
        fallback?.status === "COMPLETE" && fallback.score !== null
          ? toFiniteNumber(fallback.score)
          : legacyScoreStr !== undefined
            ? toFiniteNumber(legacyScoreStr)
            : Number.NaN;
      if (Number.isFinite(fallbackNum)) {
        const roundedScore = roundHalfUp(fallbackNum, 4);
        const displayScore = Math.ceil(roundedScore);
        if (Number.isFinite(weight) && weight > 0) {
          courseNumerator += displayScore * weight;
          courseDenominator += weight;
        }
        componentMap[component.id] = {
          componentId: component.id,
          status: "COMPLETE",
          score: roundedScore,
          displayScore,
        };
        continue;
      }

      hasIncomplete = true;
      componentMap[component.id] = {
        componentId: component.id,
        status: "INCOMPLETE",
        score: null,
        displayScore: null,
      };
      continue;
    }

    for (const entry of entries) {
      if (
        entry.status &&
        entry.status !== "SCORED" &&
        entry.status !== "NOT_ENTERED" &&
        entry.status !== "EXEMPT"
      ) {
        itemSpecialStatuses.push(entry.status);
      }
    }

    const included = entries.filter((entry) => entry.status !== "EXEMPT");
    if (included.length === 0) {
      componentMap[component.id] = {
        componentId: component.id,
        status: "EXEMPT",
        score: null,
        displayScore: null,
      };
      continue;
    }

    const normalized: Array<{
      score: number;
      itemWeight: number;
      status: string;
    }> = [];
    let entryIncomplete = false;
    for (const entry of included) {
      const maxScore = toFiniteNumber(entry.maxScore);
      const itemWeight = toFiniteNumber(entry.itemWeight ?? 1);
      const safeItemWeight =
        Number.isFinite(itemWeight) && itemWeight > 0 ? itemWeight : 1;
      if (entry.status === "SCORED") {
        const rawScore = toFiniteNumber(entry.score);
        if (
          !Number.isFinite(rawScore) ||
          !Number.isFinite(maxScore) ||
          maxScore <= 0
        ) {
          entryIncomplete = true;
          break;
        }
        normalized.push({
          score: roundHalfUp((rawScore / maxScore) * 100, 4),
          itemWeight: safeItemWeight,
          status: entry.status,
        });
      } else if (ZERO_VALUE_STATUSES.has(entry.status)) {
        normalized.push({
          score: 0,
          itemWeight: safeItemWeight,
          status: entry.status,
        });
      } else {
        entryIncomplete = true;
        break;
      }
    }

    if (entryIncomplete) {
      hasIncomplete = true;
      componentMap[component.id] = {
        componentId: component.id,
        status: "INCOMPLETE",
        score: null,
        displayScore: null,
      };
      continue;
    }

    const itemDenom = normalized.reduce(
      (sum, item) => sum + item.itemWeight,
      0,
    );
    const itemNumer = normalized.reduce(
      (sum, item) => sum + item.score * item.itemWeight,
      0,
    );
    const baseScore = itemDenom > 0 ? itemNumer / itemDenom : 0;
    const bonusPoints = input.bonusByComponentId?.[component.id] ?? 0;
    const hasScoredEntry = normalized.some((item) => item.status === "SCORED");
    const withBonus =
      hasScoredEntry && bonusPoints > 0
        ? Math.min(100, baseScore + bonusPoints)
        : baseScore;
    const componentScore = roundHalfUp(withBonus, 4);
    const displayScore = Math.ceil(componentScore);

    if (Number.isFinite(weight) && weight > 0) {
      courseNumerator += displayScore * weight;
      courseDenominator += weight;
    }

    componentMap[component.id] = {
      componentId: component.id,
      status: "COMPLETE",
      score: componentScore,
      displayScore,
    };
  }

  const allExempt =
    enabledComponents.length > 0 &&
    enabledComponents.every(
      (component) => componentMap[component.id]?.status === "EXEMPT",
    );
  const calculationStatus: "COMPLETE" | "INCOMPLETE" | "EXEMPT" = allExempt
    ? "EXEMPT"
    : hasIncomplete || courseDenominator <= 0
      ? "INCOMPLETE"
      : "COMPLETE";

  const calculatedScore =
    calculationStatus === "COMPLETE"
      ? roundHalfUp(courseNumerator / courseDenominator, 2)
      : null;

  const effectiveStatus = input.finalOverride
    ? input.finalOverride.status
    : calculationStatus === "COMPLETE"
      ? "SCORED"
      : calculationStatus === "EXEMPT"
        ? "EXEMPT"
        : "NOT_ENTERED";

  const effectiveScore = input.finalOverride
    ? input.finalOverride.score
    : calculatedScore;

  let specialLabel = "";
  if (effectiveStatus !== "SCORED" && effectiveStatus !== "NOT_ENTERED") {
    specialLabel = specialStatusDisplayLabel(effectiveStatus);
  } else if (itemSpecialStatuses.length > 0) {
    specialLabel = [
      ...new Set(itemSpecialStatuses.map(specialStatusDisplayLabel)),
    ].join("、");
  } else if (
    enabledComponents.some(
      (component) => componentMap[component.id]?.status === "EXEMPT",
    )
  ) {
    specialLabel = "部分免修";
  }

  return {
    calculationStatus,
    effectiveStatus,
    effectiveScore,
    specialLabel,
    components: componentMap,
  };
}

/**
 * 实时计算整张形成性评价数据的各课程目标「加权得分」「达成度」与底部班级汇总行。
 * 口径与 `services/outcome-attainment/calculation.ts` 及 `xlsx-writer.ts` 完全一致。
 */
export function computeLiveGradebookOutcomes(input: {
  sourcePublishedSyllabusStructureId: string | null;
  components: LiveComponentDefinition[];
  outcomes: LiveOutcomeDefinition[];
  mappings: LiveOutcomeMappingDefinition[];
  students: Array<{
    studentId: string;
    components: Record<string, LiveComponentScoreSnapshot>;
  }>;
}): LiveGradebookOutcomeTableResult {
  if (
    !input.sourcePublishedSyllabusStructureId ||
    input.outcomes.length === 0
  ) {
    return {
      readiness: {
        ready: false,
        reasonCode: "SYLLABUS_OUTCOMES_REQUIRED",
        missingOutcomeCodes: [],
      },
      outcomes: [],
      studentOutcomes: {},
    };
  }

  const enabledComponents = input.components.filter((item) => item.enabled);
  const weightByComponentId = new Map<string, number>();
  for (const component of enabledComponents) {
    const w = toFiniteNumber(component.weight);
    weightByComponentId.set(component.id, Number.isFinite(w) ? w : 0);
  }

  const missingOutcomeCodes: string[] = [];
  for (const outcome of input.outcomes) {
    const positiveMappings = input.mappings.filter((mapping) => {
      const rate = toFiniteNumber(mapping.allocationRate);
      return (
        mapping.outcomeId === outcome.id &&
        Number.isFinite(rate) &&
        rate > 0 &&
        weightByComponentId.has(mapping.componentId)
      );
    });
    if (positiveMappings.length === 0) {
      missingOutcomeCodes.push(outcome.code);
    }
  }

  if (missingOutcomeCodes.length > 0) {
    return {
      readiness: {
        ready: false,
        reasonCode: "OUTCOME_MAPPING_REQUIRED",
        missingOutcomeCodes,
      },
      outcomes: [],
      studentOutcomes: {},
    };
  }

  const studentOutcomes: Record<
    string,
    Record<string, LiveStudentOutcomeCell>
  > = {};
  const setStudentOutcomeCell = (
    studentId: string,
    outcomeId: string,
    cell: LiveStudentOutcomeCell,
  ) => {
    const bucket = studentOutcomes[studentId] ?? {};
    bucket[outcomeId] = cell;
    studentOutcomes[studentId] = bucket;
  };

  const outcomeSummaries: LiveOutcomeColumnSummary[] = input.outcomes.map(
    (outcome) => {
      const thresholdScore = toFiniteNumber(outcome.attainmentThreshold);
      const safeThresholdScore = Number.isFinite(thresholdScore)
        ? thresholdScore
        : 60;
      const thresholdIndex = roundHalfUp(safeThresholdScore / 100, 4);

      const outcomeMappings = input.mappings
        .filter((mapping) => mapping.outcomeId === outcome.id)
        .map((mapping) => ({
          componentId: mapping.componentId,
          componentWeight: weightByComponentId.get(mapping.componentId) ?? 0,
          allocationRate: toFiniteNumber(mapping.allocationRate),
        }))
        .filter(
          (mapping) =>
            Number.isFinite(mapping.allocationRate) &&
            mapping.allocationRate > 0 &&
            mapping.componentWeight > 0,
        );

      // 与 xlsx-writer.ts 一致：maximum = Σ 100 * (weight/100) * (allocationRate/100) = Σ weight * allocationRate / 100
      const maximum = roundHalfUp(
        outcomeMappings.reduce(
          (sum, item) =>
            sum + (item.componentWeight * item.allocationRate) / 100,
          0,
        ),
        4,
      );

      const includedScores: number[] = [];

      for (const student of input.students) {
        const hasMissing = outcomeMappings.some((mapping) => {
          const comp = student.components[mapping.componentId];
          return !comp || comp.status === "INCOMPLETE";
        });
        if (hasMissing) {
          setStudentOutcomeCell(student.studentId, outcome.id, {
            status: "EXCLUDED_MISSING",
            score: null,
            attainmentIndex: null,
            weightedScore: null,
            attained: null,
          });
          continue;
        }

        const active = outcomeMappings.filter((mapping) => {
          const comp = student.components[mapping.componentId];
          return comp?.status === "COMPLETE" && comp.score !== null;
        });

        if (active.length === 0) {
          setStudentOutcomeCell(student.studentId, outcome.id, {
            status: "EXCLUDED_EXEMPT",
            score: null,
            attainmentIndex: null,
            weightedScore: null,
            attained: null,
          });
          continue;
        }

        const weights = active.map(
          (item) => (item.componentWeight * item.allocationRate) / 100,
        );
        const denominator = weights.reduce((sum, w) => sum + w, 0);
        if (denominator <= 0) {
          setStudentOutcomeCell(student.studentId, outcome.id, {
            status: "EXCLUDED_MISSING",
            score: null,
            attainmentIndex: null,
            weightedScore: null,
            attained: null,
          });
          continue;
        }

        const numerator = active.reduce((sum, item, idx) => {
          // 与台账展示及总评采用的分项整数分保持一致。
          const compScore = Math.ceil(
            student.components[item.componentId]?.score ?? 0,
          );
          return sum + compScore * (weights[idx] ?? 0);
        }, 0);

        const score = roundHalfUp(numerator / denominator, 4);
        // 与 xlsx-writer.ts outcomeCells(score / 100, maximum) 完全对齐
        const rawIndex = score / 100;
        const attainmentIndex = roundHalfUp(rawIndex, 4);
        const weightedScore =
          maximum > 0 ? roundHalfUp(rawIndex * maximum, 2) : null;
        const attained = score >= safeThresholdScore;

        includedScores.push(score);
        setStudentOutcomeCell(student.studentId, outcome.id, {
          status: "INCLUDED",
          score,
          attainmentIndex,
          weightedScore,
          attained,
        });
      }

      const meanScore =
        includedScores.length > 0
          ? roundHalfUp(
              includedScores.reduce((sum, s) => sum + s, 0) /
                includedScores.length,
              4,
            )
          : null;
      const attainmentIndex =
        meanScore !== null ? roundHalfUp(meanScore / 100, 4) : null;
      const meanWeightedScore =
        attainmentIndex !== null && maximum > 0
          ? roundHalfUp(attainmentIndex * maximum, 2)
          : null;
      const attained =
        meanScore !== null ? meanScore >= safeThresholdScore : null;

      return {
        outcomeId: outcome.id,
        code: outcome.code,
        displayLabel: formatOutcomeDisplayLabel(outcome.code),
        title: outcome.title,
        maximum,
        thresholdIndex,
        meanScore,
        attainmentIndex,
        meanWeightedScore,
        attained,
        participantCount: includedScores.length,
        excludedCount: input.students.length - includedScores.length,
      };
    },
  );

  return {
    readiness: {
      ready: true,
      reasonCode: null,
      missingOutcomeCodes: [],
    },
    outcomes: outcomeSummaries,
    studentOutcomes,
  };
}
