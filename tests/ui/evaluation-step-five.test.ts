import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ApprovalTracker } from "@/components/accreditation/approval-tracker";
import { approvalFlow } from "@/services/accreditation/approval-flow";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import type { Cycle, State } from "@/services/accreditation/schemas";

Object.assign(globalThis, { React });

const submission = {
  version: 2,
  submittedAt: "2026-12-23",
  confirmed: [],
  sourceStamp: "test",
};
const waiting: Partial<Cycle> = {
  phase: "院级审核",
  submittedBy: "major",
  attainment: submission,
};
const accepted = {
  ...submission,
  acceptedAt: "2026-12-24",
  acceptedBy: "college",
};

function render(
  overrides: Partial<Cycle> = {},
  allowSubmit = true,
  userId = "major",
  workbenchStep?: number,
) {
  const cycle: Cycle = {
    id: "2026",
    name: "2026级",
    locked: false,
    bindings: {},
    submitted: { 软件测试: "2026-12-23" },
    scores: { 软件测试: { "OBJ-1": 0.66 } },
    ...overrides,
  };
  const state: State = {
    name: "软件工程",
    version: "2023版",
    source: "方案.docx",
    confirmed: false,
    threshold: 0.68,
    requirements: ["使用现代工具"],
    courses: [
      {
        name: "软件测试",
        teacher: "",
        teacherId: "",
        goals: [{ id: "OBJ-1", name: "测试" }],
      },
    ],
    points: [
      {
        id: "1-1",
        description: "工具",
        supports: [
          {
            course: "软件测试",
            weight: 1,
            goals: [{ id: "OBJ-1", weight: 1 }],
          },
        ],
      },
    ],
    cycles: [cycle],
    audit: [],
  };
  const before = structuredClone(state);
  const report = evaluate(state, cycle.id);
  const flow = approvalFlow(state, cycle, report, {}, []);
  const html = renderToStaticMarkup(
    React.createElement(ApprovalTracker, {
      state,
      cycle,
      flow,
      report,
      busy: false,
      allowSubmit,
      save: async () => true,
      locate: () => {},
      userId,
      workbench: workbenchStep
        ? {
            step: workbenchStep,
            onReview: () => {},
            connected: true,
            preview: () => {},
            blocked: false,
          }
        : undefined,
    }),
  );
  assert.deepEqual(state, before);
  return html;
}

test("专业工作台只显示一条报告进度，送审和撤回入口仅在第五步开放", () => {
  for (const step of [1, 2, 3, 4, 5]) {
    const draft = render({}, true, "major", step);
    const waitingReview = render(waiting, true, "major", step);
    for (const page of [draft, waitingReview]) {
      assert.equal(page.match(/达成度审核进度/g)?.length, 1);
      assert.equal(page.match(/审核记录/g)?.length, 1);
      assert.match(page, /专业提交.*学院复核.*审核发布.*手动归档/);
      assert.doesNotMatch(page, /培养方案审批|方案送审|课程院级审核状态/);
    }
    assert.equal(draft.includes("提交毕业要求达成度审核"), step === 5);
    assert.equal(waitingReview.includes("撤回送审"), step === 5);
  }
  assert.doesNotMatch(render(waiting, true, "other", 5), /撤回送审/);
  assert.doesNotMatch(render({}, false, "major", 5), /提交毕业要求达成度审核/);
  assert.match(
    render({ ...waiting, attainment: accepted }, true, "major", 5),
    /学院复核中/,
  );
  assert.match(
    render({ locked: true, phase: "已发布" }, true, "major", 5),
    /已归档/,
  );
  assert.doesNotMatch(
    render({ locked: true, phase: "历史补录" }, false, "major", 5),
    /达成度审核进度/,
  );
});

test("第五步按核对进度开放草稿和送审，低于阈值可以如实送审", () => {
  const draft = render();
  assert.match(draft, /1 项毕业要求未达标/);
  assert.match(draft, /预览报告草稿/);
  assert.match(draft, /提交毕业要求达成度审核/);
  assert.doesNotMatch(draft, /预览评价报告|生成评价报告|下载报告/);
  for (const incomplete of [render({}, false), render({ submitted: {} })]) {
    assert.match(incomplete, /评价材料待完善/);
    assert.doesNotMatch(
      incomplete,
      /提交毕业要求达成度审核|预览报告草稿|预览评价报告/,
    );
  }
});
test("学院受理前仅提交人可以撤回，完成复核仍需等待正式发布", () => {
  const submitted = render(waiting);
  assert.match(submitted, /查看送审稿/);
  assert.match(submitted, /撤回送审/);
  assert.doesNotMatch(render(waiting, true, "other"), /撤回送审/);
  const reviewing = render({ ...waiting, attainment: accepted });
  assert.match(reviewing, /学院复核中/);
  const confirmed = render({
    ...waiting,
    attainment: { ...accepted, confirmed: [1] },
  });
  assert.match(confirmed, /复核完成 · 待发布/);
  for (const html of [reviewing, confirmed]) {
    assert.match(html, /查看送审稿/);
    assert.doesNotMatch(
      html,
      /撤回送审|预览评价报告|生成评价报告|下载报告|提交毕业要求达成度审核/,
    );
  }
});
test("退回时可定位具体指标点并重新提交，主动撤回后回到草稿", () => {
  const returned = render({
    phase: "已退回",
    attainment: { ...accepted, returnPoint: "1-1" },
    reportReturnReason: "补充测试依据",
  });
  for (const text of [
    "指标点 1-1",
    "补充测试依据",
    "定位问题",
    "补充说明并重新提交",
  ])
    assert.ok(returned.includes(text));
  assert.doesNotMatch(returned, /预览评价报告|查看送审稿/);
  const general = render({
    phase: "已退回",
    reportReturnReason: "核对报告正文",
  });
  assert.match(general, /核对报告正文/);
  assert.match(general, /补充说明并重新提交/);
  assert.doesNotMatch(general, /定位问题/);
  const details = render(
    {
      phase: "已退回",
      attainment: {
        ...accepted,
        returnPoint: "1-1",
        returnIssues: [{ step: 3, pointId: "1-1", reason: "核对成绩" }],
      },
    },
    true,
    "major",
    5,
  );
  assert.match(details, /1 条退回意见/);
  assert.doesNotMatch(details, /定位问题/);
  const withdrawn = render({ attainment: { ...submission, withdrawn: true } });
  assert.match(withdrawn, /已撤回/);
  assert.match(withdrawn, /预览报告草稿/);
});
test("发布和归档结果允许正式预览，生成与下载只能显示为禁用入口", () => {
  for (const locked of [false, true]) {
    const published = render({
      phase: "已发布",
      locked,
      attainment: { ...accepted, confirmed: [1] },
    });
    assert.match(published, locked ? /已归档 · V2/ : /已发布 · V2/);
    assert.match(published, /预览评价报告/);
    assert.equal((published.match(/<button[^>]*disabled=""/g) ?? []).length, 2);
    assert.match(published, /生成评价报告/);
    assert.match(published, /下载报告/);
    assert.doesNotMatch(
      published,
      /预览报告草稿|查看送审稿|提交毕业要求达成度审核|撤回送审/,
    );
  }
  const historical = render({ phase: "历史补录", locked: true });
  assert.match(historical, /预览历史报告/);
  assert.doesNotMatch(
    historical,
    /预览评价报告|生成评价报告|下载报告|提交毕业要求达成度审核/,
  );
});
