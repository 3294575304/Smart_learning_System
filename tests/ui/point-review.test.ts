import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PointReviewTable } from "@/components/accreditation/point-review-table";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { Plan, Cycle } from "@/services/accreditation/schemas";
import type { ReviewSelection } from "@/services/accreditation/point-review";

Object.assign(globalThis, { React });

function render(
  selection: Partial<ReviewSelection> = {},
  locked = false,
  courseCount = 1,
  firstName = "工程知识",
) {
  const plan: Plan = {
    name: "计算机",
    version: "方案",
    source: "",
    threshold: 0.68,
    confirmed: false,
    requirements: [firstName, "问题分析"],
    courses: [
      {
        name: "数学",
        teacher: "",
        teacherId: "",
        goals: [
          { id: "OBJ-1", name: "推导" },
          { id: "OBJ-2", name: "应用" },
        ],
      },
    ],
    points: ["1-1", "1-2", "2-1"].map((id) => ({
      id,
      description: "说明" + id,
      supports: [
        {
          course: "数学",
          weight: 1,
          goals: [{ id: id === "1-2" ? "OBJ-2" : "OBJ-1", weight: 1 }],
        },
      ],
    })),
  };
  const cycle: Cycle = {
    id: "2024",
    name: "2024级",
    locked,
    bindings: {},
    scores: { 数学: { "OBJ-1": 0.8, "OBJ-2": 0.65 } },
    submitted: { 数学: "2026-01-01" },
  };
  if (courseCount > 1) {
    const point = plan.points[1];
    point.supports[0].weight = 1 / courseCount;
    for (let i = 2; i <= courseCount; i++) {
      const name = "数学" + i;
      plan.courses.push({ ...plan.courses[0], name });
      point.supports.push({ ...point.supports[0], course: name });
      cycle.scores[name] = cycle.scores["数学"];
      cycle.submitted[name] = cycle.submitted["数学"];
    }
  }
  return renderToStaticMarkup(
    React.createElement(PointReviewTable, {
      plan,
      cycle,
      locked,
      busy: false,
      report: evaluate({ ...plan, cycles: [cycle] }, cycle.id),
      selection: { query: "", requirement: 1, filter: "all", ...selection },
      onSelection: () => {},
      onDirty: () => {},
      onSave: async () => true,
    }),
  );
}

test("第四步左右分栏显示全部毕业要求，右侧只显示选中指标点的明细和试算入口", () => {
  const html = render();
  assert.match(html, /毕业要求目录/);
  assert.match(html, /问题分析/);
  assert.match(html, /说明1-2/);
  assert.doesNotMatch(html, /说明1-1|说明2-1/);
  assert.equal(html.match(/<table\b/g)?.length, 1);
  assert.match(html, /数学 指标点 1-2 对应 OBJ/);
  assert.match(html, /数学 指标点 1-2 支撑权重百分比/);
  assert.match(html, /0\.6500/);
  assert.match(html, /各课程贡献占比/);
  assert.match(html, /计算明细/);
  assert.match(render({ pointId: "1-1" }), /说明1-1/);
});

test("长题名的目录、手机选择器和核对标题一致，冻结时同样能查看原文", () => {
  const name = "毕业要求1：工程知识：能够将数学、自然科学用于解决复杂问题。";
  for (const locked of [false, true]) {
    const html = render({ query: "自然科学" }, locked, 1, name);
    assert.match(html, /<aside\b[\s\S]*?>工程知识<\/span>/);
    assert.match(html, /<option[^>]*>01　工程知识 · 0\.6500<\/option>/);
    assert.match(html, /<h3[^>]*>工程知识<\/h3>/);
    assert.match(html, /aria-label="工程知识指标点核对"/);
    assert.match(html, /查看原文/);
    assert.doesNotMatch(html, /用于解决复杂问题|问题分析/);
    assert.match(html, /说明1-2/);
  }
});

test("冻结届次保留查看入口且隐藏所有编辑控件，空结果可清除筛选", () => {
  const html = render({ requirement: 2 }, true);
  assert.match(html, /说明2-1/);
  assert.match(html, /计算明细/);
  assert.doesNotMatch(
    html,
    /支撑权重百分比|指标点 2-1 对应 OBJ|均分权重|保存核对结果/,
  );
  const none = render({ query: "未找到的课程" });
  assert.match(none, /清除筛选/);
  assert.doesNotMatch(none, /<table\b/);
});

test("只剩一项毕业要求仍保留目录，单门课程直接展示算式", () => {
  const html = render({ query: "问题分析" });
  const directory = html.match(/<aside\b[\s\S]*?<\/aside>/)?.[0] ?? "";
  assert.match(directory, /毕业要求目录/);
  assert.equal(directory.match(/<button\b/g)?.length, 1);
  assert.match(directory, /aria-pressed="true"/);
  assert.match(directory, /问题分析/);
  assert.match(html, /OBJ-1\s+0\.8000 × 100% =/);
  assert.doesNotMatch(html, /均分权重/);
});

test("切换指标点按当前支撑课程数显示明细，长表保留合计和计算入口", () => {
  for (const count of [2, 7, 14]) {
    const html = render({ pointId: "1-2" }, false, count);
    assert.ok(html.includes("当前支撑课程 " + count + " 门"));
    assert.equal(html.match(/支撑权重百分比/g)?.length, count);
    assert.match(html, /均分权重/);
    assert.match(html, /<tfoot\b[\s\S]*?100%[\s\S]*?0\.6500[\s\S]*?<\/tfoot>/);
    assert.match(html, /aria-haspopup="dialog"[^>]*>计算明细/);
    const other = render({ pointId: "1-1" }, false, count);
    assert.match(other, /当前支撑课程 1 门/);
    assert.doesNotMatch(other, /均分权重/);
  }
});
