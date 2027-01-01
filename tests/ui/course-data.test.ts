import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CourseDataOverview,
  CourseDataFilters,
} from "@/components/accreditation/course-data-overview";
import {
  courseDataSummary,
  recordCourseCorrection,
  reportStatus,
} from "@/services/accreditation/course-data";
import type { Cycle, Plan } from "@/services/accreditation/schemas";

Object.assign(globalThis, { React });

const plan: Plan = {
  version: "2026版",
  name: "软件工程",
  source: "方案",
  confirmed: true,
  threshold: 0.68,
  requirements: ["技术"],
  courses: ["数学", "程序设计", "选修"].map((name) => ({
    name,
    teacher: "",
    teacherId: "",
    goals: [
      { id: "OBJ-1", name: "理论" },
      { id: "OBJ-2", name: "应用" },
    ],
  })),
  points: ["1-1", "1-2"].map((id) => ({
    id,
    description: "应用",
    supports: ["数学", "程序设计"].map((course) => ({
      course,
      weight: 0.5,
      goals: [{ id: "OBJ-1", weight: 1 }],
    })),
  })),
};
function ready(): Cycle {
  return {
    id: "2026",
    name: "2026级",
    locked: false,
    bindings: {},
    submitted: { 数学: "2026-12-01", 程序设计: "2026-12-01" },
    scores: {
      数学: { "OBJ-1": 0, "OBJ-2": 1 },
      程序设计: { "OBJ-1": 0.7, "OBJ-2": 0.9 },
    },
  };
}
const statuses = { 数学: "通过", 程序设计: "待复核", 选修: "退回" };
function render(cycle: Cycle) {
  const summary = courseDataSummary(plan, cycle, statuses);
  const html =
    renderToStaticMarkup(
      React.createElement(CourseDataOverview, {
        cycle,
        summary,
        threshold: plan.threshold,
        busy: false,
        onLocate: () => {},
        onReport: () => {},
      }),
    ) +
    renderToStaticMarkup(
      React.createElement(CourseDataFilters, {
        summary,
        value: "全部",
        onChange: () => {},
      }),
    );
  assert.doesNotMatch(html, /待院级审核|归集|待复核|院级已通过|审核课程/);
  return html.replace(/<[^>]*>/g, "").replace(/\s/g, "");
}
test("同一课程支撑多个指标点只算一次，0 和 1 均有效，数据收齐不代表报告已送审", () => {
  const cycle = ready();
  const before = structuredClone(cycle);
  const summary = courseDataSummary(plan, cycle, statuses);
  assert.deepEqual(summary.counts, {
    全部: 2,
    已收齐: 2,
    待补齐: 0,
    需补正: 0,
    非支撑课: 1,
  });
  assert.equal(summary.matches("选修", "全部"), false);
  assert.equal(summary.matches("选修", "非支撑课"), true);
  assert.match(
    render(cycle),
    /课程数据收集进度2\/2门100%待补齐课程0门课程数据已齐达成度报告未送审前往第五步/,
  );
  assert.doesNotMatch(render(cycle), /定位课程|前往补正|请在评价向导/);
  assert.deepEqual(cycle, before);
});
test("未保存、缺少目标、越界或非数值都不计入已收齐，定位仅列缺失课程", () => {
  for (const score of [null, Number.NaN, -0.01, 1.1, Infinity]) {
    const cycle = ready();
    cycle.scores.程序设计["OBJ-2"] = score;
    const summary = courseDataSummary(plan, cycle, statuses);
    assert.equal(summary.counts.已收齐, 1);
    assert.equal(summary.label("程序设计"), "待补齐");
    assert.equal(summary.matches("数学", "待补齐"), false);
    assert.match(render(cycle), /缺完整OBJ1门.*定位课程/);
  }
  const cycle = ready();
  delete cycle.submitted.数学;
  delete cycle.scores.程序设计["OBJ-2"];
  assert.deepEqual(courseDataSummary(plan, cycle, statuses).counts, {
    全部: 2,
    已收齐: 0,
    待补齐: 2,
    需补正: 0,
    非支撑课: 1,
  });
});
test("报告退回不影响收齐数，仅第三步逐门标注的问题进入需补正，重新保存后保留原意见", () => {
  const cycle = ready();
  cycle.phase = "已退回";
  cycle.attainment = {
    version: 1,
    sourceStamp: "v1",
    confirmed: [],
    submittedAt: "2026-12-01",
    returnIssues: [
      { step: 2, course: "数学", reason: "缺少大纲" },
      { step: 4, course: "数学", reason: "权重有误" },
      { step: 3, reason: "核对资料" },
    ],
  };
  assert.equal(courseDataSummary(plan, cycle, statuses).counts.需补正, 0);
  assert.doesNotMatch(render(cycle), /前往补正/);
  const issues = cycle.attainment.returnIssues!;
  issues.push(
    { step: 3, course: "程序设计", reason: "核对目标" },
    { step: 3, course: "程序设计", reason: "补充依据" },
  );
  const summary = courseDataSummary(plan, cycle, statuses);
  assert.equal(summary.counts.需补正, 1);
  assert.equal(summary.matches("程序设计", "已收齐"), true);
  assert.equal(summary.matches("程序设计", "需补正"), true);
  assert.equal(summary.label("程序设计"), "需补正");
  assert.equal(summary.note("程序设计"), "核对目标；补充依据");
  assert.match(render(cycle), /已退回.*查看退回意见.*前往补正/);
  recordCourseCorrection(cycle, "数学");
  recordCourseCorrection(cycle, "程序设计");
  recordCourseCorrection(cycle, "程序设计");
  assert.deepEqual(cycle.attainment.correctedCourses, ["程序设计"]);
  assert.equal(issues.length, 5);
  assert.doesNotMatch(render(cycle), /已重新保存相关课程数据/);
  assert.match(render(cycle), /请查看退回意见/);
  const courseOnly = structuredClone(cycle);
  courseOnly.attainment!.returnIssues = issues.slice(3);
  assert.match(render(courseOnly), /已重新保存相关课程数据/);
  assert.equal(courseDataSummary(plan, cycle, statuses).counts.需补正, 0);
  assert.equal(reportStatus(cycle), "已退回");
});
test("送审、发布、归档及历史补录各自使用报告状态，不显示遗留的课程待办", () => {
  const cycle = ready();
  cycle.phase = "院级审核";
  assert.match(render(cycle), /院级审核中查看送审稿/);
  assert.equal(
    courseDataSummary(plan, cycle, { 数学: "退回" }).counts.需补正,
    0,
  );
  cycle.phase = "已发布";
  assert.match(render(cycle), /已发布查看正式报告/);
  cycle.locked = true;
  assert.match(render(cycle), /已归档查看归档报告/);
  cycle.phase = "历史补录";
  assert.match(render(cycle), /历史补录查看历届对比/);
  assert.doesNotMatch(render(cycle), /定位课程|课程数据已齐/);
});
