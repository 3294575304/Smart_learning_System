import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportFilters } from "@/components/super-admin/usage/reports-filters";
import { ReportTable } from "@/components/super-admin/usage/reports-table";
import type {
  UsageReports,
  UsageReportRecord,
} from "@/services/super-admin/usage-reports-types";

Object.assign(globalThis, { React });
test("超管报告仅按课程、发起人、数据来源筛选，选择课程后也不增加筛选项", () => {
  const course = {
    id: "course",
    name: "数据结构",
    schoolName: "示例学校",
    code: "CS201",
  };
  const sender = {
    id: "person",
    name: "甲",
    schoolName: "示例学校",
    code: "T-01",
  };
  for (const filters of [{}, { course, sender }]) {
    const page = renderToStaticMarkup(
      React.createElement(ReportFilters, {
        params: new URLSearchParams(),
        filters,
        onChange: () => {},
      }),
    );
    assert.equal(page.match(/<label\b/g)?.length, 3);
    assert.equal(page.match(/role="combobox"/g)?.length, 2);
    assert.match(page, /课程/);
    assert.match(page, /发起人/);
    assert.match(page, /数据来源/);
    assert.doesNotMatch(page, /授课教师|教学班/);
    if (filters.course) {
      assert.match(page, /CS201/);
      assert.match(page, /T-01/);
      assert.match(page, /示例学校/);
    }
  }
});

const record: UsageReportRecord = {
  id: "report",
  schoolName: "示例学校",
  courseId: null,
  courseName: null,
  courseNo: null,
  classroom: null,
  teacherName: null,
  senderId: "u",
  senderName: "发起人甲",
  teacherNo: "T-01",
  source: "STANDALONE",
  createdAt: "2026-12-01T16:15:00.000Z",
  startedAt: null,
  completedAt: null,
  reviewedAt: null,
  version: 2,
  status: "SUCCEEDED",
  approved: false,
  downloaded: false,
  audit: null,
  aiStatus: "FALLBACK",
  model: null,
  templateVersion: "V1",
  promptVersion: "V2",
  attempts: [],
};
const summary = {
  total: 1,
  succeeded: 1,
  failed: 0,
  pending: 0,
  fallback: 1,
  approved: 0,
  downloaded: 0,
  audited: 0,
  ready: 0,
  senders: 1,
  courses: 0,
};
function records(row: UsageReportRecord) {
  const data: UsageReports = {
    records: [row],
    summary,
    groups: [],
    total: 1,
    page: 1,
    pageSize: 10,
  };
  return renderToStaticMarkup(
    React.createElement(ReportTable, {
      data,
      mode: "records",
      select: () => {},
    }),
  );
}
test("独立上传保留发起人、版本及北京时间，缺少日志时不把请求数记为零", () => {
  const page = records(record);
  assert.match(page, /未关联课程/);
  assert.match(page, /发起人甲/);
  assert.match(page, /V2 · 独立上传/);
  assert.match(page, /规则回退/);
  assert.match(page, /00:15:00/);
  assert.doesNotMatch(page, /0 次/);
});
test("请求包含失败重试，不含发送前拦截，重试不重复展示版本", () => {
  const page = records({
    ...record,
    attempts: (["RETURNED", "FAILED", "REJECTED"] as const).map((outcome) => ({
      outcome,
      model: "a",
      createdAt: record.createdAt,
      latencyMs: 2,
      totalTokens: null,
      estimatedCost: null,
    })),
  });
  assert.equal(page.match(/V2 · 独立上传/g)?.length, 1);
  assert.match(page, /2 次/);
  assert.match(page, /拦截 1 次/);
});
