import { z } from "zod";

const classroomNameSchema = z
  .string()
  .trim()
  .min(2, "班级名称至少需要 2 个字符")
  .max(80, "班级名称不能超过 80 个字符");

const classroomDescriptionSchema = z
  .string()
  .trim()
  .max(500, "班级描述不能超过 500 个字符")
  .nullable()
  .transform((description) => description || null);

const optionalCourseIdSchema = z
  .union([z.string().trim().cuid("课程 ID 格式无效"), z.literal(""), z.null()])
  .transform((value) => (value === "" ? null : value))
  .optional();

export const classroomIdSchema = z.string().cuid("班级 ID 格式无效");
export const membershipIdSchema = z.string().cuid("成员 ID 格式无效");

export const createClassroomSchema = z.object({
  name: classroomNameSchema,
  description: classroomDescriptionSchema,
  allowStudentLeave: z.boolean(),
  courseId: optionalCourseIdSchema,
});

export const updateClassroomSchema = createClassroomSchema;

export const bindClassroomCourseSchema = z.object({
  courseId: z
    .union([
      z.string().trim().cuid("课程 ID 格式无效"),
      z.literal(""),
      z.null(),
    ])
    .transform((value) => (value === "" ? null : value)),
});

export const deleteClassroomSchema = z
  .object({
    action: z.literal("DELETE_CLASSROOM"),
    confirmed: z.literal(true),
    confirmedName: classroomNameSchema,
    token: z.string().regex(/^[a-f0-9]{64}$/),
    reason: z.string().trim().max(500).default(""),
  })
  .strict();

export const dissolveClassroomSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(2, "请填写至少 2 个字符的解散原因")
    .max(500, "解散原因不能超过 500 个字符"),
});

export const joinClassroomSchema = z.object({
  joinCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(6, "请输入有效的邀请码")
    .max(16, "请输入有效的邀请码")
    .regex(/^[A-Z0-9-]+$/, "邀请码只能包含大写字母、数字和连字符"),
});

export type CreateClassroomInput = z.input<typeof createClassroomSchema>;
export type CreateClassroomData = z.output<typeof createClassroomSchema>;
export type UpdateClassroomInput = z.input<typeof updateClassroomSchema>;
export type DissolveClassroomInput = z.input<typeof dissolveClassroomSchema>;
export type DissolveClassroomData = z.output<typeof dissolveClassroomSchema>;
export type JoinClassroomInput = z.input<typeof joinClassroomSchema>;

export const classroomStudentPageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
