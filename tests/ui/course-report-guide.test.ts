import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CourseReportGuide,
  MissingCourseList,
  ReviewAction,
} from "@/components/accreditation/course-report-guide";
import { planSchema } from "@/services/accreditation/schemas";
import { createPlan } from "@/services/accreditation/calculation.mjs";
import seed from "@/services/accreditation/computer.json";

Object.assign(globalThis, { React });

test("未报送时解释清单来源，展开按钮和清单状态一致", () => {
  for (const open of [false, true]) {
    const html = renderToStaticMarkup(
      React.createElement(CourseReportGuide, {
        count: 54,
        open,
        onToggle() {},
      }),
    );
    assert.match(html, /54 门/);
    assert.match(html, /清单根据培养方案自动生成，成绩尚未录入/);
    assert.ok(html.includes(`aria-expanded="${open}"`));
    assert.ok(html.includes(open ? "收起课程清单" : "查看课程清单"));
  }
});

test("待补录清单仅展示筛选后的课程，保留指标点和定位入口", () => {
  const plan = planSchema.parse(createPlan(seed));
  const [first, other] = plan.courses;
  const html = renderToStaticMarkup(
    React.createElement(MissingCourseList, {
      points: plan.points,
      courses: [first],
      disabled: false,
      onFill() {},
    }),
  );
  assert.ok(html.includes("report-course-" + first.name));
  assert.ok(!html.includes(other.name));
  assert.match(html, /1-1/);
  assert.match(html, /单课补录/);
  assert.doesNotMatch(html, /待出分/);
});

test("全部报送后只提供查看入口，有待保存报告时不提示报送完成", () => {
  const render = (issue: { label: string; message: string } | null) =>
    renderToStaticMarkup(
      React.createElement(ReviewAction, {
        issue,
        count: 54,
        disabled: false,
        onResolve() {},
      }),
    );
  assert.match(render(null), /全部 54 门支撑课程均已报送/);
  assert.match(render(null), /返回第三步查看报告/);
  const pending = render({ label: "去第三步核对并保存", message: "待保存" });
  assert.match(pending, /去第三步核对并保存/);
  assert.doesNotMatch(pending, /均已报送|补齐/);
  for (const html of [pending, render(null)]) {
    assert.match(html, /\bw-full sm:w-auto\s/);
  }
});
