import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewBadge } from "@/components/accreditation/batch-review-dialog";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { batchReview } from "@/services/accreditation/batch-review";
import type { State, Cycle } from "@/services/accreditation/schemas";

Object.assign(globalThis, { React });

const state: State = {
  name: "软件工程",
  version: "2026版",
  source: "方案.pdf",
  threshold: 0.68,
  confirmed: true,
  requirements: ["工程知识"],
  courses: [],
  points: [],
  cycles: [],
  audit: [],
};

const submitted = {
  version: 2,
  submittedAt: "2026-01-01",
  sourceStamp: "v2",
  confirmed: [],
};

function badge(status: string) {
  return renderToStaticMarkup(React.createElement(EvaluationBadge, { status }));
}

test("院级和校级进度保留实际计数，与专业端短标签共用图标和配色", () => {
  for (const [label, reference] of [
    ["待受理", "已提交"],
    ["待学院受理", "已提交"],
    ["复核中 1/12", "学院复核中"],
    ["学院复核 10/12", "学院复核中"],
    ["复核完成 · 待发布", "待发布"],
    ["已退回 · 待补正", "已退回"],
    ["已发布 · 待归档", "已发布"],
    ["已配置", "已通过"],
    ["待上传", "待报送"],
    ["试算 · 非正式", "试算"],
  ]) {
    const html = badge(label);
    assert.ok(html.includes(label));
    assert.equal(html.replace(label, reference), badge(reference));
  }
  assert.match(badge("未建批次"), /data-evaluation-status="neutral"/);
  assert.match(badge("逾期待反馈"), /data-evaluation-status="overdue"/);
});

test("培养方案的编辑权限与归档用不同图标，状态文字保留", () => {
  for (const [label, icon] of [
    ["可编辑", "pencil"],
    ["只读", "lock-keyhole"],
    ["已归档", "archive"],
  ]) {
    const html = badge(label);
    assert.ok(html.includes("lucide-" + icon));
    assert.ok(html.includes(label));
    assert.match(html, /aria-hidden="true"/);
  }
});

test("档案和工作台保持相同的颜色与图标，撤回、退回、已发布及归档相互区分", () => {
  const accepted = { ...submitted, acceptedAt: "2026-01-02" };
  const cases: [Partial<Cycle>, string, string][] = [
    [{}, "待专业提交", "pending"],
    [
      { attainment: { ...submitted, withdrawn: true } },
      "已撤回 · 待提交",
      "withdrawn",
    ],
    [{ phase: "已退回" }, "已退回补正", "returned"],
    [
      { attainment: { ...submitted, revocationReason: "修订大纲" } },
      "已撤销发布 · 待重新送审",
      "revoked",
    ],
    [
      { phase: "院级审核", attainment: submitted },
      "已提交 · 待受理",
      "submitted",
    ],
    [{ phase: "院级审核", attainment: accepted }, "学院复核中", "reviewing"],
    [
      { phase: "院级审核", attainment: { ...accepted, confirmed: [1] } },
      "复核完成 · 待发布",
      "publishing",
    ],
    [{ phase: "已发布" }, "已发布 · 待学院归档", "approved"],
    [{ phase: "已发布", locked: true }, "已归档", "archived"],
    [{ phase: "历史补录", locked: true }, "历史补录", "historical"],
  ];
  for (const [overrides, long, kind] of cases) {
    const cycle: Cycle = {
      id: "2026",
      name: "2026级",
      submitted: {},
      scores: {},
      bindings: {},
      locked: false,
      ...overrides,
    };
    const review = batchReview(state, cycle);
    const markup = renderToStaticMarkup(
      React.createElement(ReviewBadge, {
        review,
        compact: true,
        onOpen: () => {},
      }),
    );
    assert.ok(markup.includes(review.label));
    assert.match(markup, /aria-haspopup="dialog"/);
    for (const html of [markup, badge(long)]) {
      assert.ok(
        html.includes('data-evaluation-status="' + kind + '"'),
        long + " / " + review.label,
      );
    }
    assert.equal(
      markup.match(/lucide-[a-z-]+/)?.[0],
      badge(long).match(/lucide-[a-z-]+/)?.[0],
    );
  }
});

test("报告版本号、只读文案和课程复核状态不改变标签语义", () => {
  for (const [label, tone] of [
    ["已发布 · V2", "approved"],
    ["已发布 V2", "approved"],
    ["送审稿 V2", "submitted"],
    ["试算草稿", "trial"],
    ["已退回 · V3", "returned"],
    ["待院级审核", "reviewing"],
    ["已通过", "approved"],
    ["待报送", "pending"],
    ["未知状态", "neutral"],
  ]) {
    assert.ok(
      badge(label).includes('data-evaluation-status="' + tone + '"'),
      label,
    );
  }
});
