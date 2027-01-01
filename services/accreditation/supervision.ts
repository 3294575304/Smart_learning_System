import { z } from "zod";
import { AccreditationError } from "./errors";

const id = z.string().trim().min(1).max(100);
const target = { workspaceId: id, cycleId: id };
const message = z.string().trim().min(2).max(1000);
const role = z.enum(["school", "college", "major"]);
export type SupervisionRole = z.infer<typeof role>;
export const roleText = {
  school: "校级",
  college: "院级",
  major: "专业",
} as const;
export const statusText = {
  assigned: "待院级分派",
  feedback: "待专业反馈",
  acceptance: "待院级验收",
  closure: "待校级办结",
  closed: "已办结",
} as const;
export type SupervisionStatus = keyof typeof statusText;
export const operationText = {
  issue: "校级督办",
  improve: "发起改进",
  assign: "分派专业",
  respond: "提交反馈",
  accept: "验收通过",
  reject: "退回补充",
  close: "确认办结",
  recheck: "退回院级",
} as const;
export type Operation = keyof typeof operationText;
export const owner: Record<SupervisionStatus, SupervisionRole | null> = {
  assigned: "college",
  feedback: "major",
  acceptance: "college",
  closure: "school",
  closed: null,
};
export const available: Record<SupervisionStatus, Operation[]> = {
  assigned: ["assign"],
  feedback: ["respond"],
  acceptance: ["accept", "reject"],
  closure: ["close", "recheck"],
  closed: [],
};
export const supervisionQuery = z
  .object({ role, workspaceId: id.optional(), cycleId: id.optional() })
  .strict();
const create = {
  ...target,
  title: z.string().trim().min(2).max(200),
  dueDate: z.string().date(),
  message,
};
export const nudgeSchema = z
  .object({
    ...create,
    collegeId: id,
    anomalyId: z.string().trim().min(1).max(256).optional(),
  })
  .strict();
export const supervisionSchema = z.discriminatedUnion("operation", [
  z
    .object({
      ...create,
      operation: z.literal("improve"),
      course: z.string().trim().min(1).max(300).optional(),
    })
    .strict(),
  z
    .object({
      ...target,
      taskId: z.string().uuid(),
      version: z.number().int().positive(),
      message,
      operation: z.enum([
        "assign",
        "respond",
        "accept",
        "reject",
        "close",
        "recheck",
      ]),
    })
    .strict(),
]);
export type Command =
  | z.infer<typeof supervisionSchema>
  | (z.infer<typeof nudgeSchema> & { operation: "issue" });
export const actorRole: Record<Operation, SupervisionRole> = {
  issue: "school",
  improve: "college",
  assign: "college",
  respond: "major",
  accept: "college",
  reject: "college",
  close: "school",
  recheck: "school",
};
export type BatchTarget = {
  collegeId: string;
  college: string;
  workspaceId: string;
  major: string;
  cycleId: string;
  cycle: string;
  courses: string[];
};
export type TaskRecord = Omit<BatchTarget, "courses"> & {
  taskId: string;
  version: number;
  origin: "school" | "college";
  anomalyId?: string;
  course?: string;
  title: string;
  dueDate: string;
  status: SupervisionStatus;
  operation: Operation;
  actor: string;
  message: string;
  at: string;
};
export type SupervisionTask = TaskRecord & {
  history: Pick<TaskRecord, "operation" | "actor" | "message" | "at">[];
};
export type BoardData = {
  tasks: SupervisionTask[];
  targets: BatchTarget[];
  today: string;
};
export function chinaDate(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export function advance(
  task: TaskRecord,
  cmd: Extract<Command, { taskId: string }>,
  role: SupervisionRole,
): SupervisionStatus {
  if (
    task.taskId !== cmd.taskId ||
    task.workspaceId !== cmd.workspaceId ||
    task.cycleId !== cmd.cycleId
  )
    throw new AccreditationError("未找到本批次的督办任务", 404);
  if (task.version !== cmd.version)
    throw new AccreditationError("任务已更新，请刷新后再处理", 409);
  if (actorRole[cmd.operation] !== role)
    throw new AccreditationError("当前身份无权执行该操作", 403);
  if (!available[task.status].includes(cmd.operation))
    throw new AccreditationError("当前阶段不支持此操作，请刷新任务", 409);
  switch (cmd.operation) {
    case "assign":
    case "reject":
      return "feedback";
    case "respond":
    case "recheck":
      return "acceptance";
    case "accept":
      return task.origin === "school" ? "closure" : "closed";
    case "close":
      return "closed";
  }
}
export function collectTasks(rows: TaskRecord[]): SupervisionTask[] {
  const tasks = new Map<string, SupervisionTask>();
  for (const row of [...rows].sort((a, b) => a.version - b.version)) {
    const history = tasks.get(row.taskId)?.history ?? [];
    const { operation, actor, message, at } = row;
    history.push({ operation, actor, message, at });
    tasks.set(row.taskId, { ...row, history });
  }
  return [...tasks.values()].sort(
    (a, b) =>
      Number(a.status === "closed") - Number(b.status === "closed") ||
      a.dueDate.localeCompare(b.dueDate) ||
      b.at.localeCompare(a.at),
  );
}
