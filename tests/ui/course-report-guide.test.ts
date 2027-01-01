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

test("第四、五步校验通过不渲染提示，缺少材料或有待保存报告时才显示对应操作", () => {
  const render = (issue: { label: string; message: string } | null) =>
    renderToStaticMarkup(
      React.createElement(ReviewAction, {
        issue,
        disabled: false,
        onResolve() {},
      }),
    );
  assert.equal(render(null), "");
  const pending = render({ label: "去第三步核对并保存", message: "待保存" });
  assert.match(pending, /去第三步核对并保存/);
  assert.doesNotMatch(pending, /均已报送|补齐/);
  const missing = render({
    label: "去第二步补充教学大纲",
    message: "缺少教学大纲",
  });
  assert.doesNotMatch(missing, /第三步/);
  for (const html of [pending, missing]) {
    assert.match(html, /data-review-notice/);
    assert.doesNotMatch(html, /返回第三步查看报告|查看核对状态|收起/);
    assert.match(html, /\bw-full sm:w-auto\s/);
  }
});
