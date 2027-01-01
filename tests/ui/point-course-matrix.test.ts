import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MappingPanel } from "@/components/accreditation/alpha-matrix";
import {
  planSchema,
  type Cycle,
  type State,
} from "@/services/accreditation/schemas";

Object.assign(globalThis, { React });

function render(readOnly = false, extraCourses = 0) {
  const goals = ["OBJ-1", "OBJ-2"].map((id) => ({ id, name: id }));
  const plan = planSchema.parse({
    name: "软件工程",
    version: "2026版",
    source: "方案",
    confirmed: true,
    threshold: 0.68,
    requirements: ["工程知识", "问题分析"],
    courses: [
      { name: "数学", goals },
      { name: "程序设计", goals },
      { name: "物理", goals: [] },
      { name: "软件工程", goals },
    ],
    points: [
      {
        id: "1-1",
        description: "运用数学知识",
        supports: [
          { course: "数学", weight: 1, goals: [{ id: "OBJ-2", weight: 1 }] },
        ],
      },
      {
        id: "1-2",
        description: "分析问题",
        supports: [
          { course: "物理", weight: 0.5, goals: [] },
          {
            course: "程序设计",
            weight: 0.5,
            goals: [{ id: "OBJ-1", weight: 1 }],
          },
        ],
      },
      {
        id: "2-1",
        description: "识别问题",
        supports: [
          {
            course: "软件工程",
            weight: 1,
            goals: [{ id: "OBJ-2", weight: 1 }],
          },
        ],
      },
    ],
  });
  for (let i = 1; i <= extraCourses; i++) {
    const name = "横向课程" + i;
    plan.courses.push({ name, goals, teacher: "", teacherId: "" });
    plan.points[0].supports.push({
      course: name,
      weight: 1 / (extraCourses + 1),
      goals: [{ id: "OBJ-1", weight: 1 }],
    });
  }
  plan.points[0].supports[0].weight = 1 / (extraCourses + 1);
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked: false,
    bindings: {},
    submitted: {},
    scores: { 数学: { "OBJ-2": 0.81 } },
  };
  const state: State = { ...plan, cycles: [cycle], audit: [] };
  return renderToStaticMarkup(
    React.createElement(MappingPanel, {
      plan: state,
      cycle,
      busy: false,
      readOnly,
      revision: 1,
      notice: "",
      save: async () => true,
      onSyllabus: () => {},
    }),
  );
}

test("指标点 × 课程为首个默认视图，课程横排，指标点沿左侧纵排", () => {
  const html = render();
  assert.match(
    html,
    /aria-pressed="true"[^>]*>.*?指标点 × 课程<\/button><button[^>]*aria-pressed="false"[^>]*>.*?课程卡片<\/button>/,
  );
  const header = html.split("<thead>")[1].split("</thead>")[0];
  assert.match(header, /全部指标点.*?>数学<.*?>程序设计<.*?>物理</);
  assert.match(header, />软件工程</);
  assert.equal(header.match(/scope="col"/g)?.length, 5);
  const rows =
    html
      .split("<tbody>")[1]
      .split("</tbody>")[0]
      .match(/<tr.*?<\/tr>/g) ?? [];
  assert.equal(rows.length, 3);
  assert.match(
    rows[0],
    /scope="row".*?aria-label="指标点 1-1".*?>运用数学知识</,
  );
  assert.match(rows[1], /scope="row".*?aria-label="指标点 1-2".*?>分析问题</);
  assert.match(rows[2], /scope="row".*?aria-label="指标点 2-1".*?>识别问题</);
  const cells = rows.map((row) =>
    Array.from(row.matchAll(/<td[^>]*>(.*?)<\/td>/g), (m) => m[1]),
  );
  assert.match(cells[0][0], /数学 指标点 1-1 对应 OBJ.*?selected="">OBJ-2/);
  assert.match(cells[0][0], /课程支撑权重 100%/);
  for (const blank of [...cells[0].slice(1), cells[1][0]]) {
    assert.match(blank, /无支撑关系/);
    assert.doesNotMatch(blank, /<select|%/);
  }
  assert.match(
    cells[1][1],
    /程序设计 指标点 1-2 对应 OBJ.*?selected="">OBJ-1.*?课程支撑权重 50%/,
  );
  assert.match(cells[1][2], /缺少目标.*?课程支撑权重 50%/);
  assert.match(cells[2][3], /软件工程 指标点 2-1 对应 OBJ.*?selected="">OBJ-2/);
});

test("只读矩阵仍显示每个已绑定的 OBJ 和计算过程，禁用映射编辑", () => {
  const body = render(true).split("<tbody>")[1].split("</tbody>")[0];
  assert.equal(body.match(/<select[^>]+disabled=""/g)?.length, 3);
  assert.equal(body.match(/查看计算过程/g)?.length, 3);
});

test("默认选中全部指标点，矩阵保留原生滚动条和固定行列，不出现自定义滑块或分页", () => {
  const html = render(false, 12);
  assert.match(html, /<option value="all" selected="">全部指标点<\/option>/);
  assert.match(html, /aria-label="课程矩阵"[^>]*relative[^>]*overflow-auto/);
  assert.doesNotMatch(
    html,
    /type="range"|webkit-scrollbar|scrollbar-width:none/,
  );
  assert.doesNotMatch(html, /上一组课程|下一组课程/);
  const header = html.split("<thead>")[1].split("</thead>")[0];
  assert.equal(header.match(/scope="col"/g)?.length, 17);
  assert.match(header, /sticky top-0 left-0.*?>横向课程12</);
  assert.match(html, /横向课程12 指标点 1-1 对应 OBJ/);
});
