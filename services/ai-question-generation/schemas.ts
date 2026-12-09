import { QuestionType } from "@prisma/client";
import { z } from "zod";
import { AI_PROMPTS } from "@/services/ai/prompt-registry";
import { maxExamConcepts } from "@/services/exams/concept-selection";
import {
  generationObjectiveCodes,
  maxGenerationConcepts,
  maxGenerationObjectives,
} from "./selection";

import { programmingConfigRevisionInputSchema } from "@/services/programming-questions/schemas";
import {
  questionAnswerSchema,
  questionUpsertSchema,
} from "@/services/questions/schemas";

export const AI_QUESTION_JOB_TYPE = "AI_QUESTION_GENERATION";
export const AI_QUESTION_PROMPT_VERSION =
  AI_PROMPTS.question_generation.version;
export const AI_QUESTION_RULE_VERSION = "ai-question-review-v4";
export const legacyQuestionPromptVersion = "ai-question-v2";

const objectiveCode = z.string().trim().min(1).max(50);
const objectiveCodes = z
  .array(objectiveCode)
  .max(
    maxGenerationObjectives,
    `最多选择 ${maxGenerationObjectives} 个课程目标`,
  )
  .refine((codes) => new Set(codes).size === codes.length, "课程目标不能重复");

export const questionGenerationBatchPathSchema = z.object({
  batchId: z.string().cuid(),
});

export const questionGenerationRequestSchema = z
  .object({
    courseId: z.string().cuid(),
    mode: z.enum(["RANGE", "ANALOGY", "FILE"]),
    chapterCode: z.string().trim().max(100).nullable().default(null),
    conceptIds: z.array(z.string().cuid()).max(maxExamConcepts).default([]),
    balancedConcepts: z.boolean().optional(),
    sourceQuestionId: z.string().cuid().nullable().default(null),
    bloomLevel: z
      .enum([
        "REMEMBER",
        "UNDERSTAND",
        "APPLY",
        "ANALYZE",
        "EVALUATE",
        "CREATE",
      ])
      .optional(),
    objectiveCode: objectiveCode.nullable().optional(),
    objectiveCodes: objectiveCodes.optional(),
    counts: z.record(
      z.nativeEnum(QuestionType),
      z.number().int().min(0).max(20),
    ),
    singleChoiceOptions: z.number().int().min(2).max(6),
    multipleChoiceOptions: z.number().int().min(2).max(6),
    idempotencyKey: z.string().uuid(),
  })
  .superRefine((value, ctx) => {
    const conceptLimit =
      value.mode === "RANGE" && value.balancedConcepts
        ? maxExamConcepts
        : maxGenerationConcepts;
    if (value.conceptIds.length > conceptLimit)
      ctx.addIssue({
        code: "custom",
        path: ["conceptIds"],
        message: `最多选择 ${conceptLimit} 个知识点`,
      });
    const perTypeLimits: Record<QuestionType, number> = {
      SINGLE_CHOICE: 20,
      MULTIPLE_CHOICE: 20,
      TRUE_FALSE: 20,
      FILL_BLANK: 15,
      SHORT_ANSWER: 10,
      PYTHON_PROGRAMMING: 5,
    };
    for (const [type, limit] of Object.entries(perTypeLimits) as Array<
      [QuestionType, number]
    >) {
      const typeCount = value.counts[type] ?? 0;
      if (typeCount > limit) {
        ctx.addIssue({
          code: "custom",
          path: ["counts"],
          message:
            type === QuestionType.PYTHON_PROGRAMMING
              ? "Python 编程题需自动生成参考代码并运行沙箱验证，单次最多生成 5 道（建议 1–3 道）"
              : `该题型单次最多生成 ${limit} 道，请适当调小数量`,
        });
      }
    }
    const total = Object.values(value.counts).reduce(
      (sum, count) => sum + count,
      0,
    );
    if (total < 1 || total > 90)
      ctx.addIssue({
        code: "custom",
        path: ["counts"],
        message: "请至少选择 1 道题（单次总题数上限 90 道）",
      });
    if (value.mode === "ANALOGY" && !value.sourceQuestionId)
      ctx.addIssue({
        code: "custom",
        path: ["sourceQuestionId"],
        message: "请选择原题",
      });
    if (value.mode !== "ANALOGY" && value.sourceQuestionId)
      ctx.addIssue({
        code: "custom",
        path: ["sourceQuestionId"],
        message: "当前模式不使用原题",
      });
  })
  .transform(({ objectiveCode, objectiveCodes, ...rest }) => ({
    ...rest,
    objectiveCodes: [
      ...generationObjectiveCodes({ objectiveCode, objectiveCodes }),
    ].sort(),
  }));

export const generatedQuestionSchema = z.object({
  question: z
    .object({
      title: z.string(),
      content: z.string(),
      type: z.nativeEnum(QuestionType),
      objectiveCode: objectiveCode.optional(),
      objectiveCodes: objectiveCodes.optional(),
      options: z.array(
        z.object({
          label: z.string(),
          content: z.string(),
          sortOrder: z.number(),
        }),
      ),
      answer: questionAnswerSchema,
      explanation: z.string(),
      tags: z.array(z.string()).default([]),
    })
    .refine(
      (value) => generationObjectiveCodes(value).length > 0,
      "请提供课程目标",
    ),
  programmingConfig: programmingConfigRevisionInputSchema.nullable(),
  sourceIds: z.array(z.string().min(1)).min(1).max(8),
  primaryConceptId: z.string().cuid().nullable(),
});

export const generatedQuestionsOutputSchema = z.object({
  questions: z.array(generatedQuestionSchema).max(10),
});

export const questionReviewOutputSchema = z.object({
  reviews: z
    .array(
      z.object({
        index: z.number().int().min(0).max(9),
        factsSupported: z.boolean(),
        answerConsistent: z.boolean(),
        clear: z.boolean(),
        objectiveAligned: z.boolean(),
        reason: z.string().max(300),
      }),
    )
    .max(10),
});

export const aiCandidateQuestionSchema = questionUpsertSchema.and(
  z.object({ objectiveCodes: objectiveCodes.optional() }),
);

export const editCandidateSchema = z.object({
  expectedRevision: z.number().int().min(1),
  question: aiCandidateQuestionSchema,
  primaryConceptId: z.string().cuid().nullable().optional(),
  programmingConfig: programmingConfigRevisionInputSchema.nullable(),
  sourceIds: z.array(z.string().min(1)).min(1).max(8),
});

export const candidateActionSchema = z.object({
  expectedRevision: z.number().int().min(1),
  primaryConceptId: z.string().cuid().nullable().optional(),
});

export const confirmAllCandidatesSchema = z.object({
  candidates: z
    .array(
      z.object({
        id: z.string().cuid(),
        expectedRevision: z.number().int().min(1),
        primaryConceptId: z.string().cuid().nullable(),
      }),
    )
    .min(1)
    .max(90),
});

export const questionGenerationJobInputSchema = z.object({
  batchId: z.string().cuid(),
  generationRevision: z.number().int().min(1),
});

export type QuestionGenerationRequest = z.output<
  typeof questionGenerationRequestSchema
>;
export type GeneratedQuestion = z.output<typeof generatedQuestionSchema>;
export type AICandidateQuestion = z.output<typeof aiCandidateQuestionSchema>;

export interface QuestionGenerationAIInput {
  mode: "RANGE" | "ANALOGY" | "FILE";
  courseName: string;
  type: QuestionType;
  count: number;
  sequence: number;
  objectives: Array<{ code: string; title: string; description: string }>;
  /** 本题分配的主考查课程目标代码（教师多选课程目标时按题序轮转分配，确保全部覆盖）。 */
  targetObjectiveCode?: string;
  /** Historical batches only. */
  bloomLevel?: string;
  maxObjectiveCodes?: number;
  optionCount: number | null;
  evidence: Array<{ id: string; locator: string; text: string }>;
  sourceQuestion: { title: string; content: string } | null;
  concepts: Array<{ id: string; name: string }>;
}

export interface QuestionGenerationReviewInput {
  type: QuestionType;
  objectives: QuestionGenerationAIInput["objectives"];
  evidence: QuestionGenerationAIInput["evidence"];
  draftText: string;
  count: number;
}
