import type { AssessmentSchemeStructure } from "@/services/assessment-schemes/schemas";

export interface ComponentReadiness {
  code: string;
  name: string;
  enabled: boolean;
  mappingTotal: number;
  hasMissingMapping: boolean;
  mappingValid: boolean;
  issues: string[];
}

export interface ReadinessBlockingItem {
  message: string;
  targetId: string;
}

export interface AssessmentSchemeReadiness {
  enabledCount: number;
  totalWeight: number;
  weightDelta: number;
  weightValid: boolean;
  componentStates: ComponentReadiness[];
  blockingIssues: string[];
  blockingItems: ReadinessBlockingItem[];
  ready: boolean;
}

const EPSILON = 0.000001;

function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

export function evaluateAssessmentSchemeReadiness(
  structure: AssessmentSchemeStructure,
): AssessmentSchemeReadiness {
  const blockingItems: ReadinessBlockingItem[] = [];

  if (structure.outcomes.length === 0) {
    blockingItems.push({
      message: "至少需要一个课程目标。",
      targetId: "assessment-outcomes-section",
    });
  }

  const missingThresholdOutcomes = structure.outcomes.filter(
    (outcome) => outcome.attainmentThreshold === null,
  );
  if (missingThresholdOutcomes.length > 0) {
    blockingItems.push({
      message: `请补充 ${missingThresholdOutcomes.length} 个课程目标的达成阈值。`,
      targetId: `assessment-outcome-${missingThresholdOutcomes[0]!.code}`,
    });
  }

  const enabledComponents = structure.components.filter((item) => item.enabled);
  const totalWeight = roundPercent(
    enabledComponents.reduce((sum, item) => sum + (item.weight ?? 0), 0),
  );
  const weightDelta = roundPercent(100 - totalWeight);
  const weightValid =
    enabledComponents.length > 0 && Math.abs(totalWeight - 100) <= EPSILON;

  if (enabledComponents.length === 0) {
    blockingItems.push({
      message: "至少需要启用一个考核项目。",
      targetId: "assessment-components-section",
    });
  } else if (!weightValid) {
    blockingItems.push({
      message:
        weightDelta > 0
          ? `启用项目总评权重合计为 ${totalWeight}%，还差 ${weightDelta}%（须为 100%）。`
          : `启用项目总评权重合计为 ${totalWeight}%，超出 ${Math.abs(weightDelta)}%（须为 100%）。`,
      targetId: "assessment-weight-summary",
    });
  }

  const componentStates: ComponentReadiness[] = structure.components.map(
    (component) => {
      const hasMissingMapping =
        component.mappings.length === 0 ||
        component.mappings.some((item) => item.allocationRate === null);
      const mappingTotal = roundPercent(
        component.mappings.reduce(
          (sum, item) => sum + (item.allocationRate ?? 0),
          0,
        ),
      );
      const mappingValid =
        !hasMissingMapping && Math.abs(mappingTotal - 100) <= EPSILON;

      const issues: string[] = [];
      if (component.enabled) {
        if (!component.name.trim()) {
          issues.push("请填写项目名称");
        }
        if (component.fullScore === null || component.fullScore <= 0) {
          issues.push("请填写有效满分");
        }
        if (component.weight === null || component.weight <= 0) {
          issues.push("权重须大于 0");
        }
        if (component.sourceType === null) {
          issues.push("请选择成绩来源");
        } else if (
          component.sourceType === "PLATFORM_DATA" &&
          !component.platformDataMode
        ) {
          issues.push("请选择平台数据内容");
        } else if (
          component.sourceType === "PLATFORM_DATA" &&
          component.type !== "REGULAR_PERFORMANCE"
        ) {
          issues.push("平台数据组合仅用于平时表现项目");
        } else if (
          component.sourceType === "PLATFORM_ASSIGNMENT" &&
          ["COURSE_ASSIGNMENT", "COURSE_EXPERIMENT"].includes(component.type) &&
          component.assignmentAggregationConfirmed !== true
        ) {
          issues.push("平台作业项将按对应类别作业的百分制等权汇总");
        } else if (
          structure.calculationMethod === "FORWARD_DECOMPOSITION" &&
          component.sourceType !== "MANUAL"
        ) {
          issues.push("正向分解模式须选择人工录入");
        }
        if (hasMissingMapping) {
          issues.push("请完整填写各课程目标分配比例");
        } else if (!mappingValid) {
          issues.push(`课程目标比例合计为 ${mappingTotal}%（须为 100%）`);
        }
      }

      if (component.enabled && issues.length > 0) {
        blockingItems.push({
          message: `「${component.name || component.code}」：${issues[0]}`,
          targetId: `assessment-component-${component.code}`,
        });
      }

      return {
        code: component.code,
        name: component.name,
        enabled: component.enabled,
        mappingTotal,
        hasMissingMapping,
        mappingValid,
        issues,
      };
    },
  );

  if (structure.calculationMethod && structure.thresholdConfirmed !== true) {
    blockingItems.push({
      message: "请勾选确认计分方法与各课程目标达成线。",
      targetId: "assessment-threshold-confirm",
    });
  }

  const blockingIssues = blockingItems.map((item) => item.message);

  return {
    enabledCount: enabledComponents.length,
    totalWeight,
    weightDelta,
    weightValid,
    componentStates,
    blockingIssues,
    blockingItems,
    ready: blockingItems.length === 0,
  };
}
