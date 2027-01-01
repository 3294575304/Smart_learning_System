import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttainmentMatrix } from "../../components/accreditation/attainment-matrix";
import type { Report } from "../../services/accreditation/calculation.mjs";

Object.assign(globalThis, { React });

function point(id: string, value: number | null): Report["points"][number] {
  return { id, value, description: "", details: [], issues: [], sum: 1 };
}

function render(
  requirements: Report["requirements"],
  points: Report["points"],
) {
  return renderToStaticMarkup(
    React.createElement(AttainmentMatrix, {
      report: { requirements, points, issues: 0, ready: false, minimum: null },
      threshold: 0.68,
      onOpenPoint: () => {},
    }),
  );
}

test("热力矩阵按报告归属及顺序展示指标点，区分 GR1 和 GR10，标记并列最低值", () => {
  const html = render(
    [
      {
        id: 1,
        name: "工程知识",
        points: ["1-1", "1-2", "1-3"],
        value: 0.68,
        minimum: ["1-1", "1-3"],
      },
      { id: 10, name: "沟通", points: ["10-1"], value: 0, minimum: ["10-1"] },
    ],
    [
      point("10-1", 0),
      point("1-2", 0.81),
      point("1-3", 0.68),
      point("1-1", 0.68),
    ],
  );
  const [first, last] = html.split('aria-label="GR10 沟通"');
  assert.match(first, /GR1 工程知识/);
  assert.match(
    first,
    /指标点 1-1，0.6800，临界达标，组内最低.*指标点 1-2，0.8100，稳健达标.*指标点 1-3，0.6800，临界达标，组内最低/,
  );
  assert.doesNotMatch(first, /指标点 10-1/);
  assert.match(last, /指标点 10-1，0.0000，未达标/);
  assert.equal(html.match(/aria-haspopup="dialog"/g)?.length, 4);
});

test("指标点缺分时保留待完成状态，历史汇总没有明细时不虚构指标点", () => {
  const html = render(
    [
      {
        id: 1,
        name: "工程知识",
        points: ["1-1", "1-2"],
        value: null,
        minimum: [],
      },
      { id: 2, name: "问题分析", points: [], value: 0.89, minimum: [] },
    ],
    [point("1-1", null), point("1-2", 0.75)],
  );
  assert.match(html, /指标点 1-1，待完成，待完善/);
  assert.doesNotMatch(html, /组内最低，/);
  assert.match(html, /GR2 问题分析.*0.8900.*暂无关联指标点/);
  assert.equal(html.match(/aria-haspopup="dialog"/g)?.length, 2);
  assert.match(render([], []), /当前批次暂无毕业要求/);
});
