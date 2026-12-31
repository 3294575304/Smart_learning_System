import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeDraftCourses,
  mergeReports,
} from "../../services/accreditation/course-merge";
import { planSchema, type Cycle } from "../../services/accreditation/schemas";

const a = "计算机程序设计实践 (C++)",
  b = "计算机程序设计实践（C++）";
function fixture() {
  const names = [a, b, ...Array.from({ length: 54 }, (_, i) => "课程" + i)];
  const plan = planSchema.parse({
    name: "计算机",
    source: "培养方案",
    confirmed: false,
    threshold: 0.65,
    version: "2026",
    requirements: ["一", "二", "三", "四", "五", "六"],
    courses: names.map((name) => ({
      name,
      goals: [{ name: "实践", id: "OBJ-1" }],
    })),
    points: Array.from({ length: 114 }, (_, i) => ({
      id: i === 0 ? "3-2" : i === 1 ? "6-2" : "1-" + i,
      description: "观测点",
      supports: [
        {
          course: i < 2 ? names[i] : names[2 + (i % 54)],
          weight: 1,
          goals: [{ id: "OBJ-1", weight: 1 }],
        },
      ],
    })),
  });
  const cycle: Cycle = {
    id: "1",
    name: "测试",
    locked: false,
    bindings: {},
    submitted: { [b]: "2026" },
    scores: { [b]: { "OBJ-1": 0.836 } },
  };
  return { plan, cycle };
}
test("56 条合并为 55 门，114 条支撑及全部权重、原成绩、提交时间均保留", () => {
  const { plan, cycle } = fixture();
  const before = structuredClone(cycle);
  const expected = structuredClone(plan.points);
  expected[0].supports[0].course = b;
  assert.equal(mergeDraftCourses(plan, cycle).get(a), b);
  assert.equal(plan.courses.length, 55);
  assert.deepEqual(plan.points, expected);
  assert.deepEqual(cycle, before);
  assert.equal(mergeDraftCourses(plan, cycle).size, 0);
});
test("不同成绩、正式绑定或同一观测点的两条支撑不能被覆盖", () => {
  for (const scenario of ["scores", "binding", "point"]) {
    const { plan, cycle } = fixture();
    if (scenario === "scores") cycle.scores[a] = { "OBJ-1": 0.7 };
    if (scenario === "binding")
      cycle.bindings[a] = { gradebookIds: ["book"], goalMap: {} };
    if (scenario === "point")
      plan.points[0].supports.push(plan.points[1].supports[0]);
    const before = structuredClone({ plan, cycle });
    assert.equal(mergeDraftCourses(plan, cycle).size, 0);
    assert.deepEqual({ plan, cycle }, before);
  }
});
test("报告按目标编号和成绩去重，忽略旧报告的分配比例", () => {
  const row = {
    saved: false,
    matchedCourse: a,
    detectedCourseName: a,
    objectives: [
      { id: "OBJ-1", score: 0.836, alpha: 0.35 },
      { id: "OBJ-2", score: 0.8, alpha: 0.65 },
    ],
  };
  const other = {
    ...row,
    detectedCourseName: b,
    objectives: [...row.objectives].reverse(),
  };
  assert.equal(mergeReports([row, other]).length, 1);
  const legacy = structuredClone(other);
  legacy.objectives[0].alpha = 0.25;
  assert.equal(mergeReports([row, legacy]).length, 1);
  for (const changed of [{ score: 0.7 }, { id: "OBJ-3" }]) {
    const conflict = structuredClone(other);
    Object.assign(conflict.objectives[0], changed);
    assert.equal(mergeReports([row, conflict]).length, 2);
  }
});
