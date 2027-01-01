import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuthenticatedUser } from "@/services/auth/types";
import { requireUserSchoolId } from "@/services/schools/tenant";
import { validGrant } from "./access";
import { AccreditationError } from "./errors";
import {
  actorRole,
  advance,
  chinaDate,
  collectTasks,
  operationText,
  owner,
  roleText,
  type BatchTarget,
  type BoardData,
  type Command,
  type SupervisionRole,
  type TaskRecord,
} from "./supervision";

type Tx = Prisma.TransactionClient;
type Scope = {
  id: string;
  managerIds: string[];
  college: { id: string; managerIds: string[]; audit: Prisma.JsonValue };
};
function denied(): never {
  throw new AccreditationError("当前账号没有本批次的管理权限或授权已到期", 403);
}
async function allowed(
  tx: Tx,
  user: AuthenticatedUser,
  schoolId: string,
  role: SupervisionRole,
  workspaceId?: string,
) {
  if (user.role !== (role === "school" ? Role.ADMIN : Role.TEACHER)) denied();
  const list = await tx.accreditationWorkspace.findMany({
    where: {
      id: workspaceId,
      college: {
        schoolId,
        ...(role === "college" ? { managerIds: { has: user.id } } : {}),
      },
      ...(role === "major" ? { managerIds: { has: user.id } } : {}),
    },
    select: {
      id: true,
      managerIds: true,
      college: { select: { id: true, managerIds: true, audit: true } },
    },
  });
  const scopes = list.filter(
    (w) =>
      role === "school" ||
      validGrant(w.college.audit, role === "major" ? w.id : undefined),
  );
  if (!scopes.length && (workspaceId || role !== "school")) denied();
  return scopes;
}

// Avoid loading any grades, rosters or historical score snapshots into the board.
async function batches(
  tx: Tx,
  ids: string[],
  courses: boolean,
  cycleId?: string,
) {
  if (!ids.length) return [];
  return tx.$queryRaw<BatchTarget[]>(Prisma.sql`
 SELECT w.id AS "workspaceId",w.name AS major,c.id AS "collegeId",c.name AS college,
 b->>'id' AS "cycleId",b->>'name' AS cycle,
 CASE WHEN ${courses} THEN ARRAY(SELECT item->>'name' FROM jsonb_array_elements(COALESCE(b->'plan'->'courses',w.data->'courses','[]'::jsonb)) item ORDER BY item->>'name') ELSE ARRAY[]::text[] END AS courses
 FROM "AccreditationWorkspace" w JOIN "AccreditationCollege" c ON c.id=w."collegeId"
 CROSS JOIN LATERAL jsonb_array_elements(w.data->'cycles') b
 WHERE w.id IN (${Prisma.join(ids)}) ${cycleId ? Prisma.sql`AND b->>'id'=${cycleId}` : Prisma.empty}
 ORDER BY c.name,w.name,b->>'name' DESC`);
}

async function records(
  tx: Tx,
  ids: string[],
  cycleId?: string,
  taskId?: string,
) {
  if (!ids.length) return [];
  const rows = await tx.accreditationEvent.findMany({
    where: {
      workspaceId: { in: ids },
      action: { in: ["nudge", "supervision"] },
      AND: [
        { snapshot: { path: ["kind"], equals: "supervision-v1" } },
        ...(cycleId
          ? [{ snapshot: { path: ["cycleId"], equals: cycleId } }]
          : []),
        ...(taskId ? [{ snapshot: { path: ["taskId"], equals: taskId } }] : []),
      ],
    },
    select: { snapshot: true },
  });
  return rows.map((r) => (r.snapshot as unknown as { task: TaskRecord }).task);
}
export async function readSupervision(
  user: AuthenticatedUser,
  q: { role: SupervisionRole; workspaceId?: string; cycleId?: string },
): Promise<BoardData> {
  if (q.role === "major" && (!q.workspaceId || !q.cycleId))
    throw new AccreditationError("请选择专业和评价批次");
  return prisma.$transaction(
    async (tx) => {
      const schoolId = await requireUserSchoolId(user.id, tx);
      const ids = (
        await allowed(tx, user, schoolId, q.role, q.workspaceId)
      ).map((w) => w.id);
      const targets = await batches(tx, ids, q.role === "college", q.cycleId);
      const tasks = collectTasks(await records(tx, ids, q.cycleId)).filter(
        (t) => q.role !== "major" || t.status !== "assigned",
      );
      return { targets, tasks, today: chinaDate() };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

async function recipients(
  tx: Tx,
  scope: Scope,
  role: SupervisionRole,
  schoolId: string,
  actorId: string,
) {
  if (
    role !== "school" &&
    !validGrant(scope.college.audit, role === "major" ? scope.id : undefined)
  )
    return [];
  const ids = role === "college" ? scope.college.managerIds : scope.managerIds;
  const users = await tx.user.findMany({
    where: {
      schoolId,
      status: "ACTIVE",
      deletedAt: null,
      role: role === "school" ? Role.ADMIN : Role.TEACHER,
      id: { not: actorId, ...(role === "school" ? {} : { in: ids }) },
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}
async function notify(
  tx: Tx,
  scope: Scope,
  schoolId: string,
  actorId: string,
  task: TaskRecord,
) {
  const next = owner[task.status];
  const roles: SupervisionRole[] = next ? [next] : ["major", "college"];
  const seen = new Set<string>();
  for (const role of roles) {
    const ids = (await recipients(tx, scope, role, schoolId, actorId)).filter(
      (id) => !seen.has(id),
    );
    if (!ids.length && next)
      throw new AccreditationError(
        roleText[role] + "暂无其他有效负责人，请核对账号状态与授权期限",
        409,
      );
    if (!ids.length) continue;
    const { workspaceId, cycleId, taskId } = task;
    const actionUrl =
      role === "school"
        ? "/admin/supervision?" + new URLSearchParams({ taskId })
        : "/teacher/accreditation/improvement?" +
          new URLSearchParams({ workspaceId, cycleId, taskId });
    await tx.notification.createMany({
      data: ids.map((recipientId) => ({
        recipientId,
        type: "SYSTEM_ANNOUNCEMENT",
        sourceType: "ANNOUNCEMENT",
        sourceId: taskId,
        deduplicationKey: "supervision:" + taskId + ":" + task.version,
        title: (
          "【" +
          (next ? operationText[task.operation] : "已办结") +
          "】" +
          task.title
        ).slice(0, 100),
        content: [
          task.college,
          task.major,
          task.cycle,
          "截止 " + task.dueDate,
          task.message,
        ].join(" · "),
        actionUrl,
      })),
    });
    ids.forEach((id) => seen.add(id));
  }
  return [...seen];
}

export async function writeSupervision(user: AuthenticatedUser, cmd: Command) {
  return prisma.$transaction(async (tx) => {
    const schoolId = await requireUserSchoolId(user.id, tx);
    const role = actorRole[cmd.operation];
    // Serialize appends within this workspace without bumping the academic data revision.
    const rows = await tx.$queryRaw<
      { id: string }[]
    >`SELECT w.id FROM "AccreditationWorkspace" w JOIN "AccreditationCollege" c ON c.id=w."collegeId" WHERE w.id=${cmd.workspaceId} AND c."schoolId"=${schoolId} FOR UPDATE OF w FOR SHARE OF c`;
    if (!rows.length) denied();
    const [scope] = await allowed(tx, user, schoolId, role, cmd.workspaceId);
    const [batch] = await batches(
      tx,
      [scope.id],
      cmd.operation === "improve",
      cmd.cycleId,
    );
    if (!batch) throw new AccreditationError("请选择本专业的有效批次", 404);
    const { courses, ...target } = batch;
    const fields = {
      operation: cmd.operation,
      message: cmd.message,
      actor: user.displayName || roleText[role] + "管理员",
      at: new Date().toISOString(),
    };
    let task: TaskRecord;
    if ("taskId" in cmd) {
      const [prior] = collectTasks(
        await records(tx, [scope.id], cmd.cycleId, cmd.taskId),
      );
      if (!prior) throw new AccreditationError("未找到本批次的任务", 404);
      const status = advance(prior, cmd, role);
      const { history, ...last } = prior;
      // Even if an account has since changed roles, it cannot accept its own feedback.
      if (cmd.operation === "accept" || cmd.operation === "reject") {
        const feedback = await tx.accreditationEvent.findFirst({
          where: {
            workspaceId: scope.id,
            action: "supervision",
            AND: [
              { snapshot: { path: ["taskId"], equals: cmd.taskId } },
              { snapshot: { path: ["operation"], equals: "respond" } },
            ],
          },
          orderBy: { createdAt: "desc" },
          select: { actorId: true },
        });
        if (feedback?.actorId === user.id)
          throw new AccreditationError("请由其他院级管理员验收本人反馈", 403);
      }
      task = { ...last, ...fields, status, version: history.length + 1 };
    } else {
      if (cmd.dueDate < chinaDate())
        throw new AccreditationError("截止日期不能早于今天");
      if (cmd.operation === "issue" && cmd.collegeId !== scope.college.id)
        throw new AccreditationError("专业与学院不匹配", 404);
      const course = cmd.operation === "improve" ? cmd.course : undefined;
      if (course && !courses.includes(course))
        throw new AccreditationError("所选课程不在本批次培养方案中", 409);
      const anomalyId = cmd.operation === "issue" ? cmd.anomalyId : undefined;
      const tasks = collectTasks(await records(tx, [scope.id], cmd.cycleId));
      if (
        tasks.some(
          (t) =>
            t.status !== "closed" &&
            t.origin === role &&
            ((anomalyId && anomalyId === t.anomalyId) ||
              (t.title === cmd.title &&
                t.course === course &&
                !anomalyId &&
                !t.anomalyId)),
        )
      )
        throw new AccreditationError(
          "该批次已有相同待办，请在督办记录中跟进",
          409,
        );
      task = {
        ...target,
        ...fields,
        taskId: randomUUID(),
        version: 1,
        origin: cmd.operation === "issue" ? "school" : "college",
        title: cmd.title,
        dueDate: cmd.dueDate,
        status: cmd.operation === "issue" ? "assigned" : "feedback",
        ...(course ? { course } : {}),
        ...(anomalyId ? { anomalyId } : {}),
      };
    }
    const recipientIds = await notify(tx, scope, schoolId, user.id, task);
    await tx.accreditationEvent.create({
      data: {
        workspaceId: scope.id,
        actorId: user.id,
        action: cmd.operation === "issue" ? "nudge" : "supervision",
        reason: [
          operationText[cmd.operation],
          task.cycle,
          task.title,
          "截止 " + task.dueDate,
          cmd.message,
        ].join(" · "),
        snapshot: {
          task,
          taskId: task.taskId,
          cycleId: task.cycleId,
          version: task.version,
          operation: task.operation,
          kind: "supervision-v1",
          recipientIds,
        },
      },
    });
    return {
      taskId: task.taskId,
      status: task.status,
      sentCount: recipientIds.length,
    };
  });
}
