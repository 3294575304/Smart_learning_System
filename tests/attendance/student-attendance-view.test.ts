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
import { classroomFilterHref } from "@/components/dashboard/student-classroom-filter";

Object.assign(globalThis, { React });
const statusCounts = {
  all: 24,
  todo: 3,
  upcoming: 4,
  submitted: 12,
  expired: 5,
  present: 9,
  issue: 6,
};
const classrooms = [{ id: "class-1", name: "一班", courseName: "Python" }];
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
      classrooms,
      statusCounts,
      pagination: { page: 1, totalPages: 3, total: 24 },
      initialRecords: [],
      summary: { rate: "80.00", denominator: 10 },
    }),
  );
  assert.match(html, /aria-pressed="true"[^>]*>全部记录/u);
  assert.match(html, /aria-pressed="false"[^>]*>出勤汇总/u);
  assert.match(html, /全部记录<span[^>]*>24<\/span>/u);
  assert.match(html, /待签到<span[^>]*>3<\/span>.*待开放<span[^>]*>4<\/span>/u);
  assert.match(
    html,
    /已出勤<span[^>]*>12<\/span>.*已结束 \/ 未签<span[^>]*>5<\/span>/u,
  );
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
          classrooms,
          statusCounts,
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
    assert.match(html, /综合出勤率.*全部记录 24 条/u);
    assert.match(html, /正常出勤<\/span><p[^>]*>9<span/u);
    assert.match(html, /迟到 \/ 早退 \/ 缺勤<\/span><p[^>]*>6<span/u);
    assert.match(html, /待签到 3 次/u);
    assert.match(html, /刷新汇总/u);
    assert.doesNotMatch(
      html,
      /暂无签到记录|刷新记录|<article|列表分页|name="status"/u,
    );
  }
});

test("切换教学班时保留出勤汇总与来源，重置记录页码", () => {
  const href = classroomFilterHref(
    "/student/attendance",
    "?attendanceView=summary&classroomId=class-1&page=3&returnTo=%2Fstudent%2Ftasks",
    "class-2",
  );
  const params = new URL(href, "https://localhost").searchParams;
  assert.equal(params.get("attendanceView"), "summary");
  assert.equal(params.get("classroomId"), "class-2");
  assert.equal(params.get("returnTo"), "/student/tasks");
  assert.equal(params.has("page"), false);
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
