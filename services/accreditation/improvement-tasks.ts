import type { Cycle } from "./schemas";
import {
  operationText,
  owner,
  statusText,
  type SupervisionTask,
} from "./supervision";

type CourseTask = NonNullable<Cycle["tasks"]>[number];

export type ImprovementRow = {
  overdue: boolean;
  closed: boolean;
  mine: boolean;
} & (
  | { kind: "course"; task: CourseTask }
  | { kind: "supervision"; task: SupervisionTask }
);

export type ImprovementFilter =
  "all" | "mine" | "overdue" | "teacher" | "acceptance" | "closed";

export function buildImprovementRows(
  courses: NonNullable<Cycle["tasks"]>,
  supervision: SupervisionTask[],
  today: string,
): ImprovementRow[] {
  // 两种任务各有独立的 ID 和处理流程，同一门课程的任务也不能合并。
  const rows: ImprovementRow[] = supervision.map((task) => ({
    kind: "supervision",
    task,
    closed: task.status === "closed",
    overdue: task.status !== "closed" && task.dueDate < today,
    mine: owner[task.status] === "major",
  }));
  for (const task of courses) {
    rows.push({
      kind: "course",
      task,
      closed: !!task.done,
      overdue: !task.done && !task.feedback && task.due < today,
      mine: !task.done && !!task.feedback,
    });
  }
  return rows;
}

function matches(row: ImprovementRow, filter: ImprovementFilter) {
  switch (filter) {
    case "all":
      return true;
    case "teacher":
      return row.kind === "course" && !row.closed && !row.task.feedback;
    case "acceptance":
      return row.kind === "course"
        ? row.mine
        : row.task.status === "acceptance";
    default:
      return row[filter];
  }
}

function searchText(row: ImprovementRow) {
  if (row.kind === "course") {
    const t = row.task;
    return [
      "课程改进",
      row.closed ? "已验收" : t.feedback ? "待验收" : "待教师反馈",
      t.course,
      t.due,
      t.description,
      t.feedback,
    ].join(" ");
  }
  const t = row.task;
  return [
    "上级督办",
    t.origin === "school" ? "校级督办" : "院级改进",
    statusText[t.status],
    t.college,
    t.major,
    t.cycle,
    t.title,
    t.course,
    t.dueDate,
    t.message,
    ...t.history.flatMap((h) => [
      operationText[h.operation],
      h.actor,
      h.message,
    ]),
  ].join(" ");
}

export function filterImprovementRows(
  rows: ImprovementRow[],
  filter: ImprovementFilter,
  query: string,
): ImprovementRow[] {
  const needle = query.trim().normalize("NFKC").toLowerCase();
  return rows.filter(
    (row) =>
      matches(row, filter) &&
      (!needle ||
        searchText(row).normalize("NFKC").toLowerCase().includes(needle)),
  );
}
