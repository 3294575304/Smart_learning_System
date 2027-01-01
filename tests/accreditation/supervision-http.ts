import assert from "node:assert/strict";
import type { PrismaClient, Prisma } from "@prisma/client";
import type {
  BoardData,
  SupervisionStatus,
} from "@/services/accreditation/supervision";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";

type Caller = <T>(
  cookie: string,
  body?: unknown,
  status?: number,
  path?: string,
) => Promise<T>;
export async function verifySupervision(
  db: PrismaClient,
  request: Caller,
  session: { a: string; m: string; c: string; t: string; o: string; s: string },
  scope: { collegeId: string; workspaceId: string; cycleId: string },
) {
  assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
  const { a, m, c, t, o, s } = session;
  const { workspaceId, cycleId, collegeId } = scope;
  const target = { workspaceId, cycleId };
  const route = "/api/accreditation/supervision";
  const school = "/api/admin/governance/nudge";
  const query = route + "?role=major&" + new URLSearchParams(target);
  const view = () => request<BoardData>(m, undefined, 200, query);
  const workspace = () =>
    db.accreditationWorkspace.findUniqueOrThrow({
      where: { id: workspaceId },
      select: { revision: true, data: true },
    });
  const before = await workspace();
  const board = await request<BoardData>(
    c,
    undefined,
    200,
    route + "?role=college",
  );
  const course = board.targets.find(
    (w) => w.workspaceId === workspaceId && w.cycleId === cycleId,
  )?.courses[0];
  assert.ok(course);
  await request("", undefined, 401, query);
  await request(s, undefined, 403, query);
  await request(t, undefined, 403, query);
  await request(m, undefined, 403, route + "?role=college");
  await request(c, undefined, 403, route + "?role=school");
  const body = {
    ...scope,
    title: "教学大纲复核",
    anomalyId: "sample",
    message: "请补充说明",
    dueDate: "2099-01-01",
  };
  await request(o, body, 403, school);
  await request(c, body, 403, school);
  await request(a, { ...body, cycleId: "invalid" }, 404, school);
  await request(a, { ...body, dueDate: "2000-01-01" }, 422, school);
  await request(a, { ...body, workspaceId: undefined }, 422, school);
  const { taskId, sentCount } = await request<{
    taskId: string;
    sentCount: number;
  }>(a, body, 200, school);
  assert.equal(sentCount, 2);
  await request(a, body, 409, school);
  assert.equal(
    (await view()).tasks.some((t) => t.taskId === taskId),
    false,
  );
  assert.ok(
    (
      await db.notification.findFirstOrThrow({ where: { sourceId: taskId } })
    ).actionUrl?.includes("taskId=" + taskId),
  );
  const run = async (
    cookie: string,
    operation: string,
    version: number,
    state: SupervisionStatus | number,
    id = taskId,
  ) => {
    const result = await request<{ status: SupervisionStatus }>(
      cookie,
      { ...target, operation, version, taskId: id, message: "核对支撑材料" },
      typeof state === "number" ? state : 200,
      route,
    );
    if (typeof state !== "number") assert.equal(result.status, state);
  };
  await run(a, "close", 1, 409);
  await run(m, "assign", 1, 403);
  await run(c, "assign", 1, "feedback");
  await run(c, "assign", 1, 409);
  await run(t, "respond", 2, 403);
  await run(m, "respond", 2, "acceptance");
  await run(c, "reject", 3, "feedback");
  await run(m, "respond", 4, "acceptance");
  await run(c, "accept", 5, "closure");
  await run(a, "recheck", 6, "acceptance");
  await run(c, "accept", 7, "closure");
  await run(a, "close", 8, "closed");
  await run(a, "close", 9, 409);
  const task = (await view()).tasks.find((t) => t.taskId === taskId)!;
  assert.equal(task.history.length, 9);
  assert.equal(task.status, "closed");
  assert.ok(!("recipientIds" in task));
  assert.ok(
    await db.notification.count({
      where: {
        sourceId: taskId,
        actionUrl: "/admin/supervision?taskId=" + taskId,
      },
    }),
  );
  const direct = {
    ...target,
    course,
    operation: "improve",
    message: "补充文件课改进意见",
    dueDate: body.dueDate,
    title: "文件导入课改进",
  };
  await request(c, { ...direct, course: "虚构课程名称" }, 409, route);
  const prior = await db.accreditationCollege.findUniqueOrThrow({
    where: { id: collegeId },
    select: { audit: true },
  });
  assert.ok(Array.isArray(prior.audit));
  const audit = prior.audit as Prisma.InputJsonArray;
  try {
    await db.accreditationCollege.update({
      where: { id: collegeId },
      data: {
        audit: [
          ...audit,
          { action: "professionalGrant", workspaceId, expires: "2000-01-01" },
        ],
      },
    });
    await request(c, direct, 409, route);
    await request(m, undefined, 403, query);
  } finally {
    await db.accreditationCollege.update({
      where: { id: collegeId },
      data: { audit },
    });
  }
  const improvement = await request<{ taskId: string }>(c, direct, 200, route);
  await run(m, "respond", 1, "acceptance", improvement.taskId);
  await run(c, "accept", 2, "closed", improvement.taskId);
  assert.deepEqual(await workspace(), before);
  console.log(
    "Supervision passed: school routing, college acceptance, return, file-only improvement, expired grants and frozen academic data",
  );
}
