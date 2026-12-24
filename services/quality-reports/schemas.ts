import { GradeValueStatus, QualityReportSourceType } from "@prisma/client";
import { z } from "zod";
import { QualityReportOperationError } from "./errors";
import {
  templateSelectionShape,
  templateSnapshotSchema,
} from "./template-schema";

import { manualSurveySchema, surveyAttainmentSchema } from "./manual-survey";

const surveyColumn = z.string().trim().min(1).max(300);

export const reportSurveyMappingSchema = z
  .object({
    responseCount: z.number().int().nonnegative(),
    eligibleCount: z.number().int().positive(),
    kindColumn: surveyColumn,
    codeColumn: surveyColumn.optional(),
    titleColumn: surveyColumn,
    countColumn: surveyColumn,
    meanColumn: surveyColumn,
  })
  .strict()
  .refine((value) => value.responseCount <= value.eligibleCount, {
    message: "问卷有效回答数不能超过应答人数。",
  });

const historicalValues = z
  .array(
    z
      .object({
        code: z.string().trim().min(1).max(100),
        average: z.number().min(0).max(1),
        survey: surveyAttainmentSchema.optional(),
      })
      .strict(),
  )
  .max(100)
  .refine((rows) => new Set(rows.map((r) => r.code)).size === rows.length);
const historyNotes = {
  problem: z.string().trim().max(3000),
  plan: z.string().trim().max(3000).optional(),
  result: z.string().trim().max(1000).optional(),
  action: z.string().trim().max(3000),
};
export const historyReportIdSchema = z.string().cuid();
export const historySelectionSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("PLATFORM"),
      reportId: historyReportIdSchema,
      ...historyNotes,
    })
    .strict(),
  z
    .object({
      mode: z.literal("UPLOAD"),
      term: z.string().trim().min(1).max(50),
      values: historicalValues,
      ...historyNotes,
    })
    .strict(),
]);
export type HistorySelection = z.infer<typeof historySelectionSchema>;
const surveySelection = z
  .discriminatedUnion("mode", [
    z.object({ mode: z.literal("NONE") }).strict(),
    z.object({ mode: z.literal("MANUAL"), data: manualSurveySchema }).strict(),
    z
      .object({ mode: z.literal("PLATFORM"), surveyId: z.string().cuid() })
      .strict(),
    z
      .object({ mode: z.literal("UPLOAD"), mapping: reportSurveyMappingSchema })
      .strict(),
  ])
  .optional();

export const qualityReportPlatformInputSchema = z
  .object({
    sourceType: z.literal(QualityReportSourceType.PLATFORM),
    ...templateSelectionShape,
    surveySelection,
    historySelection: historySelectionSchema.optional(),
    gradebookId: z.string().cuid(),
    expectedPublicationId: z.string().cuid().nullable().optional(),
    useDraftSnapshot: z.boolean().optional(),
    outcomeAttainmentRunId: z.string().cuid().optional(),
    courseNature: z.string().trim().max(50).default(""),
    credits: z.coerce.number().min(0).max(20).default(0),
    majorClass: z.string().trim().max(200).default(""),
    college: z.string().trim().max(200).default(""),
    major: z.string().trim().max(200).default(""),
    teachingMethodDetails: z.string().trim().max(2000).default(""),
    scoringCriteria: z.string().trim().max(2000).default(""),
    /** 成绩与模板完全相同也强制新建一版，用于改过模板/规则后重新出报告。 */
    regenerate: z.boolean().default(false),
  })
  .strict();

const confirmedPlatformRequest = qualityReportPlatformInputSchema
  .extend({
    confirmed: z.literal(true),
  })
  .superRefine((value, context) => {
    if (!value.expectedPublicationId && !value.useDraftSnapshot) {
      context.addIssue({
        code: "custom",
        path: ["expectedPublicationId"],
        message: "请核对形成性评价数据发布版本或确认按草稿形成性评价数据生成。",
      });
    }
  });

export function parseConfirmedPlatformRequest(input: unknown) {
  const result = confirmedPlatformRequest.safeParse(input);
  if (!result.success) {
    const fields = result.error.flatten().fieldErrors;
    if (fields.confirmed)
      throw new QualityReportOperationError("请先勾选确认已核对本班形成性评价数据。");
    if (fields.expectedPublicationId)
      throw new QualityReportOperationError(
        "请返回上一步重新核对形成性评价数据发布版本。",
      );
    throw new QualityReportOperationError(
      "报告设置无效，请检查课程信息、历史报告、问卷和模板设置。",
    );
  }
  // Confirmation belongs to the request, not the grade snapshot.
  const { confirmed: _confirmed, ...settings } = result.data;
  return settings;
}

export const qualityReportUploadMetadataSchema = z
  .object({
    sourceType: z.literal(QualityReportSourceType.UPLOAD),
    ...templateSelectionShape,
    surveySelection,
    historySelection: historySelectionSchema.optional(),
    classroomId: z.string().cuid().optional(),
    courseNature: z.string().trim().max(50).default(""),
    credits: z.coerce.number().min(0).max(20).default(0),
    majorClass: z.string().trim().max(200).default(""),
    college: z.string().trim().max(200).default(""),
    major: z.string().trim().max(200).default(""),
    teachingMethodDetails: z.string().trim().max(2000).default(""),
    scoringCriteria: z.string().trim().max(2000).default(""),
    /** 同平台路径：跳过「相同输入已生成过」的复用，直接新建一版。 */
    regenerate: z.boolean().default(false),
  })
  .strict();

export const reportComponentSchema = z.object({
  id: z.string().optional(),
  code: z.string().min(1).max(100),
  name: z.string().min(1).max(300),
  weight: z.number().min(0).max(1),
});

export const reportStudentSchema = z.object({
  studentId: z.string().nullable(),
  studentNo: z.string().min(1).max(100),
  displayName: z.string().min(1).max(100),
  status: z.nativeEnum(GradeValueStatus),
  componentScores: z.record(z.number().min(0).max(100).nullable()),
  componentStatuses: z.record(z.string()).optional(),
  totalScoreOverridden: z.boolean().optional(),
  totalScore: z.number().min(0).max(100).nullable(),
});

const scoredSurveySnapshot = z.object({
  surveyId: z.string().cuid().nullable(),
  title: z.string(),
  mode: z.enum(["IDENTIFIED", "ANONYMOUS"]),
  summaryRevisionId: z.string().cuid().nullable(),
  summaryRevisionNumber: z.number().int().positive(),
  responseCount: z.number().int().nonnegative(),
  eligibleCount: z.number().int().nonnegative(),
  responseRate: z.number().min(0).max(1),
  minSampleSize: z.number().int().positive(),
  isSuppressed: z.boolean(),
  overallMean: z.number().min(1).max(5).nullable(),
  outcomes: z.array(
    z.object({
      code: z.string(),
      title: z.string().nullable(),
      count: z.number().int().nonnegative(),
      mean: z.number().min(1).max(5),
    }),
  ),
  dimensions: z.array(
    z.object({
      code: z.string(),
      title: z.string().nullable(),
      count: z.number().int().nonnegative(),
      mean: z.number().min(1).max(5),
    }),
  ),
  themes: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int().positive(),
    }),
  ),
  themeNarrative: z.string(),
  ruleVersion: z.string(),
});
const attainmentSurveySnapshot = scoredSurveySnapshot.extend({
  ruleVersion: z.literal("manual-attainment-v1"),
  responseCount: z.null(),
  eligibleCount: z.null(),
  responseRate: z.null(),
  overallMean: z.null(),
  isSuppressed: z.literal(false),
  outcomes: z
    .array(
      z.object({
        code: z.string(),
        title: z.string(),
        attainment: surveyAttainmentSchema,
        mean: z.null(),
        count: z.null(),
      }),
    )
    .min(1),
});
export const qualityReportSurveySnapshotSchema = z
  .union([scoredSurveySnapshot, attainmentSurveySnapshot])
  .nullable();

export const qualityReportSourceSnapshotSchema = z.object({
  history: z
    .object({
      reportId: z.string().cuid().optional(),
      term: z.string(),
      values: historicalValues,
      ...historyNotes,
    })
    .optional(),
  course: z.object({
    id: z.string().cuid().nullable(),
    name: z.string(),
    courseNo: z.string(),
    term: z.string(),
    teacherName: z.string(),
    courseNature: z.string(),
    credits: z.number(),
    majorClass: z.string(),
    college: z.string(),
    major: z.string(),
    teachingMethodDetails: z.string().default(""),
    scoringCriteria: z.string().default(""),
  }),
  classroom: z.object({ id: z.string().nullable(), name: z.string() }),
  reportTemplate: templateSnapshotSchema.optional(),
  sourceType: z.nativeEnum(QualityReportSourceType),
  components: z.array(reportComponentSchema).min(1).max(30),
  students: z.array(reportStudentSchema).min(1).max(2000),
  outcomes: z.array(
    z.object({
      code: z.string(),
      title: z.string(),
      description: z.string().nullable().optional(),
      threshold: z.number().nullable(),
      attainmentIndex: z.number().nullable(),
      participantCount: z.number().int().nonnegative(),
      componentAllocations: z
        .array(
          z.object({
            componentCode: z.string().min(1).max(100),
            allocationRate: z.number().min(0).max(1),
          }),
        )
        .optional(),
      studentScores: z.array(z.number()).max(2000).optional(),
      studentScoresById: z.record(z.string(), z.number()).optional(),
      studentScoresByNo: z.record(z.string(), z.number()).optional(),
    }),
  ),
  attendance: z.object({
    sessionCount: z.number().int().nonnegative(),
    presentRate: z.number().min(0).max(1).nullable(),
  }),
  survey: qualityReportSurveySnapshotSchema.default(null),
  syllabus: z
    .object({
      publishedStructureId: z.string().cuid().nullable(),
      versionNumber: z.number().int().positive(),
      courseName: z.string().nullable(),
      courseCategory: z.string().nullable(),
      courseNature: z.string().nullable(),
      credits: z.number().nullable(),
      teachingCollege: z.string().nullable(),
      applicableMajors: z.string().nullable(),
      objectiveCount: z.number().int().nonnegative(),
      assessmentCount: z.number().int().nonnegative(),
      assessments: z.array(reportComponentSchema).max(100).optional(),
      teachingContent: z.array(z.string()).max(200).optional(),
      assessmentDescriptions: z.array(z.string()).max(100).optional(),
    })
    .nullable()
    .optional(),
  sourceReference: z.record(z.unknown()),
});

export type QualityReportSourceSnapshot = z.infer<
  typeof qualityReportSourceSnapshotSchema
>;

export const qualityReportNarrativeSchema = z
  .object({
    gradeAnalysis: z.string().trim().min(1).max(3000),
    outcomeAnalysis: z.string().trim().min(1).max(3000),
    outcomeDetails: z
      .array(
        z.object({
          code: z.string().trim().min(1).max(100),
          analysis: z.string().trim().min(1).max(3000),
        }),
      )
      .max(30),
    studentEvaluation: z.string().trim().min(1).max(3000),
    courseSummary: z.string().trim().min(1).max(3000),
    improvementMeasures: z.string().trim().min(1).max(18000),
  })
  .strict();

export const qualityReportReviewSchema = qualityReportNarrativeSchema
  .extend({
    reviewComment: z.string().trim().max(1000).default(""),
  })
  .strict();

export const qualityReportAuditIssueSchema = z
  .object({
    code: z.string().min(1).max(100),
    severity: z.enum(["ERROR", "WARNING", "INFO"]),
    category: z.enum([
      "SYLLABUS",
      "COURSE_METADATA",
      "ASSESSMENT",
      "OUTCOME_ATTAINMENT",
      "SURVEY",
      "ATTENDANCE",
      "AI_NARRATIVE",
    ]),
    title: z.string().min(1).max(200),
    message: z.string().min(1).max(1_000),
    action: z.string().min(1).max(1_000),
    relatedFields: z.array(z.string().min(1).max(200)).max(20),
  })
  .strict();

export const qualityReportAuditSchema = z
  .object({
    ruleVersion: z.string().min(1).max(100),
    status: z.enum(["READY", "NEEDS_REVIEW", "INCOMPLETE"]),
    issues: z.array(qualityReportAuditIssueSchema).max(100),
    counts: z.object({
      errors: z.number().int().nonnegative(),
      warnings: z.number().int().nonnegative(),
      info: z.number().int().nonnegative(),
    }),
  })
  .strict();

export type QualityReportAudit = z.infer<typeof qualityReportAuditSchema>;

export interface QualityReportAIInput {
  comparison?: {
    previousIssues: string;
    previousPlan: string;
    implementation: string;
    observations: string;
    outcomes: Array<{
      displayName: string;
      previous: number;
      current: number;
      change: number;
    }>;
  };
  course: {
    name: string;
    courseNo: string;
    term: string;
    teachingMethodDetails?: string;
    scoringCriteria?: string;
  };
  statistics: {
    participantCount: number;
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
    outcomes: Array<{
      code: string;
      displayName?: string;
      title: string;
      description: string | null;
      threshold: number | null;
      attainmentIndex: number | null;
      participantCount: number;
      componentAllocations: Array<{
        componentCode: string;
        allocationRate: number;
      }>;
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
    }>;
    attendance: { sessionCount: number; presentRate: number | null };
  };
  syllabus?: QualityReportSourceSnapshot["syllabus"];
  survey: QualityReportSourceSnapshot["survey"];
  dataAvailability: {
    publishedSyllabus: boolean;
    outcomeAttainmentCount: number;
    outcomeCount: number;
    surveyAvailable: boolean;
    attendanceAvailable: boolean;
  };
  deterministicBaseline: z.infer<typeof qualityReportNarrativeSchema>;
}
