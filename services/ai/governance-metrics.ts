import "server-only";

import type {
  UsageOverview,
  UsageMetrics,
} from "@/services/super-admin/usage-overview-types";
import { identifyIssues } from "@/services/super-admin/usage-issues";

export interface AIGovernanceCapabilityRow {
  capability: string;
  label: string;
  calls: number;
  successRate: number | null;
  totalTokens: number;
  avgLatencyMs: number | null;
}

export interface AIGovernanceSchoolRow {
  schoolId: string | null;
  schoolName: string;
  calls: number;
  totalTokens: number;
  quotaThresholdHits: number;
}

export interface AIGovernanceMetrics {
  days: number;
  issueCount: number;
  generatedAt: string;
  quotaMode: "shadow" | "enforce" | "off";
  externalCallsDisabled: boolean;
  costPerMillionTokensCny: number;
  totals: {
    calls: number;
    returnedCalls: number;
    failedCalls: number;
    rejectedCalls: number;
    successRate: number | null;
    totalTokens: number;
    estimatedCostCny: number | null;
    unmetered: number;
    avgLatencyMs: number | null;
    quotaThresholdHits: number;
  };
  byCapability: AIGovernanceCapabilityRow[];
  bySchool: AIGovernanceSchoolRow[];
}

const CAPABILITY_LABELS: Record<string, string> = {
  question_generation: "AI 智能出题",
  syllabus_parse: "教学大纲解析",
  quality_report: "教学质量报告",
  graph_enhance: "知识图谱增强",
  question_mapping: "题目知识点映射",
  short_answer_grading: "简答题阅卷",
  objective_classify: "课程目标分类",
  course_diagnosis: "课程学情诊断",
  student_analysis: "学生个体分析",
  learning_assistant: "学生学习助手",
  teacher_evaluation_intent: "教师助手意图识别",
  assignment_suggestion: "作业组卷建议",
  paper_parse: "试卷智能解析",
  recommend_explain: "推荐练习解释",
  self_reflection: "自我反思分析",
  programming_code_scoring: "编程题代码评阅",
  course_catalog: "课程目录识别",
};

export function aiCostPerMillion() {
  const price = Number(process.env.AI_ESTIMATED_COST_PER_1M_TOKENS_CNY);
  return Number.isFinite(price) && price > 0 ? price : 2.0;
}

export function formatCapabilityLabel(capability: string): string {
  return CAPABILITY_LABELS[capability] ?? capability;
}

function returnRate(m: UsageMetrics) {
  return m.calls ? Number(((100 * m.returned) / m.calls).toFixed(2)) : null;
}
// 兼容原治理接口，所有维度直接复用使用统计同一批聚合结果。
export function governanceMetrics(
  data: UsageOverview,
  days: number,
): AIGovernanceMetrics {
  const m = data.totals;
  return {
    days,
    generatedAt: data.generatedAt,
    quotaMode: data.quotaMode,
    externalCallsDisabled: process.env.AI_EXTERNAL_CALLS_DISABLED === "true",
    costPerMillionTokensCny: data.costPerMillion,
    issueCount: identifyIssues(data.schools).length,
    totals: {
      calls: m.calls,
      returnedCalls: m.returned,
      failedCalls: m.failed,
      rejectedCalls: m.rejected,
      successRate: returnRate(m),
      totalTokens: m.tokens,
      unmetered: m.unmetered,
      estimatedCostCny: m.cost,
      avgLatencyMs: m.avgLatencyMs ?? null,
      quotaThresholdHits: m.quotaHits,
    },
    byCapability: data.features.map((x) => ({
      capability: x.capability,
      label: x.label,
      calls: x.calls,
      successRate: returnRate(x),
      totalTokens: x.tokens,
      avgLatencyMs: x.avgLatencyMs ?? null,
    })),
    bySchool: data.schools
      .filter((s) => s.calls || s.rejected)
      .map((s) => ({
        schoolId: s.schoolId,
        schoolName: s.name,
        calls: s.calls,
        totalTokens: s.tokens,
        quotaThresholdHits: s.quotaHits,
      }))
      .sort((a, b) => b.calls - a.calls),
  };
}
export type GovernanceStatus = Pick<
  AIGovernanceMetrics,
  "days" | "generatedAt" | "quotaMode" | "externalCallsDisabled" | "issueCount"
>;
