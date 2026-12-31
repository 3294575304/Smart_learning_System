import { scrubSensitiveText } from "@/services/ai/privacy";
import { previousValues, comparisonParts } from "./history";
import { z, ZodError } from "zod";

import type { AIProvider } from "@/services/ai/provider";
import type { QualityReportStatistics } from "@/services/quality-reports/calculation";
import {
  QUALITY_REPORT_AI_TIMEOUT_MS,
  QUALITY_REPORT_MAX_AI_ATTEMPTS,
  QUALITY_REPORT_MAX_AI_TIMEOUT_MS,
} from "@/services/quality-reports/constants";
import type { QualityReportNarrative } from "@/services/quality-reports/docx-writer";
import {
  describesGradeBands,
  hasUnresolvedAnalysis,
  normalizeQualityReportNarrative,
} from "@/services/quality-reports/presentation";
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
      courseSummary: clean(baseline.courseSummary),
      improvementMeasures: baseline.improvementMeasures,
    },
  };
}

function checkSection(
  key: keyof typeof qualityReportNarrativeSchema.shape,
  text: string,
  input: QualityReportAIInput,
  code?: string,
) {
  const draft = text.replace(/\s+/gu, "");
  const size = draft.length;
  if (REPORT_PROCESS_LANGUAGE.test(draft))
    throw new Error(
      "删除统计处理过程和机械化复核套话，改写为教师对教学与学习情况的自然总结",
    );
  const hasGrades = input.statistics.participantCount > 0;
  if (hasUnresolvedAnalysis(draft))
    throw new Error(
      "按最终报告口吻直接陈述已有事实，删除推测、待核实事项和进一步调查的建议。缺少依据的内容直接省略，不能改写为确定的失分原因。",
    );
  // 对照已有证据逐节检查，避免短答覆盖信息更完整的基础稿。
  const reference =
    key === "outcomeDetails"
      ? input.deterministicBaseline.outcomeDetails.find(
          (item) => item.code === code,
        )?.analysis
      : input.deterministicBaseline[key];
  const minimum = {
    gradeAnalysis: 150,
    outcomeAnalysis: 120,
    outcomeDetails: 100,
    studentEvaluation: 100,
    courseSummary: 150,
    improvementMeasures: 140,
  }[key];
  if (
    input.statistics.participantCount >= 10 &&
    reference &&
    reference.replace(/\s+/gu, "").length >= minimum &&
    size < minimum
  )
    throw new Error(
      `本节分析不足，请结合已有证据补充到至少${minimum}字，勿虚构原因或重复统计。`,
    );
  if (key === "courseSummary") {
    if (hasGrades && size < 60) throw new Error("课程总结至少需要60个有效字符");
    if (hasGrades && !/目标|达成|考核|评分|大纲|学习成果/u.test(text))
      throw new Error("请结合本课程的目标或考核表现具体总结学习成果");
    if (/教学实施记录不足|需.{0,12}核实/u.test(text))
      throw new Error(
        "课程总结省略无依据内容，直接分析已有学习成果，不写待补充或核实提示",
      );
  }
  if (key === "gradeAnalysis") {
    if ((hasGrades && size < 40) || size > 380)
      throw new Error("有成绩时成绩分析写40至380字");
    const opening =
      input.deterministicBaseline.gradeAnalysis
        .split("。")[0]
        .replace(/\s+/gu, "") + "。";
    if (!draft.startsWith(opening))
      throw new Error("请原样保留基础成绩分析首句中的统计和不及格情况");
    // 分项均分只反映全班。没有分组作答证据，不能据此诊断不及格学生。
    const comparison = draft.slice(opening.length);
    if (
      input.statistics.participantCount >= 10 &&
      input.statistics.distribution.some(
        (b) => b.label !== "<60" && b.count > 0,
      ) &&
      size < 150
    )
      throw new Error(
        "成绩分析过短，请结合总评分布、分项均分与权重解释班级表现，至少150字",
      );
    if (
      /不及格|未及格|该群体|这部分学生|这些学生|失分|可能|需结合|需关注|重点关注|建议|有待|后续|下一步/u.test(
        comparison,
      )
    )
      throw new Error(
        "首句后结合分布和全班各考核项目的均分，不推断个人或不及格学生的表现，不写后续安排。",
      );
  }
  if (
    (key === "courseSummary" || key === "improvementMeasures") &&
    describesGradeBands(text)
  )
    throw new Error("成绩分析只重点关注不及格学生，不展开各分数段");
  if (
    key === "studentEvaluation" &&
    (size > 450 ||
      (input.survey?.dimensions.length &&
        !input.survey.isSuppressed &&
        size < 40))
  )
    throw new Error("学生评价有分项反馈时写40至450字");
  if (key === "improvementMeasures") {
    if ((hasGrades && size < 60) || (!input.comparison && size > 700))
      throw new Error("请按要求写清持续改进措施");
    if (input.comparison) {
      const parts = comparisonParts(text);
      if (!parts)
        throw new Error(
          "请将【上一轮问题与计划】【本轮落实与成效】【本轮问题】【改进方向】分成四段，每段至少15字，第一段只写上一轮",
        );
      const plan = input.comparison.previousPlan ?? "";
      if (
        plan
          .replace(/\s/g, "")
          .split(/[。；]/u)
          .some((line) => line.length >= 24 && draft.includes(line))
      )
        throw new Error("请结合本轮目标和观察概括改进效果，不得照搬上一轮计划");
      if (
        size > 1000 ||
        size < 60 ||
        /(?:复核|核查|核对|统计)(?:个体未达(?:标|成)情况|平均达成度|达(?:标|成)(?:目标的?)?人数|评分记录)|避免班级均值掩盖|尚待授课教师核实/u.test(
          draft,
        )
      )
        throw new Error(
          "持续改进须在60至1000字内，写课堂任务、学生练习和教师反馈，不写数据核查或填表提示",
        );
      if (
        !/课堂|练习|案例|作业|实验|讲评|示范|实践|训练|讨论|项目|教学|任务|演示|辅导|实训|设计/u.test(
          parts.next,
        )
      )
        throw new Error("请具体写出下一轮教学任务");
    }
  }
  if (key !== "outcomeAnalysis" && key !== "outcomeDetails") return;
  const outcomes = input.statistics.outcomes;
  const outcome = outcomes.find((o) => o.code === code);
  if (
    !(outcome
      ? outcome.surveyNormalized !== null
      : outcomes.some((o) => o.surveyNormalized !== null)) &&
    /问卷调查值|学生自评|主客观对照|问卷值/u.test(text)
  )
    throw new Error("目标图没有对应学生问卷值，不能编造自评");
  if (key === "outcomeAnalysis") {
    if (
      input.dataAvailability.outcomeAttainmentCount &&
      (size < 40 || !/课程目标达成情况图|图\s*\d+/u.test(text))
    )
      throw new Error("总体分析须引用课程目标达成情况图，说明达成情况");
    return;
  }
  if (
    !outcome ||
    outcome.attainmentIndex === null ||
    outcome.threshold === null
  )
    return;
  if (
    size < 40 ||
    /可让学生|建议安排|可先用分步任务|建议将综合任务/u.test(text)
  )
    throw new Error("请分析学习表现与能力差距，练习安排写入持续改进措施");
  const percentages = Array.from(
    text.matchAll(/(\d+(?:\.\d+)?)\s*[%％]/gu),
    (match) => Number(match[1]),
  );
  for (const rate of [
    outcome.aboveHighRate,
    outcome.aboveThresholdRate,
    outcome.belowBasicRate || null,
  ]) {
    if (rate != null && !percentages.includes(Number((rate * 100).toFixed(2))))
      throw new Error(
        "请保留该目标达到0.80、达到期望值及低于0.60的实际占比（零低分可略）",
      );
  }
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
  const retained = {
    ...baseline,
    outcomeDetails: baseline.outcomeDetails.map((item) => ({ ...item })),
  };
  const sections = [
    "gradeAnalysis",
    "outcomeAnalysis",
    "studentEvaluation",
    "courseSummary",
    "improvementMeasures",
  ] as const;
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
      // 独立解析并保留各次通过校验的章节。单个目标有误时仅回退对应目标。
      const errors: string[] = [];
      const shape = qualityReportNarrativeSchema.shape;
      const data = z.record(z.string(), z.unknown()).parse(payload);
      if (Object.keys(data).some((key) => !Object.hasOwn(shape, key)))
        throw new Error("请仅返回约定的报告字段");
      for (const key of sections) {
        if (
          key === "studentEvaluation" &&
          (!source.survey || source.survey.isSuppressed)
        )
          continue;
        try {
          const text = shape[key].parse(data[key]);
          checkSection(key, text, input);
          retained[key] = text;
        } catch (error) {
          errors.push(
            key +
              "：" +
              (error instanceof ZodError
                ? "缺少有效正文"
                : error instanceof Error
                  ? error.message
                  : "输出无效"),
          );
        }
      }
      const details = z
        .array(z.unknown())
        .max(30)
        .parse(data.outcomeDetails)
        .map((item) => shape.outcomeDetails.element.safeParse(item));
      if (details.some((item) => !item.success))
        errors.push("目标分析格式错误");
      if (details.length !== retained.outcomeDetails.length)
        errors.push("课程目标数量不符");
      for (const target of retained.outcomeDetails) {
        const matches = details.flatMap((item) =>
          item.success && item.data.code === target.code ? [item.data] : [],
        );
        const item = matches[0];
        if (!item || matches.length !== 1) {
          errors.push(target.code + "缺少分析或重复");
          continue;
        }
        try {
          checkSection("outcomeDetails", item.analysis, input, item.code);
          target.analysis = item.analysis;
        } catch (error) {
          errors.push(
            target.code +
              "：" +
              (error instanceof Error ? error.message : "输出无效"),
          );
        }
      }
      if (errors.length) throw new Error(errors.join("；"));
      return {
        output: normalizeQualityReportNarrative(retained, source.outcomes),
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
  const partial =
    sections.some((key) => retained[key] !== baseline[key]) ||
    retained.outcomeDetails.some(
      (item, i) => item.analysis !== baseline.outcomeDetails[i]?.analysis,
    );
  return {
    output: normalizeQualityReportNarrative(retained, source.outcomes),
    fallbackUsed: true,
    provider: provider.name,
    model: provider.model,
    errorCode: partial ? "AI_NARRATIVE_PARTIAL" : "AI_NARRATIVE_INVALID",
  };
}
