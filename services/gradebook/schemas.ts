import { GradeValueStatus } from "@prisma/client";
import { z } from "zod";

export const createGradebookSchema = z
  .object({
    classroomId: z.string().cuid("班级 ID 格式无效"),
    expectedSchemeId: z.string().cuid("考核方案 ID 格式无效").optional(),
  })
  .strict();

export const syncPlatformGradesSchema = z
  .object({
    componentId: z.string().cuid("考核项目 ID 格式无效"),
    assignmentId: z.string().cuid("作业 ID 格式无效"),
  })
  .strict();

export const syncAttendanceGradesSchema = z
  .object({ componentId: z.string().cuid("考核项目 ID 格式无效") })
  .strict();

export const correctGradeEntrySchema = z
  .object({
    status: z.nativeEnum(GradeValueStatus),
    score: z.number().finite().nonnegative().nullable(),
    reason: z.string().trim().max(500).optional().default(""),
    idempotencyKey: z.string().trim().min(8).max(191),
    expectedRevisionNumber: z.number().int().nonnegative(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.status === GradeValueStatus.SCORED && value.score === null) {
      context.addIssue({
        code: "custom",
        path: ["score"],
        message: "数值成绩必须填写分数",
      });
    }
    if (value.status !== GradeValueStatus.SCORED && value.score !== null) {
      context.addIssue({
        code: "custom",
        path: ["score"],
        message: "特殊状态不能同时填写数值分数",
      });
    }
  });

export const gradebookIdSchema = z.string().cuid("形成性评价数据 ID 格式无效");
export const gradeItemIdSchema = z.string().cuid("成绩项 ID 格式无效");
export const studentIdSchema = z.string().cuid("学生 ID 格式无效");
export const classroomParticipationBonusSchema = z
  .object({
    classroomId: z.string().cuid(),
    studentId: studentIdSchema,
    points: z.number().positive().max(100).multipleOf(0.01),
    requestId: z.string().uuid(),
  })
  .strict();
export const gradeImportBatchIdSchema = z.string().cuid("导入批次 ID 格式无效");

export const gradeExportFormatSchema = z.enum(["workbook", "basic"]);

export const createManualGradeItemSchema = z
  .object({
    componentId: z.string().cuid("考核项目 ID 格式无效"),
    name: z.string().trim().min(1, "成绩项名称不能为空").max(120).optional(),
    maxScore: z
      .number()
      .finite()
      .positive("满分必须大于 0")
      .max(1000, "满分不能超过 1000")
      .optional()
      .default(100),
  })
  .strict();
