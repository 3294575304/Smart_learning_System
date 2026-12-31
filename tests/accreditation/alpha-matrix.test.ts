import assert from "node:assert/strict";
import test from "node:test";
import { actionSchema, planSchema } from "../../services/accreditation/schemas";
import {
  matrixCourses,
  inspectEdits,
  alphaChanges,
  contribution,
  validWeights,
  toggleGoal,
  equalSelected,
} from "../../services/accreditation/alpha-matrix";

import { fillCertainMappings } from "../../services/accreditation/goal-matching";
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
test("矩阵按支撑课程分组，读取和试算不改变课程、支撑或权重", () => {
  const plan = fixture(),
    before = structuredClone(plan);
  const items = matrixCourses(plan);
  assert.deepEqual(
    items.map((i) => i.status),
    ["auto", "missing", "pending"],
  );
  assert.equal(
    items.reduce((s, i) => s + i.rows.length, 0),
    6,
  );
  const c = items[0];
  const edits = inspectEdits(c, { "1-2": ["60", "40", ""] });
  assert.deepEqual(alphaChanges(c, edits), [
    {
      pointId: "1-2",
      goals: [
        { id: "OBJ-1", weight: 0.6 },
        { id: "OBJ-2", weight: 0.4 },
      ],
    },
  ]);
  assert.deepEqual(edits[0].weights, [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(plan, before);
});
test("未改和还原不提交，空白或超限不可作为完整映射", () => {
  const item = matrixCourses(fixture())[0];
  assert.deepEqual(
    alphaChanges(item, inspectEdits(item, { "1-2": ["100", "", "0"] })),
    [],
  );
  for (const w of [[0, 0], [1.2, -0.2], [NaN, 1], [0.9, 0.09], []])
    assert.equal(validWeights(w), false);
  assert.equal(validWeights([1 / 3, 1 / 3, 1 / 3]), true);
  assert.equal(
    inspectEdits(item, { "1-1": ["50", "30", "10"] })[0].valid,
    false,
  );
});
test("贡献值按 W 与 α 计算，缺少参与计算的成绩时不虚构分值", () => {
  assert.equal(contribution([0.5, 0.5, 0], [0.82, 0.78, null], 0.25), 0.2);
  assert.equal(contribution([0.5, 0.5], [0.82, null], 0.25), null);
  assert.equal(contribution([1], [0], 0.25), 0);
});

test("权重分配依据可省略，留空时记录操作，填写时保留原说明", () => {
  const change = {
    action: "mapping",
    workspaceId: "software",
    revision: 1,
    targetCourse: "程序设计",
    mappings: [{ pointId: "1-1", goals: [{ id: "OBJ-1", weight: 1 }] }],
  };
  for (const input of [
    change,
    { ...change, reason: "" },
    { ...change, reason: "  " },
  ]) {
    const result = actionSchema.parse(input);
    assert.ok(result.action === "mapping");
    assert.equal(result.reason, "调整课程目标（OBJ）分配权重");
  }
  const custom = actionSchema.parse({
    ...change,
    reason: " 依据考核分值比例 ",
  });
  assert.ok(custom.action === "mapping");
  assert.equal(custom.reason, "依据考核分值比例");
  assert.equal(
    actionSchema.safeParse({ ...change, reason: "字".repeat(2001) }).success,
    false,
  );
  assert.equal(
    actionSchema.safeParse({ ...change, mappings: [] }).success,
    false,
  );
});

test("增减勾选只等分当前指标点已选目标，手动改值可补齐最后一个已选项", () => {
  const item = matrixCourses(fixture())[0];
  const two = toggleGoal([1, 0, 0], 2);
  assert.deepEqual(two, [0.5, 0, 0.5]);
  assert.deepEqual(toggleGoal(two, 1), [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(toggleGoal(two, 0), [0, 0, 1]);
  assert.deepEqual(equalSelected(["42", "58", 0]), [0.5, 0.5, 0]);
  const inspect = (row: (number | string)[]) =>
    inspectEdits(item, { "1-2": row })[1];
  assert.deepEqual(inspect(["35", "50", 0]).completed, ["35", 0.65, 0]);
  assert.equal(inspect(["110", "20", 0]).completed, null);
  for (const row of [
    [0, 0, 0],
    ["100", "", 0],
    ["100", "0", 0],
    ["40", "40", 0],
    ["-1", "101", 0],
  ]) {
    assert.equal(inspect(row).valid, false);
  }
  const entries = inspectEdits(item, { "1-2": ["35", 0, "65"] });
  assert.equal(entries[1].valid, true);
  assert.equal(entries[0].changed, false);
  assert.deepEqual(alphaChanges(item, entries), [
    {
      pointId: "1-2",
      goals: [
        { id: "OBJ-1", weight: 0.35 },
        { id: "OBJ-3", weight: 0.65 },
      ],
    },
  ]);
});
test("没有成绩也可按大纲勾选，重名目标优先按编号识别，保持手动比例和空白指标点", () => {
  const plan = fixture();
  const course = plan.courses[1];
  course.syllabusTargets = ["OBJ-1.1", "OBJ-2.1", "OBJ-3.1"].map((id, i) => ({
    id,
    name: "能够解决数学问题",
    evidence: "",
    points: i === 1 ? ["3-1"] : ["1-2"],
  }));
  fillCertainMappings(plan);
  const item = matrixCourses(plan)[1];
  assert.deepEqual(
    inspectEdits(item, {}).map((e) => e.weights),
    [
      [0, 0, 0],
      [0.5, 0, 0.5],
    ],
  );
  item.rows[1].support.goals = [
    { id: "OBJ-1.1", weight: 0.45 },
    { id: "OBJ-3.1", weight: 0.55 },
  ];
  fillCertainMappings(plan);
  assert.deepEqual(
    inspectEdits(matrixCourses(plan)[1], {})[1].weights,
    [0.45, 0, 0.55],
  );
  assert.equal(item.rows[1].support.weight, 0.5);
});
