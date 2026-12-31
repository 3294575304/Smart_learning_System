import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AccreditationError } from "./errors";
import type { Cycle } from "./schemas";

const key = z.string().trim().min(1).max(100);
export const objectiveQuery = z
  .object({
    workspaceId: key,
    cycleId: key,
    course: z.string().trim().min(1).max(300),
    goal: key,
    revision: z.coerce.number().int().nonnegative(),
  })
  .strict();
export type ObjectiveQuery = z.infer<typeof objectiveQuery>;

const sourceSchema = z.array(
  z.object({
    targetCourse: z.string(),
    runId: key,
    gradebookId: key,
    publicationId: key,
  }),
);
const part = z.object({
  componentId: key,
  componentWeight: z.coerce.number().nonnegative(),
  allocationRate: z.coerce.number().nonnegative(),
  componentStatus: z.enum(["COMPLETE", "INCOMPLETE", "EXEMPT"]).nullable(),
  componentScore: z.coerce.number().finite().nullable(),
});
const sourceLabels: Record<string, string> = {
  manual: "单课手工报送",
  importScores: "成绩表导入",
  patchCourseObj: "单课报告或手工核定",
  patchCourseObjBatch: "批量报送课程目标",
};
export async function objectiveEvidence(
  tx: Prisma.TransactionClient,
  input: ObjectiveQuery,
  cycle: Cycle,
  sources: unknown,
  schoolId: string,
  teacherId?: string,
) {
  const { workspaceId, cycleId, course, goal } = input;
  const submitted = cycle.submitted[course];
  const score = cycle.scores[course]?.[goal] ?? null;
  const binding = cycle.bindings?.[course];
  if (!binding) {
    // Only attribute a score to an event that actually changed this course's submission.
    const [event] = submitted
      ? await tx.$queryRaw<{ action: string; createdAt: Date }[]>`
      SELECT e.action,e."createdAt" FROM "AccreditationEvent" e
      CROSS JOIN LATERAL jsonb_array_elements(e.snapshot->'after'->'cycles') AS batch
      WHERE e."workspaceId"=${workspaceId} AND e.snapshot->>'cycleId'=${cycleId}
        AND e.action IN ('manual','importScores','patchCourseObj','patchCourseObjBatch')
        AND batch->>'id'=${cycleId} AND batch->'submitted'->>${course}::text=${submitted}
        AND batch->'scores'->${course}::text->${goal}::text=to_jsonb(${score}::double precision)
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.snapshot->'before'->'cycles') AS prior
          WHERE prior->>'id'=${cycleId} AND prior->'submitted'->>${course}::text=${submitted})
      ORDER BY e."createdAt" DESC LIMIT 1`
      : [];
    return {
      kind: "reported" as const,
      score,
      submitted,
      label: event
        ? sourceLabels[event.action]
        : submitted
          ? "已报送成绩（原始渠道未记录）"
          : "尚未报送",
      classes: [],
    };
  }
  const code = binding.goalMap[goal];
  const parsed = sourceSchema.safeParse(sources);
  const versions = parsed.success
    ? parsed.data.filter(
        (s) =>
          s.targetCourse === course &&
          binding.gradebookIds.includes(s.gradebookId),
      )
    : [];
  if (
    !code ||
    !teacherId ||
    !versions.length ||
    versions.length !== binding.gradebookIds.length
  )
    throw new AccreditationError(
      "没有可核验的源成绩版本，请查看本批次已保留的班级汇总。",
      409,
    );
  const runs = await tx.courseOutcomeAttainmentRun.findMany({
    where: {
      course: { teacherId, teacher: { schoolId } },
      OR: versions.map((s) => ({
        id: s.runId,
        gradebookId: s.gradebookId,
        gradebookPublicationId: s.publicationId,
      })),
    },
    orderBy: { classroomId: "asc" },
    select: {
      versionNumber: true,
      calculationRuleVersion: true,
      classroom: { select: { name: true } },
      course: { select: { term: true } },
      scheme: { select: { components: { select: { id: true, name: true } } } },
      results: {
        where: { outcomeCode: code },
        select: {
          participantCount: true,
          excludedCount: true,
          meanScore: true,
          attainmentIndex: true,
          students: {
            orderBy: { id: "asc" },
            select: { status: true, score: true, evidenceJson: true },
          },
        },
      },
    },
  });
  if (
    runs.length !== versions.length ||
    runs.some((r) => r.results.length !== 1)
  )
    throw new AccreditationError(
      "原始版本或课程归属已变化，暂时无法核验明细。",
      409,
    );
  const classes = runs.map((run) => {
    const result = run.results[0];
    const names = new Map(run.scheme.components.map((c) => [c.id, c.name]));
    return {
      name: run.classroom.name,
      term: run.course.term,
      version: run.versionNumber,
      rule: run.calculationRuleVersion,
      mean: result.meanScore?.toNumber() ?? null,
      value: result.attainmentIndex?.toNumber() ?? null,
      participants: result.participantCount,
      excluded: result.excludedCount,
      students: result.students.map((row) => {
        const evidence = part.array().safeParse(row.evidenceJson);
        return {
          status: row.status,
          score: row.score?.toNumber() ?? null,
          parts: evidence.success
            ? evidence.data.map((e) => ({
                name: names.get(e.componentId) ?? "考核项",
                weight: e.componentWeight,
                rate: e.allocationRate,
                status: e.componentStatus,
                score: e.componentScore,
                effective: (e.componentWeight * e.allocationRate) / 100,
              }))
            : [],
        };
      }),
    };
  });
  return {
    kind: "platform" as const,
    score,
    submitted,
    label: "平台正式成绩",
    code,
    classes,
  };
}
export type ObjectiveEvidence = Awaited<ReturnType<typeof objectiveEvidence>>;
