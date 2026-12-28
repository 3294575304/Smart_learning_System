import type { z } from "zod";

import type { qualityReportNarrativeSchema } from "@/services/quality-reports/schemas";
import type { QualityReportStatistics } from "@/services/quality-reports/calculation";

type Narrative = z.infer<typeof qualityReportNarrativeSchema>;

/** 分数段保留在统计图表中，避免在分析和历史改进建议中重复强调。 */
export function describesGradeBands(text: string) {
  return /分数段|[高中低\d]分段|及格边缘|临界及格|[6-9]\d分?[-－—–~～至到](?:[6-9]\d|100)分/u.test(
    text.replace(/\s+/gu, ""),
  );
}

/** 生成的报告只陈述已知结论，避免把旧报告中的调查任务带入新一轮。 */
export function hasUnresolvedAnalysis(text: string) {
  const draft = text.replace(/\s+/gu, "");
  return (
    /(?:待|需|需要)(?:教师|授课教师)?(?:补充|核实|核查|核对|确认|查明|调查|了解)/u.test(
      draft,
    ) ||
    /进一步(?:了解|核实|核查|核对|调查|分析|判断|查明|确认|探究|观察|验证)/u.test(
      draft,
    ) ||
    /(?:需|需要|须|应|可|建议)(?:结合|通过|根据|对照|查阅|参考)[^。！？；]{0,48}(?:了解|核实|核查|核对|查明|判断|确认|分析|探究)/u.test(
      draft,
    ) ||
    /可能(?:是|与|因|由|在|存在|集中|反映|说明|表明|源于|涉及|导致|受)|或许|推测|有可能|疑似/u.test(
      draft,
    )
  );
}

export function buildGradeDistributionSummary(stats: QualityReportStatistics) {
  if (
    stats.mean === null ||
    stats.passRate === null ||
    stats.excellentRate === null
  )
    return "本次无可统计的总评成绩。";
  const failed = stats.distribution.find((item) => item.label === "<60");
  const result = failed?.count
    ? `共${failed.count}名学生不及格，不及格率${(failed.ratio * 100).toFixed(2)}%`
    : "无不及格学生";
  return `班级总评平均分为${stats.mean.toFixed(2)}分，及格率${(stats.passRate * 100).toFixed(2)}%，优秀率${(stats.excellentRate * 100).toFixed(2)}%，${result}。`;
}

/** Preserve the officially confirmed assessment names and frozen weights. */
export function buildGradeComposition(
  components: ReadonlyArray<{ name: string; weight: number }>,
) {
  return components
    .map(({ name, weight }) => `${name} ${Number((weight * 100).toFixed(2))}%`)
    .join(" + ");
}

export function normalizeReportWording(text: string) {
  // “表达标准”等词中的“达标”并非对目标达成情况的判断。
  return text.replace(/意味着/gu, "表明").replace(/达标(?!准)/gu, "达成");
}

/** Display numbering follows the frozen syllabus order; relationship codes stay intact. */
export function normalizeQualityReportNarrative<T extends Narrative>(
  narrative: T,
  outcomes: ReadonlyArray<{ code: string }>,
  { reviewed = false } = {},
): T {
  const labels = new Map(
    outcomes.map((outcome, index) => [outcome.code.toUpperCase(), index + 1]),
  );
  const display = (text: string) =>
    (reviewed ? text : normalizeReportWording(text)).replace(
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
