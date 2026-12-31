import { z } from "zod";

import { COURSE_COVER_KEYS } from "@/lib/course-covers";
import { courseNoSchema } from "@/lib/course-no";
import { questionCourseCategoryIdSchema } from "@/services/question-course-categories/schemas";

const templateCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "课程模板编码至少需要 3 个字符")
  .max(64, "课程模板编码不能超过 64 个字符")
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/u,
    "课程模板编码只能包含小写字母、数字和连字符",
  );

const templateNameSchema = z
  .string()
  .trim()
  .min(2, "课程模板名称至少需要 2 个字符")
  .max(100, "课程模板名称不能超过 100 个字符");

const templateDescriptionSchema = z
  .string()
  .trim()
  .max(500, "课程模板描述不能超过 500 个字符")
  .transform((value) => value || null);

const templateVersionSchema = z
  .string()
  .trim()
  .min(1, "课程模板版本不能为空")
  .max(20, "课程模板版本不能超过 20 个字符");

const coverKeySchema = z.enum(COURSE_COVER_KEYS, {
  invalid_type_error: "请选择课程封面",
  required_error: "请选择课程封面",
});

const termSchema = z
  .string()
  .trim()
  .min(1, "学期不能为空")
  .max(50, "学期不能超过 50 个字符");

const courseNameSchema = z
  .string()
  .trim()
  .min(2, "课程名称至少需要 2 个字符")
  .max(100, "课程名称不能超过 100 个字符");

const courseDescriptionSchema = z
  .string()
  .trim()
  .max(1000, "课程描述不能超过 1000 个字符")
  .transform((value) => value || null);

const cuidSchema = z.string().cuid();

export const courseTemplateIdSchema = z
  .string()
  .refine(
    (id) =>
      id.startsWith("ct_")
        ? /^ct_[0-9a-f]{24}$/u.test(id)
        : cuidSchema.safeParse(id).success,
    "课程模板 ID 格式无效",
  );

export const courseIdSchema = z.string().cuid("课程 ID 格式无效");
export const classroomIdSchema = z.string().cuid("班级 ID 格式无效");
export const courseClassroomQuerySchema = z.object({
  classroomId: classroomIdSchema.optional(),
});
export const questionCategoryIdSchema = questionCourseCategoryIdSchema;

export const createCourseTemplateSchema = z
  .object({
    code: templateCodeSchema,
    name: templateNameSchema,
    description: templateDescriptionSchema,
    version: templateVersionSchema,
    coverKey: coverKeySchema.default("engineering"),
  })
  .strict();

export const updateCourseTemplateSchema = z
  .object({
    name: templateNameSchema,
    description: templateDescriptionSchema,
    version: templateVersionSchema,
    coverKey: coverKeySchema.optional(),
  })
  .strict();

export const createCourseSchema = z
  .object({
    templateId: courseTemplateIdSchema.optional(),
    questionCategoryId: z.string(),
    createNewCategory: z.boolean().optional(),
    courseNo: courseNoSchema,
    term: termSchema,
    name: courseNameSchema,
    description: courseDescriptionSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      !value.createNewCategory &&
      !questionCategoryIdSchema.safeParse(value.questionCategoryId).success
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["questionCategoryId"],
        message: "请选择课程目录",
      });
    }
    if (value.createNewCategory && value.questionCategoryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["questionCategoryId"],
        message: "新建分类时不能同时选择现有分类",
      });
    }
  });

export const updateCourseSchema = z
  .object({
    templateId: courseTemplateIdSchema.optional(),
    questionCategoryId: questionCategoryIdSchema,
    courseNo: courseNoSchema,
    term: termSchema,
    name: courseNameSchema,
    description: courseDescriptionSchema,
  })
  .strict();

export type CreateCourseTemplateInput = z.input<
  typeof createCourseTemplateSchema
>;
export type CreateCourseTemplateData = z.output<
  typeof createCourseTemplateSchema
>;
export type UpdateCourseTemplateInput = z.input<
  typeof updateCourseTemplateSchema
>;
export type UpdateCourseTemplateData = z.output<
  typeof updateCourseTemplateSchema
>;
export type CreateCourseInput = z.input<typeof createCourseSchema>;
export type CreateCourseData = z.output<typeof createCourseSchema>;
export type UpdateCourseInput = z.input<typeof updateCourseSchema>;
export type UpdateCourseData = z.output<typeof updateCourseSchema>;
