import { QuestionType, Role } from "@prisma/client";
import { z } from "zod";

import { questionCourseCategoryIdSchema } from "@/services/question-course-categories/schemas";

import { programmingConfigRevisionInputSchema } from "@/services/programming-questions/schemas";
import { QUESTION_IMPORT_MAX_QUESTIONS } from "@/services/question-import/parser";
import { questionAnswerSchema } from "@/services/questions/schemas";

import { maxGenerationObjectives } from "@/services/ai-question-generation/selection";

export const QUESTION_IMPORT_JOB_TYPE = "QUESTION_BULK_IMPORT_COMMIT";
export const QUESTION_IMPORT_ASYNC_THRESHOLD = 500;
export const QUESTION_IMPORT_CHUNK_SIZE = 50;

const importOptionSchema = z.object({
  label: z.string().trim().min(1).max(8),
  content: z.string().trim().min(1).max(1000),
  sortOrder: z.number().int().min(1).max(20),
});

export const questionImportCommitItemSchema = z.object({
  programmingConfig: programmingConfigRevisionInputSchema.optional(),
  rowKey: z.string().trim().min(1).max(100),
  objectiveConceptId: z.string().cuid().optional(),
  objectiveCodes: z
    .array(z.string().trim().min(1).max(50))
    .max(maxGenerationObjectives)
    .refine((codes) => new Set(codes).size === codes.length)
    .optional(),
  title: z.string(),
  content: z.string(),
  type: z.nativeEnum(QuestionType),
  defaultObjectiveKind: z
    .enum(["KNOWLEDGE", "ABILITY", "LITERACY"])
    .nullable()
    .optional(),
  options: z.array(importOptionSchema).max(20),
  answer: questionAnswerSchema,
  explanation: z.string(),
  tags: z.array(z.string()).max(10),
});

export const questionImportCommitSchema = z
  .object({
    source: z.object({
      fileName: z.string().trim().min(1).max(255),
      checksum: z.string().regex(/^[a-f0-9]{64}$/u),
    }),
    categoryId: questionCourseCategoryIdSchema,
    objectiveScope: z
      .object({
        courseId: z.string().cuid(),
        syllabusStructureId: z.string().cuid(),
        graphVersionId: z.string().cuid().optional(),
      })
      .optional(),
    knowledgePointIds: z.array(z.string().cuid()).max(10).default([]),
    skipDuplicates: z.boolean().default(false),
    questions: z
      .array(questionImportCommitItemSchema)
      .min(1)
      .max(QUESTION_IMPORT_MAX_QUESTIONS),
  })
  .superRefine((value, context) => {
    if (
      new Set(value.knowledgePointIds).size !== value.knowledgePointIds.length
    )
      context.addIssue({
        code: "custom",
        path: ["knowledgePointIds"],
        message: "知识点不能重复",
      });
  });

export type QuestionImportCommitData = z.infer<
  typeof questionImportCommitSchema
>;

export const questionImportJobInputSchema = z.object({
  storageKey: z.string().trim().min(1).max(255),
  actorId: z.string().cuid(),
  role: z.enum([Role.ADMIN, Role.TEACHER]),
  targetLabel: z.string().trim().min(1).max(60),
  fileName: z.string().trim().min(1).max(255),
  checksum: z.string().regex(/^[a-f0-9]{64}$/u),
  categoryId: questionCourseCategoryIdSchema,
  totalCount: z.number().int().min(1).max(QUESTION_IMPORT_MAX_QUESTIONS),
  context: z
    .object({
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
    })
    .optional(),
});

export type QuestionImportJobInput = z.infer<
  typeof questionImportJobInputSchema
>;
