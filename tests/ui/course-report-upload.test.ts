import assert from "node:assert/strict";
import test from "node:test";
import React, { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CourseReportUpload } from "@/components/accreditation/course-report-upload";

Object.assign(globalThis, { React });

function render(
  changes: Partial<ComponentProps<typeof CourseReportUpload>> = {},
) {
  const noop = () => {};
  return renderToStaticMarkup(
    React.createElement(CourseReportUpload, {
      total: 54,
      submitted: 0,
      missing: 0,
      manualOnly: false,
      hasReports: false,
      locked: false,
      busy: false,
      retry: false,
      preloaded: false,
      manual: noop,
      cancel: noop,
      onUpload: noop,
      ...changes,
    }),
  );
}
test("首次进入和失败重试采用与步骤一、二相同的拖拽区，不显示整批缺失信息", () => {
  for (const retry of [false, true]) {
    const html = render({ retry });
    assert.match(html, /border-dashed/);
    assert.match(html, /54 门支撑课程/);
    assert.match(html, /手动录入 OBJ 达成值/);
    assert.match(html, /multiple/);
    assert.match(html, /\.pdf,\.doc,\.docx,\.xlsx,\.xls,\.csv/);
    assert.doesNotMatch(html, /待补录|课程目录|课程矩阵|已收齐|仅补传缺失课程/);
    if (retry) assert.match(html, /重新上传课程质量报告/);
  }
});
test("正在解析时隐藏旧反馈与录入入口并提供进度和取消按钮", () => {
  const html = render({
    busy: true,
    reading: { percent: 46, detail: "正在读取报告" },
    children: "旧的识别结果",
    hasReports: true,
  });
  assert.match(html, /role="progressbar"/);
  assert.match(html, /aria-valuenow="46"/);
  assert.match(html, /取消本次识别/);
  assert.doesNotMatch(html, /旧的识别结果|手动录入|继续录入/);
});
test("已有结果时收起大上传区，按缺口提供补传，手工录入可继续选课", () => {
  const html = render({
    hasReports: true,
    missing: 3,
    children: "已匹配 51 门",
  });
  assert.match(html, /仅补传缺失课程（3 门）/);
  assert.match(html, /已匹配 51 门/);
  assert.doesNotMatch(html, /border-dashed|手动录入/);
  const manual = render({ hasReports: true, manualOnly: true, missing: 53 });
  assert.match(manual, /继续录入/);
  assert.doesNotMatch(manual, /53 门|仅补传缺失|重新上传课程/);
  const locked = render({ locked: true, hasReports: true, missing: 3 });
  assert.match(locked, /只读/);
  assert.doesNotMatch(locked, /type="file"|手动录入|继续录入/);
});
