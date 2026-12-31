import assert from "node:assert/strict";
import test from "node:test";
import {
  classBreakdown,
  traceObjective,
} from "../../services/accreditation/objective-trace";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import { planSchema, type Cycle } from "../../services/accreditation/schemas";

function sample() {
  const courses = ["数学", "物理"].map((name) => ({
    name,
    goals: [
      { id: "OBJ-1", name: "计算" },
      { id: "OBJ-2", name: "分析" },
    ],
  }));
  const support = (course: string, weight: number, id = "OBJ-1") => ({
    course,
    weight,
    goals: [{ id, weight: 1 }],
  });
  const plan = planSchema.parse({
    name: "测试",
    version: "2026",
    source: "方案",
    confirmed: true,
    threshold: 0.68,
    requirements: ["工程知识"],
    courses,
    points: [
      {
        id: "1-1",
        description: "计算",
        supports: [support("数学", 0.6), support("物理", 0.4)],
      },
      {
        id: "1-2",
        description: "应用",
        supports: [support("数学", 1, "OBJ-2")],
      },
    ],
  });
  const cycle: Cycle = {
    id: "A",
    name: "2026",
    locked: false,
    scores: { 数学: { "OBJ-1": 0.8, "OBJ-2": 0.7 }, 物理: { "OBJ-1": 0.9 } },
    bindings: {},
    submitted: { 数学: "yes", 物理: "yes" },
  };
  const trace = (goal: string) =>
    traceObjective(
      plan,
      evaluate({ ...plan, cycles: [cycle] }, "A"),
      cycle.scores,
      "数学",
      goal,
    );
  return { plan, cycle, trace };
}
test("仅展示当前目标实际支撑的指标点及完整计算过程，取最低指标点且不修改数据", () => {
  const { plan, cycle, trace } = sample();
  const before = JSON.stringify({ plan, cycle });
  const links = trace("OBJ-1");
  assert.equal(links.length, 1);
  assert.equal(links[0].contribution, 0.48);
  assert.equal(links[0].result?.value?.toFixed(4), "0.8400");
  assert.equal(links[0].requirement?.value, 0.7);
  assert.deepEqual(links[0].requirement?.minimum, ["1-2"]);
  assert.equal(trace("OBJ-2")[0].members.length, 2);
  assert.deepEqual(trace("OBJ-X"), []);
  assert.equal(JSON.stringify({ plan, cycle }), before);
});
test("零分与未出分分别处理，旧快照多目标按原占比展示", () => {
  const { cycle, plan, trace } = sample();
  cycle.scores.数学["OBJ-1"] = 0;
  assert.equal(trace("OBJ-1")[0].contribution, 0);
  cycle.submitted.数学 = null;
  assert.equal(trace("OBJ-1")[0].contribution, null);
  cycle.submitted.数学 = "yes";
  cycle.locked = true;
  plan.points[0].supports[0].goals = [
    { id: "OBJ-1", weight: 0.25 },
    { id: "OBJ-2", weight: 0.75 },
  ];
  assert.equal(trace("OBJ-2")[0].contribution?.toFixed(4), "0.3150");
});
test("班级按该目标有效人数加权，缺少班级不提供猜测值", () => {
  const { cycle } = sample();
  cycle.bindings.数学 = {
    gradebookIds: ["x", "y"],
    goalMap: { "OBJ-1": "CO1" },
  };
  cycle.cohort = [1, 3].map((n) => ({
    course: "数学",
    term: "T",
    className: String(n),
    count: 60,
    goals: [{ code: "CO1", value: n === 1 ? "0.6" : "0.8", participants: n }],
  }));
  assert.equal(classBreakdown(cycle, "数学", "OBJ-1").value, 0.75);
  cycle.cohort.pop();
  assert.equal(classBreakdown(cycle, "数学", "OBJ-1").value, null);
});
