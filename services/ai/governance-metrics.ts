import "server-only";

import { prisma } from "@/lib/prisma";
import { aiQuotaMode } from "@/services/ai/governance";

export interface AIGovernanceLogRow {
  schoolId: string | null;
  capability: string;
  outcome: string;
  totalTokens: number | null;
  latencyMs: number;
  wouldLimit: boolean;
}

export interface AIGovernanceCapabilityRow {
  capability: string;
  label: string;
  calls: number;
  successRate: number | null;
  totalTokens: number;
  avgLatencyMs: number;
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
    estimatedCostCny: number;
    avgLatencyMs: number;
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

export function summarizeAIGovernanceLogs(
  logs: readonly AIGovernanceLogRow[],
  schoolNames: ReadonlyMap<string, string>,
  options: {
    days: number;
    now?: Date;
    quotaMode?: "shadow" | "enforce" | "off";
    externalCallsDisabled?: boolean;
    costPerMillionTokensCny?: number;
  },
): AIGovernanceMetrics {
  const costPerMillion = options.costPerMillionTokensCny ?? 2.0;
  let returnedCalls = 0;
  let failedCalls = 0;
  let rejectedCalls = 0;
  let totalTokens = 0;
  let totalLatency = 0;
  let quotaThresholdHits = 0;

  const capMap = new Map<
    string,
    { calls: number; returned: number; tokens: number; latency: number }
  >();
  const schoolMap = new Map<
    string,
    { schoolId: string | null; calls: number; tokens: number; hits: number }
  >();

  for (const row of logs) {
    if (row.outcome === "RETURNED") returnedCalls += 1;
    else if (row.outcome === "REJECTED") rejectedCalls += 1;
    else failedCalls += 1;

    const tokens = row.totalTokens ?? 0;
    const latency = Math.max(0, row.latencyMs);
    totalTokens += tokens;
    totalLatency += latency;
    const hit = row.wouldLimit || row.outcome === "REJECTED";
    if (hit) quotaThresholdHits += 1;

    const cap = capMap.get(row.capability) ?? {
      calls: 0,
      returned: 0,
      tokens: 0,
      latency: 0,
    };
    cap.calls += 1;
    if (row.outcome === "RETURNED") cap.returned += 1;
    cap.tokens += tokens;
    cap.latency += latency;
    capMap.set(row.capability, cap);

    const sKey = row.schoolId ?? "__PLATFORM__";
    const school = schoolMap.get(sKey) ?? {
      schoolId: row.schoolId,
      calls: 0,
      tokens: 0,
      hits: 0,
    };
    school.calls += 1;
    school.tokens += tokens;
    if (hit) school.hits += 1;
    schoolMap.set(sKey, school);
  }

  const calls = logs.length;
  const successRate =
    calls > 0 ? Math.round((returnedCalls / calls) * 1000) / 10 : null;
  const avgLatencyMs = calls > 0 ? Math.round(totalLatency / calls) : 0;
  const estimatedCostCny =
    Math.round((totalTokens / 1_000_000) * costPerMillion * 100) / 100;

  const byCapability: AIGovernanceCapabilityRow[] = [...capMap.entries()]
    .map(([capability, item]) => ({
      capability,
      label: formatCapabilityLabel(capability),
      calls: item.calls,
      successRate:
        item.calls > 0
          ? Math.round((item.returned / item.calls) * 1000) / 10
          : null,
      totalTokens: item.tokens,
      avgLatencyMs: item.calls > 0 ? Math.round(item.latency / item.calls) : 0,
    }))
    .sort((a, b) => b.calls - a.calls);

  const bySchool: AIGovernanceSchoolRow[] = [...schoolMap.values()]
    .map((item) => ({
      schoolId: item.schoolId,
      schoolName: item.schoolId
        ? (schoolNames.get(item.schoolId) ?? "未知合作高校")
        : "平台公共 / 未绑定学校",
      calls: item.calls,
      totalTokens: item.tokens,
      quotaThresholdHits: item.hits,
    }))
    .sort((a, b) => b.calls - a.calls);

  return {
    days: options.days,
    generatedAt: (options.now ?? new Date()).toISOString(),
    quotaMode: options.quotaMode ?? "shadow",
    externalCallsDisabled: options.externalCallsDisabled ?? false,
    costPerMillionTokensCny: costPerMillion,
    totals: {
      calls,
      returnedCalls,
      failedCalls,
      rejectedCalls,
      successRate,
      totalTokens,
      estimatedCostCny,
      avgLatencyMs,
      quotaThresholdHits,
    },
    byCapability,
    bySchool,
  };
}

export async function getAIGovernanceMetrics(
  days = 7,
  now = new Date(),
): Promise<AIGovernanceMetrics> {
  const safeDays = days === 30 ? 30 : 7;
  const since = new Date(now.getTime() - safeDays * 86_400_000);
  const [logs, schools] = await Promise.all([
    prisma.aIProviderAttemptLog.findMany({
      where: { createdAt: { gte: since } },
      select: {
        schoolId: true,
        capability: true,
        outcome: true,
        totalTokens: true,
        latencyMs: true,
        wouldLimit: true,
      },
    }),
    prisma.school.findMany({
      select: { id: true, name: true },
    }),
  ]);
  const costPerMillionTokensCny = aiCostPerMillion();

  return summarizeAIGovernanceLogs(
    logs,
    new Map(schools.map((s) => [s.id, s.name])),
    {
      days: safeDays,
      now,
      quotaMode: aiQuotaMode(),
      externalCallsDisabled: process.env.AI_EXTERNAL_CALLS_DISABLED === "true",
      costPerMillionTokensCny,
    },
  );
}
