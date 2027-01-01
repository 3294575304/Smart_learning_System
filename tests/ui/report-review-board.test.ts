import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportReviewBoard } from "@/components/accreditation/report-review-board";
import { planSchema, type Cycle } from "@/services/accreditation/schemas";
import { initialReportSelection } from "@/services/accreditation/report-review";

Object.assign(globalThis, { React });

const courses = Array.from({ length: 9 }, (_, i) => ({
  name: "测试课程" + (i + 1),
  goals: [{ id: "OBJ-1", name: "原始目标描述" }],
}));
const plan = planSchema.parse({
  name: "测试专业",
  version: "2026",
  confirmed: true,
  threshold: 0.7,
  source: "测试方案",
  requirements: ["工程知识"],
  courses,
  points: [
    {
      id: "1-1",
      description: "测试指标",
      supports: courses.map(({ name }) => ({
        course: name,
        weight: 1 / 9,
        goals: [{ id: "OBJ-1", weight: 1 }],
      })),
    },
  ],
});
function render(
  layout: "matrix" | "single",
  locked = false,
  key = "",
  enteredOnly = false,
) {
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked,
    bindings: { 测试课程2: { gradebookIds: ["g"], goalMap: {} } },
    submitted: { 测试课程1: "2026-02-03" },
    scores: { 测试课程1: { "OBJ-1": 0.80263 } },
  };
  const noop = () => {};
  return renderToStaticMarkup(
    React.createElement(ReportReviewBoard, {
      plan,
      cycle,
      selection: { ...initialReportSelection, layout, key },
      drafts: [],
      enteredOnly,
      locked,
      busy: false,
      saving: false,
      select: noop,
      onEdit: noop,
      match: noop,
      discard: noop,
      source: noop,
      save: noop,
    }),
  );
}
test("第三步默认按课程展示矩阵，每页八门，逐门核对与矩阵只展示同一份目标达成值", () => {
  assert.equal(initialReportSelection.layout, "matrix");
  const matrix = render("matrix");
  assert.equal(matrix.match(/scope="row"/g)?.length, 8);
  assert.doesNotMatch(matrix, /测试课程9/);
  assert.match(render("matrix", false, "course:测试课程9"), /测试课程9/);
  for (const html of [matrix, render("single")]) {
    assert.match(html, /OBJ-1/);
    assert.match(html, /0\.8026/);
    assert.doesNotMatch(
      html,
      /支撑权重|计算过程|指标点|毕业要求|加权贡献|原始目标描述|0\.80263/,
    );
  }
});
test("未上传报告时仅列出已手工录入的课程，不生成整批待补录提示", () => {
  for (const layout of ["single", "matrix"] as const) {
    const html = render(layout, false, "", true);
    assert.match(html, /测试课程1/);
    assert.match(html, /0\.8026/);
    assert.doesNotMatch(html, /测试课程3|待补录|可进入第四步|补录达成值/);
  }
});

test("平台来源只读，冻结后没有补录或编辑操作", () => {
  const bound = render("single", false, "course:测试课程2");
  assert.match(bound, /核对来源/);
  assert.doesNotMatch(bound, /编辑|aria-label="补录 OBJ/);
  const locked = render("matrix", true);
  assert.doesNotMatch(locked, /编辑|aria-label="补录|定位待补录|保存更改/);
  assert.match(locked, /只读/);
});
