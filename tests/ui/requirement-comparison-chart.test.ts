import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RequirementComparisonChart } from "@/components/accreditation/requirement-comparison-chart";

Object.assign(globalThis, { React });

const baseline = { name: "2024级", threshold: 0.6 };
const rows = [
  { id: 1, name: "工程知识", value: 0.68, previous: 0.61 },
  { id: 2, name: "团队协作", value: 0.6225, previous: null, hint: "拆分" },
  { id: 4, name: "沟通", value: null, previous: null, hint: "待核对" },
  { id: 5, name: "使用现代工具", value: 0, previous: 0 },
];
type Props = React.ComponentProps<typeof RequirementComparisonChart>;
function render(extra: Partial<Props> = {}) {
  return renderToStaticMarkup(
    React.createElement(RequirementComparisonChart, {
      rows,
      current: { name: "2026级", threshold: 0.68 },
      selected: 2,
      onlyDirect: false,
      onSelect: () => {},
      onOnlyDirectChange: () => {},
      ...extra,
    }),
  );
}

test("不对比时保留本届达标线、未出分与有效零分，不显示其他届次信息", () => {
  const html = render();
  assert.match(html, /2026级毕业要求达成度/);
  assert.match(html, /达标线 0.68/);
  assert.match(html, /工程知识，2026级 0.6800 达标/);
  assert.match(html, /团队协作，2026级 0.6225 未达标/);
  assert.match(html, /沟通，2026级 待完成/);
  assert.match(html, /使用现代工具，2026级 0.0000 未达标/);
  assert.doesNotMatch(
    html,
    /2024级|对比|差值|仅看可比项|拆分|待核对|0\.610|bg-slate-300/,
  );
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
});

test("两届各用自己的达标线，已对应项成对展示，保留对比届零分", () => {
  const html = render({ baseline });
  assert.match(html, /差值 = 2026级 − 2024级/);
  assert.match(html, /2026级达标线 0.68/);
  assert.match(html, /2024级达标线 0.60/);
  assert.match(html, /工程知识，2026级 0.6800 达标，2024级 0.6100 达标/);
  assert.match(html, /团队协作，2026级 0.6225 未达标，拆分/);
  assert.match(html, /沟通，2026级 待完成，待核对/);
  assert.match(
    html,
    /使用现代工具，2026级 0.0000 未达标，2024级 0.0000 未达标/,
  );
  assert.match(html, /role="switch" aria-checked="false"/);
  assert.equal(html.match(/bg-slate-300/g)?.length, 3);
});

test("跨版仅供参考的已对应项并排显示，缺少对比届成绩不生成虚假柱", () => {
  const html = render({
    baseline,
    rows: [
      { ...rows[0], hint: "仅供参考" },
      { ...rows[1], hint: "仅供参考" },
    ],
  });
  assert.match(
    html,
    /工程知识，2026级 0.6800 达标，2024级 0.6100 达标，仅供参考/,
  );
  assert.match(html, /团队协作，2026级 0.6225 未达标，仅供参考/);
  assert.doesNotMatch(html, /仅可比项显示两根柱/);
});

test("达标线相同时合并，反向对比顺序与选择一致", () => {
  const html = render({
    current: baseline,
    baseline: { name: "2025级", threshold: 0.6 },
    onlyDirect: true,
    rows: [rows[0]],
  });
  assert.match(html, /差值 = 2024级 − 2025级/);
  assert.match(html, /两届达标线 0.60/);
  assert.equal(html.match(/达标线/g)?.length, 1);
  assert.match(html, /role="switch" aria-checked="true"/);
  assert.equal(html.match(/aria-pressed=/g)?.length, 1);
});

test("空数据或没有可比项时保留清晰的提示与退出筛选入口", () => {
  assert.match(render({ rows: [] }), /暂无毕业要求数据/);
  const html = render({ rows: [], onlyDirect: true, baseline });
  assert.match(html, /暂无可直接对比/);
  assert.match(html, /仅看可比项/);
  assert.doesNotMatch(html, /repeat\(0|NaN|undefined/);
});
