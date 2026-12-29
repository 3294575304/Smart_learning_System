import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import {
  fillCertainMappings,
  inspectMappings,
} from "../../services/accreditation/goal-matching";
import { planSchema } from "../../services/accreditation/schemas";

function example(names: string[]) {
  return planSchema.parse({
    name: "计算机",
    source: "培养方案.pdf",
    version: "2026",
    threshold: 0.65,
    confirmed: false,
    requirements: ["工程知识"],
    courses: [
      {
        name: "数学",
        goals: names.map((name, i) => ({ id: "OBJ-" + (i + 1), name })),
      },
    ],
    points: [
      {
        id: "1-1",
        description: "数学建模",
        supports: [{ course: "数学", weight: 1, goals: [] }],
      },
    ],
  });
}

test("单目标及明确编号可匹配，避免把 1-10 当作 1-1", () => {
  for (const plan of [
    example(["OBJ-1"]),
    example(["指标点 1-1", "观测点 1-10"]),
  ]) {
    fillCertainMappings(plan);
    assert.deepEqual(plan.points[0].supports[0].goals, [
      { id: "OBJ-1", weight: 1 },
    ]);
    assert.ok(inspectMappings(plan)[0].valid);
  }
});
test("无唯一匹配时等权，无目标仍待核对，已有人工权重不改写", () => {
  for (const names of [[], ["OBJ-1", "OBJ-2"], ["观测点1-1", "指标点1.1"]]) {
    const plan = example(names);
    fillCertainMappings(plan);
    assert.equal(inspectMappings(plan)[0].valid, names.length > 0);
    if (names.length) assert.deepEqual(plan.points[0].supports[0].goals.map(g=>g.weight), [0.5,0.5]);
  }
  const plan = example(["指标点1-1", "OBJ-2"]);
  plan.points[0].supports[0].goals = [
    { id: "OBJ-1", weight: 0.4 },
    { id: "OBJ-2", weight: 0.6 },
  ];
  const before = structuredClone(plan);
  fillCertainMappings(plan);
  assert.deepEqual(plan, before);
});

test("等权使用全部目标，缺分及冻结批次不补算", () => {
  const plan = example(["OBJ-1","OBJ-2","OBJ-3"]);
  const scores = { 数学: {"OBJ-1":0.718,"OBJ-2":0.692,"OBJ-3":0.734} };
  const cycle = {id:"a", scores, submitted:{数学:true}, locked:false};
  const value = () => evaluate({...plan, cycles:[cycle]}, "a").points[0].value;
  assert.equal(value()?.toFixed(4), "0.7147");
  cycle.locked = true;
  assert.equal(value(), null);
  cycle.locked = false;
  Reflect.deleteProperty(scores.数学, "OBJ-3");
  assert.equal(value(), null);
  plan.points[0].supports[0].goals = [{id:"OBJ-1",weight:1}];
  assert.equal(value(), 0.718);
});
