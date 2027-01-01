import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { querySchema, planSchema } from "./schemas";
import { AccreditationError } from "./errors";
import {
  actionLabels,
  isChange,
  tracePlanChanges,
  type TraceEvent,
  type TraceProof,
} from "./evaluation-trace";

const scope = querySchema.pick({ workspaceId: true }).required();
export const traceQuerySchema = z.union([
  scope,
  scope.extend({ eventId: z.string().trim().min(1).max(100) }),
  scope.extend({
    cycleId: z.string().trim().min(1).max(100),
    address: z.string().min(1).max(1400),
  }),
]);
export type TraceQuery = z.infer<typeof traceQuerySchema>;
type Tx = Prisma.TransactionClient;
type Metadata = {
  id: string;
  actorId: string;
  action: string;
  reason: string;
  createdAt: Date;
  cycleId: string | null;
  label: string | null;
  subject: string | null;
};

async function listEvents(
  tx: Tx,
  schoolId: string,
  workspaceId: string,
): Promise<TraceEvent[]> {
  // 只在追溯页读取事件目录。不把历史状态、学生资料或成绩发送给客户端。
  const rows = await tx.$queryRaw<Metadata[]>`
 SELECT id,"actorId",action,reason,"createdAt",snapshot->>'cycleId' AS "cycleId",
 snapshot->>'approvalLabel' AS label,
 COALESCE(snapshot->>'targetCourse',snapshot->'nameReview'->>'from',snapshot->>'format') AS subject
 FROM "AccreditationEvent" WHERE "workspaceId"=${workspaceId}
 ORDER BY "createdAt" DESC,id DESC`;
  const staff = await tx.user.findMany({
    where: { schoolId, id: { in: [...new Set(rows.map((r) => r.actorId))] } },
    select: {
      id: true,
      username: true,
      profile: { select: { displayName: true } },
    },
  });
  const actors = new Map(
    staff.map((s) => [s.id, s.profile?.displayName || s.username]),
  );
  return rows.map((r) => ({
    id: r.id,
    actor: actors.get(r.actorId) || "历史操作人",
    action: r.action,
    label: r.label || actionLabels[r.action] || r.action,
    subject: r.subject || "",
    time: r.createdAt.toISOString(),
    cycleId: r.cycleId,
    reason: r.reason,
  }));
}

const evidencePlan = planSchema
  .innerType()
  .pick({ version: true, threshold: true, requirements: true, points: true })
  .extend({ formula: z.string().nullish() });
// 两个时间点各自解析本批次的方案。找不到该届次时不能借用另一届或当前工作区的数据。
function projection(side: "before" | "after") {
  return Prisma.sql`(
  SELECT jsonb_build_object('version',p->'version','threshold',p->'threshold',
    'requirements',p->'requirements','points',p->'points','formula',batch->'snapshot'->'formula')
  FROM (SELECT e.snapshot->${side}::text AS s) AS d
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s->'cycles')='array' THEN s->'cycles' ELSE '[]'::jsonb END) batch
  CROSS JOIN LATERAL (SELECT coalesce(batch->'snapshot'->'plan',batch->'plan',s) AS p) effective
  WHERE batch->>'id'=e.snapshot->>'cycleId' AND batch->>'phase' IS DISTINCT FROM '历史补录' LIMIT 1
 )`;
}
export async function traceEvents(tx: Tx, schoolId: string, query: TraceQuery) {
  const { workspaceId } = query;
  if (!("eventId" in query) && !("cycleId" in query))
    return { events: await listEvents(tx, schoolId, workspaceId) };
  const one = "eventId" in query;
  const filter = one
    ? Prisma.sql`e.id=${query.eventId}`
    : Prisma.sql`e.snapshot->>'cycleId'=${query.cycleId} AND e.action IN
 ('plan','mapping','reviewPoints','reviewCourseName','importSyllabi','syncCourseSyllabus','patchPoint','batchEqualizeZeroWeights','patchCourseObj','patchCourseObjBatch','restoreReferenceReport','workflow','binding','importScores','manual')`;
  const rows = await tx.$queryRaw<
    { id: string; prior: unknown; next: unknown }[]
  >`
 SELECT e.id,${projection("before")} AS prior,${projection("after")} AS next
 FROM "AccreditationEvent" e WHERE e."workspaceId"=${workspaceId} AND ${filter}
 ORDER BY e."createdAt" DESC,e.id DESC`;
  if (one && !rows.length)
    throw new AccreditationError("找不到这条操作记录", 404);
  const proofs: TraceProof[] = [];
  let complete = false;
  for (const entry of rows) {
    const before = evidencePlan.safeParse(entry.prior),
      after = evidencePlan.safeParse(entry.next);
    if (!before.success || !after.success) continue;
    complete = true;
    const changes = tracePlanChanges(
      { ...before.data, formula: before.data.formula ?? undefined },
      { ...after.data, formula: after.data.formula ?? undefined },
    );
    for (const row of changes) {
      if (!isChange(row)) continue;
      if (!one && (row.right ?? row.left)?.address !== query.address) continue;
      proofs.push({ eventId: entry.id, row });
    }
  }
  return { proofs, complete };
}
