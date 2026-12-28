import { assignmentCategorySchema } from "./category";
import { SubmissionStatus } from "@prisma/client";
import { z } from "zod";

const assignmentQuestionSchema = z.object({
  questionId: z.string().cuid("题目 ID 格式无效"),
  sortOrder: z.number().int().min(1).max(200),
  points: z.number().positive("题目分值必须大于 0").max(10000),
});

export const assignmentTaskSchema = z
  .object({
    prompt: z.string().trim().min(2, "请输入任务要求").max(10000),
    referenceAnswer: z.string().trim().max(10000).default(""),
    points: z.number().positive().max(10000),
    resourceFileIds: z
      .array(z.string().cuid())
      .max(5, "教师附件最多5个")
      .default([]),
  })
  .refine(
    (value) =>
      new Set(value.resourceFileIds).size === value.resourceFileIds.length,
    "附件不能重复",
  );

export const assignmentUpsertSchema = z
  .object({
    category: assignmentCategorySchema.optional(),
    title: z.string().trim().min(2, "作业名称至少需要 2 个字符").max(120),
    description: z.string().trim().max(5000).default(""),
    classroomId: z.string().cuid("班级 ID 格式无效"),
    publishedAt: z.coerce.date().optional(),
    dueAt: z.coerce.date().optional(),
    allowResubmission: z.boolean().default(false),
    autoPublishOnGraded: z.boolean().optional(),
    allowPaperReview: z.boolean().optional(),
    allowAttachments: z.boolean().optional(),
    submissionTask: assignmentTaskSchema.optional(),
    questions: z.array(assignmentQuestionSchema).max(200),
    scoreTarget: z.number().positive().max(10000).optional(),
    objectiveCodes: z
      .array(z.string().trim().min(1).max(100))
      .max(30, "单次作业最多关联 30 个课程目标")
      .optional(),
  })
  .superRefine((value, context) => {
    if (value.submissionTask && value.questions.length)
      context.addIssue({
        code: "custom",
        path: ["questions"],
        message: "直接布置任务与题库组卷请分别保存",
      });
    if (value.scoreTarget !== undefined) {
      const targetCents = Math.round(value.scoreTarget * 100);
      const total = value.questions.reduce(
        (sum, question) => sum + Math.round(question.points * 100),
        0,
      );
      if (
        value.submissionTask ||
        !value.questions.length ||
        total !== targetCents ||
        Math.abs(targetCents / 100 - value.scoreTarget) > 1e-8 ||
        value.questions.some(
          ({ points }) =>
            Math.abs(Math.round(points * 100) / 100 - points) > 1e-8,
        )
      )
        context.addIssue({
          code: "custom",
          path: ["scoreTarget"],
          message: "题型配分须合计为目标总分，且单题精确到 0.01 分",
        });
    }
    const questionIds = value.questions.map((item) => item.questionId);
    const sortOrders = value.questions.map((item) => item.sortOrder);
    if (new Set(questionIds).size !== questionIds.length) {
      context.addIssue({
        code: "custom",
        path: ["questions"],
        message: "同一道题不能重复加入作业",
      });
    }
    if (new Set(sortOrders).size !== sortOrders.length) {
      context.addIssue({
        code: "custom",
        path: ["questions"],
        message: "题目顺序不能重复",
      });
    }
    if (value.publishedAt && value.dueAt && value.dueAt <= value.publishedAt) {
      context.addIssue({
        code: "custom",
        path: ["dueAt"],
        message: "截止时间必须晚于发布时间",
      });
    }
  });

export const assignmentIdSchema = z.string().cuid("作业 ID 格式无效");
export const submissionIdSchema = z.string().cuid("提交 ID 格式无效");
export const studentAnswerIdSchema = z.string().cuid("答案 ID 格式无效");

export const manualGradeAnswerSchema = z
  .object({
    score: z
      .number({
        required_error: "请输入人工得分",
        invalid_type_error: "人工得分必须是数字",
      })
      .finite("人工得分必须是有限数字")
      .min(0, "人工得分不能小于 0")
      .max(10000, "人工得分超出允许范围"),
    feedback: z
      .string()
      .trim()
      .max(2000, "教师反馈不能超过 2000 个字符")
      .default(""),
  })
  .strict();

export const teacherSubmissionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    status: z
      .enum([
        SubmissionStatus.IN_PROGRESS,
        SubmissionStatus.PENDING_REVIEW,
        SubmissionStatus.GRADED,
        SubmissionStatus.PUBLISHED,
      ])
      .optional(),
  })
  .strict();

export const assignmentListQuerySchema = z
  .object({
    section: z.enum(["CURRENT", "HISTORY"]).default("CURRENT"),
    category: z.preprocess(
      (value) => (value === "" ? undefined : value),
      assignmentCategorySchema.optional(),
    ),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    courseId: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().cuid("课程 ID 格式无效").optional(),
    ),
    status: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .enum([
          "DRAFT",
          "UPCOMING",
          "IN_PROGRESS",
          "EXPIRED",
          "PUBLISHED",
          "CLOSED",
          "ARCHIVED",
          "REVOKED",
        ])
        .optional(),
    ),
    classroomId: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().cuid("班级 ID 格式无效").optional(),
    ),
    keyword: z
      .string()
      .trim()
      .max(120, "搜索关键词不能超过 120 个字符")
      .optional(),
    sort: z
      .enum(["CREATED_DESC", "PUBLISHED_DESC", "DUE_ASC", "DUE_DESC"])
      .default("CREATED_DESC"),
    pendingOnly: z.preprocess(
      (value) => value === "1" || value === "true" || value === true,
      z.boolean(),
    ),
  })
  .transform((query) => ({
    ...query,
    section:
      query.status === "ARCHIVED" ||
      query.status === "CLOSED" ||
      query.status === "REVOKED"
        ? ("HISTORY" as const)
        : query.section,
  }));

export const studentResultsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(30).default(10),
});

export const studentAssignmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  status: z
    .enum(["ALL", "TODO", "PENDING", "IN_PROGRESS", "SUBMITTED", "EXPIRED"])
    .default("ALL")
    .transform((status) =>
      status === "PENDING" || status === "IN_PROGRESS" ? "TODO" : status,
    ),
});

export const startAttemptSchema = z.object({
  idempotencyKey: z.string().uuid("幂等键格式无效"),
});

const answerBase = z.object({
  responseTimeMs: z.number().int().min(0).max(86_400_000).optional(),
  assignmentQuestionId: z.string().cuid("作业题目 ID 格式无效"),
});

const answerSchema = z.discriminatedUnion("kind", [
  answerBase.extend({ kind: z.literal("EMPTY") }),
  answerBase.extend({
    kind: z.literal("CHOICE"),
    optionIds: z
      .array(z.string().cuid("选项 ID 格式无效"))
      .max(20)
      .refine((items) => new Set(items).size === items.length, {
        message: "选项不能重复",
      }),
  }),
  answerBase.extend({ kind: z.literal("BOOLEAN"), value: z.boolean() }),
  answerBase.extend({
    kind: z.literal("TEXT"),
    value: z.string().max(10000, "答案不能超过 10000 个字符"),
  }),
  answerBase.extend({
    kind: z.literal("CODE"),
    value: z.string().max(200_000, "Python 代码不能超过 200000 个字符"),
  }),
]);

export const autosaveAnswersSchema = z.object({
  version: z.number().int().min(0),
  answers: z.array(answerSchema).min(1).max(200),
});

export type AssignmentUpsertData = z.output<typeof assignmentUpsertSchema>;
export type AssignmentListQuery = z.output<typeof assignmentListQuerySchema>;
export type StudentResultsQuery = z.output<typeof studentResultsQuerySchema>;
export type StudentAssignmentListQuery = z.output<
  typeof studentAssignmentListQuerySchema
>;
export type AutosaveAnswersData = z.output<typeof autosaveAnswersSchema>;
export type SavedAnswerInput = z.output<typeof answerSchema>;
export type ManualGradeAnswerData = z.output<typeof manualGradeAnswerSchema>;
export type TeacherSubmissionListQuery = z.output<
  typeof teacherSubmissionListQuerySchema
>;

export const assignmentBatchSchema = z
  .object({
    requestId: z.string().uuid(),
    classroomIds: z
      .array(z.string().cuid())
      .min(1, "至少选择一个班级")
      .max(20, "一次最多20个班级")
      .refine((ids) => new Set(ids).size === ids.length, "班级不能重复"),
    publish: z.boolean(),
    assignment: assignmentUpsertSchema,
  })
  .refine(
    (value) => value.classroomIds.includes(value.assignment.classroomId),
    "主班级须包含在发布班级中",
  );
export const assignmentObjectivesUpdateSchema = z
  .object({
    objectiveCodes: z
      .array(z.string().trim().min(1).max(100))
      .max(30, "单次作业最多关联 30 个课程目标"),
  })
  .strict();

export type AssignmentObjectivesUpdateData = z.output<
  typeof assignmentObjectivesUpdateSchema
>;
export type AssignmentBatchData = z.output<typeof assignmentBatchSchema>;
