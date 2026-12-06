import type { z } from "zod";

import type { qualityReportNarrativeSchema } from "@/services/quality-reports/schemas";
import type { QualityReportStatistics } from "@/services/quality-reports/calculation";

type Narrative = z.infer<typeof qualityReportNarrativeSchema>;

export function buildGradeDistributionSummary(stats: QualityReportStatistics) {
  if (
    stats.mean === null ||
    stats.passRate === null ||
    stats.excellentRate === null
  )
    return "成绩分布情况待补充。";
  const low = stats.distribution.find((item) => item.label === "<60");
  const lowRate = low?.ratio ?? 0;
  const occupied = stats.distribution.filter((item) => item.count > 0);
  const spread =
    occupied.length >= 3 &&
    !stats.distribution.some((item) => item.ratio >= 0.7);
  const distribution = spread
    ? "成绩分布较分散"
    : occupied.length === 1
      ? `成绩集中在${occupied[0]?.label}分段`
      : "成绩分布见上表";
  return `班级总评平均分${stats.mean.toFixed(2)}分，及格率${(stats.passRate * 100).toFixed(2)}%，优秀率${(stats.excellentRate * 100).toFixed(2)}%，不及格率${(lowRate * 100).toFixed(2)}%，${distribution}，${lowRate > 0 ? "低分段需重点关注" : "暂无不及格学生"}。`;
}

/** Preserve the officially confirmed assessment names and frozen weights. */
export function buildGradeComposition(
  components: ReadonlyArray<{ name: string; weight: number }>,
) {
  return components
    .map(({ name, weight }) => `${name} ${Number((weight * 100).toFixed(2))}%`)
    .join(" + ");
}

/** Display numbering follows the frozen syllabus order; relationship codes stay intact. */
export function normalizeQualityReportNarrative<T extends Narrative>(
  narrative: T,
  outcomes: ReadonlyArray<{ code: string }>,
): T {
  const labels = new Map(
    outcomes.map((outcome, index) => [outcome.code.toUpperCase(), index + 1]),
  );
  const display = (text: string) =>
    text.replace(
      /(?:课程目标\s*|目标\s*)?\bOBJ\s*[-‐‑–—－]\s*(\d+)\b/giu,
      (_match, number: string) =>
        `课程目标${labels.get(`OBJ-${number}`) ?? Number(number)}`,
    );
  return {
    ...narrative,
    gradeAnalysis: display(narrative.gradeAnalysis),
    outcomeAnalysis: display(narrative.outcomeAnalysis),
    outcomeDetails: narrative.outcomeDetails.map((detail) => ({
      ...detail,
      analysis: display(detail.analysis),
    })),
    studentEvaluation: display(narrative.studentEvaluation),
    courseSummary: display(narrative.courseSummary),
    improvementMeasures: display(narrative.improvementMeasures),
  };
}
