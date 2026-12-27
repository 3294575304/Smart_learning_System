import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import {
  StudentAttendanceList,
  StudentAttendanceView,
} from "@/components/attendance/student-attendance-view";
import { activityQuerySchema } from "@/services/student-experience/activity-query";

Object.assign(globalThis, { React });
const router: AppRouterInstance = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

function render(element: React.ReactNode) {
  return renderToStaticMarkup(
    React.createElement(AppRouterContext.Provider, { value: router }, element),
  );
}

test("签到页默认展示记录与分页，出勤汇总只作为单独的切换入口", () => {
  const html = render(
    React.createElement(StudentAttendanceList, {
      query: activityQuerySchema("attendance").parse({}),
      classrooms: [],
      pagination: { page: 1, totalPages: 2, total: 10 },
      initialRecords: [],
      summary: { rate: "80.00", denominator: 10 },
    }),
  );
  assert.match(html, /aria-pressed="true"[^>]*>全部记录/u);
  assert.match(html, /aria-pressed="false"[^>]*>出勤汇总/u);
  assert.match(html, /待签到.*已出勤.*出勤汇总/u);
  assert.match(html, /列表分页/u);
  assert.doesNotMatch(html, /80\.00%|次有效课堂/u);
});

test("汇总使用整个教学班的统计，不受当前页记录为空影响，零出勤率区别于无数据", () => {
  for (const [summary, expected] of [
    [{ rate: "80.00", denominator: 10 }, "80.00%"],
    [{ rate: "0.00", denominator: 2 }, "0.00%"],
    [{ rate: null, denominator: 0 }, "暂无已完成的有效课堂"],
  ] as const) {
    const html = render(
      React.createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams("attendanceView=summary") },
        React.createElement(StudentAttendanceList, {
          query: activityQuerySchema("attendance").parse({ status: "TODO" }),
          classrooms: [],
          pagination: { page: 1, totalPages: 2, total: 10 },
          initialRecords: [],
          summary,
        }),
      ),
    );
    assert.match(html, /aria-pressed="true"[^>]*>出勤汇总/u);
    assert.ok(html.includes(expected));
    assert.ok(html.includes(`共 ${summary.denominator} 次有效课堂`));
    assert.match(html, /按教学班筛选/u);
    assert.doesNotMatch(
      html,
      /暂无签到记录|刷新记录|<article|列表分页|name="status"/u,
    );
  }
});

test("单次签到详情不显示汇总入口或统计", () => {
  const html = render(
    React.createElement(StudentAttendanceView, {
      initialRecords: [],
      sessionId: "session",
    }),
  );
  assert.match(html, /本次签到/u);
  assert.doesNotMatch(html, /出勤汇总|出勤率|全部记录/u);
});
