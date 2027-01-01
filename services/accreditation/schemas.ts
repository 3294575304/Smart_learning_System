import { z } from "zod";
import { cleanTeacherName } from "./course-source";
import type { Report } from "./calculation.mjs";

const id = z.string().trim().min(1).max(100);
export const querySchema = z
  .object({
    workspaceId: id.optional(),
    cycleId: id.optional(),
    teacherId: id.optional(),
    revealReason: z.string().trim().min(2).max(200).optional(),
  })
  .strict();
export const courseParamsSchema = z.object({ courseId: id });
const courseName = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((name) => !Object.hasOwn(Object.prototype, name), "课程名称无效");
const weight = z.number().finite().min(0).max(1);
const goal = z.object({
  id: z
    .string()
    .regex(/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,49}$/u)
    .refine((key) => !Object.hasOwn(Object.prototype, key)),
  name: z.string().trim().min(1).max(300),
});
export const reportObjectivesSchema = z
  .array(goal.extend({ alpha: weight.optional(), score: weight }))
  .min(1)
  .max(30);
const syllabusTarget = goal.extend({
  points: z.array(z.string().regex(/^\d+-\d+$/)).max(50),
  evidence: z.string().max(1000),
  originalId: goal.shape.id.optional(),
  originalCourse: courseName.optional(),
  originalFile: z.string().min(1).max(255).optional(),
});
export const syllabusEntry = z.object({
  course: courseName,
  file: z.string().min(1).max(255),
  targets: z.array(syllabusTarget).min(1).max(30),
  choices: z.array(z.object({
    pointId: z.string().regex(/^\d+-\d+$/),
    goalId: goal.shape.id,
  }).strict()).max(150).optional(),
});
export type SyllabusEntry = z.infer<typeof syllabusEntry>;
const requirementsSchema = z.array(z.string().min(1).max(300)).min(1).max(30);
const referenceReportSchema = z
  .array(z.object({
    id: z.number().int().min(1).max(30),
    name: z.string().trim().min(1).max(3000),
    value: weight,
  }))
  .min(1)
  .max(30)
  .refine(
    (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
    "原表 6 的毕业要求编号不能重复",
  );
export const planSchema = z.object({
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(100),
  source: z.string().max(500),
  planOriginal: z.object({
    id: z.string().uuid(),
    name: z.string().max(255).regex(/^[^/\\\r\n]+\.(pdf|docx?)$/i),
  }).optional(),
  threshold: weight,
  confirmed: z.boolean(),
  requirements: requirementsSchema,
  referenceReport: referenceReportSchema.optional(),
  points: z
    .array(
      z.object({
        id: z.string().regex(/^\d+-\d+$/),
        description: z.string().max(3000),
        page: z.number().int().optional(),
        supports: z
          .array(
            z.object({
              course: courseName,
              weight,
              originalWeight: weight.optional(),
              equalObjFallback: z.boolean().optional(),
              level: z.enum(["H", "M", "L", "待核对"]).optional(),
              page: z.number().int().optional(),
              goals: z.array(z.object({ id, weight })).max(30),
            }),
          )
          .min(1)
          .max(100),
      }),
    )
    .min(1)
    .max(150),
  courses: z
    .array(
      z.object({
        name: courseName,
        teacherId: z.string().max(100).default(""),
        sourceCourseId: z.string().max(100).optional(),
        teacher: z.string().max(100).default("").transform(cleanTeacherName),
        category: z.enum(["CORE", "PRACTICE", "PUBLIC"]).optional(),
        syllabusTargets: z.array(syllabusTarget).max(30).optional(),
        syllabusName: z.string().max(255).optional(),
        syllabusUploadedAt: z.string().max(64).optional(),
        syllabusSummary: z.string().max(1000).optional(),
        goals: z.array(goal).max(30),
      }),
    )
    .min(1)
    .max(500),
}).refine(
  (plan) => !plan.referenceReport?.some((row) => row.id > plan.requirements.length),
  "原表 6 的编号超出当前毕业要求范围",
);
export type Plan = z.infer<typeof planSchema>;
export interface Binding {
  gradebookIds: string[];
  goalMap: Record<string, string>;
}
export interface Collaboration {
  id: string;
  collegeId: string;
  course: string;
  by: string;
  reason: string;
  at: string;
  status: "待本院确认" | "待审批" | "已通过" | "已退回" | "已撤销";
  signature: string;
  homeConfirmedBy?: string;
  homeConfirmedAt?: string;
  decision?: string;
  reviewer?: string;
  decidedAt?: string;
  teacherId?: string;
  sourceCourseId?: string;
  sourceName?: string;
  classroomIds?: string[];
  classroomNames?: string[];
}
export interface ExceptionRow {
  key: string;
  course: string;
  classroom: string;
  person: string;
  issues: string[];
}
const returnIssue = z.object({
  step: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  pointId: z.string().regex(/^\d+-\d+$/).optional(),
  course: courseName.optional(),
  reason: z.string().trim().min(2).max(300),
});
export type ReturnIssue = z.infer<typeof returnIssue>;
export type CorrectionResponse = {
  index: number;
  status: "已保存" | "已说明";
  reason?: string;
  by: string;
  at: string;
};

export interface Cycle {
  courseNameReviews?: import("./course-name-actions").NameReviewRecord[];
  // 已恢复编辑的批次启用成绩保留。空数组表示全部成绩已匹配。
  retainedResults?: {
    course: string;
    goals: Plan["courses"][number]["goals"];
    scores: Record<string, number | null>;
    submitted: string | null;
    author?: string;
  }[];
  collaborations?: Collaboration[];
  checks?: Record<
    string,
    { by: string; at: string; reason: string; confirmed: boolean }
  >;
  exceptions?: ExceptionRow[];
  id: string;
  name: string;
  planVersion?: string;
  copiedFromCycleId?: string;
  updatedAt?: string;
  plan?: Plan;
  planApproval?: State["approval"];
  locked: boolean;
  scores: Record<string, Record<string, number | null>>;
  submitted: Record<string, string | null>;
  bindings: Record<string, Binding>;
  cohort?: {
    course: string;
    className: string;
    term: string;
    count: number;
    goals: { code: string; participants: number; value: string | null }[];
  }[];
  reviews?: Record<
    string,
    { status: "通过" | "退回"; by: string; reason: string; stamp: string }
  >;
  authors?: Record<string, string>;
  phase?: "院级审核" | "已退回" | "已发布" | "历史补录";
  submittedBy?: string;
  attainment?: {
    version: number;
    submittedAt: string;
    sourceStamp: string;
    acceptedAt?: string;
    acceptedBy?: string;
    confirmed: number[];
    returnPoint?: string;
    returnIssues?: ReturnIssue[];
    correctedCourses?: string[];
    corrections?: CorrectionResponse[];
    withdrawn?: boolean;
    revocationReason?: string;
  };
  reportReturnReason?: string;
  tasks?: {
    id: string;
    course: string;
    description: string;
    due: string;
    feedback?: string;
    done?: boolean;
  }[];
  snapshot?: {
    plan: Plan;
    formula: string;
    publishedAt: string;
    publishedBy: string;
    /** 仅旧版快照包含独立的方案审批。 */
    approval?: State["approval"];
    included: Record<string, string[]>;
  };
  archivedReport?: Report;
  archivedAt?: string;
  sourceVersions?: unknown;
}
export type State = Plan & {
  approval?: {
    submittedBy?: string;
    by: string;
    status: "待审核" | "已通过" | "已退回";
    reason: string;
  };
  cycles: Cycle[];
  // 两届共用一份核对结果，独立于成绩、审批和归档快照。
  comparisonMappings?: {
    firstId: string;
    secondId: string;
    firstVersion: string;
    secondVersion: string;
    choices: {
      left: number | null;
      right: number | null;
      leftName: string | null;
      rightName: string | null;
    }[];
  }[];
  audit: unknown[];
  emergencyGrant?: {
    by: string;
    until: string;
    reason: string;
  };
};
const base = { workspaceId: id, revision: z.number().int().nonnegative() };
const reason = z.string().trim().min(1).max(2000);
const pointReviewEdit = z
  .object({
    pointId: z.string().regex(/^\d+-\d+$/),
    course: courseName,
    weight: weight.optional(),
    goalId: goal.shape.id.optional(),
  })
  .strict()
  .refine((edit) => edit.weight !== undefined || edit.goalId !== undefined);
export type PointReviewEdit = z.infer<typeof pointReviewEdit>;

export const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("explainCorrection"),
    ...base,
    cycleId: id,
    version: z.number().int().positive(),
    index: z.number().int().min(0).max(19),
    reason: z.string().trim().min(2).max(500),
  }).strict(),
  z.object({
    action: z.literal("reviewCourseName"),
    ...base,
    cycleId: id,
    from: courseName,
    to: courseName,
    decision: z.enum(["merge", "keep", "undo"]),
    reason,
  }).strict(),
  z.object({
    action: z.literal("saveComparisonMapping"),
    ...base,
    cycleId: id,
    comparisonCycleId: id,
    requirementId: z.number().int().positive(),
    comparisonRequirementId: z.number().int().positive().nullable(),
    reset: z.boolean().optional(),
    reason,
  }).strict(),
  z.object({
    action: z.literal("reviewPoints"),
    ...base,
    cycleId: id,
    edits: z.array(pointReviewEdit).min(1).max(15000),
    reason,
  }).strict(),
  z.object({
    action: z.literal("cooperate"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    collegeId: id,
    classroomIds: z.array(id).max(50).optional(),
    reason,
  }),
  z.object({
    action: z.literal("resolveCooperation"),
    ...base,
    cycleId: id,
    requestId: id,
    decision: z.enum(["confirmHome", "approve", "return", "cancel"]),
    sourceCourseId: id.optional(),
    classroomIds: z.array(id).max(50).optional(),
    reason,
  }),
  z.object({
    action: z.literal("verifyStudent"),
    ...base,
    cycleId: id,
    key: z.string().regex(/^[a-f0-9]{64}$/),
    confirmed: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal("roster"),
    collegeId: id,
    userIds: z.array(id).max(3000),
    reason,
  }),
  z.object({
    action: z.literal("decision"),
    ...base,
    cycleId: id.optional(),
    approve: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal("remind"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    reason,
  }),
  z.object({
    action: z.literal("review"),
    ...base,
    cycleId: id,
    courses: z.array(courseName).min(1).max(500),
    approve: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal("workflow"),
    ...base,
    cycleId: id,
    issues: z.array(returnIssue).min(1).max(20).optional(),
    step: z.enum(["submit", "accept", "confirm", "withdraw", "publish", "unpublish", "return"]),
    requirements: z.array(z.number().int().min(1).max(30)).min(1).max(30).optional(),
    pointId: z.string().regex(/^\d+-\d+$/).optional(),
    reason,
  }),
  z.object({
    action: z.literal("importScores"),
    ...base,
    cycleId: id,
    rows: z
      .array(z.object({ course: courseName, scores: z.record(weight) }))
      .min(1)
      .max(500),
    reason,
  }),
  z.object({
    action: z.literal("task"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    due: z.string().date(),
    reason,
  }),
  z.object({
    action: z.literal("feedback"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    taskId: id,
    reason,
  }),
  z.object({
    action: z.literal("accept"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    taskId: id,
    reason,
  }),
  z.object({
    action: z.literal("college"),
    name: z.string().trim().min(1).max(100),
    managerIds: z.array(id).max(100),
  }),
  z.object({
    action: z.literal("collegeManagers"),
    expires: z.string().date().optional(),
    collegeId: id,
    managerIds: z.array(id).max(100),
    reason,
  }),
  z.object({
    action: z.literal("workspace"),
    template: z.enum(["blank", "computer", "security"]).optional(),
    collegeId: id,
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("managers"),
    expires: z.string().date().optional(),
    ...base,
    userIds: z.array(id).max(100),
    reason,
  }),
  z.object({
    action: z.literal("plan"),
    ...base,
    cycleId: id.optional(),
    importDocument: z.boolean().optional(),
    resetDownstream: z.boolean().optional(),
    plan: planSchema,
    reason,
  }),
  z.object({
    action: z.literal("restoreReferenceReport"),
    ...base,
    cycleId: id,
    requirements: requirementsSchema,
    referenceReport: referenceReportSchema,
    reason,
  }),
  z.object({
    action: z.literal("finalizePlan"),
    ...base,
    cycleId: id.optional(),
    mode: z.enum(["lock", "unlock"]),
    reason,
  }),
  z.object({
    action:z.literal("importSyllabi"),...base, cycleId:id, items:z.array(syllabusEntry).min(1).max(500),reason,
  }),
  z.object({
    action: z.literal("syncCourseSyllabus"),
    ...base,
    cycleId: id.optional(),
    targetCourse: courseName,
    category: z.enum(["CORE", "PRACTICE", "PUBLIC"]).optional(),
    teacherId: z.string().max(100).optional(),
    syllabusName: z.string().max(255).optional(),
    syllabusSummary: z.string().max(1000).optional(),
    goals: z.array(goal).max(30).optional(),
    syncToTeacherCourse: z.boolean().optional(),
    reason,
  }),
  z.object({
    action: z.literal("mapping"),
    undoLast: z.boolean().optional(),
    ...base,
    cycleId: id.optional(),
    targetCourse: courseName,
    mappings: z
      .array(
        z.object({
          pointId: id,
          goals: z
            .array(z.object({ id: goal.shape.id, weight }))
            .min(1)
            .max(30),
        }),
      )
      .min(1)
      .max(150),
    reason: z.string().trim().max(2000).optional().transform(
      (value) => value || "调整指标点对应的课程目标（OBJ）",
    ),
  }),
  z.object({
    action: z.literal("patchPoint"),
    ...base,
    cycleId: id.optional(),
    pointId: z.string().regex(/^\d+-\d+$/),
    supports: z
      .array(
        z.object({
          course: courseName,
          weight,
          level: z.enum(["H", "M", "L", "待核对"]).optional(),
        }),
      )
      .min(1)
      .max(100),
    reason: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => v || "局部微调观测点支撑课程权重"),
  }),
  z.object({
    action: z.literal("batchEqualizeZeroWeights"),
    ...base,
    cycleId: id.optional(),
    reason,
  }),
  z.object({
    action: z.literal("emergencyIntervention"),
    ...base,
    mode: z.enum(["unlock", "lock"]),
    reason,
  }),
  z.object({
    action: z.literal("patchCourseObj"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    objectives: reportObjectivesSchema,
    reason,
  }),
  z.object({
    action: z.literal("patchCourseObjBatch"),
    ...base,
    cycleId: id,
    items: z
      .array(
        z.object({
          replaceGoals: z.literal(true).optional(),
          targetCourse: courseName,
          objectives: reportObjectivesSchema,
        }),
      )
      .min(1)
      .max(200),
    reason,
  }),
  z.object({
    action: z.literal("cycle"),
    ...base,
    name: z.string().trim().min(1).max(100),
    planVersion: z.string().trim().max(100).optional(),
    copyFromCycleId: id.optional(),
    plan: planSchema.optional(),
    reason,
  }),
  z.object({
    action: z.literal("archiveHistoricalCycle"),
    ...base,
    name: z.string().trim().min(1).max(100),
    planVersion: z.string().trim().max(100).optional(),
    sourceDocument: z.string().trim().max(255).optional(),
    archivedDate: z.string().trim().max(40).optional(),
    requirements: z
      .array(
        z.object({
          id: z.number().int().min(1).max(30),
          name: z.string().trim().min(1).max(300),
          value: weight,
          minimum: z.array(z.string().max(20)).max(20).optional(),
        }),
      )
      .min(1)
      .max(30),
    reason,
  }),
  z.object({
    action: z.literal("binding"),
    ...base,
    cycleId: id,
    targetCourse: z.string().min(1).max(300),
    gradebookIds: z.array(id).min(1).max(100),
    goalMap: z.record(id, id),
    reason,
  }),
  z.object({
    action: z.literal("manual"),
    replaceBinding: z.boolean().optional(),
    ...base,
    cycleId: id,
    targetCourse: z.string().min(1).max(300),
    scores: z.record(weight.nullable()),
    reason,
  }),
  z.object({
    action: z.literal("export"),
    ...base,
    cycleId: id,
    comparisonCycleId: id.optional(),
    format: z.enum(["plan", "report"]).default("report"),
    reason,
  }),
  z.object({ action: z.literal("archive"), ...base, cycleId: id, reason }),
]);
export type Action = z.infer<typeof actionSchema>;

// 同一课程改变教师、来源或目标时，旧结果不再适用。
export function courseSourceChanged(
  old: Plan["courses"][number],
  next: Plan["courses"][number] | undefined,
) {
  return (
    !next ||
    next.teacherId !== old.teacherId ||
    (next.sourceCourseId || "") !== (old.sourceCourseId || "") ||
    next.goals.length !== old.goals.length ||
    next.goals.some(
      (goal, i) =>
        goal.id !== old.goals[i].id || goal.name !== old.goals[i].name,
    )
  );
}
