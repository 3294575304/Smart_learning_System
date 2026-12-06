import { ZodError } from "zod";
import { courseSummaryCoverage } from "./summary-coverage";

import type { AIProvider } from "@/services/ai/provider";
import type { QualityReportStatistics } from "@/services/quality-reports/calculation";
import {
  QUALITY_REPORT_AI_TIMEOUT_MS,
  QUALITY_REPORT_MAX_AI_ATTEMPTS,
  QUALITY_REPORT_MAX_AI_TIMEOUT_MS,
} from "@/services/quality-reports/constants";
import type { QualityReportNarrative } from "@/services/quality-reports/docx-writer";
import { normalizeQualityReportNarrative } from "@/services/quality-reports/presentation";
import { REPORT_PROCESS_LANGUAGE } from "@/services/quality-reports/prompt";
import {
  qualityReportNarrativeSchema,
  type QualityReportAIInput,
  type QualityReportSourceSnapshot,
} from "@/services/quality-reports/schemas";

function inputFor(
  source: QualityReportSourceSnapshot,
  statistics: QualityReportStatistics,
  baseline: QualityReportNarrative,
): QualityReportAIInput {
  return {
    course: {
      name: source.course.name,
      courseNo: source.course.courseNo,
      term: source.course.term,
    },
    syllabus: source.syllabus,
    statistics: {
      participantCount: statistics.participantCount,
      mean: statistics.mean,
      passRate: statistics.passRate,
      excellentRate: statistics.excellentRate,
      distribution: statistics.distribution,
      componentMeans: statistics.componentMeans.map(
        ({ code, name, weight, mean }) => ({ code, name, weight, mean }),
      ),
      outcomes: statistics.outcomes.map(
        (
          {
            code,
            title,
            description,
            threshold,
            attainmentIndex,
            participantCount,
            componentAllocations,
            weightedAverage,
            weightedMaximum,
            computedAttainmentIndex,
            aboveHighCount,
            aboveHighRate,
            aboveThresholdCount,
            aboveThresholdRate,
            median,
            minimum,
            maximum,
            surveyMean,
            surveyNormalized,
            surveyResponseCount,
          },
          index,
        ) => ({
          code,
          displayName: `课程目标${index + 1}`,
          title,
          description: description ?? null,
          threshold,
          attainmentIndex,
          participantCount,
          componentAllocations: componentAllocations ?? [],
          weightedAverage,
          weightedMaximum,
          computedAttainmentIndex,
          aboveHighCount,
          aboveHighRate,
          aboveThresholdCount,
          aboveThresholdRate,
          median,
          minimum,
          maximum,
          surveyMean,
          surveyNormalized,
          surveyResponseCount,
        }),
      ),
      attendance: statistics.attendance,
    },
    survey: source.survey?.isSuppressed
      ? {
          ...source.survey,
          overallMean: null,
          outcomes: [],
          dimensions: [],
          themes: [],
          themeNarrative: "",
        }
      : source.survey,
    dataAvailability: {
      publishedSyllabus: Boolean(source.syllabus?.publishedStructureId),
      outcomeAttainmentCount: statistics.outcomes.filter(
        (item) => item.attainmentIndex !== null && item.threshold !== null,
      ).length,
      outcomeCount: statistics.outcomes.length,
      surveyAvailable: Boolean(source.survey),
      attendanceAvailable:
        statistics.attendance.sessionCount > 0 &&
        statistics.attendance.presentRate !== null,
    },
    deterministicBaseline: {
      gradeAnalysis: baseline.gradeAnalysis,
      outcomeAnalysis: baseline.outcomeAnalysis,
      outcomeDetails: baseline.outcomeDetails,
      studentEvaluation: baseline.studentEvaluation,
      courseSummary: baseline.courseSummary,
      improvementMeasures: baseline.improvementMeasures,
    },
  };
}

function validateNarrativeDepth(
  narrative: ReturnType<typeof qualityReportNarrativeSchema.parse>,
  input: QualityReportAIInput,
) {
  const length = (value: string) => value.replace(/\s+/gu, "").length;
  const issues: string[] = [];
  for (const topic of courseSummaryCoverage(narrative.courseSummary, {
    hasSyllabus: Boolean(input.syllabus?.publishedStructureId),
  })) {
    if (!topic.covered)
      issues.push(
        `课程总结缺少主题：${topic.label}；资料不足时明确说明待补充，不编造结论`,
      );
  }
  const prose = [
    narrative.gradeAnalysis,
    narrative.outcomeAnalysis,
    ...narrative.outcomeDetails.map((item) => item.analysis),
    narrative.studentEvaluation,
    narrative.courseSummary,
    narrative.improvementMeasures,
  ];
  if (
    !input.statistics.outcomes.some((item) => item.surveyNormalized !== null)
  ) {
    const chartProse = [
      narrative.outcomeAnalysis,
      ...narrative.outcomeDetails.map((item) => item.analysis),
    ].join("\n");
    if (/问卷调查值|学生自评|主客观对照|问卷值/u.test(chartProse))
      issues.push("图1没有对应的学生问卷值，只能分析达成度计算值");
  }
  if (
    prose.some((text) =>
      REPORT_PROCESS_LANGUAGE.test(text.replace(/\s+/gu, "")),
    )
  )
    issues.push(
      "删除统计处理过程、模板说明和机械化复核套话，改写为教师对教学与学习情况的自然总结",
    );
  if (input.statistics.participantCount > 0) {
    if (length(narrative.gradeAnalysis) < 40)
      issues.push("成绩分析至少需要 40 个有效字符，简洁说明成绩表现");
    if (length(narrative.courseSummary) < 60)
      issues.push("课程总结至少需要 60 个有效字符，说明教学情况");
    if (length(narrative.improvementMeasures) < 60)
      issues.push("持续改进措施至少需要 60 个有效字符，写清具体教学安排");
  }
  const maximumLengths = [
    ["成绩分析", narrative.gradeAnalysis, 220],
    ["课程目标总体分析", narrative.outcomeAnalysis, 320],
    ["学生评价概括", narrative.studentEvaluation, 450],
    ["课程总结", narrative.courseSummary, 700],
    ["持续改进措施", narrative.improvementMeasures, 700],
  ] as const;
  for (const [label, value, maximum] of maximumLengths) {
    if (length(value) > maximum)
      issues.push(`${label}不得超过 ${maximum} 个有效字符，以保持模板分页稳定`);
  }
  if (input.dataAvailability.outcomeAttainmentCount > 0) {
    if (length(narrative.outcomeAnalysis) < 40)
      issues.push("课程目标总体分析至少需要 40 个有效字符");
    if (!narrative.outcomeAnalysis.includes("图1"))
      issues.push("课程目标总体分析须对应图1写明目标达成度");
    const calculatedCodes = new Set(
      input.statistics.outcomes
        .filter(
          (item) => item.attainmentIndex !== null && item.threshold !== null,
        )
        .map((item) => item.code),
    );
    for (const detail of narrative.outcomeDetails) {
      const outcome = input.statistics.outcomes.find(
        (item) => item.code === detail.code,
      );
      if (calculatedCodes.has(detail.code) && length(detail.analysis) < 40)
        issues.push(`课程目标 ${detail.code} 分析至少需要 40 个有效字符`);
      if (
        outcome?.aboveHighRate !== null &&
        outcome?.aboveHighRate !== undefined &&
        !detail.analysis.includes(
          `${(outcome.aboveHighRate * 100).toFixed(2)}%`,
        )
      )
        issues.push(`课程目标 ${detail.code} 分析须写明达到0.80的个体占比`);
      if (
        outcome?.aboveThresholdRate !== null &&
        outcome?.aboveThresholdRate !== undefined &&
        !detail.analysis.includes(
          `${(outcome.aboveThresholdRate * 100).toFixed(2)}%`,
        )
      )
        issues.push(`课程目标 ${detail.code} 分析须写明达到期望值的个体占比`);
      if (length(detail.analysis) > 320)
        issues.push(
          `课程目标 ${detail.code} 分析不得超过 320 个有效字符，以保持模板分页稳定`,
        );
    }
  }
  if (
    input.survey &&
    !input.survey.isSuppressed &&
    input.survey.dimensions.length > 0 &&
    length(narrative.studentEvaluation) < 40
  )
    issues.push("学生评价概括至少需要 40 个有效字符");
  if (issues.length) throw new Error(issues.join("；"));
}

export async function executeQualityReportNarrative(
  provider: AIProvider,
  source: QualityReportSourceSnapshot,
  statistics: QualityReportStatistics,
  baseline: QualityReportNarrative,
) {
  if (!provider.writeQualityReportNarrative) {
    return {
      output: baseline,
      fallbackUsed: true,
      provider: provider.name,
      model: provider.model,
      errorCode: "PROVIDER_CAPABILITY_UNAVAILABLE",
    };
  }
  const input = inputFor(source, statistics, baseline);
  let validationError: string | undefined;
  for (
    let attempt = 0;
    attempt < QUALITY_REPORT_MAX_AI_ATTEMPTS;
    attempt += 1
  ) {
    const controller = new AbortController();
    const configuredTimeout = Number(process.env.QUALITY_REPORT_AI_TIMEOUT_MS);
    const timeout =
      Number.isInteger(configuredTimeout) && configuredTimeout > 0
        ? Math.min(configuredTimeout, QUALITY_REPORT_MAX_AI_TIMEOUT_MS)
        : QUALITY_REPORT_AI_TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const raw = await provider.writeQualityReportNarrative(input, {
        signal: controller.signal,
        validationError,
      });
      const enhanced = qualityReportNarrativeSchema.parse(
        typeof raw === "string" ? JSON.parse(raw) : raw,
      );
      if (!source.survey || source.survey.isSuppressed)
        enhanced.studentEvaluation = baseline.studentEvaluation;
      const expectedCodes = statistics.outcomes.map((item) => item.code).sort();
      const returnedCodes = enhanced.outcomeDetails
        .map((item) => item.code)
        .sort();
      if (
        expectedCodes.length !== returnedCodes.length ||
        expectedCodes.some((code, index) => code !== returnedCodes[index])
      )
        throw new Error("课程目标分析代码与正式统计范围不一致");
      validateNarrativeDepth(enhanced, input);
      return {
        output: normalizeQualityReportNarrative(
          { ...baseline, ...enhanced },
          source.outcomes,
        ),
        fallbackUsed: false,
        provider: provider.name,
        model: provider.model,
        errorCode: null,
      };
    } catch (error) {
      validationError =
        error instanceof ZodError
          ? error.issues.map((issue) => issue.message).join("；")
          : error instanceof Error
            ? error.message
            : "输出无效";
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    output: baseline,
    fallbackUsed: true,
    provider: provider.name,
    model: provider.model,
    errorCode: "AI_NARRATIVE_INVALID",
  };
}
