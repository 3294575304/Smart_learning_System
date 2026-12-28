import { z } from "zod";
import type { Report } from "./calculation.mjs";

const id = z.string().trim().min(1).max(100);
export const querySchema = z
  .object({
    workspaceId: id.optional(),
    cycleId: id.optional(),
    teacherId: id.optional(),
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
export const planSchema = z.object({
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(100),
  source: z.string().max(500),
  threshold: weight,
  confirmed: z.boolean(),
  requirements: z.array(z.string().min(1).max(300)).min(1).max(30),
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
        teacher: z.string().max(100).default(""),
        goals: z.array(goal).max(30),
      }),
    )
    .min(1)
    .max(500),
});
export type Plan = z.infer<typeof planSchema>;
export interface Binding {
  gradebookIds: string[];
  goalMap: Record<string, string>;
}
export interface Cycle {
  id: string;
  name: string;
  locked: boolean;
  scores: Record<string, Record<string, number | null>>;
  submitted: Record<string, string | null>;
  bindings: Record<string, Binding>;
  archivedReport?: Report;
  archivedAt?: string;
  sourceVersions?: unknown;
}
export type State = Plan & { cycles: Cycle[]; audit: unknown[] };
const base = { workspaceId: id, revision: z.number().int().nonnegative() };
const reason = z.string().trim().min(1).max(2000);
export const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("college"),
    name: z.string().trim().min(1).max(100),
    managerIds: z.array(id).max(100),
  }),
  z.object({
    action: z.literal("collegeManagers"),
    collegeId: id,
    managerIds: z.array(id).max(100),
    reason,
  }),
  z.object({
    action: z.literal("workspace"),
    collegeId: id,
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("managers"),
    ...base,
    userIds: z.array(id).max(100),
    reason,
  }),
  z.object({ action: z.literal("plan"), ...base, plan: planSchema, reason }),
  z.object({
    action: z.literal("cycle"),
    ...base,
    name: z.string().trim().min(1).max(100),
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
