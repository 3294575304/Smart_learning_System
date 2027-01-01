import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import {
  actionSchema,
  type Cycle,
  type Plan,
} from "@/services/accreditation/schemas";
import {
  applyPointReview,
  equalWeights,
  invalidPercent,
  matchesReview,
  percentage,
  reviewGroups,
  reviewPreview,
  updateDraft,
  type ReviewSelection,
} from "@/services/accreditation/point-review";

const split: ReviewSelection = { requirement: 1, filter: "all", query: "" };
const support = (course: string, weight: number, id = "OBJ-1") => ({
  course,
  weight,
  goals: id ? [{ id, weight: 1 }] : [],
});
function setup() {
  const plan: Plan = {
    name: "计算机",
    version: "2023版",
    source: "测试",
    threshold: 0.68,
    confirmed: false,
    requirements: ["工程知识", "问题分析"],
    courses: ["高等数学Ⅰ", "线性代数"].map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: ["OBJ-1", "OBJ-2"].map((id) => ({ id, name: id })),
    })),
    points: [
      {
        id: "1-2",
        description: "建立数学模型",
        supports: [support("高等数学Ⅰ", 0.2), support("线性代数", 0.8)],
      },
      {
        id: "1-1",
        description: "分析工程问题",
        supports: [support("高等数学Ⅰ", 1, "OBJ-2")],
      },
      {
        id: "2-1",
        description: "求解",
        supports: [support("线性代数", 1, "OBJ-2")],
      },
      {
        id: "2-2",
        description: "比较",
        supports: [support("线性代数", 1, "")],
      },
    ],
  };
  const cycle: Cycle = {
    id: "2024",
    name: "2024级",
    locked: false,
    bindings: {},
    plan,
    submitted: { 高等数学Ⅰ: "2026-01-01", 线性代数: "2026-01-01" },
    scores: {
      高等数学Ⅰ: { "OBJ-1": 0.65, "OBJ-2": 0.83 },
      线性代数: { "OBJ-1": 0.84, "OBJ-2": 0 },
    },
  };
  const report = () => evaluate({ ...plan, cycles: [cycle] }, cycle.id);
  return { plan, cycle, report };
}
test("第四步从各版本的原题名提取简称，保留全文检索、编号和最低分", () => {
  const { plan, cycle, report } = setup();
  const value = report().requirements[0].value;
  for (const [name, title] of [
    ["工程知识", "工程知识"],
    ["毕业要求 1：工程知识：能应用工程知识。", "工程知识"],
    ["1. 工程知识（待上传本专业培养方案后自动解析填充）", "工程知识"],
    ["毕业要求一、工程知识：能应用工程知识。", "工程知识"],
    ["毕业要求1（工程知识）：能应用工程知识。", "工程知识"],
    ["GR１. 设计／开发解决方案: 设计方案", "设计/开发解决方案"],
    ["1、工程伦理和职业规范\n遵守职业规范", "工程伦理和职业规范"],
    ["1工程与社会 能够分析社会影响", "工程与社会"],
    ["（1）人文与科学素养。能够独立思考。", "人文与科学素养"],
    ["团队协作：能与不同专业的同学合作。", "团队协作"],
  ]) {
    plan.requirements[0] = name;
    const { group } = reviewGroups(
      plan,
      reviewPreview(plan, cycle, report(), []),
      {
        ...split,
        query: name.slice(-4),
      },
    );
    assert.equal(group.title, title);
    assert.equal(group.req.name, name);
    assert.equal(group.req.id, 1);
    assert.equal(group.req.value, value);
  }
});

test("左右分栏按编号排序，优先选待核对项，否则选最低值，零分正常参与筛选", () => {
  const { plan, cycle, report } = setup();
  const saved = report();
  const preview = reviewPreview(plan, cycle, saved, []);
  assert.equal(preview.report, saved);
  const first = reviewGroups(plan, preview, split);
  assert.deepEqual(
    first.group.visible.map((x) => x.point.id),
    ["1-1", "1-2"],
  );
  assert.equal(first.active.point.id, "1-2");
  assert.equal(first.group.courseCount, 2);
  assert.equal(
    reviewGroups(plan, preview, { ...split, requirement: 2 }).active.point.id,
    "2-2",
  );
  assert.deepEqual(
    reviewGroups(plan, preview, { ...split, filter: "low" }).visible.map(
      (x) => x.point.id,
    ),
    ["2-1"],
  );
  assert.equal(
    reviewGroups(plan, preview, { ...split, filter: "mapping" }).active.point
      .id,
    "2-2",
  );
  assert.equal(
    reviewGroups(plan, preview, { ...split, query: "不存在" }).active,
    undefined,
  );
});
test("精确查找指标点，兼容全角、空格及课程和要求名，筛选不重新计算整项最低值", () => {
  const { plan, cycle, report } = setup();
  const preview = reviewPreview(plan, cycle, report(), []);
  const query = (query: string) =>
    reviewGroups(plan, preview, { ...split, query });
  assert.equal(query("１．１").active.point.id, "1-1");
  assert.equal(query("１．１").group.req.value, report().requirements[0].value);
  assert.equal(query("高等 数学 I").visible.length, 2);
  assert.equal(query("问题分析").visible.length, 2);
  assert.equal(
    matchesReview({ ...plan.points[0], id: "11-2" }, "工程知识", "1-2"),
    false,
  );
});
test("同一指标点的 OBJ 和权重联合试算，最低项改变时仍停留当前项，原成绩、方案与保存结果不变", () => {
  const { plan, cycle, report } = setup();
  const saved = report();
  const original = structuredClone({ plan, cycle, saved });
  const [math, linear] = plan.points[0].supports;
  let draft = updateDraft([], "1-2", math, { goalId: "OBJ-2" });
  draft = updateDraft(draft, "1-2", math, { percent: "40" });
  draft = updateDraft(draft, "1-2", linear, { percent: "60" });
  const next = reviewPreview(plan, cycle, saved, draft);
  assert.equal(next.invalid.size, 0);
  assert.equal(next.edits.length, 2);
  assert.equal(next.report.points[0].value, 0.83 * 0.4 + 0.84 * 0.6);
  assert.deepEqual(next.report.requirements[0].minimum, ["1-1"]);
  assert.equal(
    reviewGroups(plan, next, { ...split, pointId: "1-2" }).active.point.id,
    "1-2",
  );
  const { points, affected } = applyPointReview(plan, next.edits);
  assert.deepEqual([...affected], ["高等数学Ⅰ", "线性代数"]);
  assert.deepEqual(points[0].supports[0].goals, [{ id: "OBJ-2", weight: 1 }]);
  assert.equal(points[0].supports[0].originalWeight, 0.2);
  assert.equal(points[1], plan.points[1]);
  const trial = { ...plan, points };
  assert.deepEqual(
    next.report,
    evaluate({ ...trial, cycles: [{ ...cycle, plan: trial }] }, cycle.id),
  );
  assert.deepEqual({ plan, cycle, saved }, original);
});
test("修正筛查项时保留编辑焦点，保存后移出待核对列表", () => {
  const { plan, cycle, report } = setup();
  const draft = updateDraft([], "2-2", plan.points[3].supports[0], {
    goalId: "OBJ-1",
  });
  const next = reviewPreview(plan, cycle, report(), draft);
  const current = {
    ...split,
    filter: "pending" as const,
    requirement: 2,
    pointId: "2-2",
  };
  assert.equal(reviewGroups(plan, next, current).active.point.id, "2-2");
  assert.equal(
    reviewGroups(plan, { ...next, edits: [] }, current).active,
    undefined,
  );
  assert.equal(next.report.requirements[1].value, 0);
});
test("均分误差分配至百分位，权重超限或未填时阻止批量保存", () => {
  const { plan, cycle, report } = setup();
  assert.deepEqual(equalWeights(3).map(percentage), [
    "33.34",
    "33.33",
    "33.33",
  ]);
  assert.deepEqual(equalWeights(0), []);
  for (const count of [1, 3, 7, 13, 99])
    assert.equal(
      percentage(equalWeights(count).reduce((a, b) => a + b, 0)),
      "100",
    );
  for (const percent of ["", "-1", "101", "NaN", " "])
    assert.ok(invalidPercent(percent));
  for (const percent of ["", "-1", "101", "40"]) {
    const draft = updateDraft([], "1-2", plan.points[0].supports[0], {
      percent,
    });
    assert.ok(reviewPreview(plan, cycle, report(), draft).invalid.has("1-2"));
  }
  const support = plan.points[0].supports[0];
  const draft = updateDraft([], "1-2", support, {
    percent: "30",
    goalId: "OBJ-2",
  });
  assert.deepEqual(
    updateDraft(draft, "1-2", support, { percent: "20", goalId: "OBJ-1" }),
    [],
  );
});
test("只确认原权重时解除待核对标记，保留首次导入值和其他课程的映射", () => {
  const { plan } = setup();
  Object.assign(plan.points[0].supports[0], {
    originalWeight: 0,
    level: "待核对",
  });
  const { points } = applyPointReview(plan, [
    { pointId: "1-2", course: "高等数学Ⅰ", weight: 0.2 },
  ]);
  assert.equal(points[0].supports[0].level, undefined);
  assert.equal(points[0].supports[0].originalWeight, 0);
  assert.equal(points[0].supports[1], plan.points[0].supports[1]);
});
test("历史快照沿用旧公式，合法的多目标结果不标记为待补 OBJ", () => {
  const { plan, cycle, report } = setup();
  cycle.locked = true;
  plan.points[1].supports[0].goals = [
    { id: "OBJ-1", weight: 0.5 },
    { id: "OBJ-2", weight: 0.5 },
  ];
  const item = reviewGroups(plan, reviewPreview(plan, cycle, report(), []), {
    ...split,
    pointId: "1-1",
  }).active;
  assert.equal(item.result.value, (0.65 + 0.83) / 2);
  assert.equal(item.pending, false);
});
test("同一批次只允许修改已有的支撑关系，拒绝重复、越界、非法 OBJ 及附带成绩", () => {
  const { plan } = setup();
  const valid = { pointId: "1-1", course: "高等数学Ⅰ", goalId: "OBJ-2" };
  const base = {
    action: "reviewPoints",
    workspaceId: "p",
    cycleId: "2024",
    revision: 1,
    reason: "核对",
  };
  assert.equal(
    actionSchema.safeParse({ ...base, edits: [valid] }).success,
    true,
  );
  for (const edit of [
    { ...valid, score: 0.8 },
    { ...valid, weight: 1.2 },
    { ...valid, weight: -0.1 },
    { ...valid, goalId: undefined },
    { ...valid, goals: ["OBJ-1", "OBJ-2"] },
  ])
    assert.equal(
      actionSchema.safeParse({ ...base, edits: [edit] }).success,
      false,
    );
  for (const edits of [
    [valid, valid],
    [{ ...valid, pointId: "9-1" }],
    [{ ...valid, course: "线性代数" }],
    [{ ...valid, course: "其他课程" }],
    [{ ...valid, goalId: "OBJ-3" }],
  ])
    assert.throws(() => applyPointReview(plan, edits));
});
