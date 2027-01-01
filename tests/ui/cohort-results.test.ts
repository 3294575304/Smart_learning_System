import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EvaluationReportBoard } from "@/components/accreditation/evaluation-report-board";
import { InstancesBoard } from "@/components/accreditation/instances-board";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import {
  applyComparisonMapping,
  chooseMapping,
  comparisonBarValue,
  comparisonStats,
  comparisonExportRows,
  matchedRequirements,
  orientChoices,
  pairKey,
  resultSide,
  storedChoices,
} from "@/services/accreditation/cohort-results";
import type { State, Plan, Cycle } from "@/services/accreditation/schemas";
Object.assign(globalThis, { React });

function buildState() {
  const plan: Plan = {
    name: "软件工程",
    source: "方案.docx",
    version: "2023版",
    confirmed: true,
    threshold: 0.68,
    requirements: ["工程知识", "研究"],
    courses: [
      {
        name: "测试",
        teacher: "",
        teacherId: "",
        goals: [
          { id: "OBJ-1", name: "分析" },
          { id: "OBJ-2", name: "设计" },
        ],
      },
    ],
    points: [1, 2].map((i) => ({
      id: i + "-1",
      description: "考查内容" + i,
      supports: [
        { course: "测试", weight: 1, goals: [{ id: "OBJ-" + i, weight: 1 }] },
      ],
    })),
  };
  const cycle = (year: string, score: number | null): Cycle => ({
    id: year,
    name: year + "级",
    locked: false,
    submitted: { 测试: "2026-01-01" },
    bindings: {},
    plan: structuredClone(plan),
    scores: { 测试: { "OBJ-1": score, "OBJ-2": 0.85 } },
  });
  const a = cycle("2026", 0.66),
    b = cycle("2025", 0.72),
    c = cycle("2024", 0);
  const state: State = { ...plan, audit: [], cycles: [a, b, c] };
  for (const old of [b, c])
    if (old.plan) {
      old.plan.version = "2020版";
      old.plan.threshold = 0.6;
    }
  return state;
}
function render(
  state: State,
  index = 0,
  supervision?: React.ComponentProps<
    typeof EvaluationReportBoard
  >["supervision"],
) {
  const cycle = state.cycles[index];
  const noop = () => {};
  return renderToStaticMarkup(
    React.createElement(EvaluationReportBoard, {
      state,
      supervision,
      cycle,
      report: evaluate(state, cycle.id),
      busy: false,
      readOnly: false,
      onCycleChange: noop,
      onReview: noop,
      onExportReport: supervision?.role === "major" ? undefined : noop,
      onSaveMapping: async () => true,
      onAssignTask: noop,
      onAcceptTask: noop,
    }),
  );
}
test("历届档案每届显示「对比与改进」，顶部不再重复显示对比按钮", () => {
  const state = buildState();
  const noop = () => {};
  const html = renderToStaticMarkup(
    React.createElement(InstancesBoard, {
      state,
      busy: false,
      onNavigateComparison: noop,
      onNavigateCourses: noop,
      onNavigateOverview: noop,
      onReview: noop,
      onEvaluation: noop,
    }),
  );
  assert.equal(html.match(/对比与改进<\/button>/g)?.length, state.cycles.length);
  assert.doesNotMatch(html, /查看评价报告|对比历届结果/);
});

test("改进任务仅在有未办结任务时显示红色数量角标，全部办结后隐藏", () => {
  const state = buildState();
  const task = {
    id: "pending",
    course: "测试",
    due: "2027-01-01",
    description: "复核实验评分依据",
    done: false,
  };
  const tab = () => {
    const button = render(state).match(/改进任务(.*?)<\/button>/)?.[1];
    assert.ok(button !== undefined);
    return button.trim();
  };
  assert.equal(tab(), "");
  state.cycles[0].tasks = [task, { ...task, id: "closed", done: true }];
  const badge = tab();
  assert.match(badge, /<span title="未办结任务"[^>]*>1<\/span>/);
  assert.match(badge, /\bbg-red-600\b/);
  assert.match(badge, /\btext-white\b/);
  task.done = true;
  assert.equal(tab(), "");
});

test("专业对比页不再叠加督办卡片，通知链接直接进入本届改进任务", () => {
  const state = buildState();
  const scope = {
    role: "major" as const,
    workspaceId: "soft",
    taskId: null,
    fromArchives: false,
  };
  state.cycles[0].tasks = [
    {
      id: "existing",
      course: "测试",
      due: "2027-01-01",
      description: "复核实验评分依据",
      feedback: "已复核",
    },
  ];
  const results = render(state, 0, scope);
  assert.match(results, /requirement-rows/);
  assert.doesNotMatch(results, /导出本届 CSV|导出对比 CSV/);
  assert.doesNotMatch(
    results,
    /督办与改进|搜索改进任务|复核实验评分依据|验收任务/,
  );
  const tasks = render(state, 0, { ...scope, taskId: "notice" });
  assert.doesNotMatch(
    tasks,
    /requirement-rows|督办与改进|暂无改进任务|对比届次/,
  );
  assert.equal(tasks.match(/搜索改进任务/g)?.length, 1);
  assert.equal(tasks.match(/复核实验评分依据/g)?.length, 1);
  assert.match(tasks, /验收任务/);
  const archive = render(state, 0, {
    ...scope,
    role: "college",
    fromArchives: true,
  });
  assert.match(archive, /requirement-rows/);
  assert.match(archive, /导出本届 CSV/);
  assert.doesNotMatch(archive, /督办与改进|搜索改进任务/);
});

test("评价和对比届次都只显示四位年级，保留批次 ID 和不对比选项", () => {
  const state = buildState();
  state.cycles[0].name = "2026级（2023版）";
  state.cycles[1].name = "25级";
  state.cycles[1].phase = "已发布";
  const html = render(state);
  for (const page of [html, render(state, 1)]) {
    const pickers = (page.match(/<label\b[^>]*>.*?<\/label>/g) ?? []).filter(
      (label) => /aria-label="(?:评价|对比)届次"/.test(label),
    );
    assert.equal(pickers.length, 2);
    for (const picker of pickers) {
      assert.doesNotMatch(picker, /试算|已发布|\d{4}版/);
    }
  }
  for (const title of ["评价届次", "对比届次"]) {
    const select = html.match(
      new RegExp(`<select[^>]*aria-label="${title}"[^>]*>(.*?)</select>`),
    )?.[1];
    assert.ok(select);
    const options = [
      ...select.matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)<\/option>/g),
    ];
    const years = state.cycles.map(({ id }) => [id, id + "级"]);
    assert.deepEqual(
      options.map(([, id, label]) => [id, label]),
      title === "对比届次" ? [["", "不对比"], ...years] : years,
    );
  }
});

test("主届默认为单届，隐藏对比栏目、交换和其他届的值，切换主届使用其独立阈值", () => {
  const state = buildState(),
    before = structuredClone(state);
  const html = render(state);
  assert.match(html, /<option value="" selected="">不对比/);
  for (const text of [
    "本届达标线",
    "0.6600",
    "还差 0.0200",
    "导出本届 CSV",
    "改进任务",
    "查看毕业要求1明细",
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(
    html,
    /可比项|对比结果|差值|交换届次|导出对比 CSV|0\.7200/,
  );
  assert.match(render(state, 1), /高出 0.1200/);
  assert.match(render(state, 2), /还差 0.6000/);
  assert.deepEqual(state, before);
});
test("主届缺分时保持待完成，不记入未达标；没有其他届次也能读取本届", () => {
  const state = buildState();
  state.cycles.length = 1;
  state.cycles[0].scores.测试["OBJ-1"] = null;
  const html = render(state);
  assert.match(html, /待完成/);
  assert.doesNotMatch(html, /还差|交换届次/);
});
test("任意两届双向比较，跨版核对不改变原始成绩和计算依据", () => {
  const state = buildState(),
    before = structuredClone(state);
  const sides = state.cycles.map((c) => resultSide(state, c));
  for (const l of sides)
    for (const r of sides)
      if (l.id !== r.id) {
        const rows = matchedRequirements(l, r, []);
        const reversed = matchedRequirements(r, l, []);
        assert.equal(pairKey(l, r), pairKey(r, l));
        assert.equal(comparisonStats(rows).compared, 2);
        assert.equal(rows[0].delta, -Number(reversed[0].delta));
        const csv = comparisonExportRows(state.name, l, r, []);
        assert.ok(csv[0].join().includes(l.name + " · " + l.version));
        assert.ok(csv[0].join().includes(r.name + " · " + r.version));
        assert.equal(csv[2].at(-1), rows[0].delta);
        const excluded = chooseMapping([], { left: 1, right: null });
        assert.equal(
          comparisonStats(matchedRequirements(l, r, excluded)).compared,
          1,
        );
        assert.equal(
          comparisonStats(
            matchedRequirements(r, l, orientChoices(excluded, true)),
          ).compared,
          1,
        );
        assert.deepEqual(chooseMapping(excluded, { left: 1, right: 2 }), [
          { left: 1, right: 2 },
        ]);
      }
  assert.deepEqual(state, before);
});
const mapping = {
  action: "saveComparisonMapping" as const,
  workspaceId: "major",
  revision: 1,
  cycleId: "2026",
  comparisonCycleId: "2025",
  requirementId: 1,
  comparisonRequirementId: 1,
  reason: "核对对应",
};
function readMappings(state: State, a = 0, b = 1) {
  return storedChoices(
    state,
    resultSide(state, state.cycles[a]),
    resultSide(state, state.cycles[b]),
  );
}
test("24、25 级同版同名自动显示双柱，统计和 CSV 差值随交换同步，保留真实零分", () => {
  const state = buildState();
  const [, b, c] = state.cycles;
  for (const cycle of [b, c]) cycle.plan!.version = "2026版";
  b.plan!.threshold = 0.68;
  b.plan!.requirements[0] = "工程知识：计算机领域";
  c.plan!.requirements[0] = "工程知识：信息安全领域";
  c.plan!.points[0].description = "不同的指标点表述";
  const before = structuredClone(state);
  const first = resultSide(state, c),
    second = resultSide(state, b);
  for (const reverse of [false, true]) {
    const [left, right] = reverse ? [second, first] : [first, second];
    const rows = matchedRequirements(left, right, []);
    assert.deepEqual(rows.map(comparisonBarValue), [reverse ? 0 : 0.72, 0.85]);
    assert.deepEqual(comparisonStats(rows), {
      compared: 2,
      higher: reverse ? 1 : 0,
      mean: reverse ? 0.36 : -0.36,
    });
    const csv = comparisonExportRows(state.name, left, right, []);
    assert.equal(csv[2].at(-1), reverse ? 0.72 : -0.72);
    assert.equal(csv[3].at(-1), 0);
    for (const kind of ["pending", "split", "absent", "single"] as const)
      assert.equal(comparisonBarValue({ ...rows[0], kind }), null);
  }
  assert.deepEqual(state, before);
});

test("跨版同名无需核对，双柱、统计、CSV 同步保留差值和差异说明", () => {
  const state = buildState();
  const [a, b] = state.cycles;
  const plan = b.plan;
  assert.ok(plan);
  plan.requirements[0] = "工程知识：旧版描述";
  plan.points[0].description = "旧版指标点";
  plan.courses.push({ ...plan.courses[0], name: "旧版课程" });
  plan.points[0].supports[0].course = "旧版课程";
  b.scores["旧版课程"] = { ...b.scores.测试 };
  b.submitted["旧版课程"] = b.submitted.测试;
  const before = structuredClone(state);
  for (const swapped of [false, true]) {
    const left = resultSide(state, swapped ? b : a);
    const right = resultSide(state, swapped ? a : b);
    assert.notEqual(left.version, right.version);
    const rows = matchedRequirements(left, right, []);
    const expected = swapped ? 0.06 : -0.06;
    assert.equal(rows[0].delta, expected);
    assert.equal(rows[0].notice, "指标点、支撑课程不同");
    assert.equal(rows[1].notice, undefined);
    assert.equal(comparisonBarValue(rows[0]), swapped ? 0.66 : 0.72);
    assert.deepEqual(comparisonStats(rows), {
      compared: 2,
      higher: swapped ? 1 : 0,
      mean: expected / 2,
    });
    const csv = comparisonExportRows(state.name, left, right, []);
    assert.equal(csv[2][6], "可直接对比");
    assert.equal(csv[2][7], "跨版同名（指标点、支撑课程不同）");
    assert.equal(csv[2][8], expected);
  }
  assert.deepEqual(state, before);
});

test("跨版的个人与团队和个人和团队无需核对，分数、差异提示和导出原名随交换同步", () => {
  const state = buildState();
  const [a, b] = state.cycles;
  assert.ok(a.plan && b.plan);
  a.plan.requirements[0] = "毕业要求 1：个人与团队：新版描述";
  b.plan.requirements[0] = "个人和团队：旧版描述";
  b.plan.points[0].description = "旧版团队指标";
  const before = structuredClone(state);
  for (const reverse of [false, true]) {
    const left = resultSide(state, reverse ? b : a);
    const right = resultSide(state, reverse ? a : b);
    const choices = storedChoices(state, left, right);
    assert.deepEqual(choices, []);
    const rows = matchedRequirements(left, right, choices);
    const diff = reverse ? 0.06 : -0.06;
    assert.ok(rows.every((row) => row.kind === "direct"));
    assert.equal(rows[0].delta, diff);
    assert.equal(rows[0].notice, "指标点不同");
    assert.equal(comparisonBarValue(rows[0]), reverse ? 0.66 : 0.72);
    assert.equal(comparisonStats(rows).mean, diff / 2);
    const line = comparisonExportRows(state.name, left, right, choices)[2];
    assert.ok(String(line[0]).includes(reverse ? "个人和团队" : "个人与团队"));
    assert.ok(String(line[3]).includes(reverse ? "个人与团队" : "个人和团队"));
    assert.equal(line[6], "可直接对比");
    assert.equal(line[7], "名称含义相同（指标点不同）");
    assert.equal(line[8], diff);
  }
  assert.deepEqual(state, before);
});

test("手动核对按无序届次对保存，交换后可改选、撤销，不影响其他届次和原始评价", () => {
  const state = buildState();
  const before = structuredClone(state);
  assert.deepEqual(readMappings(state), []);
  assert.throws(
    () =>
      applyComparisonMapping(state, { ...mapping, comparisonRequirementId: 2 }),
    /已关联/,
  );
  applyComparisonMapping(state, {
    ...mapping,
    requirementId: 2,
    comparisonRequirementId: null,
  });
  applyComparisonMapping(state, { ...mapping, comparisonRequirementId: 2 });
  applyComparisonMapping(state, { ...mapping, comparisonCycleId: "2024" });
  const saved: State = JSON.parse(JSON.stringify(state));
  assert.deepEqual(readMappings(saved), [
    { left: 2, right: null },
    { left: 1, right: 2 },
  ]);
  assert.deepEqual(readMappings(saved, 1, 0), [
    { left: null, right: 2 },
    { left: 2, right: 1 },
  ]);
  assert.deepEqual(readMappings(saved, 1, 2), []);
  applyComparisonMapping(saved, {
    ...mapping,
    cycleId: "2025",
    comparisonCycleId: "2026",
    requirementId: 2,
    reset: true,
  });
  assert.deepEqual(readMappings(saved), [{ left: 2, right: null }]);
  applyComparisonMapping(saved, {
    ...mapping,
    requirementId: 2,
    comparisonRequirementId: null,
    reset: true,
  });
  assert.deepEqual(readMappings(saved), []);
  assert.deepEqual(readMappings(saved, 0, 2), [{ left: 1, right: 1 }]);
  applyComparisonMapping(saved, {
    ...mapping,
    comparisonCycleId: "2024",
    reset: true,
  });
  assert.deepEqual(saved, before);
});
test("换版后不沿用旧决定，同版本改名只影响相关要求，成绩和支撑变化按最新证据判断", () => {
  const state = buildState();
  applyComparisonMapping(state, mapping);
  applyComparisonMapping(state, {
    ...mapping,
    requirementId: 2,
    comparisonRequirementId: 2,
  });
  const [a, b] = state.cycles;
  b.scores.测试["OBJ-1"] = 0.7;
  const rows = () =>
    matchedRequirements(
      resultSide(state, a),
      resultSide(state, b),
      readMappings(state),
    );
  assert.equal(rows()[0].delta, -0.04);
  b.plan!.points[0].description = "考查内容已变化";
  assert.equal(rows()[0].kind, "direct");
  assert.equal(rows()[0].notice, "指标点不同");
  assert.equal(comparisonBarValue(rows()[0]), 0.7);
  assert.equal(rows()[0].delta, -0.04);
  b.plan!.requirements[1] = "新要求";
  assert.deepEqual(readMappings(state), [{ left: 1, right: 1 }]);
  b.plan!.version = "新版";
  assert.deepEqual(readMappings(state), []);
  assert.deepEqual(readMappings(state, 1, 0), []);
  assert.equal(rows()[0].kind, "direct");
  assert.equal(rows()[0].delta, -0.04);
});
test("冻结报告优先，历史补录不推测支撑，不能参与差值", () => {
  const state = buildState();
  const [a, b, c] = state.cycles;
  b.archivedReport = evaluate(state, b.id);
  b.scores.测试["OBJ-1"] = 0.99;
  b.locked = true;
  const previous = resultSide(state, b);
  assert.equal(previous.report.requirements[0].value, 0.72);
  c.phase = "历史补录";
  c.sourceVersions = { planVersion: "2019版" };
  c.archivedReport = evaluate(state, c.id);
  const imported = resultSide(state, c);
  assert.equal(imported.version, "2019版");
  assert.equal(imported.plan, null);
  const rows = matchedRequirements(resultSide(state, a), imported, []);
  assert.equal(comparisonStats(rows).mean, null);
  assert.ok(rows.every((r) => r.delta === null));
});
