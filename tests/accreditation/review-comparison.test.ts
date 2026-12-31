import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewPairs,
  compareSubmissions,
} from "@/services/accreditation/review-comparison";
import {
  planReviewLabel,
  pendingReportLabel,
} from "@/services/accreditation/batch-review";
import type { ApprovalEntry } from "@/services/accreditation/approval-flow";
import type { Cycle } from "@/services/accreditation/schemas";

function entry(label: string, order: number): ApprovalEntry {
  return {
    id: String(order),
    actorId: "actor",
    label,
    reason: label + order,
    createdAt: new Date(order * 1000),
    courses: null,
  };
}
function snapshot() {
  const plan = {
    name: "软件工程",
    version: "2023版",
    source: "方案.docx",
    threshold: 0.65,
    confirmed: true,
    requirements: ["工程知识"],
    points: [
      {
        id: "1-1",
        description: "数学",
        supports: [
          {
            course: "高等数学",
            weight: 0.6,
            goals: [
              { id: "OBJ1", weight: 0.5 },
              { id: "OBJ2", weight: 0.5 },
            ],
          },
          { course: "线性代数", weight: 0.4, goals: [] },
        ],
      },
    ],
    courses: [
      {
        name: "高等数学",
        goals: [
          { id: "OBJ1", name: "运算" },
          { id: "OBJ2", name: "方法" },
        ],
      },
      { name: "线性代数", goals: [] },
    ],
  };
  return {
    cycleId: "26",
    after: {
      cycles: [
        {
          id: "26",
          plan,
          scores: { 高等数学: { OBJ1: 0, OBJ2: 0.8 } },
          bindings: {},
        },
        {
          id: "25",
          plan: structuredClone(plan),
          scores: { 高等数学: { OBJ1: 0.6, OBJ2: 0.25 } },
          bindings: {},
        },
      ],
    },
  };
}
test("送审版本只与同一类型的前一次送审配对，保留退回意见", () => {
  const entries = [
    "方案送审",
    "方案退回",
    "方案送审",
    "提交毕业要求达成度审核",
    "撤回达成度送审",
    "重新提交毕业要求达成度审核",
    "学院已受理",
    "退回补正 · 指标点 1-1",
    "重新提交毕业要求达成度审核",
    "审核通过并发布",
  ]
    .map(entry)
    .reverse();
  assert.deepEqual(
    reviewPairs(entries).map((p) => [
      p.kind,
      p.before.id,
      p.after.id,
      p.returned?.id,
      p.to,
    ]),
    [
      ["report", "5", "8", "7", 3],
      ["report", "3", "5", undefined, 2],
      ["plan", "0", "2", "1", 2],
    ],
  );
  assert.equal(reviewPairs(entries.slice(0, 2)).length, 0);
});
test("对比使用当时批次的 W、α、支撑关系和 OBJ，零分不当作缺失", () => {
  const before = snapshot(),
    after = snapshot();
  const batch = after.after.cycles[0];
  const supports = batch.plan.points[0].supports;
  supports[0].weight = 1;
  supports.pop();
  supports[0].goals[0].weight = 0.2;
  supports[0].goals[1].weight = 0.8;
  batch.scores.高等数学.OBJ1 = 0.92;
  batch.plan.courses[0].goals.push({ id: "OBJ3", name: "实践" });
  const result = compareSubmissions(before, after, "26");
  assert.ok(result.available);
  const { rows } = result;
  assert.ok(
    rows.some(
      (r) =>
        r.group === "课程权重 W" && r.before === "60%" && r.after === "100%",
    ),
  );
  assert.ok(
    rows.some(
      (r) =>
        r.group === "目标权重 α" && r.before === "50%" && r.after === "20%",
    ),
  );
  assert.ok(
    rows.some(
      (r) =>
        r.group === "课程权重 W" &&
        r.item.includes("线性代数") &&
        r.status === "移除",
    ),
  );
  assert.ok(
    rows.some(
      (r) => r.group === "OBJ 成绩" && r.before === "0" && r.after === "0.92",
    ),
  );
  assert.ok(rows.some((r) => r.group === "课程目标" && r.status === "新增"));
  assert.ok(!rows.some((r) => r.after === "0.25"));
  assert.ok(
    compareSubmissions(before, before, "26").rows.every(
      (r) => r.status === "未变",
    ),
  );
});
test("历史台账未留存时不借用今天的成绩，缺失或重复的批次拒绝对比", () => {
  const a = snapshot(),
    b = snapshot();
  a.after.cycles[0].bindings = { 高等数学: { gradebookIds: ["private"] } };
  const rows = compareSubmissions(a, b, "26").rows;
  assert.equal(rows.filter((r) => r.status === "无法对比").length, 2);
  assert.ok(!JSON.stringify(rows).includes("private"));
  assert.ok(
    compareSubmissions(
      { ...a, reviewScores: { 高等数学: { OBJ1: 0.9, OBJ2: 0.8 } } },
      b,
      "26",
    ).rows.some((r) => r.before === "0.9" && r.after === "0"),
  );
  assert.equal(compareSubmissions(a, b, "25").available, false);
  assert.equal(compareSubmissions({}, b, "26").available, false);
  a.after.cycles.push(a.after.cycles[0]);
  assert.equal(compareSubmissions(a, b, "26").available, false);
});
test("联合送审区分方案状态、受理与待发布", () => {
  assert.equal(planReviewLabel("草稿", "院级审核"), "随报告复核");
  assert.equal(planReviewLabel("草稿", "已退回"), "随报告补正");
  assert.equal(planReviewLabel("待审核", "采集中"), "院级审核中");
  const cycle: Cycle = {
    id: "a",
    name: "2026级",
    locked: false,
    scores: {},
    submitted: {},
    bindings: {},
  };
  assert.equal(pendingReportLabel(cycle, 1), "待学院受理");
  cycle.attainment = {
    version: 1,
    submittedAt: "2026-01-01",
    acceptedAt: "2026-01-02",
    sourceStamp: "a",
    confirmed: [],
  };
  assert.equal(pendingReportLabel(cycle, 1), "学院复核中");
  cycle.attainment.confirmed = [1];
  assert.equal(pendingReportLabel(cycle, 1), "待发布");
});
