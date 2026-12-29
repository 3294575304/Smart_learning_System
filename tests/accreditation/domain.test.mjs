import test from "node:test";
import assert from "node:assert/strict";
import {
  createPlan,
  evaluate,
  validatePlan,
} from "../../services/accreditation/calculation.mjs";
import fs from "node:fs";
const seed = JSON.parse(
  fs.readFileSync(
    new URL("../../services/accreditation/seed.json", import.meta.url),
    "utf8",
  ),
);
const filled = () => {
  const p = createPlan(seed);
  p.points.find((x) => x.id === "5-3").supports[3].weight = 0.3;
  for (const c of p.courses)
    c.goals = [
      { id: "G1", name: "目标1" },
      { id: "G2", name: "目标2" },
    ];
  for (const pt of p.points)
    for (const s of pt.supports)
      s.goals = [
        { id: "G1", weight: 0.25 },
        { id: "G2", weight: 0.75 },
      ];
  for (const c of p.courses) {
    p.cycles[0].scores[c.name] = { G1: 0.8, G2: 0.6 };
    p.cycles[0].submitted[c.name] = "2026-12-27";
  }
  p.confirmed = true;
  return p;
};
test("PDF基准完整且保留0.9异常", () => {
  const p = createPlan(seed);
  assert.equal(p.requirements.length, 11);
  assert.equal(p.points.length, 31);
  assert.equal(p.courses.length, 55);
  assert.equal(
    p.points.reduce((n, x) => n + x.supports.length, 0),
    114,
  );
  assert.ok(
    Math.abs(
      p.points
        .find((x) => x.id === "5-3")
        .supports.reduce((n, x) => n + x.weight, 0) - 0.9,
    ) < 1e-9,
  );
  assert.equal(evaluate(p, "2026").ready, false);
});
test("两级加权及最低观测点法", () => {
  const p = filled();
  p.cycles[0].scores["线性代数"] = { G1: 0.2, G2: 0.2 };
  validatePlan(p);
  const r = evaluate(p, "2026");
  assert.ok(r.ready);
  assert.ok(Math.abs(r.points.find((x) => x.id === "1-1").value - 0.65) < 1e-9);
  assert.ok(Math.abs(r.points.find((x) => x.id === "1-2").value - 0.56) < 1e-9);
  assert.ok(Math.abs(r.requirements[0].value - 0.56) < 1e-9);
  assert.deepEqual(r.requirements[0].minimum, ["1-2"]);
});
test("缺失目标不补零、不自动归一化", () => {
  const p = filled();
  p.cycles[0].scores["线性代数"].G1 = null;
  const r = evaluate(p, "2026");
  assert.equal(r.points.find((x) => x.id === "1-2").value, null);
  assert.equal(r.requirements[0].value, null);
  assert.equal(r.ready, false);
});
test("0是合法达成度，空值不是", () => {
  const p = filled();
  for (const c of p.courses) p.cycles[0].scores[c.name] = { G1: 0, G2: 0 };
  assert.equal(evaluate(p, "2026").minimum, 0);
});
test("权重错误阻止方案确认", () => {
  const p = filled();
  p.points[0].supports[0].weight = 0.4;
  assert.throws(() => validatePlan(p), /定版前.*权重合计/);
});
test("未提交数据不能形成正式结果", () => {
  const p = filled();
  p.cycles[0].submitted["线性代数"] = null;
  assert.equal(evaluate(p, "2026").ready, false);
});
test("不同批次互不混用", () => {
  const p = filled();
  p.cycles.push({
    id: "next",
    name: "下一届",
    scores: {},
    submitted: {},
    locked: false,
  });
  assert.equal(evaluate(p, "next").ready, false);
  assert.equal(evaluate(p, "2026").ready, true);
});

test("没有观测点的毕业要求不能确认", () => {
  const p = filled();
  p.requirements.push("新增要求");
  assert.throws(() => validatePlan(p), /观测点/);
});
test("新建专业的基准与其他专业相互独立", () => {
  const a = createPlan(seed),
    b = createPlan(seed);
  a.requirements[0] = "修订";
  a.points[0].supports[0].weight = 0;
  assert.notEqual(a.requirements[0], b.requirements[0]);
  assert.notEqual(
    a.points[0].supports[0].weight,
    b.points[0].supports[0].weight,
  );
  assert.deepEqual(b.cycles[0].bindings, {});
});
test("不同届次绑定独立培养方案版本时按各自权重独立计算", () => {
  const base = {
    name: "测试专业",
    version: "2026版",
    source: "2026培养方案",
    threshold: 0.6,
    confirmed: true,
    requirements: ["工程知识"],
    courses: [
      { name: "课A", teacher: "", teacherId: "", goals: [{ id: "OBJ-1", name: "目标1" }] },
      { name: "课B", teacher: "", teacherId: "", goals: [{ id: "OBJ-1", name: "目标1" }] },
    ],
    points: [
      {
        id: "1-1",
        description: "指标1-1",
        supports: [
          { course: "课A", weight: 0.6, goals: [{ id: "OBJ-1", weight: 1 }] },
          { course: "课B", weight: 0.4, goals: [{ id: "OBJ-1", weight: 1 }] },
        ],
      },
    ],
  };
  const plan2025 = structuredClone(base);
  plan2025.version = "2025版";
  plan2025.points[0].supports[0].weight = 0.2;
  plan2025.points[0].supports[1].weight = 0.8;

  const state = {
    ...base,
    cycles: [
      {
        id: "2026",
        name: "2026级",
        planVersion: "2026版",
        plan: structuredClone(base),
        locked: false,
        scores: { 课A: { "OBJ-1": 0.9 }, 课B: { "OBJ-1": 0.6 } },
        submitted: { 课A: "2026-01-01", 课B: "2026-01-01" },
        bindings: {},
      },
      {
        id: "2025",
        name: "2025级",
        planVersion: "2025版",
        plan: plan2025,
        locked: true,
        scores: { 课A: { "OBJ-1": 0.9 }, 课B: { "OBJ-1": 0.6 } },
        submitted: { 课A: "2025-07-01", 课B: "2025-07-01" },
        bindings: {},
      },
    ],
    audit: [],
  };

  const r2026 = evaluate(state, "2026");
  const r2025 = evaluate(state, "2025");
  // 2026级: 0.6*0.9 + 0.4*0.6 = 0.78
  // 2025级: 0.2*0.9 + 0.8*0.6 = 0.66
  assert.ok(Math.abs(r2026.minimum - 0.78) < 1e-6);
  assert.ok(Math.abs(r2025.minimum - 0.66) < 1e-6);
});

test("方案送审期间保留各项试算分，审核通过后才显示正式最低值",()=>{
 const plan=filled();
 const c=plan.cycles[0];
 plan.approval={status:"待审核"};
 const preview=evaluate(plan,c.id);
 assert.equal(preview.ready,false);
 assert.equal(preview.minimum,null);
 assert.ok(preview.requirements.every(r=>r.value!==null));
 plan.approval.status="已通过";
 assert.equal(evaluate(plan,c.id).ready,true);
 const {cycles,...independent}=plan;
 c.plan=independent;
 c.planApproval={status:"待审核"};
 assert.equal(evaluate(plan,c.id).minimum,null);
 c.planApproval.status="已通过";
 assert.equal(evaluate(plan,c.id).ready,true);
});
