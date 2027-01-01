import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EvaluationReportDocument,
  type ReportPreviewVariant,
} from "@/components/accreditation/evaluation-report-preview";
import type { Cycle, State } from "@/services/accreditation/schemas";
import {
  evaluate,
  type Report,
} from "@/services/accreditation/calculation.mjs";

Object.assign(globalThis, { React });

function setup() {
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked: false,
    bindings: {},
    submitted: { 软件测试: "2026-12-25", 毕业设计: "2026-12-26" },
    scores: {
      软件测试: { "OBJ-1": 0, "OBJ-2": 0.64 },
      毕业设计: { "OBJ-3": 0.69 },
    },
  };
  const plan = {
    name: "软件工程",
    version: "2023版",
    source: "",
    threshold: 0.68,
    confirmed: true,
    requirements: ["使用现代工具", "工程知识"],
    courses: [
      {
        name: "软件测试",
        teacher: "",
        teacherId: "",
        goals: ["OBJ-1", "OBJ-2"].map((id) => ({ id, name: id })),
      },
      {
        name: "毕业设计",
        teacher: "",
        teacherId: "",
        goals: [{ id: "OBJ-3", name: "实践" }],
      },
    ],
    points: ["1-1", "1-2", "2-1"].map((id) => ({
      id,
      description: "说明" + id,
      supports: [
        {
          course: "软件测试",
          weight: 0.6,
          goals: [{ id: "OBJ-2", weight: 1 }],
        },
        {
          course: "毕业设计",
          weight: 0.4,
          goals: [{ id: "OBJ-3", weight: 1 }],
        },
      ],
    })),
  };
  cycle.plan = structuredClone(plan);
  const state: State = {
    ...plan,
    version: "其他届次版本",
    threshold: 0.4,
    cycles: [cycle],
    audit: [],
  };
  const report = () => evaluate(state, cycle.id);
  const render = (variant: ReportPreviewVariant, results = report()) =>
    renderToStaticMarkup(
      React.createElement(EvaluationReportDocument, {
        state,
        cycle,
        variant,
        report: results,
      }),
    );
  return { state, cycle, plan, render, report };
}

test("发布预览采用本版报告及阈值，保留并列最低点、目标和加权贡献，输入不变", () => {
  const { cycle, state, render, report, plan } = setup();
  cycle.phase = "已发布";
  cycle.archivedReport = report();
  cycle.snapshot = {
    plan,
    publishedAt: "2026-12-30T10:00:00Z",
    publishedBy: "u",
    approval: undefined,
    formula: "weighted-obj-min-v1",
    included: {},
  };
  cycle.scores.软件测试["OBJ-2"] = 1;
  const copy = structuredClone(state);
  const html = render("published");
  for (const text of [
    "2023版",
    "0.6800",
    "0.6600",
    "1-1、1-2",
    "0.0200",
    "0.3840",
    "0.2760",
    "0.6400 × 60% + 0.6900 × 40% = 0.6600",
    "2 项未达标",
    "包含支撑明细附录",
    "OBJ-2",
    "OBJ-3",
    "60%",
    "40%",
    "已发布",
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /其他届次版本|0\.8760|试算草稿/);
  assert.deepEqual(state, copy);
});

test("已归档版本沿用本届报告，按实际支撑课程去重统计", () => {
  const { cycle, render, report } = setup();
  cycle.locked = true;
  cycle.archivedReport = report();
  const html = render("published");
  assert.match(html, /已归档/);
  assert.match(html, /3 个指标点、2 门支撑课程/);
  assert.doesNotMatch(html, /历史补录|试算草稿|送审稿/);
});

test("送审和草稿预览区分已提交版本、未出分和合法零分，未发布不作正式结论", () => {
  const { cycle, render } = setup();
  cycle.attainment = {
    version: 2,
    submittedAt: "2026-12-27T12:00:00Z",
    confirmed: [],
    sourceStamp: "example",
  };
  const plan = cycle.plan!;
  plan.points[0].supports = [
    { course: "软件测试", weight: 1, goals: [{ id: "OBJ-1", weight: 1 }] },
  ];
  plan.points[2].supports[0].goals = [];
  const html = render("submitted");
  for (const text of [
    "送审稿 V2",
    "本版未经学院发布",
    "1 项未达标",
    "1 项待完成",
    "0.0000",
    "课程目标映射未完善",
  ])
    assert.ok(html.includes(text), text);
  assert.match(render("draft"), /试算草稿/);
  assert.doesNotMatch(render("draft"), /送审稿 V2/);
});

test("历史补录仅展示已有结论，不能采用默认届次的阈值、课程和映射", () => {
  const { cycle, render } = setup();
  delete cycle.plan;
  cycle.phase = "历史补录";
  cycle.sourceVersions = { planVersion: "2018版" };
  cycle.archivedReport = {
    requirements: [
      { id: 1, name: "原要求", value: 0.7, points: [], minimum: [] },
    ],
    ready: true,
    minimum: 0.7,
    issues: 0,
    points: [],
  } satisfies Report;
  const html = render("historical");
  for (const text of [
    "原要求",
    "2018版",
    "0.7000",
    "本版未记录达标阈值",
    "本版结果未记录指标点及课程明细",
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(
    html,
    /其他届次版本|软件测试|0\.4000|OBJ-2|包含支撑明细附录|1 项达标/,
  );
});

test("历史多个 OBJ 显示当时的综合得分与目标比例", () => {
  const { cycle, render } = setup();
  cycle.locked = true;
  cycle.plan!.points[0].supports[0].goals = [
    { id: "OBJ-1", weight: 0.25 },
    { id: "OBJ-2", weight: 0.75 },
  ];
  const html = render("historical");
  for (const text of ["OBJ-1 (25%)", "OBJ-2 (75%)", "0.4800", "0.2880"])
    assert.ok(html.includes(text), text);
});
