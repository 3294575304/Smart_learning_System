import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CollegeApprovalWizard } from "@/components/accreditation/college-approval-wizard";
import { CollegeFiveOverview } from "@/components/accreditation/college-five-overview";
import { getFiveStepSummary } from "@/services/accreditation/five-step-summary";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { State, Cycle } from "@/services/accreditation/schemas";
Object.assign(globalThis, { React });
function fixture() {
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked: false,
    phase: "院级审核",
    submittedBy: "major",
    bindings: {},
    scores: { 课程A: { "OBJ-1": 0 } },
    submitted: { 课程A: "2026-12-23" },
    attainment: {
      version: 2,
      submittedAt: "2026-12-24",
      sourceStamp: "fixture",
      confirmed: [],
    },
  };
  const state: State = {
    version: "2023版",
    name: "软件工程",
    source: "方案.docx",
    confirmed: false,
    threshold: 0.68,
    requirements: ["分析"],
    courses: [
      {
        name: "课程A",
        teacher: "",
        teacherId: "",
        goals: [{ id: "OBJ-1", name: "分析" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "分析",
        supports: [
          { course: "课程A", weight: 1, goals: [{ id: "OBJ-1", weight: 1 }] },
        ],
      },
    ],
    audit: [],
    cycles: [cycle],
  };
  return { state, cycle };
}
function render(
  { state, cycle }: ReturnType<typeof fixture>,
  step: number,
  readOnly = false,
) {
  const before = structuredClone(state);
  const html = renderToStaticMarkup(
    React.createElement(CollegeApprovalWizard, {
      state,
      cycle,
      report: evaluate(state, cycle.id),
      busy: false,
      readOnly,
      step,
      currentUserId: "college",
      statuses: { 课程A: "待复核" },
      sourceProblems: [],
      onMutate: async () => false,
      onExportReport: () => {},
      onNavigate: () => {},
    }),
  );
  assert.deepEqual(state, before);
  return html;
}
test("审核五步分别读取方案、大纲、成绩、映射和送审状态；零分有效，不能把有 OBJ 视作已交大纲", () => {
  const f = fixture();
  assert.match(render(f, 1), /方案.docx/);
  assert.match(render(f, 2), /缺少大纲目标/);
  const c = f.state.courses[0];
  c.syllabusName = "大纲.docx";
  c.syllabusTargets = [
    { id: "OBJ-1", name: "分析", points: ["1-1"], evidence: "原文证据" },
  ];
  assert.match(render(f, 2), /原文证据/);
  assert.match(render(f, 3), /0\.0000/);
  assert.match(render(f, 4), /查看计算过程/);
  assert.match(render(f, 5), /受理本批次/);
  f.state.points[0].supports[0].goals = [{ id: "OBJ-9", weight: 1 }];
  assert.match(render(f, 4), /OBJ 映射无效/);
});
test("只读穿透不出现审核和退回操作；已退回的补正清单可查", () => {
  const f = fixture();
  for (let step = 1; step <= 5; step++)
    assert.doesNotMatch(
      render(f, step, true),
      /受理本批次|审核通过并发布|退回此课|退回此项|退回此指标点|退回补正<|退回所选问题/,
    );
  f.cycle.phase = "已退回";
  f.cycle.attainment!.returnIssues = [
    { step: 2, course: "课程A", reason: "补充目标" },
    { step: 4, pointId: "1-1", reason: "纠正映射" },
  ];
  const html = render(f, 5, true);
  assert.match(html, /补充目标/);
  assert.match(html, /纠正映射/);
});
test("跨专业五步进度限本院，同届标准化匹配，不回退至其他届", () => {
  const { state, cycle } = fixture();
  const data = {
    workspaces: [
      { id: "a", name: "专业甲", collegeId: "a" },
      { id: "b", name: "专业乙", collegeId: "a" },
      { id: "c", name: "专业丙", collegeId: "b" },
    ],
    summaries: [
      {
        id: "a",
        cycleId: "2026",
        name: "2026级本科",
        steps: getFiveStepSummary(state, cycle),
        pointCount: 1,
      },
      { id: "b", name: "2025级", steps: getFiveStepSummary(state, cycle) },
    ],
  } as unknown as React.ComponentProps<typeof CollegeFiveOverview>["data"];
  const html = renderToStaticMarkup(
    React.createElement(CollegeFiveOverview, {
      data,
      cycleName: "2026级",
      collegeId: "a",
      onOpen: () => {},
    }),
  );
  assert.match(html, /未建批次/);
  assert.match(html, /1 个指标点/);
  assert.doesNotMatch(html, /专业丙/);
});

test("不混用不同届次的材料，不把校验不通过的成绩计入有效报送", () => {
  const { state, cycle } = fixture();
  cycle.plan = {
    ...state,
    courses: [...state.courses, { ...state.courses[0], name: "课程B" }],
  };
  cycle.scores["课程A"]["OBJ-1"] = null;
  const s = getFiveStepSummary(state, cycle);
  assert.equal(s.totalCourses, 2);
  assert.equal(s.reportCount, 0);
  assert.deepEqual(s.invalidReportCourses, ["课程A"]);
  assert.deepEqual(s.missingReportCourses, ["课程B"]);
  assert.equal(s.checksReady, false);
  assert.equal(s.reportPublished, false);
});
