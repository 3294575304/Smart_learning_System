import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "../../services/accreditation/calculation.mjs";
import { compareRequirements } from "../../services/accreditation/requirement-comparison.ts";

function side(names, value = 0.8, edit = () => {}) {
  const plan = {
    name: "软件工程",
    version: "2023版",
    confirmed: true,
    source: "方案",
    threshold: 0.68,
    requirements: names,
    courses: ["软件工程实践", "毕业设计", "工程伦理"].map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [
        { id: "OBJ-1", name: "设计" },
        { id: "OBJ-2", name: "验证" },
      ],
    })),
    points: names.map((name, i) => ({
      id: i + 1 + "-1",
      description: i + 1 + "-1．" + name,
      supports: ["软件工程实践", "毕业设计"].map((course) => ({
        course,
        weight: 0.5,
        goals: [{ id: "OBJ-1", weight: 1 }],
      })),
    })),
  };
  edit(plan);
  const scores = Object.fromEntries(
    plan.courses.map((c) => [c.name, { "OBJ-1": value, "OBJ-2": value }]),
  );
  const submitted = Object.fromEntries(
    plan.courses.map((c) => [c.name, "2026"]),
  );
  const report = evaluate(
    { ...plan, cycles: [{ id: "a", scores, submitted }] },
    "a",
  );
  return { plan, report };
}

test("同名要求跨版本调序，按内容、指标点和课程映射配对；交换后反向，源数据不变", () => {
  const current = side(["研究", "工程知识", "终身学习"]);
  const older = side(["工程知识", "研究"], 0.75, (p) => {
    p.threshold = 0.6;
    p.version = "2020版";
    p.points.forEach((pt) => pt.supports.reverse());
  });
  const before = structuredClone([current, older]);
  const result = compareRequirements(current, older);
  assert.deepEqual(
    result.map((r) => [r.left[0]?.id, r.right[0]?.id, r.kind, r.delta]),
    [
      [1, 2, "direct", 0.05],
      [2, 1, "direct", 0.05],
      [3, undefined, "absent", null],
    ],
  );
  assert.deepEqual(
    compareRequirements(older, current).map((r) => [
      r.left[0]?.id,
      r.right[0]?.id,
      r.delta,
    ]),
    [
      [1, 2, -0.05],
      [2, 1, -0.05],
      [undefined, 3, null],
    ],
  );
  assert.deepEqual([current, older], before);
});

test("即使人工确认对应，也不能把依据发生改变的项目计入升降", () => {
  const first = side(["工程知识"]);
  for (const [reason, change] of [
    [
      /指标点/,
      (p) => {
        p.points[0].description = "工程知识应用";
      },
    ],
    [
      /支撑课程/,
      (p) => {
        p.points[0].supports[0].course = "工程伦理";
      },
    ],
    [
      /权重/,
      (p) => {
        p.points[0].supports[0].weight = 0.3;
        p.points[0].supports[1].weight = 0.7;
      },
    ],
    [
      /OBJ/,
      (p) => {
        p.points[0].supports[0].goals[0].id = "OBJ-2";
      },
    ],
    [
      /目标/,
      (p) => {
        p.courses[0].goals[0].name = "课程目标变更";
      },
    ],
  ]) {
    const changed = side(["工程知识"], 0.7, change);
    for (const decisions of [undefined, { 1: 1 }]) {
      const [row] = compareRequirements(first, changed, decisions);
      assert.equal(row.kind, "refer");
      assert.equal(row.delta, null);
      assert.match(row.reason, reason);
    }
  }
});

test("改名仅建议核对，确认后按支撑材料判定；取消对应后正反两向均不回填", () => {
  const first = side(["使用现代工具"]);
  const other = side(["现代工具的使用"], 0.7, (p) => {
    p.points[0].description = "使用现代工具";
  });
  assert.equal(compareRequirements(first, other)[0].kind, "pending");
  assert.equal(compareRequirements(first, other, { 1: 1 })[0].delta, 0.1);
  for (const result of [
    compareRequirements(first, other, { 1: null }),
    compareRequirements(other, first, {}, [1]),
  ]) {
    assert.equal(result.length, 2);
    assert.ok(result.every((r) => r.kind === "absent" && r.delta === null));
  }
});

test("拆分与合并按一组展示，合并分不重复使用", () => {
  const old = side(["团队协作与沟通", "项目管理"]);
  const latest = side(["个人和团队", "沟通", "项目管理"]);
  for (const [a, b] of [
    [old, latest],
    [latest, old],
  ]) {
    const [row, same] = compareRequirements(a, b);
    assert.equal(row.kind, "split");
    assert.equal(row.delta, null);
    assert.deepEqual(row.left, a.report.requirements.slice(0, -1));
    assert.deepEqual(row.right, b.report.requirements.slice(0, -1));
    assert.equal(same.kind, "direct");
  }
});

test("多个指标点拆到不同要求，只有完整且无冲突的分组可以合并展示", () => {
  const first = side(["协作能力"], 0.8, (p) => {
    p.points[0].description = "团队协作";
    p.points.push({
      ...structuredClone(p.points[0]),
      id: "1-2",
      description: "沟通",
    });
  });
  const second = side(["个人与团队", "沟通"], 0.8, (p) => {
    p.points[0].description = "团队协作";
  });
  assert.equal(compareRequirements(first, second)[0].kind, "split");
  second.report.requirements[1].points = [];
  assert.ok(
    compareRequirements(first, second).every((r) => r.kind !== "split"),
  );
  const overlaps = side(["团队协作与沟通", "团队协作与项目管理"]);
  const topics = side(["个人和团队", "沟通", "项目管理"]);
  for (const pair of [
    [overlaps, topics],
    [topics, overlaps],
  ]) {
    assert.ok(
      compareRequirements(...pair).every(
        (r) => r.kind !== "split" && r.delta === null,
      ),
    );
  }
});

test("缺少历史材料、未出分不算差值；真实零分仍参与比较", () => {
  const first = side(["工程知识"]);
  const other = side(["工程知识"], 0);
  assert.equal(compareRequirements(first, other)[0].delta, 0.8);
  for (const historical of [
    side(["工程知识"], null),
    { ...other, plan: null },
    {
      ...other,
      report: {
        ...other.report,
        points: [],
        requirements: other.report.requirements.map((r) => ({
          ...r,
          points: [],
        })),
      },
    },
  ]) {
    const [row] = compareRequirements(first, historical);
    assert.equal(row.kind, "refer");
    assert.equal(row.delta, null);
  }
});

test("不强配同编号异名、重名或失效的手动对应，每项只出现一次", () => {
  const left = side(["工程知识", "工程知识", "研究"]);
  const right = side(["工程知识", "职业规范"]);
  for (const decisions of [{}, { 1: 1, 2: 1 }, { 1: 50, 2: null }]) {
    const rows = compareRequirements(left, right, decisions);
    assert.ok(rows.every((r) => r.delta === null));
    assert.deepEqual(
      rows.flatMap((r) => r.left),
      left.report.requirements,
    );
    assert.deepEqual(
      rows.flatMap((r) => r.right),
      right.report.requirements,
    );
  }
});
