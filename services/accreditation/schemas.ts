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
              level: z.enum(["H", "M", "L", "待核对"]).optional(),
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
        category: z.enum(["CORE", "PRACTICE", "PUBLIC"]).optional(),
        syllabusName: z.string().max(255).optional(),
        syllabusUploadedAt: z.string().max(64).optional(),
        syllabusSummary: z.string().max(1000).optional(),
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
  cohort?: {
    course: string;
    className: string;
    term: string;
    count: number;
    goals: { code: string; participants: number; value: string | null }[];
  }[];
  reviews?: Record<
    string,
    { status: "通过" | "退回"; by: string; reason: string; stamp: string }
  >;
  authors?: Record<string, string>;
  phase?: "院级审核" | "已退回" | "已发布";
  submittedBy?: string;
  tasks?: {
    id: string;
    course: string;
    description: string;
    due: string;
    feedback?: string;
    done?: boolean;
  }[];
  archivedReport?: Report;
  archivedAt?: string;
  sourceVersions?: unknown;
}
export type State = Plan & {
  approval?: {
    by: string;
    status: "待审核" | "已通过" | "已退回";
    reason: string;
  };
  cycles: Cycle[];
  audit: unknown[];
};
const base = { workspaceId: id, revision: z.number().int().nonnegative() };
const reason = z.string().trim().min(1).max(2000);
export const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("roster"),
    collegeId: id,
    userIds: z.array(id).max(3000),
    reason,
  }),
  z.object({
    action: z.literal("decision"),
    ...base,
    approve: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal("remind"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    reason,
  }),
  z.object({
    action: z.literal("review"),
    ...base,
    cycleId: id,
    courses: z.array(courseName).min(1).max(500),
    approve: z.boolean(),
    reason,
  }),
  z.object({
    action: z.literal("workflow"),
    ...base,
    cycleId: id,
    step: z.enum(["submit", "publish", "return"]),
    reason,
  }),
  z.object({
    action: z.literal("importScores"),
    ...base,
    cycleId: id,
    rows: z
      .array(z.object({ course: courseName, scores: z.record(weight) }))
      .min(1)
      .max(500),
    reason,
  }),
  z.object({
    action: z.literal("task"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    due: z.string().date(),
    reason,
  }),
  z.object({
    action: z.literal("feedback"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    taskId: id,
    reason,
  }),
  z.object({
    action: z.literal("accept"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    taskId: id,
    reason,
  }),
  z.object({
    action: z.literal("college"),
    name: z.string().trim().min(1).max(100),
    managerIds: z.array(id).max(100),
  }),
  z.object({
    action: z.literal("collegeManagers"),
    expires: z.string().date().optional(),
    collegeId: id,
    managerIds: z.array(id).max(100),
    reason,
  }),
  z.object({
    action: z.literal("workspace"),
    template: z.enum(["computer", "security"]).optional(),
    collegeId: id,
    name: z.string().trim().min(1).max(100),
  }),
  z.object({
    action: z.literal("managers"),
    expires: z.string().date().optional(),
    ...base,
    userIds: z.array(id).max(100),
    reason,
  }),
  z.object({ action: z.literal("plan"), ...base, plan: planSchema, reason }),
  z.object({
    action: z.literal("finalizePlan"),
    ...base,
    mode: z.enum(["lock", "unlock"]),
    reason,
  }),
  z.object({
    action: z.literal("syncCourseSyllabus"),
    ...base,
    targetCourse: courseName,
    category: z.enum(["CORE", "PRACTICE", "PUBLIC"]).optional(),
    teacherId: z.string().max(100).optional(),
    syllabusName: z.string().max(255).optional(),
    syllabusSummary: z.string().max(1000).optional(),
    goals: z.array(goal).max(30).optional(),
    syncToTeacherCourse: z.boolean().optional(),
    reason,
  }),
  z.object({
    action: z.literal("patchPoint"),
    ...base,
    pointId: z.string().regex(/^\d+-\d+$/),
    supports: z
      .array(z.object({ course: courseName, weight }))
      .min(1)
      .max(100),
    reason,
  }),
  z.object({
    action: z.literal("patchCourseObj"),
    ...base,
    cycleId: id,
    targetCourse: courseName,
    objectives: z
      .array(
        z.object({
          id: goal.shape.id,
          name: z.string().trim().min(1).max(300),
          alpha: weight,
          score: weight,
        }),
      )
      .min(1)
      .max(30),
    reason,
  }),
  z.object({
    action: z.literal("patchCourseObjBatch"),
    ...base,
    cycleId: id,
    items: z
      .array(
        z.object({
          targetCourse: courseName,
          objectives: z
            .array(
              z.object({
                id: goal.shape.id,
                name: z.string().trim().min(1).max(300),
                alpha: weight,
                score: weight,
              }),
            )
            .min(1)
            .max(30),
        }),
      )
      .min(1)
      .max(200),
    reason,
  }),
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
