import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EvaluationResultList,
  RequirementEvidence,
} from "@/components/accreditation/evaluation-result-list";
import type { Report } from "@/services/accreditation/calculation.mjs";

Object.assign(globalThis, { React });

const req = {
  id: 5,
  name: "使用现代工具",
  points: ["5-1", "5-2", "5-3"],
  minimum: ["5-2", "5-3"],
  value: 0.66,
};
function point(id: string, value: number | null): Report["points"][number] {
  const detail = {
    course: "软件测试",
    weight: 0.6,
    value: 0.64,
    goals: [{ id: "OBJ-2", weight: 1 }],
    errors: [],
  };
  return {
    id,
    description: "说明 " + id,
    details: [detail],
    issues: [],
    sum: 1,
    value,
  };
}
const points = [
  point("5-1", 0.8),
  point("5-2", 0.66),
  point("5-3", 0.66),
  point("15-1", 0.51),
];
function render(requirements: Report["requirements"], data = points) {
  return renderToStaticMarkup(
    React.createElement(EvaluationResultList, {
      report: {
        points: data,
        requirements,
        ready: false,
        minimum: null,
        issues: 0,
      },
      threshold: 0.68,
    }),
  );
}

test("第五步按实际阈值判定，区分零分、缺分及等于阈值的试算结果", () => {
  const html = render([
    req,
    { id: 6, name: "工程与社会", value: 0, minimum: ["6-2"], points: ["6-2"] },
    { id: 7, name: "可持续发展", value: null, minimum: [], points: ["7-1"] },
    { id: 8, name: "职业规范", value: 0.68, minimum: ["8-1"], points: ["8-1"] },
  ]);
  assert.match(html, /仅看未达标/);
  assert.match(html, /left:68%/);
  assert.match(html, /工程与社会，达成度 0.0000，最低指标点 6-2，未达标/);
  assert.match(html, /可持续发展，达成度 待完成，最低指标点 —，待出分/);
  assert.match(html, /职业规范，达成度 0.6800，最低指标点 8-1，达标/);
  assert.match(
    html,
    /使用现代工具，达成度 0.6600，最低指标点 5-2、5-3，未达标/,
  );
});

test("按报告归属展示明细，默认展开并列最低项中的第一项，保留课程目标与支撑权重", () => {
  const html = renderToStaticMarkup(
    React.createElement(RequirementEvidence, { requirement: req, points }),
  );
  assert.equal(html.match(/<details/g)?.length, 3);
  assert.equal(html.match(/<details open/g)?.length, 1);
  assert.match(html, /<details open[^>]*><summary[^>]*>.*?指标点 5-2/);
  assert.doesNotMatch(html, /说明 15-1/);
  assert.match(html, /软件测试/);
  assert.match(html, /OBJ-2/);
  assert.match(html, /60%/);
  assert.match(html, /0.3840/);
});

test("历史补录且没有明细时保留汇总值，不虚构最低项或课程", () => {
  const html = render([{ ...req, points: [], minimum: [] }], []);
  assert.match(html, /0.6600/);
  assert.match(html, /未提供指标点和课程明细/);
  assert.doesNotMatch(html, /软件测试/);
  assert.match(render([], []), /暂无毕业要求数据/);
});
