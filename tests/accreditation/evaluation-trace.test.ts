import assert from "node:assert/strict";
import test from "node:test";
import {
  isChange,
  sameEvidence,
  traceComparison,
  traceDefault,
  traceDelta,
  traceMatch,
  tracePlanChanges,
  traceSide,
  traceText,
} from "@/services/accreditation/evaluation-trace";
import type { Plan, State, Cycle } from "@/services/accreditation/schemas";
import { evaluate } from "@/services/accreditation/calculation.mjs";

function plan(): Plan {
  const courseNames = ["高等数学（A）", "线性代数"];
  return {
    name: "软件工程",
    version: "2024版",
    confirmed: true,
    source: "培养方案.pdf",
    threshold: 0.6,
    requirements: ["毕业要求 1：工程知识：能够建立数学模型。", "问题分析"],
    points: ["1-1", "1-2", "2-1"].map((id) => ({
      id,
      description: id + " 数学建模" + id,
      supports: courseNames.map((course, i) => ({
        course,
        weight: i ? 0.7 : 0.3,
        goals: [{ id: "OBJ-1", weight: 1 }],
      })),
    })),
    courses: courseNames.map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [
        { id: "OBJ-1", name: "建模" },
        { id: "OBJ-2", name: "分析" },
      ],
    })),
  };
}
function batch(id: string, data: Plan): Cycle {
  return {
    id,
    name: id + "级",
    locked: false,
    plan: data,
    bindings: {},
    submitted: {},
    scores: {},
  };
}
function setup() {
  const old = plan(),
    current = plan(),
    a = batch("2024", old),
    b = batch("2026", current);
  const state: State = { ...current, cycles: [a, b], audit: [] };
  return { old, current, a, b, state };
}
test("简称与原文不重复统计，保留全文搜索及有效原文修订", () => {
  const { old, current, a, b, state } = setup();
  current.requirements[0] = "工程知识";
  current.points[0].supports[0].course = "高等数学(A)";
  const rows = traceComparison(state, a, b);
  assert.equal(rows.filter(isChange).length, 0);
  const req = rows.find((r) => r.field === "requirement");
  assert.ok(req && traceMatch(req, "能够建立数学模型"));
  assert.equal(traceText("requirement", req.left, true), old.requirements[0]);
  current.requirements[0] = "工程知识：能够建立并检验数学模型。";
  assert.deepEqual(
    traceComparison(state, a, b)
      .filter(isChange)
      .map((r) => r.field),
    ["requirement"],
  );
});
test("权重以百分点显示，交换方向不会改变变更数量，零权重不是缺失", () => {
  const { old, current } = setup();
  current.threshold = 0.65;
  current.points[0].supports[0].weight = 0.25;
  current.points[1].supports[0].weight = 0;
  current.points[2].supports[1].goals = [{ id: "OBJ-2", weight: 1 }];
  const f = tracePlanChanges(old, current).filter(isChange),
    r = tracePlanChanges(current, old).filter(isChange);
  assert.deepEqual(
    f.map((x) => x.field),
    ["threshold", "weight", "weight", "obj"],
  );
  assert.deepEqual(traceDelta(f[0]), { up: true, text: "0.0500" });
  assert.deepEqual(traceDelta(f[1]), { up: false, text: "5 个百分点" });
  assert.equal(traceText("weight", f[2].right), "0%");
  assert.equal(traceMatch(f[3], "obj-2"), true);
  assert.equal(f.length, r.length);
  assert.ok(sameEvidence(f[1], r[1], true));
  assert.ok(!sameEvidence(f[1], r[1], false));
  assert.ok(!sameEvidence(f[1], f[2], false));
});
test("关系新增和移除只各计一项，保留支撑值，不把待核对映射算成移除", () => {
  const { old, current } = setup();
  current.points[0].supports[0].course = "程序设计";
  current.points[1].supports[0].goals = [];
  current.points[2].supports[0].level = "待核对";
  const rows = tracePlanChanges(old, current);
  assert.deepEqual(
    rows.filter(isChange).map((x) => [x.field, x.status]),
    [
      ["support", "移除"],
      ["support", "新增"],
    ],
  );
  assert.equal(rows.filter((r) => r.status === "资料不全").length, 2);
  assert.equal(
    traceText("support", rows.find((r) => r.status === "新增")?.right ?? null),
    "OBJ-1 · 30%",
  );
});
test("批次重排和指标点重排按名称和原文对应，快照优先，不改写存档", () => {
  const { old, current, a, b, state } = setup();
  a.snapshot = {
    plan: structuredClone(old),
    formula: "weighted-obj-min-v1",
    included: {},
    publishedAt: "2025-01-01",
    publishedBy: "示例",
  };
  a.locked = true;
  old.threshold = 0.9;
  current.requirements.reverse();
  current.points.forEach((p, i) => {
    p.id = ["2-2", "2-1", "1-1"][i];
  });
  const before = structuredClone(state);
  assert.equal(traceComparison(state, a, b).filter(isChange).length, 0);
  assert.deepEqual(state, before);
  assert.deepEqual(traceDefault([b, a], b.id), { base: a.id, target: b.id });
});
test("仅汇总、无快照的冻结批次和空白方案不回退到其他批次的实时数据", () => {
  const { a, b, state } = setup();
  a.archivedReport = evaluate(state, a.id);
  delete a.plan;
  assert.equal(traceSide(state, a), null);
  a.phase = "历史补录";
  assert.deepEqual(traceComparison(state, a, b), []);
  assert.equal(traceDefault([a], a.id).base, "");
});
test("原文缺失和同名课程冲突不会伪造变更，公式只在双方有依据时比较", () => {
  const { old, current } = setup();
  current.points[0].supports.push(
    structuredClone(current.points[0].supports[0]),
  );
  current.points[1].description = "";
  const rows = tracePlanChanges({ ...old, formula: "v1" }, current);
  assert.equal(rows.filter(isChange).length, 0);
  assert.ok(rows.some((r) => r.status === "待核对"));
  assert.ok(rows.some((r) => r.field === "formula" && r.status === "资料不全"));
  assert.ok(
    tracePlanChanges(
      { ...old, formula: "v1" },
      { ...current, formula: "v2" },
    ).some((r) => r.field === "formula" && r.status === "已调整"),
  );
});
