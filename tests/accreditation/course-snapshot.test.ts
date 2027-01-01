import assert from "node:assert/strict";
import test from "node:test";
import {
  courseSnapshotRows,
  filterCourseResults,
  groupByIndicator,
  summarizeRequirements,
  defaultIndicator,
} from "@/services/accreditation/course-snapshot";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { Plan } from "@/services/accreditation/schemas";

const plan: Plan = {
  name: "计算机",
  version: "2024版",
  source: "测试",
  threshold: 0.6,
  confirmed: true,
  requirements: ["工程知识", "问题分析"],
  courses: ["高等数学Ⅰ", "数据结构"].map((name) => ({
    name,
    teacher: "",
    teacherId: "",
    goals: ["OBJ-1", "OBJ-2"].map((id) => ({ id, name: id })),
  })),
  points: [
    {
      id: "1-1",
      description: "运用数学知识",
      supports: [
        {
          course: "高等数学Ⅰ",
          weight: 0.25,
          goals: [{ id: "OBJ-1", weight: 1 }],
        },
        {
          course: "数据结构",
          weight: 0.75,
          goals: [{ id: "OBJ-2", weight: 1 }],
        },
      ],
    },
    {
      id: "2-1",
      description: "问题分析",
      supports: [
        { course: "高等数学Ⅰ", weight: 1, goals: [{ id: "OBJ-1", weight: 1 }] },
      ],
    },
  ],
};
const cycle = {
  scores: {
    高等数学Ⅰ: { "OBJ-1": 0.835, "OBJ-2": 0 },
    数据结构: { "OBJ-1": null },
  },
  submitted: { 高等数学Ⅰ: "2026-12-01" },
  cohort: [16, 20].map((count) => ({
    course: "高等数学Ⅰ",
    term: "2024",
    className: "示例班",
    count,
    goals: [],
  })),
};

test("课程快照按课程和 OBJ 汇总同一目标的多个指标点，使用各自的课程支撑权重", () => {
  const [math, data] = courseSnapshotRows(plan, cycle);
  assert.deepEqual(
    math.objectives[0].points.map((p) => [
      p.pointId,
      p.courseWeight,
      p.pointDescription,
    ]),
    [
      ["1-1", 0.25, "运用数学知识"],
      ["2-1", 1, "问题分析"],
    ],
  );
  assert.deepEqual(data.objectives[0].points, []);
  assert.equal(data.objectives[1].points[0].courseWeight, 0.75);
  assert.equal(data.objectives[1].points[0].pointId, "1-1");
});

test("未关联目标也保留成绩，零分、缺报、人数与原始记录互不影响", () => {
  const original = structuredClone({ plan, cycle });
  const [math, data] = courseSnapshotRows(plan, cycle);
  assert.equal(math.minObj, 0);
  assert.deepEqual(math.objectives[1], { id: "OBJ-2", score: 0, points: [] });
  assert.equal(math.participants, 36);
  assert.equal(data.minObj, null);
  assert.equal(data.participants, null);
  assert.deepEqual({ plan, cycle }, original);
});

test("历史的空映射、多目标和已删除目标均单列待确认，不分摊或猜测成绩", () => {
  const old = structuredClone(plan);
  old.points = [
    [],
    [
      { id: "OBJ-1", weight: 0.4 },
      { id: "OBJ-2", weight: 0.6 },
    ],
    [{ id: "OBJ-3", weight: 1 }],
  ].map((goals, i) => ({
    id: "1-" + (i + 1),
    description: "",
    supports: [{ course: "高等数学Ⅰ", weight: 1, goals }],
  }));
  const [math] = courseSnapshotRows(old, cycle);
  assert.deepEqual(
    math.objectives.map((o) => [o.id, o.score, o.points.map((p) => p.pointId)]),
    [
      ["OBJ-1", 0.835, []],
      ["OBJ-2", 0, []],
      [null, null, ["1-1", "1-2", "1-3"]],
    ],
  );
  old.courses[0].goals = [];
  assert.equal(
    courseSnapshotRows(old, cycle)[0].objectives[0].points.length,
    3,
  );
});

test("课程名、OBJ、指标点检索支持全角和忽略大小写，保留命中课程的完整映射", () => {
  const rows = courseSnapshotRows(plan, cycle);
  const groups = groupByIndicator(plan, rows);
  const search = (query: string) =>
    filterCourseResults(rows, groups, query, 0).rows;
  assert.deepEqual(search("高等数学 I"), [rows[0]]);
  assert.deepEqual(search("obj-２"), rows);
  assert.deepEqual(search(" 2-1 "), [rows[0]]);
  assert.deepEqual(search("5-2"), []);
});

test("按指标点分组时只列对应 OBJ，筛选不改变整组权重与正式达成度", () => {
  const courses = courseSnapshotRows(plan, cycle);
  const groups = groupByIndicator(plan, courses, {
    points: [
      {
        id: "1-1",
        value: 0.7645,
        description: "",
        sum: 1,
        issues: [],
        details: [],
      },
    ],
  });
  assert.deepEqual(
    groups[0].supports.map((s) => [
      s.row.name,
      s.goal,
      s.weight,
      s.contribution,
    ]),
    [
      ["高等数学Ⅰ", "OBJ-1", 0.25, 0.835 * 0.25],
      ["数据结构", "OBJ-2", 0.75, null],
    ],
  );
  const subset = filterCourseResults(courses, groups, "高等数学 I", 0);
  assert.equal(subset.groups.length, 2);
  assert.equal(subset.groups[0].supports.length, 1);
  assert.equal(subset.groups[0].total, 2);
  assert.equal(subset.groups[0].weight, 1);
  assert.equal(subset.groups[0].value, 0.7645);
  assert.equal(subset.linkedCount, 1);
  assert.equal(subset.rows.length, 1);
  assert.equal(subset.groups[0].supports[0].row, subset.rows[0]);
  assert.equal(subset.groups[1].supports[0].row, subset.rows[0]);
});
test("两个视图共用毕业要求、教师、状态和 OBJ 筛选，未映射课程在第二栏保留", () => {
  const more = structuredClone(plan);
  more.courses.push({
    name: "工程导论",
    teacher: "",
    teacherId: "",
    goals: [],
  });
  const rows = courseSnapshotRows(more, cycle).map((row, i) => ({
    ...row,
    teacherName: i === 1 ? "李老师" : "王老师",
  }));
  const groups = groupByIndicator(more, rows);
  assert.equal(filterCourseResults(rows, groups, "", 0).rows.length, 3);
  assert.equal(filterCourseResults(rows, groups, "", 0).linkedCount, 2);
  assert.equal(
    filterCourseResults(rows, groups, "李老师", 0).rows[0].name,
    "数据结构",
  );
  assert.deepEqual(filterCourseResults(rows, groups, "", 2).rows, [rows[0]]);
  const obj = filterCourseResults(rows, groups, "obj-２", 0);
  assert.equal(obj.groups.length, 1);
  assert.deepEqual(
    obj.groups[0].supports.map((s) => s.row.name),
    ["数据结构"],
  );
  assert.equal(obj.rows.length, 2);
  assert.deepEqual(
    filterCourseResults(rows, groups, "", 0, (r) => r.submitted).rows,
    [rows[0]],
  );
  assert.equal(filterCourseResults(rows, groups, "2-1", 1).rows.length, 0);
});
test("更改一个 OBJ 只更新其支撑项，未确认、零值、缺报与历史结果分开处理", () => {
  const more = structuredClone(plan);
  more.points.push({
    id: "1-10",
    description: "未确认",
    supports: [{ course: "高等数学Ⅰ", weight: 1, goals: [] }],
  });
  const updated = structuredClone(cycle);
  updated.scores.高等数学Ⅰ["OBJ-1"] = 0;
  const rows = courseSnapshotRows(more, updated);
  const groups = groupByIndicator(more, rows);
  assert.deepEqual(
    groups.map((g) => g.id),
    ["1-1", "1-10", "2-1"],
  );
  assert.equal(groups[0].supports[0].contribution, 0);
  assert.equal(groups[2].supports[0].contribution, 0);
  assert.equal(groups[1].pending, true);
  assert.equal(groups[1].supports[0].goal, null);
  assert.equal(groups[1].supports[0].contribution, null);
  assert.equal(groups[0].value, null);
  assert.equal(cycle.scores.高等数学Ⅰ["OBJ-1"], 0.835);
});

function requirementFixture() {
  const full = structuredClone(plan);
  full.requirements.push("无指标点");
  full.points.push({
    id: "1-2",
    description: "数学建模",
    supports: [
      { course: "高等数学Ⅰ", weight: 1, goals: [{ id: "OBJ-2", weight: 1 }] },
    ],
  });
  const batch = {
    ...cycle,
    id: "2024",
    scores: {
      高等数学Ⅰ: { "OBJ-1": 0.835, "OBJ-2": 0.58 },
      数据结构: { "OBJ-1": 0.77, "OBJ-2": 0.695 },
    },
    submitted: { 高等数学Ⅰ: "t", 数据结构: "t" },
  };
  const report = evaluate({ ...full, cycles: [batch] }, batch.id);
  const courses = courseSnapshotRows(full, batch);
  const groups = groupByIndicator(full, courses, report);
  return { full, batch, report, courses, groups };
}
test("毕业要求直接沿用评价报告的最低值，跨指标点支撑课程去重且不修改成绩", () => {
  const { full, batch, report, groups } = requirementFixture();
  const before = structuredClone({ batch, report });
  const summaries = summarizeRequirements(full, groups, report);
  assert.deepEqual(
    summaries.map((r) => [r.value, r.status, r.courseCount, r.pointCount]),
    [
      [0.58, "未达标", 2, 2],
      [0.835, "达标", 1, 1],
      [null, "待完成", 0, 0],
    ],
  );
  assert.deepEqual(summaries[0].minimum, ["1-2"]);
  assert.equal(
    defaultIndicator(
      summaries[0],
      groups.filter((g) => g.reqId === 1),
    )?.id,
    "1-2",
  );
  assert.equal(defaultIndicator(summaries[2], []), undefined);
  assert.deepEqual({ batch, report }, before);
});
test("同分取编号靠前项，未完成先定位缺失项，0 分参与选择", () => {
  const { full, report, groups } = requirementFixture();
  const r = report.requirements[0];
  const visible = groups.filter((g) => g.reqId === 1);
  const [tie] = summarizeRequirements(full, groups, {
    requirements: [{ ...r, value: 0, minimum: ["1-2", "1-1"] }],
  });
  assert.equal(tie.value, 0);
  assert.equal(tie.status, "未达标");
  assert.equal(defaultIndicator(tie, visible)?.id, "1-1");
  const [unscored] = summarizeRequirements(full, groups);
  assert.equal(unscored.status, "待完成");
  assert.equal(
    defaultIndicator(unscored, [visible[0], { ...visible[1], value: null }])
      ?.id,
    "1-2",
  );
});
test("筛选仅切换当前可见指标点，不改写历史报告的值和最低项", () => {
  const { full, groups, courses, report } = requirementFixture();
  const summary = summarizeRequirements(full, groups, {
    requirements: [{ ...report.requirements[0], value: 0.59 }],
  })[0];
  const visible = filterCourseResults(courses, groups, "数据结构", 0);
  assert.equal(defaultIndicator(summary, visible.groups)?.id, "1-1");
  assert.equal(summary.value, 0.59);
  assert.deepEqual(summary.minimum, ["1-2"]);
  assert.equal(summary.courseCount, 2);
});
test("完整指标点编号精确检索，避免把 11-2 归入 1-2", () => {
  const { full, batch } = requirementFixture();
  full.points.push({ ...full.points[0], id: "11-2" });
  const rows = courseSnapshotRows(full, batch);
  const groups = groupByIndicator(full, rows);
  const result = filterCourseResults(rows, groups, "１－２", 0);
  assert.deepEqual(
    result.groups.map((g) => g.id),
    ["1-2"],
  );
  assert.deepEqual(
    result.rows.map((r) => r.name),
    ["高等数学Ⅰ"],
  );
  assert.deepEqual(
    filterCourseResults(rows, groups, "毕业要求1", 0).groups.map((p) => p.id),
    ["1-1", "1-2"],
  );
});

test("快照支持按 GR 编号和指标点说明检索，精确筛选与关键词取交集", () => {
  const rows = courseSnapshotRows(plan, cycle);
  const groups = groupByIndicator(plan, rows);
  const search = (query: string, requirement = 0) =>
    filterCourseResults(rows, groups, query, requirement);
  assert.deepEqual(
    search("ＧＲ ０１").groups.map((g) => g.id),
    ["1-1"],
  );
  assert.deepEqual(search("GR-2").rows, [rows[0]]);
  assert.deepEqual(search("指标点 ２－１", 1).rows, []);
  assert.deepEqual(search("运用数学", 1).rows, rows);
  assert.deepEqual(search("运用数学", 2).rows, []);
});

test("课程选择只命中指定课程，保留未关联目标和原始支撑权重", () => {
  const extended = structuredClone(plan);
  extended.courses.push({ ...extended.courses[1], name: "数据结构实验" });
  const rows = courseSnapshotRows(extended, cycle);
  const groups = groupByIndicator(extended, rows);
  const before = structuredClone({ rows, groups });
  const select = (name: string, query: string) =>
    filterCourseResults(rows, groups, query, 0, (row) => row.name === name);
  assert.deepEqual(select("数据结构实验", "OBJ-1").rows, [rows[2]]);
  assert.deepEqual(select("数据结构实验", "1-1").rows, []);
  const selected = select("数据结构", "OBJ-2");
  assert.deepEqual(selected.rows, [rows[1]]);
  assert.equal(selected.groups[0].supports[0].weight, 0.75);
  assert.equal(selected.groups[0].weight, 1);
  assert.deepEqual({ rows, groups }, before);
});
