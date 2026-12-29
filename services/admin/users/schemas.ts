import { Role, UserStatus } from "@prisma/client";
import { z } from "zod";

import { normalizeStudentNo } from "@/services/student-identities/normalization";

function fitsBcryptLimit(password: string): boolean {
  return new TextEncoder().encode(password).length <= 72;
}

const emailFormatSchema = z
  .string()
  .trim()
  .max(254, "邮箱长度不能超过 254 个字符")
  .refine(
    (value) =>
      value.length === 0 || z.string().email().safeParse(value).success,
    "请输入有效的邮箱地址",
  );

/** 空字符串按“未填写”处理，避免表单空值触发格式错误。 */
const optionalEmailSchema = emailFormatSchema
  .transform((email) => (email.length === 0 ? undefined : email.toLowerCase()))
  .optional();

function accountIdentifierSchema(lengthMessage: string) {
  return z
    .string()
    .trim()
    .max(50, lengthMessage)
    .refine((value) => !value.includes("@"), "学号/工号不能包含 @")
    .transform((value) =>
      value.length === 0 ? undefined : normalizeStudentNo(value),
    )
    .optional();
}

const studentNoSchema = accountIdentifierSchema("学号长度不能超过 50 个字符");
const teacherNoSchema = accountIdentifierSchema("工号长度不能超过 50 个字符");

const displayNameSchema = z
  .string()
  .trim()
  .min(2, "姓名至少需要 2 个字符")
  .max(50, "姓名长度不能超过 50 个字符");

const optionalDisplayNameSchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  displayNameSchema.optional(),
);

const initialPasswordSchema = z
  .string()
  .min(8, "初始密码至少需要 8 个字符")
  .max(72, "初始密码长度不能超过 72 个字符")
  .regex(/[a-z]/, "初始密码必须包含小写字母")
  .regex(/[A-Z]/, "初始密码必须包含大写字母")
  .regex(/\d/, "初始密码必须包含数字")
  .refine(fitsBcryptLimit, "初始密码的 UTF-8 长度不能超过 72 字节");

export const ADMIN_MANAGED_ROLES = [
  Role.ADMIN,
  Role.TEACHER,
  Role.STUDENT,
] as const;
export type AdminManagedRole = (typeof ADMIN_MANAGED_ROLES)[number];
const adminManagedRoleSchema = z.enum(ADMIN_MANAGED_ROLES);

export const adminUserIdSchema = z.string().cuid("用户 ID 格式无效");

export const adminUserListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    keyword: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().trim().min(1).max(100).optional(),
    ),
    role: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .enum([...ADMIN_MANAGED_ROLES, "COLLEGE_ADMIN", "MAJOR_ADMIN"])
        .optional(),
    ),
    status: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.nativeEnum(UserStatus).optional(),
    ),
    sortBy: z
      .enum(["createdAt", "updatedAt", "email", "role", "status"])
      .default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

/**
 * 管理员账号仍以邮箱登录；师生账号以学号/工号登录，邮箱由本人绑定。
 */
export const createAdminUserSchema = z
  .object({
    displayName: displayNameSchema,
    role: adminManagedRoleSchema,
    email: optionalEmailSchema,
    studentNo: studentNoSchema,
    teacherNo: teacherNoSchema,
    password: initialPasswordSchema,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.role === Role.ADMIN) {
      if (!input.email) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "管理员账号必须填写登录邮箱",
          path: ["email"],
        });
      }
      if (input.studentNo || input.teacherNo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "管理员账号不使用学号或工号登录",
          path: ["studentNo"],
        });
      }
      return;
    }

    if (input.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "师生账号的登录邮箱由本人绑定，创建时不能填写",
        path: ["email"],
      });
    }
    if (input.role === Role.STUDENT) {
      if (!input.studentNo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "请填写学生学号",
          path: ["studentNo"],
        });
      }
      if (input.teacherNo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "学生账号不填写工号",
          path: ["teacherNo"],
        });
      }
      return;
    }
    if (!input.teacherNo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "请填写教师工号",
        path: ["teacherNo"],
      });
    }
    if (input.studentNo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "教师账号不填写学号",
        path: ["studentNo"],
      });
    }
  });

export const updateAdminUserSchema = z
  .object({
    displayName: optionalDisplayNameSchema,
    username: z
      .string()
      .transform(normalizeStudentNo)
      .pipe(
        z
          .string()
          .min(1, "请填写登录账号")
          .max(50, "登录账号最多 50 个字符")
          .refine((value) => !value.includes("@"), "登录账号不能包含 @"),
      )
      .optional(),
    email: optionalEmailSchema,
    studentNo: studentNoSchema,
    teacherNo: teacherNoSchema,
    collegeId: z.string().trim().max(100).nullable().optional(),
    role: adminManagedRoleSchema.optional(),
    status: z.nativeEnum(UserStatus).optional(),
  })
  .strict()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    "至少需要提供一个可修改字段",
  );

export const resetAdminUserPasswordSchema = z
  .object({
    updatedAt: z.string().datetime(),
    newPassword: initialPasswordSchema.optional(),
  })
  .strict();

export type AdminUserListQuery = z.output<typeof adminUserListQuerySchema>;
export type CreateAdminUserInput = z.input<typeof createAdminUserSchema>;
export type CreateAdminUserData = z.output<typeof createAdminUserSchema>;
export type UpdateAdminUserInput = z.input<typeof updateAdminUserSchema>;
export type UpdateAdminUserData = z.output<typeof updateAdminUserSchema>;
