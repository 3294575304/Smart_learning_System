import { ExamType, QuestionType } from "@prisma/client";
import { z } from "zod";
import { maxExamAttempts } from "./attempt-policy";
import { examSwitchEventKinds } from "./switch-policy";
import { maxExamConcepts } from "./concept-selection";

export const examAttemptRulesSchema = z.object({
  autoSubmitOnExit: z.boolean().default(false),
  allowedAttempts: z.number().int().min(1).max(maxExamAttempts).default(1),
  autoPublishOnGraded: z.boolean().default(false),
});

export const teacherExamStatusLabels = {
  UPCOMING: "未开始",
  IN_PROGRESS: "进行中",
  ENDED: "已结束",
  CANCELLED: "已取消",
} as const;

export const teacherExamListSchema = z.object({
  section: z.enum(["CURRENT", "HISTORY"]).optional(),
  historySource: z.enum(["ARCHIVED_CLASS", "CANCELLED"]).optional(),
  fromCourseId: z.string().cuid().optional(),
  courseId: z.string().cuid().optional(),
  classroomId: z.string().cuid().optional(),
  keyword: z.string().trim().max(120).optional(),
  status: z.enum(["UPCOMING", "IN_PROGRESS", "ENDED", "CANCELLED"]).optional(),
  type: z.nativeEnum(ExamType).optional(),
  pendingOnly: z
    .preprocess(
      (value) => value === "1" || value === "true" || value === true,
      z.boolean(),
    )
    .optional(),
});

export type TeacherExamListScope = z.infer<typeof teacherExamListSchema>;

export const teacherExamStudentQuerySchema = z.object({
  view: z.literal("STUDENTS").default("STUDENTS"),
  keyword: z.string().trim().max(120).optional(),
  courseId: z.string().cuid().optional(),
  classroomId: z.string().cuid().optional(),
  status: z
    .enum(["ALL", "SUBMITTED", "PENDING_GRADE", "ABSENT", "SWITCH_ALERT"])
    .default("ALL"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(50).default(20),
});

export type TeacherExamStudentQuery = z.infer<
  typeof teacherExamStudentQuerySchema
>;

const examCreateFieldsSchema = z.object({
  ...examAttemptRulesSchema.shape,
  allowPaperReview: z.boolean().optional(),
  requestId: z.string().uuid(),
  courseId: z.string().cuid(),
  classroomIds: z
    .array(z.string().cuid())
    .min(1)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length),
  type: z.nativeEnum(ExamType),
  title: z.string().trim().min(2).max(120),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  allowedSwitches: z.number().int().min(0).max(20),
  questions: z
    .array(
      z.object({
        questionId: z.string().cuid(),
        points: z.number().positive().max(10000),
        objectiveCode: z.string().trim().min(1).max(50).optional(),
      }),
    )
    .min(1)
    .max(200)
    .refine(
      (items) =>
        new Set(items.map((item) => item.questionId)).size === items.length,
    ),
});

export const examScheduleSchema = examCreateFieldsSchema
  .omit({ requestId: true, questions: true })
  .refine((value) => value.startsAt < value.endsAt, {
    path: ["endsAt"],
    message: "截止时间必须晚于开考时间",
  });

export const examCreateSchema = examCreateFieldsSchema.refine(
  (value) => value.startsAt < value.endsAt,
  {
    path: ["endsAt"],
    message: "截止时间必须晚于开考时间",
  },
);

export const examQuestionQuerySchema = z.object({
  courseId: z.string().cuid(),
  startsAt: z.coerce.date(),
  questionType: z.nativeEnum(QuestionType).optional(),
  objectiveCode: z.string().trim().min(1).max(50).optional(),
  conceptId: z.string().cuid().optional(),
  conceptIds: z
    .string()
    .transform((raw) =>
      raw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.string().cuid()).max(200))
    .optional(),
});
export const examAutoAssembleSchema = z
  .object({
    courseId: z.string().cuid(),
    startsAt: z.coerce.date(),
    conceptIds: z
      .array(z.string().cuid())
      .max(maxExamConcepts, `最多选择 ${maxExamConcepts} 个知识点`)
      .refine((ids) => new Set(ids).size === ids.length)
      .default([]),
    objectiveCodes: z
      .array(z.string().trim().min(1).max(50))
      .max(30, "最多选择 30 个课程目标")
      .refine((codes) => new Set(codes).size === codes.length)
      .default([]),
    counts: z.record(
      z.nativeEnum(QuestionType),
      z.number().int().min(0).max(200),
    ),
    excludeQuestionIds: z.array(z.string().cuid()).max(200),
  })
  .refine(
    (value) => value.conceptIds.length > 0 || value.objectiveCodes.length > 0,
    { path: ["conceptIds"], message: "请至少选择 1 个知识点或课程目标" },
  )
  .refine(
    (value) => {
      const total = Object.values(value.counts).reduce(
        (sum, count) => sum + count,
        0,
      );
      return total >= 1 && total <= 200;
    },
    { path: ["counts"], message: "请选择 1–200 道题" },
  );
export const examSwitchSchema = z.object({
  eventKey: z.string().uuid(),
  kind: z.enum(examSwitchEventKinds).default("VISIBILITY"),
});
export type ExamCreateInput = z.output<typeof examCreateSchema>;
