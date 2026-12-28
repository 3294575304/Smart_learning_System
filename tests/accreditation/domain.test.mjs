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
  assert.throws(() => validatePlan(p), /确认方案前/);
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
