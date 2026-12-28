import { z } from "zod";
import { assignmentCategorySchema } from "@/services/assignments/category";

// Editing may be incomplete. Final validation still belongs to the assignment form.
export const creationMemorySchema = z.object({
  fields: z.object({
    title: z.string(),
    description: z.string(),
    category: z.union([assignmentCategorySchema, z.literal("")]).nullish(),
    publishedAt: z.string(),
    dueAt: z.string(),
    allowResubmission: z.boolean(),
    allowPaperReview: z.boolean().default(false),
  }),
  courseId: z.string(),
  classroomIds: z.array(z.string()),
  kind: z.enum(["bank", "task"]),
  task: z.object({
    prompt: z.string(),
    referenceAnswer: z.string(),
    points: z.number(),
  }),
  allowAttachments: z.boolean(),
  files: z
    .array(
      z.object({ id: z.string(), name: z.string(), sizeBytes: z.number() }),
    )
    .max(5),
  objectives: z.array(z.string()),
  questions: z.array(z.object({ id: z.string(), points: z.number() })).max(200),
  step: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  tab: z.enum(["bank", "selected"]),
  autoOrganize: z.boolean(),
  defaultHundredPoints: z.boolean(),
  targetPoints: z.number(),
  scoreMode: z.enum(["weights", "typed", "byType", "even", "custom"]),
  typedScore: z
    .object({
      target: z.number(),
      signature: z.string(),
      lockedIds: z.array(z.string()),
    })
    .nullable(),
});
export type CreationMemory = z.infer<typeof creationMemorySchema>;

export function restoreCreationMemory<
  T extends { id: string; questionCategoryId: string | null },
>(
  raw: string,
  classrooms: Array<{
    id: string;
    courseId?: string | null;
    questionCategoryId?: string | null;
  }>,
  questions: T[],
  objectives: Record<string, { code: string }[]>,
) {
  const parsed = creationMemorySchema.safeParse(JSON.parse(raw));
  if (!parsed.success) return null;
  const data = parsed.data;
  const choices = classrooms.filter(
    (c) => (c.courseId ?? "") === data.courseId,
  );
  if (!choices.length) return null;
  const classroomIds = data.classroomIds.filter((id) =>
    choices.some((c) => c.id === id),
  );
  const category =
    choices.find((c) => c.id === classroomIds[0])?.questionCategoryId ??
    choices[0].questionCategoryId;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const selected = data.questions.flatMap(({ id, points }) => {
    const q = byId.get(id);
    return q && (!category || q.questionCategoryId === category)
      ? [{ ...q, points }]
      : [];
  });
  const codes = data.objectives.filter((code) =>
    objectives[data.courseId]?.some((o) => o.code === code),
  );
  const changed =
    classroomIds.length !== data.classroomIds.length ||
    selected.length !== data.questions.length ||
    codes.length !== data.objectives.length;
  const expired = !(Date.parse(data.fields.dueAt) > Date.now());
  return {
    ...data,
    selected,
    classroomIds,
    objectives: codes,
    changed,
    expired,
    resumeStep:
      !changed && !expired && classroomIds.length && data.step > 1
        ? (2 as const)
        : (1 as const),
  };
}
