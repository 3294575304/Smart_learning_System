import { outcomeDetail, outcomeOverview } from "./outcome-overview";
import { gradeDistribution } from "./grade-summary";
import { GradeValueStatus } from "@prisma/client";

import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";
import { calculateReportOutcomeScores } from "./outcome-calculation";
import {
  buildGradeDistributionSummary,
  buildGradeComposition,
  normalizeQualityReportNarrative,
} from "@/services/quality-reports/presentation";

export type QualityReportOutcomeStatistics =
  QualityReportSourceSnapshot["outcomes"][number] & {
    weightedAverage: number | null;
    weightedMaximum: number | null;
    computedAttainmentIndex: number | null;
    aboveHighCount: number;
    aboveHighRate: number | null;
    belowBasicRate: number | null;
    aboveThresholdCount: number;
    aboveThresholdRate: number | null;
    median: number | null;
    minimum: number | null;
    maximum: number | null;
    surveyMean: number | null;
    surveyNormalized: number | null;
    surveyResponseCount: number | null;
  };

export interface QualityReportStatistics {
  participantCount: number;
  excludedCount: number;
  mean: number | null;
  passRate: number | null;
  excellentRate: number | null;
  distribution: Array<{ label: string; count: number; ratio: number }>;
  componentMeans: Array<{
    code: string;
    name: string;
    weight: number;
    mean: number | null;
  }>;
  outcomes: QualityReportOutcomeStatistics[];
  attendance: QualityReportSourceSnapshot["attendance"];
}

const INCLUDED_STATUS = GradeValueStatus.SCORED;
const round = (value: number, places = 2) => Number(value.toFixed(places));

function normalizeOutcomeCode(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

function median(values: readonly number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function calculateQualityReportStatistics(
  source: QualityReportSourceSnapshot,
): QualityReportStatistics {
  const included = source.students.filter(
    (student) =>
      student.status === INCLUDED_STATUS && student.totalScore !== null,
  );
  const scores = included.map((student) => student.totalScore!);
  const count = scores.length;
  const componentMeans = source.components.map((component) => {
    const values = included
      .map((student) => student.componentScores[component.code])
      .filter(
        (value): value is number => value !== null && value !== undefined,
      );
    return {
      ...component,
      mean: values.length
        ? round(values.reduce((sum, value) => sum + value, 0) / values.length)
        : null,
    };
  });
  const surveyByOutcome = new Map(
    source.survey && !source.survey.isSuppressed
      ? source.survey.outcomes.map(
          (item) => [normalizeOutcomeCode(item.code), item] as const,
        )
      : [],
  );
  const outcomes = source.outcomes.map((outcome) => {
    const allocationByCode = new Map(
      (outcome.componentAllocations ?? []).map((allocation) => [
        allocation.componentCode,
        allocation.allocationRate,
      ]),
    );
    const weightedParts = source.components.flatMap((component) => {
      const allocationRate = allocationByCode.get(component.code);
      return allocationRate === undefined
        ? []
        : [
            {
              maximum: 100 * component.weight * allocationRate,
            },
          ];
    });
    const recomputedScores =
      source.sourceType === "PLATFORM" && outcome.attainmentIndex === null
        ? null
        : calculateReportOutcomeScores(
            source.components,
            source.students,
            outcome,
            source.sourceType === "PLATFORM",
          );
    const weightedMaximum = recomputedScores?.length
      ? round(
          weightedParts.reduce((sum, item) => sum + item.maximum, 0),
          4,
        )
      : null;
    const meanIndex = recomputedScores?.length
      ? recomputedScores.reduce((sum, score) => sum + score, 0) /
        recomputedScores.length /
        100
      : null;
    const computedAttainmentIndex =
      meanIndex === null ? null : round(meanIndex, 4);
    // A/B uses the same per-student exemption normalization as the official calculation.
    const weightedAverage =
      meanIndex !== null && weightedMaximum !== null
        ? round(meanIndex * weightedMaximum, 4)
        : null;
    const normalizedScores = (outcome.studentScores ?? []).map(
      (score) => score / 100,
    );
    const aboveHighCount = normalizedScores.filter(
      (value) => value >= 0.8,
    ).length;
    const threshold = outcome.threshold;
    const aboveThresholdCount =
      threshold === null
        ? 0
        : normalizedScores.filter((value) => value >= threshold).length;
    const survey = surveyByOutcome.get(normalizeOutcomeCode(outcome.code));
    return {
      ...outcome,
      weightedAverage,
      weightedMaximum,
      computedAttainmentIndex,
      belowBasicRate: normalizedScores.length
        ? round(
            normalizedScores.filter((value) => value < 0.6).length /
              normalizedScores.length,
            4,
          )
        : null,
      aboveHighCount,
      aboveHighRate: normalizedScores.length
        ? round(aboveHighCount / normalizedScores.length, 4)
        : null,
      aboveThresholdCount,
      aboveThresholdRate:
        normalizedScores.length && outcome.threshold !== null
          ? round(aboveThresholdCount / normalizedScores.length, 4)
          : null,
      median:
        normalizedScores.length > 0
          ? round(median(normalizedScores)!, 4)
          : null,
      minimum: normalizedScores.length
        ? round(Math.min(...normalizedScores), 4)
        : null,
      maximum: normalizedScores.length
        ? round(Math.max(...normalizedScores), 4)
        : null,
      surveyMean: survey?.mean ?? null,
      surveyNormalized: survey
        ? survey.mean === null
          ? survey.attainment
          : round(survey.mean / 5, 4)
        : null,
      surveyResponseCount: survey?.count ?? null,
    };
  });
  return {
    participantCount: count,
    excludedCount: source.students.length - count,
    mean: count
      ? round(scores.reduce((sum, score) => sum + score, 0) / count)
      : null,
    passRate: count
      ? round(scores.filter((score) => score >= 60).length / count, 4)
      : null,
    excellentRate: count
      ? round(scores.filter((score) => score >= 90).length / count, 4)
      : null,
    distribution: gradeDistribution(scores),
    componentMeans,
    outcomes,
    attendance: source.attendance,
  };
}

function buildStudentEvaluation(
  source: QualityReportSourceSnapshot,
  stats: QualityReportStatistics,
) {
  const survey = source.survey;
  if (!survey) return "本次未纳入问卷数据。";
  if (survey.isSuppressed) return "问卷反馈较少，暂不作总体评价。";
  const feedback = stats.outcomes.flatMap((item) => {
    if (item.surveyNormalized == null) return [];
    const goal = item.description
      ?.replace(/(?<=[一-龥])\s+(?=[一-龥])/gu, "")
      .split(/[。；]/u)[0]
      ?.trim();
    return [
      {
        label: goal && goal.length <= 48 ? goal : item.title,
        score: item.surveyNormalized,
      },
    ];
  });
  const high = Math.max(...feedback.map((item) => item.score));
  const low = Math.min(...feedback.map((item) => item.score));
  const subjects = (score: number) =>
    feedback
      .filter((item) => item.score === score)
      .slice(0, 2)
      .map((item) => "“" + item.label + "”")
      .join("、");
  const contrast = high - low >= 0.05;
  const learning = !feedback.length
    ? ""
    : contrast
      ? `从学生自评看，学生对${subjects(high)}相对更有把握。相比之下，${subjects(low)}的自评较低，后续可围绕这一要求了解学生从理解示例到独立完成任务时遇到的困难。`
      : feedback.length > 1
        ? `学生对${feedback
            .slice(0, 3)
            .map((item) => "“" + item.label + "”")
            .join("、")}等学习任务的自我评价较为接近，未表现出明显的强弱差异。`
        : `本次学生自评主要涉及${subjects(high)}，可结合后续课堂反馈进一步了解学生在哪些环节仍需要帮助。`;
  const followUp = contrast
    ? "总体上，学生对不同学习任务的把握程度有所差异。可在课堂示范后增加独立练习，请学生说明解决问题的思路，再根据实际完成情况调整讲解和练习的难度。"
    : "总体上，现有反馈主要反映学生对自身学习情况的判断。后续可结合具体任务，请学生说明哪些环节能够独立完成、哪些环节仍需示范。";
  if (survey.responseRate === null)
    return learning
      ? learning + "\n" + followUp
      : "尚无可对应课程目标的学生自评。";
  const positive = survey.dimensions.filter(
    (item) => item.count > 0 && item.title && item.mean >= 4,
  );
  const needsAttention = survey.dimensions.filter(
    (item) => item.count > 0 && item.title && item.mean < 3,
  );
  const comments = [
    learning,
    positive.length
      ? `问卷中，学生对${positive.map((item) => item.title).join("、")}的评价较好。`
      : "",
    needsAttention.length
      ? `学生对${needsAttention.map((item) => item.title).join("、")}的评价偏低，后续教学需要重视这些方面的意见。`
      : "",
    survey.themes.length
      ? `学生反馈涉及${survey.themes
          .slice(0, 3)
          .map((item) => item.label)
          .join("、")}。`
      : "",
  ].filter(Boolean);
  const overall = survey.overallMean;
  const conclusion =
    overall === null
      ? learning
        ? followUp
        : ""
      : overall >= 4
        ? "总体上，参与问卷的学生对本课程评价良好。可结合学生提到的学习内容设置综合练习，让学生在新的任务中检验自己的理解，并说明需要进一步支持的环节。"
        : overall >= 3
          ? "总体上，参与问卷的学生对本课程评价尚可，教学内容与学习支持仍有改进空间。"
          : "总体上，参与问卷的学生对本课程评价偏低，需要进一步了解学习中的困难，调整教学安排。";
  const paragraphs = [comments.join(""), conclusion].filter(Boolean);
  return paragraphs.join("\n") || "问卷已纳入，但未包含可归纳的评价内容。";
}

export function buildDeterministicNarrative(
  source: QualityReportSourceSnapshot,
  stats: QualityReportStatistics,
) {
  const ranked = stats.componentMeans
    .filter((item) => item.mean !== null)
    .sort((left, right) => (left.mean ?? 0) - (right.mean ?? 0));
  const weakest = ranked[0];
  const strongest = ranked[ranked.length - 1];
  const hasDifference = weakest && strongest && weakest.mean !== strongest.mean;
  const evaluated = stats.outcomes.filter(
    (item) => item.attainmentIndex !== null && item.threshold !== null,
  );
  const below = evaluated.filter(
    (item) => (item.attainmentIndex ?? 0) < (item.threshold ?? 0),
  );
  const label = (item: { code: string }) =>
    `课程目标${source.outcomes.findIndex((outcome) => outcome.code === item.code) + 1}`;
  const outcomeAnalysis = outcomeOverview(stats.outcomes);
  const peakCount = Math.max(
    0,
    ...stats.distribution.map((bucket) => bucket.count),
  );
  const peaks = stats.distribution.filter(
    (bucket) => bucket.count === peakCount,
  );
  const peakLabel = peaks
    .map((bucket) =>
      bucket.label === "<60" ? "60分以下" : bucket.label + "分",
    )
    .join("、");
  const distribution =
    peakCount && peaks.length < stats.distribution.length
      ? `${peakLabel}${peaks.length > 1 ? "各有" : "有"}${peakCount}人，${peaks.length > 1 ? "各" : ""}占${((peaks[0]?.ratio ?? 0) * 100).toFixed(2)}%。`
      : "";
  const borderline =
    stats.distribution.find((bucket) => bucket.label === "60-69")?.count ?? 0;
  const failed =
    stats.distribution.find((bucket) => bucket.label === "<60")?.count ?? 0;
  const support = [
    failed ? `${failed}名未及格学生` : "",
    borderline ? `${borderline}名处于60至69分段的学生` : "",
  ]
    .filter(Boolean)
    .join("和");
  const gradeAnalysis =
    stats.mean === null
      ? "成绩分析待补充。"
      : [
          buildGradeDistributionSummary(stats),
          distribution,
          hasDifference &&
          Math.abs(Number(strongest.mean) - Number(weakest.mean)) >= 1
            ? `“${strongest.name}”平均为${strongest.mean?.toFixed(2)}分，“${weakest.name}”平均为${weakest.mean?.toFixed(2)}分。可选取两项考核中要求相近的任务，对照学生的作答步骤，检查差异主要出现在哪个环节。`
            : "",
          support
            ? `针对${support}，可先用短题检查基础概念，再结合错题进行分步讲解，并用同类题复测。`
            : "",
          "后续可将基础练习改编为综合任务，让学生独立选择方法、说明依据并检验结果，根据完成过程判断能否将所学知识迁移到新情境。",
        ].join("");
  const outcomeDetails = stats.outcomes.map((item) => ({
    code: item.code,
    analysis: outcomeDetail(item, label(item)),
  }));
  const studentEvaluation = buildStudentEvaluation(source, stats);
  const assessments = source.syllabus?.assessments;
  const standalone = source.sourceReference.standalone === true;
  const assessmentMatches =
    assessments?.length === source.components.length &&
    assessments.every((assessment) =>
      source.components.some(
        (component) =>
          component.code === assessment.code &&
          component.name === assessment.name &&
          Math.abs(component.weight - assessment.weight) < 0.000001,
      ),
    );
  const mapped =
    source.outcomes.length > 0 &&
    source.outcomes.every(
      (outcome) => (outcome.componentAllocations?.length ?? 0) > 0,
    );
  const comparable =
    source.survey && !source.survey.isSuppressed
      ? stats.outcomes.filter(
          (item) =>
            item.attainmentIndex !== null && item.surveyNormalized !== null,
        )
      : [];
  const comparison = comparable.length
    ? comparable
        .map(
          (item) =>
            `${label(item)}客观达成度${item.attainmentIndex?.toFixed(2)}、学生自评${item.surveyNormalized?.toFixed(2)}`,
        )
        .join("；") +
      "。自评反映学生的学习感受，应结合目标要求与具体作答解释差异，不能直接视为客观掌握水平。"
    : source.survey?.isSuppressed
      ? "问卷反馈较少，暂不开展目标达成与学生评价的比较。"
      : source.survey?.responseRate === null
        ? "已录入问卷达成度，尚缺可用于对照的客观达成度。"
        : "尚无可对应课程目标的学生评价，需补充后比较学习表现与学生感受。";
  const practiceGoal = evaluated.find((item) =>
    /综合运用|实际问题|模块开发|工程实践/u.test(item.description ?? ""),
  );
  const practiceSummary = practiceGoal
    ? `围绕${label(practiceGoal)}，可将基础知识的考查延伸到实际问题，重点观察学生能否独立分析任务、选择方法并检验结果。`
    : "";
  const summary = [
    `教学内容与授课方式：${source.syllabus?.teachingContent?.length ? `${standalone ? "教师提供的教学内容包括" : "正式大纲涵盖"}${source.syllabus.teachingContent.slice(0, 3).join("、")}等内容。` : standalone ? "教学内容待教师补充，并核对其对课程目标的覆盖。" : "需结合正式大纲核对教学内容对课程目标的覆盖。"}${evaluated.length ? "目标评价可用于判断整体学习要求的落实情况；" : "当前目标达成资料尚不完整；"}实际授课方式及其支撑效果仍需教师结合教学实施情况核实。`,
    `考核与评分标准：${standalone ? "考核项目及权重由教师在本次报告中确认。" : assessments?.length ? (assessmentMatches ? "当前考核项目及权重与正式大纲一致。" : "当前考核项目或权重与正式大纲存在差异，需核对后说明。") : "尚缺正式大纲考核信息，不能确认考核一致性。"}${mapped ? "已配置考核项目与课程目标的对应关系。" : "考核与课程目标的对应关系需进一步核实。"}评分标准是否明确、合理，需教师结合实际评分细则与执行情况确认。`,
    `课程目标达成：${evaluated.length ? `已评价${evaluated.length}项目标，其中${evaluated.length - below.length}项达到期望值。` : "课程目标达成情况待补充。"}${hasDifference ? `“${weakest.name}”环节表现相对薄弱，宜结合目标要求检查相关学习困难。` : "后续应结合目标对应的作答情况开展巩固与反馈。"}`,
    ...(practiceSummary ? [practiceSummary] : []),
    `达成情况与学生评价比较：${comparison}`,
  ];
  const measures =
    stats.mean === null && !evaluated.length
      ? []
      : [
          hasDifference
            ? `针对“${weakest.name}”环节，整理学生作答中的典型问题，安排专题讲评和由易到难的练习。讲评后让学生独立订正，并及时反馈仍未解决的问题。`
            : "结合学生作答中的典型问题安排讲评，将基础练习与综合任务衔接，帮助学生在独立完成任务的过程中巩固课程知识。",
          below.length
            ? `围绕${below.map(label).join("、")}对应的学习内容，细化练习步骤，增加示范与独立练习的衔接，帮助学生逐步达到课程要求。`
            : "结合课程目标设计递进任务，在基础练习之后增加知识综合运用的机会，并根据学生完成情况调整讲解重点。",
          "根据学生不同的学习基础提供分层练习和答疑辅导，及时回应学习中的疑问，帮助学生形成适合自己的学习方法。",
        ];
  return normalizeQualityReportNarrative(
    {
      gradeComposition: buildGradeComposition(
        source.syllabus?.assessments ?? source.components,
      ),
      gradeAnalysis,
      outcomeAnalysis,
      outcomeDetails,
      studentEvaluation,
      courseSummary: summary.length
        ? summary.map((text, index) => `${index + 1}. ${text}`).join("\n")
        : "课程总结待补充。",
      improvementMeasures: measures.length
        ? measures.map((text, index) => `${index + 1}. ${text}`).join("\n")
        : "持续改进措施待补充。",
    },
    source.outcomes,
  );
}
