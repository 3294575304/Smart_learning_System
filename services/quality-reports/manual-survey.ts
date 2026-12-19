import { z } from "zod";
import { COURSE_SURVEY_MIN_SAMPLE_SIZE } from "@/services/course-surveys/constants";
import { QualityReportOperationError } from "./errors";

export const surveyAttainmentSchema = z.number().min(0).max(1);
export const manualSurveySchema = z
  .object({
    outcomes: z
      .array(
        z
          .object({
            code: z.string().min(1),
            attainment: surveyAttainmentSchema,
          })
          .strict(),
      )
      .min(1),
  })
  .strict()
  .refine(
    (v) => new Set(v.outcomes.map((o) => o.code)).size === v.outcomes.length,
    "课程目标编码重复。",
  );

export type SurveyTarget = { code: string; title: string };

export function manualSurveySnapshot(
  data: z.output<typeof manualSurveySchema>,
  targets: SurveyTarget[],
) {
  const attainments = new Map(
    data.outcomes.map((row) => [row.code, row.attainment]),
  );
  if (
    attainments.size !== targets.length ||
    new Set(targets.map((t) => t.code)).size !== targets.length
  )
    throw new QualityReportOperationError(
      "问卷与课程目标不一致，请刷新后重新填写。",
    );
  const outcomes = targets.map(({ code, title }) => {
    const attainment = attainments.get(code);
    if (attainment === undefined)
      throw new QualityReportOperationError(
        "问卷目标编码与当前课程目标不一致，请刷新后重新填写。",
      );
    return { code, title, attainment, mean: null, count: null };
  });
  return {
    surveyId: null,
    title: "手动填写的课程目标问卷达成度",
    mode: "ANONYMOUS" as const,
    summaryRevisionId: null,
    summaryRevisionNumber: 1,
    responseCount: null,
    eligibleCount: null,
    responseRate: null,
    minSampleSize: COURSE_SURVEY_MIN_SAMPLE_SIZE,
    isSuppressed: false as const,
    overallMean: null,
    outcomes,
    dimensions: [],
    themes: [],
    themeNarrative: "未收集开放题反馈。",
    ruleVersion: "manual-attainment-v1" as const,
  };
}
