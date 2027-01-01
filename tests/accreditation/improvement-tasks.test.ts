import assert from "node:assert/strict";
import test from "node:test";
import {
  buildImprovementRows,
  filterImprovementRows,
  type ImprovementFilter,
} from "@/services/accreditation/improvement-tasks";
import type { SupervisionTask } from "@/services/accreditation/supervision";

const today = "2027-01-05";
const due = "2027-01-04";
const course = {
  id: "A",
  course: "软件测试",
  description: "复核 OBJ-1 成绩",
  due,
};
const notice: SupervisionTask = {
  taskId: "A",
  workspaceId: "w",
  cycleId: "26",
  collegeId: "c",
  college: "计算机学院",
  major: "软件工程",
  cycle: "2026级",
  course: course.course,
  title: "整改报告",
  dueDate: due,
  status: "feedback",
  origin: "school",
  operation: "assign",
  version: 2,
  at: "2027-01-02T08:00:00Z",
  actor: "院长",
  message: "请核对试卷",
  history: [
    {
      operation: "issue",
      at: "2027-01-01T08:00:00Z",
      actor: "教务处",
      message: "补充评分标准",
    },
  ],
};

test("督办和课程原顺序保留，同课同 ID 也不丢失或改写原始记录", () => {
  const courses = [course, { ...course, id: "B" }];
  const notices = [notice, { ...notice, taskId: "B" }];
  const original = structuredClone([courses, notices]);
  const rows = buildImprovementRows(courses, notices, today);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["supervision", "supervision", "course", "course"],
  );
  [...notices, ...courses].forEach((task, i) =>
    assert.equal(rows[i].task, task),
  );
  assert.deepEqual([courses, notices], original);
  assert.deepEqual(buildImprovementRows([], [], today), []);
});

test("专业待办区分专业反馈和课程验收，待验收筛选另含院级验收", () => {
  const rows = buildImprovementRows(
    [
      course,
      { ...course, id: "B", feedback: "已更正" },
      { ...course, id: "C", done: true },
    ],
    [
      notice,
      { ...notice, taskId: "B", status: "acceptance" },
      { ...notice, taskId: "C", status: "closure" },
      { ...notice, taskId: "D", status: "closed" },
    ],
    today,
  );
  function indexes(filter: ImprovementFilter) {
    return filterImprovementRows(rows, filter, "").map((row) =>
      rows.indexOf(row),
    );
  }
  assert.deepEqual(indexes("mine"), [0, 5]);
  assert.deepEqual(indexes("teacher"), [4]);
  assert.deepEqual(indexes("acceptance"), [1, 5]);
  assert.deepEqual(indexes("overdue"), [0, 1, 2, 4]);
  assert.deepEqual(indexes("closed"), [3, 6]);
  assert.deepEqual(indexes("all"), [0, 1, 2, 3, 4, 5, 6]);
});

test("截止日当天不逾期，教师已反馈的课程不计入逾期", () => {
  const rows = buildImprovementRows(
    [
      { ...course, due: today },
      { ...course, id: "B", feedback: "已提交" },
    ],
    [{ ...notice, dueDate: today }],
    today,
  );
  assert.deepEqual(filterImprovementRows(rows, "overdue", ""), []);
});

test("按任务来源、专业届次、课程、反馈及历史记录检索，并与状态筛选取交集", () => {
  const college: SupervisionTask = {
    ...notice,
    taskId: "B",
    origin: "college",
    title: "补交附件",
    course: undefined,
    message: "整理实验数据",
    history: [],
  };
  const tasks = [{ ...course, feedback: "已复查考核方案" }];
  const rows = buildImprovementRows(tasks, [notice, college], today);
  const search = (query: string, filter: ImprovementFilter = "all") =>
    filterImprovementRows(rows, filter, query);
  for (const keyword of [
    "校级督办",
    "整改报告",
    "核对试卷",
    "教务处",
    "补充评分标准",
  ])
    assert.deepEqual(search(keyword), [rows[0]]);
  for (const keyword of ["课程改进", "  obj－1 ", "复查考核方案"])
    assert.deepEqual(search(keyword), [rows[2]]);
  assert.deepEqual(search("院级改进"), [rows[1]]);
  assert.deepEqual(search("软件工程"), rows.slice(0, 2));
  assert.deepEqual(search("2026级"), rows.slice(0, 2));
  assert.deepEqual(search("软件测试"), [rows[0], rows[2]]);
  assert.deepEqual(search("软件测试", "acceptance"), [rows[2]]);
  assert.deepEqual(search("   "), rows);
  assert.deepEqual(search("院级改进", "closed"), []);
});
