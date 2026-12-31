import assert from "node:assert/strict";
import test from "node:test";
import { actionSchema, planSchema } from "../../services/accreditation/schemas";
import {
  matrixCourses,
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
