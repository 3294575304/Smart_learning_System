import { scrubSensitiveText } from "@/services/ai/privacy";
import { previousValues, comparisonParts } from "./history";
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
  const h = source.history;
  const identifiers = [
    source.course.teacherName,
    ...source.students.flatMap((s) => [s.displayName, s.studentNo]),
  ];
  const clean = (text?: string) =>
    scrubSensitiveText(text ?? "", identifiers, 3000);
  const comparison = h
    ? {
        previousIssues: clean(h.problem),
        previousPlan: clean(h.plan),
        implementation:
          h.action.trim() === h.plan?.trim() ? "" : clean(h.action),
        observations: clean(h.result),
        outcomes: previousValues(source).flatMap((row) => {
          const previous = h.values.find(
            (item) => item.code === row.code,
          )?.average;
          if (previous === undefined) return [];
          const current = Number(row.average.toFixed(4));
          return [
            {
              displayName:
                "课程目标" +
                (source.outcomes.findIndex((o) => o.code === row.code) + 1),
              previous: Number(previous.toFixed(4)),
              current,
              change: Number(
                (current - Number(previous.toFixed(4))).toFixed(4),
              ),
            },
          ];
        }),
      }
    : undefined;
  return {
    ...(comparison ? { comparison } : {}),
    course: {
      name: source.course.name,
      courseNo: source.course.courseNo,
      term: source.course.term,
      teachingMethodDetails: clean(source.course.teachingMethodDetails),
      scoringCriteria: clean(source.course.scoringCriteria),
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
            belowBasicRate,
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
          belowBasicRate,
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
      issues.push("目标达成情况图没有对应的学生问卷值，只能分析达成度计算值");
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
    ["成绩分析", narrative.gradeAnalysis, 380],
    ["课程目标总体分析", narrative.outcomeAnalysis, 320],
    ["学生评价概括", narrative.studentEvaluation, 450],
    [
      "持续改进措施",
      narrative.improvementMeasures,
      input.comparison ? 1000 : 700,
    ],
  ] as const;
  for (const [label, value, maximum] of maximumLengths) {
    if (length(value) > maximum)
      issues.push(`${label}不得超过 ${maximum} 个有效字符，以保持模板分页稳定`);
  }
  if (input.dataAvailability.outcomeAttainmentCount > 0) {
    if (length(narrative.outcomeAnalysis) < 40)
      issues.push("课程目标总体分析至少需要 40 个有效字符");
    if (!/课程目标达成情况图|图\s*\d+/u.test(narrative.outcomeAnalysis))
      issues.push("课程目标总体分析须引用课程目标达成情况图并写明目标达成度");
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
        calculatedCodes.has(detail.code) &&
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
      if (
        outcome?.belowBasicRate &&
        calculatedCodes.has(detail.code) &&
        !detail.analysis.includes(`${(outcome.belowBasicRate * 100).toFixed(2)}%`)
      )
        issues.push(`课程目标 ${detail.code} 分析须写明低于0.60的个体占比`);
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
  let acceptedComparison: string | undefined;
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
      const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
      // 各章节独立校验，避免成绩分析格式异常导致合格的教学改进正文被丢弃。
      if (input.comparison) {
        const enhanced = qualityReportNarrativeSchema
          .pick({ improvementMeasures: true })
          .strip()
          .parse(payload);
        if (input.comparison && !comparisonParts(enhanced.improvementMeasures))
          throw new Error(
            "对比报告须按【落实与成效】【本轮问题】【改进方向】分段填写，每段至少15字",
          );
        const plan = input.comparison?.previousPlan ?? "";
        const draft = enhanced.improvementMeasures.replace(/\s/g, "");
        if (
          plan
            .replace(/\s/g, "")
            .split(/[。；]/u)
            .some((line) => line.length >= 24 && draft.includes(line))
        )
          throw new Error(
            "请结合本轮目标和观察概括改进效果，不得照搬上一轮计划",
          );
        if (
          draft.length > 1000 ||
          draft.length < 60 ||
          REPORT_PROCESS_LANGUAGE.test(draft) ||
          /(?:复核|核查|核对|统计)(?:个体未达标情况|平均达成度|达标人数|评分记录)|避免班级均值掩盖|尚待授课教师核实/u.test(
            draft,
          )
        )
          throw new Error(
            "持续改进须在60至1000字内，写课堂任务、学生练习和教师反馈，不写数据核查或填表提示",
          );
        const next = comparisonParts(enhanced.improvementMeasures)?.next ?? "";
        if (
          !/课堂|练习|案例|作业|实验|讲评|示范|实践|训练|讨论|项目|教学|任务|演示|辅导|实训|设计/u.test(
            next,
          )
        )
          throw new Error("请具体写出下一轮教学任务");
        acceptedComparison = normalizeQualityReportNarrative(
          { ...baseline, ...enhanced },
          source.outcomes,
        ).improvementMeasures;
      }
      const enhanced = qualityReportNarrativeSchema.parse(payload);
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
    output: acceptedComparison
      ? { ...baseline, improvementMeasures: acceptedComparison }
      : baseline,
    fallbackUsed: true,
    provider: provider.name,
    model: provider.model,
    errorCode: "AI_NARRATIVE_INVALID",
  };
}
