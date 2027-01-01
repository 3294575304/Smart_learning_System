import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CollegeApprovalWizard } from "@/components/accreditation/college-approval-wizard";
import {
  CollegeReviewInbox,
  collegeTasks,
} from "@/components/accreditation/college-review-inbox";
import { CollegeMajorsBoard } from "@/components/accreditation/college-majors-board";
import { CollegeFiveOverview } from "@/components/accreditation/college-five-overview";
import { getFiveStepSummary } from "@/services/accreditation/five-step-summary";
import {
  approvalFlow,
  reviewBlock,
} from "@/services/accreditation/approval-flow";
import {
  reviewFindings,
  returnSummary,
  focusMatches,
  asReturn,
} from "@/services/accreditation/review-guidance";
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
  focus?: React.ComponentProps<typeof CollegeApprovalWizard>["focus"],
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
      focus,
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
  assert.match(render(f, 5), /data-evaluation-status="submitted"/);
  f.state.points[0].supports[0].goals = [{ id: "OBJ-9", weight: 1 }];
  assert.match(render(f, 4), /OBJ 映射无效/);
});
test("仅院级已发布未归档批次可撤销，24、25 级允许撤销但不显示归档入口", () => {
  const f = fixture();
  assert.doesNotMatch(render(f, 5), /撤销发布/);
  f.cycle.phase = "已发布";
  assert.match(render(f, 5), /撤销发布/);
  assert.match(render(f, 5), /手动归档/);
  assert.doesNotMatch(render(f, 5, true), /撤销发布/);
  for (const year of ["2024", "2025"]) {
    f.cycle.name = year + "级";
    f.cycle.id = year;
    assert.match(render(f, 5), /撤销发布/);
    assert.doesNotMatch(render(f, 5), /手动归档/);
  }
  f.cycle.locked = true;
  assert.doesNotMatch(render(f, 5), /撤销发布/);
});

test("只读穿透不出现审核和退回操作；已退回的补正清单可查", () => {
  const f = fixture();
  for (let step = 1; step <= 5; step++)
    assert.doesNotMatch(
      render(f, step, true),
      /受理本批次|审核通过并发布|退回报告并|退回此课|退回此项|退回此指标点|退回补正<|退回所选问题/,
    );
  f.cycle.phase = "已退回";
  f.cycle.attainment!.confirmed = [1];
  f.cycle.attainment!.returnIssues = [
    { step: 2, course: "课程A", reason: "补充目标" },
    { step: 4, pointId: "1-1", reason: "纠正映射" },
  ];
  const html = render(f, 5, true);
  assert.match(html, /data-evaluation-status="readonly"/);
  assert.match(html, /data-evaluation-status="returned"/);
  assert.match(html, /本轮退回 2 项/);
  assert.match(html, /查看补正清单/);
  assert.doesNotMatch(html, /补充目标|纠正映射|已确认|历次退回补正清单/);
  const items = guidance(f);
  assert.deepEqual(
    items.map((i) => [i.step, i.course, i.pointId, i.reason]),
    [
      [2, "课程A", undefined, "补充目标"],
      [4, undefined, "1-1", "纠正映射"],
    ],
  );
  assert.equal(
    returnSummary(f.cycle.attainment!.returnIssues),
    "1. 教学大纲 · 课程A：补充目标；2. 评价数据核对 · 指标点 1-1：纠正映射",
  );
});
test("两端只在定位行展示对应补正意见，区分同一指标点的整项意见和课程意见", () => {
  const f = fixture();
  f.cycle.phase = "已退回";
  const row = { pointId: "1-1", course: "课程A" };
  f.cycle.attainment!.returnIssues = [
    { step: 4, pointId: row.pointId, reason: "核对权重总和" },
    { step: 4, ...row, reason: "核对课程权重" },
    { step: 4, ...row, reason: "补充映射依据" },
  ];
  for (const readOnly of [false, true]) {
    const html = render(f, 4, readOnly, row);
    assert.match(
      html,
      /data-review-target="true".*课程A.*补正意见.*核对课程权重.*补充映射依据/,
    );
    assert.equal(html.split("核对课程权重").length, 2);
    assert.doesNotMatch(html, /核对权重总和/);
    const point = render(f, 4, readOnly, { pointId: row.pointId });
    assert.match(point, /当前定位.*核对权重总和/);
    assert.doesNotMatch(point, /核对课程权重|补充映射依据/);
    const missing = render(f, 4, readOnly, { ...row, course: "课程B" });
    assert.match(missing, /当前批次已无此定位项/);
    assert.doesNotMatch(missing, /data-review-target|核对课程权重/);
  }
});
function guidance(
  { state, cycle }: ReturnType<typeof fixture>,
  problems: string[] = [],
) {
  const report = evaluate(state, cycle.id);
  const flow = approvalFlow(state, cycle, report, {}, problems);
  const blocks = new Map(
    state.courses.map((c) => [
      c.name,
      reviewBlock(c, cycle, "college", problems),
    ]),
  );
  return reviewFindings(
    state,
    getFiveStepSummary(state, cycle),
    problems,
    blocks,
    cycle,
    flow,
    report,
  );
}
test("正常待发布无额外提示，撤回和退回不沿用旧版已确认数量，已发布低分只跟进改进", () => {
  const f = fixture();
  f.state.source = "认证申请书.docx";
  f.cycle.scores.课程A["OBJ-1"] = 0.8;
  const r = f.cycle.attainment!;
  r.acceptedAt = "2026-12-25";
  r.confirmed = [1];
  for (const readonly of [false, true]) {
    const html = render(f, 5, readonly);
    assert.match(html, /待发布/);
    assert.doesNotMatch(
      html,
      /data-review-guidance|需单独记录|缺少大纲|按毕业要求核对/,
    );
  }
  f.cycle.phase = undefined;
  r.withdrawn = true;
  assert.doesNotMatch(
    render(f, 5),
    /已确认|审核通过并发布|data-review-guidance/,
  );
  f.cycle.phase = "已发布";
  r.withdrawn = false;
  f.cycle.scores.课程A["OBJ-1"] = 0.612;
  assert.match(render(f, 5, true), /持续改进/);
  assert.doesNotMatch(render(f, 5), /需单独记录|填写改进意见后/);
  assert.equal(guidance(f)[0].pointId, "1-1");
});
test("实际来源错误合并到课程，不重复计入核对清单，跨课程定位无效", () => {
  const f = fixture();
  f.state.source = "申请书.docx";
  const issues = guidance(f, [
    "课程A：正式成绩未同步",
    "课程A：正式成绩未同步",
  ]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].step, 3);
  assert.equal(issues[0].reason, "正式成绩未同步");
  assert.equal(asReturn(issues[0])?.course, "课程A");
  assert.ok(focusMatches(f.state, 3, issues[0]));
  assert.ok(!focusMatches(f.state, 4, { course: "课程B", pointId: "1-1" }));
  assert.ok(!focusMatches(f.state, 4, { course: "课程A", pointId: "1-8" }));
  assert.ok(focusMatches(f.state, 4, { course: "课程A", pointId: "1-1" }));
  f.state.courses[0].teacherId = "college";
  assert.ok(guidance(f).every((i) => i.kind === "reviewer" && !asReturn(i)));
  f.cycle.submittedBy = "college";
  assert.doesNotMatch(render(f, 5), /受理本批次|退回达成度报告|审核通过并发布/);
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

test("院级首页只按报告件数计待审，课程按完整性展示，批次统计排除外院、其他届次及同名歧义", () => {
  const { state, cycle } = fixture();
  const row = {
    id: "a",
    name: "2026级",
    cycleId: "2026",
    phase: "院级审核",
    managers: ["teacher"],
    version: "2023版",
    progress: "待学院受理",
    steps: getFiveStepSummary(state, cycle),
    total: 84,
    received: 84,
    pendingReview: 84,
    returnedCourses: 0,
    pointCount: 40,
    minimumAttainment: 0.76,
    threshold: 0.68,
  };
  const data = {
    teachers: [{ id: "teacher", name: "张老师" }],
    workspaces: [
      { id: "a", name: "软件工程", collegeId: "院甲" },
      { id: "b", name: "网络工程", collegeId: "院乙" },
      { id: "c", name: "数学", collegeId: "院甲" },
    ],
    summaries: [
      row,
      {
        ...row,
        name: "2025级",
        cycleId: "2025",
        phase: "已退回",
        pendingReview: 12,
      },
      { ...row, id: "b", pendingReview: 50 },
      { ...row, id: "c", phase: "采集中" },
      { ...row, id: "c", phase: "采集中", cycleId: "other" },
    ],
  } as unknown as React.ComponentProps<typeof CollegeFiveOverview>["data"];
  const before = structuredClone(data);
  const html = renderToStaticMarkup(
    React.createElement(
      CollegeFiveOverview,
      {
        data,
        collegeId: "院甲",
        cycleName: "2026级",
        onOpen: () => {},
      },
      React.createElement(CollegeReviewInbox, {
        tasks: collegeTasks(data, "院甲"),
        open: () => {},
        crossCount: 2,
      }),
    ),
  );
  const plain = html.replace(/<[^>]+>/g, "").replace(/\s+/g, "");
  assert.match(plain, /课程数据收集进度84\/84门次100%/);
  assert.match(plain, /待审核报告1份/);
  assert.match(plain, /已发布报告0份/);
  assert.doesNotMatch(html, /待院级审核课程|待复核|归集|84 份/);
  assert.match(html, /data-evaluation-status="submitted"/);
  assert.match(html, /待我院处理 1/);
  assert.match(html, /已退回 · 等待专业处理 1/);
  assert.match(html, /跨院协作 2/);
  assert.match(html, /同名批次/);
  assert.match(html, /张老师/);
  assert.doesNotMatch(
    html,
    /NaN|网络工程|支撑课程院级审核进度|院级待审核事项|横向监管台账/,
  );
  assert.equal(html.match(/<table/g)?.length, 1);
  assert.deepEqual(data, before);
});

test("跨届待办将已发布待归档的报告单列，不叠加到送审报告", () => {
  const data = {
    workspaces: [{ id: "a", name: "软件工程", collegeId: "学院" }],
    summaries: ["院级审核", "已发布"].map((phase, i) => ({
      id: "a",
      cycleId: String(i),
      name: 2028 - i + "级",
      version: "2026版",
      managers: ["t"],
      phase,
    })),
  } as unknown as React.ComponentProps<typeof CollegeFiveOverview>["data"];
  const tasks = collegeTasks(data, "学院");
  assert.deepEqual(
    tasks.map((t) => t.type),
    ["达成度报告", "报告归档"],
  );
  const html = renderToStaticMarkup(
    React.createElement(CollegeReviewInbox, { tasks, open: () => {} }),
  );
  assert.match(html, /达成度报告审核 · 1 项/);
  assert.match(html, /报告归档 · 1 项/);
  assert.doesNotMatch(html, /达成度报告审核 · 2 项/);
});

test("院级概览仅合计本届参评专业，归档计入已发布且历史补录不产生待补齐课程", () => {
  const { state, cycle } = fixture();
  const summaries = ["已归档", "历史补录", "已发布", "采集中"].map(
    (phase, i) => {
      const current: Cycle = {
        ...cycle,
        id: String(i),
        locked: i < 2,
        phase: i === 1 ? "历史补录" : i === 3 ? undefined : "已发布",
        submitted: i === 1 ? {} : cycle.submitted,
      };
      const steps = getFiveStepSummary(state, current);
      return {
        id: current.id,
        cycleId: current.id,
        name: "2026级",
        phase,
        managers: [],
        steps,
        total: steps.totalCourses,
        received: steps.reportCount,
        pointCount: 1,
        threshold: state.threshold,
        minimumAttainment: null,
        pendingReview: 98,
      };
    },
  );
  const data = {
    summaries,
    teachers: [],
    workspaces: summaries.map(({ id }) => ({
      id,
      name: "专业" + id,
      collegeId: "a",
    })),
  } as unknown as React.ComponentProps<typeof CollegeFiveOverview>["data"];
  const html = renderToStaticMarkup(
    React.createElement(CollegeFiveOverview, {
      data,
      collegeId: "a",
      cycleName: "2026级",
      onOpen: () => {},
    }),
  )
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, "");
  assert.match(html, /参评专业3个/);
  assert.match(html, /课程数据收集进度3\/3门次100%/);
  assert.match(html, /待审核报告0份/);
  assert.match(html, /已发布报告2份含1份已归档报告/);
  assert.match(html, /仅保留历史汇总/);
  assert.match(html, /未送审/);
  assert.doesNotMatch(html, /待复核|归集|98门/);
});

test("方案和达成度专业列表用筛选项显示专业数量，各卡片状态只出现一次", () => {
  for (const mode of ["plan", "overview"] as const) {
    const html = renderToStaticMarkup(
      React.createElement(CollegeMajorsBoard, {
        mode,
        collegeName: "软件学院",
        cycleName: "2026级",
        onEnterMajor: () => {},
        items: [
          {
            id: "a",
            name: "软件工程",
            collegeName: "软件学院",
            cycleId: "2026",
            cycleName: "2026级",
            version: "2023版",
            managerNames: ["张老师"],
            planStatus: "已配置",
            planIssues: 0,
            pointCount: 40,
            totalCourses: 84,
            receivedCourses: 84,
            returnedCourses: 0,
            reportPhase: "院级审核",
            progress: "待学院受理",
            reviewVersion: 1,
            minimumAttainment: 0.76,
            trial: true,
            threshold: 0.68,
          },
        ],
      }),
    );
    assert.match(html, /全部专业 \(1\)/);
    assert.equal(html.match(/待学院受理/g)?.length, 1);
    assert.match(html, /data-evaluation-status="submitted"/);
    assert.doesNotMatch(
      html,
      /待院级终审发布|本院在评专业|待上传方案|已配置方案/,
    );
  }
});

test("不混用不同届次的材料，不把校验不通过的成绩计入有效报送", () => {
  const { state, cycle } = fixture();
  cycle.plan = {
    ...state,
    courses: [...state.courses, { ...state.courses[0], name: "课程B" }],
    // 本届方案新增一门支撑课，和其他届次的支撑范围不同。
    points: [
      {
        ...state.points[0],
        supports: ["课程A", "课程B"].map((course) => ({
          ...state.points[0].supports[0],
          course,
          weight: 0.5,
        })),
      },
    ],
  };
  cycle.scores["课程A"]["OBJ-1"] = null;
  const s = getFiveStepSummary(state, cycle);
  assert.equal(s.totalCourses, 2);
  assert.equal(s.reportCount, 0);
  assert.deepEqual(s.invalidReportCourses, ["课程A"]);
  assert.deepEqual(s.missingReportCourses, ["课程B"]);
  assert.deepEqual(s.optionalMaterials, []);
  assert.equal(s.checksReady, false);
  assert.equal(s.reportPublished, false);
});
