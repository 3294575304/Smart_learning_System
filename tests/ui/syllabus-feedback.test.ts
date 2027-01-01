import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SyllabusFeedback } from "@/components/accreditation/syllabus-feedback";
import {
  syllabusPreview,
  syllabusSummary,
  type Draft,
} from "@/components/accreditation/syllabus-preview";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import source from "@/services/accreditation/computer.json";
import { reviewCourseName } from "@/services/accreditation/course-name-actions";
import { combineReviewedSyllabi } from "@/services/accreditation/syllabus-aliases";
import { planSchema, type Cycle } from "@/services/accreditation/schemas";

Object.assign(globalThis, { React });
const from = "操作系统理课程设计";
const to = "操作系统课程设计";

function example() {
  const plan = planSchema.parse(createPlan(source));
  const cycle: Cycle = {
    id: "2027",
    name: "2027级",
    scores: {},
    submitted: {},
    bindings: {},
    locked: false,
    plan,
  };
  const raw = plan.courses.map(({ name }) => ({
    file: "大纲.docx",
    course: name,
    targets: plan.points
      .filter((p) => p.supports.some((s) => s.course === name))
      .map(({ id }, i) => ({
        id: "OBJ-" + (i + 1),
        points: [id],
        name: "目标" + (i + 1),
        evidence: id,
      })),
  }));
  const rows = (items = raw) =>
    combineReviewedSyllabi(items, cycle).map((item) => ({
      ...item,
      automatic: item.course,
      selected: item.course,
    }));
  const preview = (drafts: Draft[]) => syllabusPreview(plan, drafts, cycle);
  function render(drafts: Draft[], repeat = false) {
    return renderToStaticMarkup(
      React.createElement(SyllabusFeedback, {
        data: preview(drafts),
        rawCount: drafts.length ? raw.length : 0,
        status: {
          phase: drafts.length ? "review" : "saved",
          repeat,
          detail: "",
        },
      }),
    );
  }
  const merge = () =>
    reviewCourseName(plan, cycle, { from, to, decision: "merge" });
  return { raw, plan, preview, rows, render, merge };
}

test("按第一步决策重算实际匹配课程数，只展示一条提示，已保存时仍可查看来源", () => {
  const { plan, rows, render, merge } = example();
  const before = render(rows());
  assert.match(before, /共匹配 55 门课程/);
  assert.doesNotMatch(before, /查看合并明细/);
  merge();
  const merged = rows();
  const after = render(merged);
  assert.equal(after.match(/role="status"/g)?.length, 1);
  assert.match(after, /识别完成，共匹配 54 门课程/);
  assert.match(
    after,
    /原始识别 55 份大纲，已按第一步确认结果合并 1 组重复课程，114 条支撑关系全部匹配/,
  );
  assert.match(after, /查看合并明细/);
  assert.match(render(merged, true), /重传识别完成，共匹配 54 门课程/);
  for (const row of merged) {
    const course = plan.courses.find((c) => c.name === row.selected);
    assert.ok(course);
    course.syllabusTargets = row.targets;
  }
  const saved = render([]);
  assert.match(saved, /上传完成/);
  assert.match(saved, /查看合并明细/);
  assert.doesNotMatch(saved, /待保存/);
});

test("补传只统计本次有效匹配，跳过、未匹配、重复归属和重复编号均不计入", () => {
  const { plan, rows, preview, merge } = example();
  merge();
  const [a, b, c, d, e, previous] = rows();
  const old = plan.courses.find((course) => course.name === previous.course);
  assert.ok(old);
  old.syllabusTargets = previous.targets;
  const data = preview([
    a,
    { ...b, selected: "", skipped: true },
    { ...c, selected: "" },
    d,
    d,
    { ...e, targets: [...e.targets, e.targets[0]] },
  ]);
  const summary = syllabusSummary(data);
  assert.equal(data.linked, 2);
  assert.equal(summary.matched, 1);
  assert.equal(summary.skipped, 1);
  assert.equal(summary.unresolved, 4);
  assert.equal(summary.ready, a.targets.length);
  assert.equal(summary.total, a.targets.length);
  assert.equal(summary.origins.length, 0);
});

test("只传一份错名大纲时仅更正名称，保留缺失映射的提示", () => {
  const { raw, rows, preview, merge } = example();
  merge();
  const summary = syllabusSummary(
    preview(rows(raw.filter((r) => r.course === from))),
  );
  assert.equal(summary.merged, 0);
  assert.equal(summary.renamed, 1);
  assert.equal(summary.matched, 1);
  assert.equal(summary.ready, 1);
  assert.equal(summary.total, 2);
});
