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

test("同名要求跨版和同版均按原分数直接对比，支撑变化仅提示", () => {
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
      const [same] = compareRequirements(first, changed, decisions);
      assert.equal(same.kind, "direct");
      assert.equal(same.delta, 0.1);
      assert.match(same.reason, reason);
      const [row] = compareRequirements(
        first,
        { ...changed, version: "2020版" },
        decisions,
      );
      assert.equal(row.kind, "direct");
      assert.equal(row.delta, 0.1);
      assert.match(row.reason, /跨版同名/);
      assert.match(row.reason, reason);
      assert.match(row.notice, reason);
      assert.equal(row.notice, same.notice);
    }
  }
});

test("跨版同名同时提示指标点与课程变化，改写指标点不会误报换课", () => {
  const a = side(["工程知识：初版", "问题分析"]);
  const b = side(["问题分析", "工程知识：新版"], 0.74, (p) => {
    p.version = "2026版";
    p.points[0].description = "新版问题分析";
    p.points[1].description = "新版工程知识";
    p.points[1].supports[0].course = "工程伦理";
  });
  for (const [left, right, delta] of [
    [a, b, 0.06],
    [b, a, -0.06],
  ]) {
    const rows = compareRequirements(left, right);
    assert.ok(rows.every((r) => r.kind === "direct" && r.delta === delta));
    for (const row of rows) {
      const title = row.left[0].name;
      assert.equal(
        row.notice,
        title === "问题分析" ? "指标点不同" : "指标点、支撑课程不同",
      );
      assert.ok(row.reason.includes(row.notice));
    }
  }
  const manual = compareRequirements(a, b, { 1: 1 });
  assert.equal(manual[0].kind, "refer");
  assert.equal(manual[0].delta, null);
});

test("标题忽略编号、空格和冒号后的描述，换序和交换届次都能自动对应", () => {
  const a = side(
    ["毕业要求 1：工程知识：信息安全领域", "2. 问题分析：说明甲"],
    0.66,
  );
  const b = side(["GR1 问题分析:说明乙", "ＧＲ２ 工程 知识：计算机领域"], 0.79);
  for (const [left, right, diff] of [
    [a, b, -0.13],
    [b, a, 0.13],
  ]) {
    const rows = compareRequirements(left, right);
    assert.deepEqual(
      rows.map((r) => [r.left[0].id, r.right[0].id, r.kind, r.delta]),
      [
        [1, 2, "direct", diff],
        [2, 1, "direct", diff],
      ],
    );
  }
  assert.equal(compareRequirements(a, b, { 1: null })[0].kind, "absent");
});

test("常见等义写法自动双向对应，保留原始标题和零分", () => {
  const pairs = [
    ["个人与团队", "个人和团队"],
    ["个人及团队", "个人与团队"],
    ["工程伦理与职业规范", "工程伦理和职业规范"],
    ["使用现代工具", "现代工具的使用"],
    ["设计／开发解决方案", "设计与开发解决方案"],
    ["团队协作", "团队合作"],
  ];
  for (const [original, alternate] of pairs) {
    const a = side([original], 0.78);
    const b = side([alternate], 0);
    for (const [left, right, expected] of [
      [a, b, 0.78],
      [b, a, -0.78],
    ]) {
      const [row] = compareRequirements(left, right);
      assert.equal(row.kind, "direct");
      assert.equal(row.delta, expected);
      assert.match(row.reason, /名称含义相同/);
      assert.equal(row.left[0].name, left.plan.requirements[0]);
      assert.equal(row.right[0].name, right.plan.requirements[0]);
    }
  }
});

test("原名匹配优先，等义项不抢占已有选择、不自动消解歧义或补分", () => {
  const a = side(["个人和团队"]);
  const b = side(["个人与团队", "个人和团队"]);
  const rows = compareRequirements(a, b);
  assert.equal(rows[0].right[0].id, 2);
  assert.equal(rows[1].kind, "absent");
  assert.equal(compareRequirements(a, b, { 1: 1 })[0].right[0].id, 1);
  const ambiguous = side(["个人与团队", "个人及团队"]);
  for (const [x, y] of [
    [a, ambiguous],
    [ambiguous, a],
  ])
    assert.ok(compareRequirements(x, y).every((row) => row.delta === null));
  const other = side(["个人与团队"]);
  assert.ok(
    compareRequirements(a, other, { 1: null }).every(
      (row) => row.kind === "absent",
    ),
  );
  assert.ok(
    compareRequirements(other, a, {}, [1]).every(
      (row) => row.kind === "absent",
    ),
  );
  assert.equal(
    compareRequirements(a, side(["个人与团队"], null))[0].delta,
    null,
  );
  assert.equal(
    compareRequirements(a, { ...other, plan: null })[0].kind,
    "refer",
  );
});

test("名称范围不同仅建议核对，确认后按支撑材料判定；取消对应后双向均不回填", () => {
  const first = side(["职业规范"]);
  const other = side(["工程伦理和职业规范"], 0.7, (p) => {
    p.points[0].description = "职业规范";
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
