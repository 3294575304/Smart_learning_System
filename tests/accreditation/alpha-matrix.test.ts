import assert from "node:assert/strict";
import test from "node:test";
import { actionSchema, planSchema } from "../../services/accreditation/schemas";
import {
  matrixCourses,
  matrixScope,
  selectedGoal,
  singleMapping,
  goalResult,
} from "../../services/accreditation/alpha-matrix";
import { fillCertainMappings } from "../../services/accreditation/goal-matching";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import type { Cycle } from "../../services/accreditation/schemas";
function fixture() {
  const goals = ["OBJ-1", "OBJ-2", "OBJ-3"].map((id) => ({ name: id, id }));
  return planSchema.parse({
    name: "计算机",
    version: "2026",
    source: "",
    confirmed: false,
    threshold: 0.65,
    requirements: ["知识"],
    courses: [
      { name: "程序设计", goals },
      { name: "数学", goals: [] },
      { name: "物理", goals },
      { name: "未支撑", goals },
    ],
    points: ["1-1", "1-2"].map((id, j) => ({
      id,
      description: "数学应用",
      supports: [
        {
          course: "程序设计",
          weight: 0.25,
          equalObjFallback: !j,
          goals: j
            ? [{ id: "OBJ-1", weight: 1 }]
            : goals.map((g) => ({ id: g.id, weight: 1 / 3 })),
        },
        { course: "数学", weight: 0.5, goals: [] },
        { course: "物理", weight: 0.25, goals: [] },
      ],
    })),
  });
}
test("历史多目标留存并标为待核对，单选只提交一个目标，贡献值不影响成绩", () => {
  const plan = fixture(),
    before = structuredClone(plan);
  const [item] = matrixCourses(plan);
  assert.equal(item.status, "pending");
  const row = item.rows[0];
  assert.equal(selectedGoal(row), "");
  assert.equal(selectedGoal(item.rows[1]), "OBJ-1");
  const scores = { "OBJ-1": 0.8, "OBJ-2": 0.9 };
  assert.deepEqual(goalResult(row, "OBJ-2", scores), {
    score: 0.9,
    contribution: 0.225,
  });
  assert.equal(goalResult(row, "OBJ-3", scores).contribution, null);
  assert.deepEqual(singleMapping(row, "OBJ-2"), {
    pointId: "1-1",
    goals: [{ id: "OBJ-2", weight: 1 }],
  });
  assert.deepEqual(plan, before);
  assert.deepEqual(scores, { "OBJ-1": 0.8, "OBJ-2": 0.9 });
});
test("大纲唯一目标自动选择，重复目标名称按编号区分，多个候选留空", () => {
  const plan = fixture(),
    course = plan.courses[1];
  course.syllabusTargets = ["OBJ-1.1", "OBJ-2.1"].map((id, i) => ({
    id,
    name: "能够解决数学问题",
    points: i ? ["1-1", "1-2"] : ["1-1"],
    evidence: "",
  }));
  fillCertainMappings(plan);
  const rows = matrixCourses(plan)[1].rows;
  assert.deepEqual(rows.map(selectedGoal), ["", "OBJ-2.1"]);
  rows[0].support.goals = singleMapping(rows[0], "OBJ-1.1").goals;
  fillCertainMappings(plan);
  assert.deepEqual(matrixCourses(plan)[1].rows.map(selectedGoal), [
    "OBJ-1.1",
    "OBJ-2.1",
  ]);
  assert.equal(rows[0].support.weight, 0.5);
});
test("归档成绩保持旧口径，可编辑批次的同一组多目标不进入计算", () => {
  const plan = fixture();
  plan.points = plan.points.slice(0, 1);
  const s = plan.points[0].supports[0];
  s.weight = 1;
  plan.points[0].supports = [s];
  const cycle = {
    id: "t",
    scores: { 程序设计: { "OBJ-1": 0.8, "OBJ-2": 0.7, "OBJ-3": 0.6 } },
    submitted: { 程序设计: true },
    locked: false,
  } as unknown as Cycle;
  const value = () =>
    evaluate({ ...plan, cycles: [cycle] }, "t").points[0].value;
  assert.equal(value(), null);
  cycle.locked = true;
  assert.equal(value()?.toFixed(4), "0.7000");
});
test("调整目标无需分配依据", () => {
  const parsed = actionSchema.parse({
    action: "mapping",
    targetCourse: "数学",
    workspaceId: "one",
    revision: 1,
    mappings: [{ pointId: "1-1", goals: [{ id: "OBJ-1", weight: 1 }] }],
  });
  assert.ok(parsed.action === "mapping");
  assert.equal(parsed.reason, "调整指标点对应的课程目标（OBJ）");
});

function groupedPlan() {
  const plan = fixture();
  plan.requirements.push("问题分析");
  const [first, second] = plan.points;
  const other = structuredClone(second);
  other.id = "2-1";
  other.supports = [
    { ...other.supports[0], weight: 0.6 },
    { ...other.supports[2], course: "未支撑", weight: 0.4 },
  ];
  first.supports.splice(1, 1);
  first.supports[0].weight = 0.75;
  second.supports.pop();
  second.supports[0].weight = 0.5;
  plan.points = [other, second, first];
  return plan;
}

test("选择毕业要求后只显示本组支撑课程，点选只收窄列，保留同组指标点行和原始支撑关系", () => {
  const plan = groupedPlan(),
    before = structuredClone(plan);
  const items = matrixCourses(plan);
  const view = (pointId: string) =>
    matrixScope(plan, items, { group: "1", pointId, query: "" });
  const all = view("");
  assert.deepEqual(all.groups, ["1", "2"]);
  assert.equal(all.group, "1");
  assert.deepEqual(
    all.courses.map((x) => x.course.name),
    ["程序设计", "数学", "物理"],
  );
  const first = view("1-1"),
    second = view("1-2");
  assert.deepEqual(
    first.points.map((p) => p.id),
    ["1-1", "1-2"],
  );
  assert.deepEqual(first.points, second.points);
  assert.deepEqual(
    first.courses.map((x) => x.course.name),
    ["程序设计", "物理"],
  );
  assert.deepEqual(
    second.courses.map((x) => x.course.name),
    ["程序设计", "数学"],
  );
  assert.equal(first.focused?.supports[0].weight, 0.75);
  assert.equal(second.focused?.supports[0].weight, 0.5);
  assert.equal(first.courses[0], items[0]);
  assert.equal(first.courses[0].rows.length, 3);
  assert.deepEqual(view(""), all);
  assert.deepEqual(plan, before);
});

test("切换毕业要求清除失效的指标点，搜索可跨组定位，课程卡片能查看全部毕业要求", () => {
  const plan = groupedPlan(),
    items = matrixCourses(plan);
  const second = matrixScope(plan, items, {
    group: "2",
    pointId: "1-2",
    query: "",
  });
  assert.equal(second.focused, undefined);
  assert.deepEqual(
    second.courses.map((x) => x.course.name),
    ["程序设计", "未支撑"],
  );
  const search = (query: string) =>
    matrixScope(plan, items, { group: "1", pointId: "", query });
  assert.equal(search(" 2-1 ").focused?.id, "2-1");
  assert.deepEqual(search("2-1").courses, second.courses);
  assert.equal(search("未支撑").group, "2");
  assert.deepEqual(search("找不到的课").courses, []);
  assert.deepEqual(
    matrixScope(plan, items, { group: "all", pointId: "", query: "" }).courses,
    items,
  );
});

test("未选或原毕业要求已失效时展示全部指标点，搜索课程不会锁定首个毕业要求", () => {
  const plan = groupedPlan();
  const items = matrixCourses(plan);
  for (const group of ["", "all", "99"]) {
    const view = matrixScope(plan, items, { group, pointId: "", query: "" });
    assert.equal(view.group, "all");
    assert.deepEqual(
      view.points.map((p) => p.id),
      ["1-1", "1-2", "2-1"],
    );
    assert.deepEqual(view.courses, items);
    const search = matrixScope(plan, items, {
      group,
      pointId: "",
      query: "程序设计",
    });
    assert.equal(search.group, "all");
    assert.equal(search.courses.length, 1);
    assert.equal(search.points.length, 3);
  }
});

test("全部指标点模式跨毕业要求显示，点选只过滤课程，取消后恢复全部列", () => {
  const plan = groupedPlan();
  const items = matrixCourses(plan);
  const view = (pointId: string) =>
    matrixScope(plan, items, { group: "all", pointId, query: "" });
  const selected = view("2-1");
  assert.deepEqual(
    selected.points.map((p) => p.id),
    ["1-1", "1-2", "2-1"],
  );
  assert.equal(selected.focused?.id, "2-1");
  assert.deepEqual(
    selected.courses.map((x) => x.course.name),
    ["程序设计", "未支撑"],
  );
  assert.deepEqual(view("").points, selected.points);
  assert.deepEqual(view("").courses, items);
});
