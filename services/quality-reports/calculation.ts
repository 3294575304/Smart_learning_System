import { outcomeDetail, outcomeOverview } from "./outcome-overview";
import { gradeDistribution, reportTotal } from "./grade-summary";
import { GradeValueStatus } from "@prisma/client";

import type { QualityReportSourceSnapshot } from "@/services/quality-reports/schemas";
import { calculateReportOutcomeScores } from "./outcome-calculation";
import {
  buildGradeDistributionSummary,
  buildGradeComposition,
  hasUnresolvedAnalysis,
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
  // 报告图表和核对侧栏统一按四舍五入后的总评统计。
  const scores = included.map((student) => reportTotal(student.totalScore!));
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
      ? `从学生自评看，学生对${subjects(high)}相对更有把握。相比之下，${subjects(low)}的自评较低，学生对独立完成这类任务的把握相对有限。`
      : feedback.length > 1
        ? `学生对${feedback
            .slice(0, 3)
            .map((item) => "“" + item.label + "”")
            .join("、")}等学习任务的自我评价较为接近，未表现出明显的强弱差异。`
        : `本次学生自评主要涉及${subjects(high)}。`;
  const followUp = contrast
    ? "总体上，学生对各项学习要求的信心并不均衡，自评相对较低的内容是学生感到把握不足的方面。"
    : "总体上，问卷反映了学生对自身学习情况的判断。";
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
      ? `学生对${needsAttention.map((item) => item.title).join("、")}的评价偏低。`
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
        ? "总体上，参与问卷的学生对本课程评价良好。"
        : overall >= 3
          ? "总体上，参与问卷的学生对本课程评价尚可，教学内容与学习支持仍有改进空间。"
          : "总体上，参与问卷的学生对本课程评价偏低。";
  const paragraphs = [comments.join(""), conclusion].filter(Boolean);
  return paragraphs.join("\n") || "问卷已纳入，但未包含可归纳的评价内容。";
}

export function buildDeterministicNarrative(
  source: QualityReportSourceSnapshot,
  stats: QualityReportStatistics,
) {
  const ranked = stats.componentMeans
    .filter(
      (item): item is typeof item & { mean: number } => item.mean !== null,
    )
    .sort((left, right) => left.mean - right.mean);
  const weakest = ranked[0];
  const strongest = ranked[ranked.length - 1];
  const difference =
    weakest && strongest ? round(strongest.mean - weakest.mean) : 0;
  const hasDifference = difference >= 1;
  const evaluated = stats.outcomes.filter(
    (item) => item.attainmentIndex !== null && item.threshold !== null,
  );
  const below = evaluated.filter(
    (item) => (item.attainmentIndex ?? 0) < (item.threshold ?? 0),
  );
  const label = (item: { code: string }) =>
    `课程目标${source.outcomes.findIndex((outcome) => outcome.code === item.code) + 1}`;
  const outcomeAnalysis = outcomeOverview(stats.outcomes);
  const gradeSentences = [buildGradeDistributionSummary(stats)];
  const bands = stats.distribution
    .filter((b) => b.label !== "<60" && b.count > 0)
    .sort((a, b) => b.count - a.count);
  if (stats.participantCount >= 10 && bands.length && stats.mean !== null) {
    const top = bands.filter((b) => b.count === bands[0].count);
    const labels = top.map((b) => b.label + "分").join("、");
    const share = (top[0].ratio * 100).toFixed(2);
    gradeSentences.push(
      `全班共有${stats.participantCount}人成绩计入统计。及格学生中，${labels}${top.length > 1 ? "人数并列最多，各有" : "人数最多，有"}${top[0].count}人，${top.length > 1 ? "各" : ""}占全班计分人数的${share}%。`,
    );
    const above = bands
      .filter((b) => ["80-89", "90-100"].includes(b.label))
      .reduce((sum, b) => sum + b.count, 0);
    if (bands.length > 1 && above > 0 && above < stats.participantCount)
      gradeSentences.push(
        `总评达到80分的有${above}人，占${((above * 100) / stats.participantCount).toFixed(2)}%，其余${stats.participantCount - above}人的总评低于80分。`,
      );
  }
  if (hasDifference)
    gradeSentences.push(
      `全班“${strongest.name}”平均分为${strongest.mean.toFixed(2)}分，“${weakest.name}”平均分为${weakest.mean.toFixed(2)}分，后者低${difference.toFixed(2)}分。`,
    );
  if (stats.participantCount >= 10 && ranked.length && bands.length) {
    const main = [...ranked].sort((a, b) => b.weight - a.weight)[0];
    if (main.weight > 0)
      gradeSentences.push(
        `“${main.name}”占总评的${round(main.weight * 100)}%，按该项均分折算，平均贡献${(main.mean * main.weight).toFixed(2)}分。`,
      );
    if (ranked.length > 1)
      gradeSentences.push(
        hasDifference
          ? `分项均分反映的是全班在不同考核环节的整体表现，不能据此认定每位学生都在“${weakest.name}”上表现较弱。`
          : "各考核环节的均分相差不到1分，全班在各项考核中的平均表现接近。",
      );
  }
  const gradeAnalysis = gradeSentences.reduce(
    (text, s) => (text.length + s.length <= 380 ? text + s : text),
    "",
  );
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
  const direction = (sign: number) =>
    comparable
      .filter(
        (item) =>
          Math.sign(
            Math.round((item.surveyNormalized ?? 0) * 100) -
              Math.round((item.attainmentIndex ?? 0) * 100),
          ) === sign,
      )
      .map(label)
      .join("、");
  const higher = direction(1);
  const lower = direction(-1);
  const comparison = comparable.length
    ? "对照学生自评与考核结果，" +
      ([
        higher && `学生对${higher}的自评高于实际达成度`,
        lower && `${lower}的实际达成度高于学生自评`,
      ]
        .filter(Boolean)
        .join("，") || "各项可比目标的自评与实际达成度基本一致") +
      "。"
    : "";
  const topics =
    source.syllabus?.teachingContent
      ?.flatMap((line) => line.split(/[、，,；;]/u))
      .map((t) => t.trim())
      .filter(Boolean) ?? [];
  const content = topics.length
    ? `本学期课程${standalone ? "内容" : "大纲"}涵盖${topics.slice(0, 3).join("、")}等内容。`
    : "";
  const assessment =
    !standalone && assessments?.length
      ? assessmentMatches
        ? "考核项目及权重与正式大纲一致。"
        : "考核项目或权重与正式大纲存在差异。"
      : "";
  const attainment = evaluated.length
    ? below.length
      ? `${below.map(label).join("、")}的达成度低于期望值。`
      : `${evaluated.length === stats.outcomes.length ? "本课程各项目标" : "已评价的课程目标"}均达到期望值。`
    : "";
  const goalText = (item: QualityReportOutcomeStatistics) => {
    const clause = item.description?.split(/[。；;]/u)[0]?.trim();
    return clause && clause.length <= 80 ? clause : item.title;
  };
  const ordered = [...evaluated].sort(
    (a, b) => Number(a.attainmentIndex) - Number(b.attainmentIndex),
  );
  const lowest = ordered[0];
  const highest = ordered.at(-1);
  const tiedGoals = (value: number | null) =>
    ordered
      .filter(
        (item) =>
          Number(item.attainmentIndex).toFixed(2) === Number(value).toFixed(2),
      )
      .slice(0, 3)
      .map((item) => "“" + goalText(item) + "”")
      .join("、");
  const learning =
    lowest &&
    highest &&
    Number(lowest.attainmentIndex).toFixed(2) !==
      Number(highest.attainmentIndex).toFixed(2)
      ? `从学习成果看，学生在${tiedGoals(highest.attainmentIndex)}方面的表现相对突出。相比之下，${tiedGoals(lowest.attainmentIndex)}方面的表现相对较弱。`
      : lowest
        ? `本课程对学生的要求包括${ordered
            .slice(0, 3)
            .map((item) => "“" + goalText(item) + "”")
            .join("、")}。`
        : "";
  const material = (value: string | undefined) => {
    const sentence = value
      ?.split(/[。；\n]/u)
      .find((part) => part.trim().length > 0)
      ?.trim();
    return sentence &&
      sentence.length <= 160 &&
      !hasUnresolvedAnalysis(sentence) &&
      !/^(无|暂无)$/u.test(sentence)
      ? sentence + "。"
      : "";
  };
  const summary = [
    content + assessment + (mapped ? "课程考核覆盖了各项课程目标。" : ""),
    material(source.course.scoringCriteria),
    (attainment ||
      (stats.mean !== null ? buildGradeDistributionSummary(stats) : "")) +
      (hasDifference
        ? `从各环节的平均成绩看，学生在“${strongest.name}”中的表现优于“${weakest.name}”。`
        : ""),
    learning,
    material(source.course.teachingMethodDetails),
    comparison,
  ].filter(Boolean);
  const measures =
    stats.mean === null && !evaluated.length
      ? []
      : [
          hasDifference
            ? `针对“${weakest.name}”环节，整理学生作答中的典型问题，安排专题讲评和由易到难的练习。讲评后让学生独立订正，并及时反馈仍未解决的问题。`
            : "结合学生作答中的典型问题安排讲评，将基础练习与综合任务衔接，帮助学生在独立完成任务的过程中巩固课程知识。",
          below.length
            ? `围绕${below.slice(0, 3).map(goalText).join("、")}，细化练习步骤，增加示范与独立练习的衔接，帮助学生逐步达到课程要求。`
            : lowest
              ? `围绕“${goalText(lowest)}”设计递进任务，先让学生说明处理思路，再独立完成同类任务，结合两次表现反馈具体困难。`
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
        : "本次未形成课程学习成果评价。",
      improvementMeasures: measures.length
        ? measures.map((text, index) => `${index + 1}. ${text}`).join("\n")
        : "本次未列出具体改进措施。",
    },
    source.outcomes,
  );
}
