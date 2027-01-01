import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  actorRole,
  chinaDate,
  collectTasks,
  nudgeSchema,
  supervisionSchema,
  type TaskRecord,
  type Command,
} from "@/services/accreditation/supervision";

const target = { workspaceId: "w", cycleId: "b" };
const initial: TaskRecord = {
  ...target,
  college: "测试学院",
  collegeId: "c",
  major: "专业",
  cycle: "2026级",
  origin: "school",
  title: "补充核对",
  dueDate: "2027-01-02",
  taskId: "6a2fccbe-1881-4ab4-bd72-56962ef27ac6",
  operation: "issue",
  status: "assigned",
  version: 1,
  message: "核对支撑",
  actor: "校级",
  at: "2026-12-31T00:00:00Z",
};
type Action = Extract<Command, { taskId: string }>;
function command(row: TaskRecord, operation: Action["operation"]): Action {
  return {
    ...target,
    taskId: row.taskId,
    version: row.version,
    operation,
    message: "已按要求跟进",
  };
}
function step(row: TaskRecord, op: Action["operation"]): TaskRecord {
  const cmd = command(row, op);
  return {
    ...row,
    status: advance(row, cmd, actorRole[op]),
    version: row.version + 1,
    operation: op,
    message: cmd.message,
  };
}
test("校级督办按角色流转，支持退回再验收与复查，版本排序不依赖写入顺序", () => {
  const rows = [initial];
  for (const op of [
    "assign",
    "respond",
    "reject",
    "respond",
    "accept",
    "recheck",
    "accept",
    "close",
  ] as const)
    rows.push(step(rows.at(-1)!, op));
  assert.deepEqual(
    rows.map((x) => x.status),
    [
      "assigned",
      "feedback",
      "acceptance",
      "feedback",
      "acceptance",
      "closure",
      "acceptance",
      "closure",
      "closed",
    ],
  );
  const [task] = collectTasks(rows.reverse());
  assert.equal(task.version, 9);
  assert.equal(task.history.length, 9);
  assert.equal(task.history[0].message, initial.message);
  assert.throws(() => step(task, "close"), /当前阶段/);
});
test("院级文件课改进由专业反馈、学院直接验收办结", () => {
  const task: TaskRecord = {
    ...initial,
    origin: "college",
    operation: "improve",
    course: "高等数学",
    status: "feedback",
  };
  assert.equal(step(step(task, "respond"), "accept").status, "closed");
  assert.throws(() => step(task, "accept"), /当前阶段/);
});
test("拒绝同名任务跨专业、跨届次、重复提交、越权或跳步", () => {
  const cmd = command(initial, "assign");
  assert.throws(
    () => advance(initial, { ...cmd, workspaceId: "w2" }, "college"),
    /未找到/,
  );
  assert.throws(
    () => advance(initial, { ...cmd, cycleId: "b2" }, "college"),
    /未找到/,
  );
  assert.throws(() => advance(initial, cmd, "major"), /无权/);
  assert.throws(
    () => advance(step(initial, "assign"), cmd, "college"),
    /已更新/,
  );
  assert.throws(() => step(initial, "close"), /当前阶段/);
});
test("要求有效截止日、批次、反馈和版本，不接受伪造责任人", () => {
  const { collegeId, title, message, dueDate } = initial;
  const newTask = { ...target, collegeId, title, message, dueDate };
  assert.ok(nudgeSchema.safeParse(newTask).success);
  for (const extra of [
    { dueDate: "2026-02-29" },
    { cycleId: "" },
    { message: " " },
    { recipientId: "u1" },
  ])
    assert.equal(
      nudgeSchema.safeParse({ ...newTask, ...extra }).success,
      false,
    );
  assert.equal(
    supervisionSchema.safeParse({ ...command(initial, "assign"), version: 0 })
      .success,
    false,
  );
  assert.equal(chinaDate(Date.parse("2026-12-31T16:00:00Z")), "2027-01-01");
});
