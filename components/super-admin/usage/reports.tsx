"use client";

import { useState } from "react";
import type {
  UsageReportMode,
  UsageReports as Data,
  UsageReportSummary,
  UsageReportQuery,
} from "@/services/super-admin/usage-reports-types";
import type { UsageRange } from "@/services/super-admin/usage-range";
import { PageBar, UsageMetric, percent as ratio } from "./shared";
import { ReportFilters, useReportData, type Filters } from "./reports-filters";
import { ReportTable } from "./reports-table";
import "./reports.css";

const modes: Record<UsageReportMode, string> = {
  records: "生成记录",
  course: "按课程汇总",
  sender: "按发起人汇总",
};
type Status = NonNullable<UsageReportQuery["status"]>;
const statuses: Record<Status, string> = {
  succeeded: "成功成稿",
  pending: "待完成",
  failed: "生成失败",
  fallback: "正文规则回退",
  approved: "已确认",
  downloaded: "已取件",
};

function ReportMetrics({ summary: q }: { summary: UsageReportSummary }) {
  const ended = q.succeeded + q.failed;
  return (
    <div className="usage-metrics">
      <UsageMetric
        label="申请版本"
        value={q.total + " 份"}
        note={q.pending + " 份待完成 · " + q.failed + " 份失败"}
      />
      <UsageMetric
        label="成功成稿"
        value={q.succeeded + " 份"}
        tone="blue"
        note={
          ended
            ? "已结束 " + ended + " 份 · 成稿率 " + ratio(q.succeeded, ended)
            : "尚无已结束的申请"
        }
      />
      <UsageMetric
        label="正文规则回退"
        value={q.fallback + " 份"}
        tone="amber"
        note={
          q.succeeded
            ? "占成功成稿的 " + ratio(q.fallback, q.succeeded)
            : "暂无成功成稿"
        }
      />
      <UsageMetric
        label="正式取件"
        value={q.downloaded + " 份"}
        tone="green"
        note={"教师已确认 " + q.approved + " 份"}
      />
    </div>
  );
}

function ReportQuality({ summary: q }: { summary: UsageReportSummary }) {
  const funnel = [
    ["申请版本", q.total],
    ["成功成稿", q.succeeded],
    ["教师确认", q.approved],
    ["正式取件", q.downloaded],
  ] as const;
  const facts = [
    ["初检就绪率", q.ready, q.audited, "有初检记录的成稿"],
    ["成稿确认率", q.approved, q.succeeded, "成稿"],
    ["成稿取件率", q.downloaded, q.succeeded, "成稿"],
  ] as const;
  return (
    <div className="usage-grid">
      <section className="usage-panel">
        <h3>从申请到正式取件</h3>
        <div className="ur-funnel">
          {funnel.map(([label, n]) => (
            <div key={label}>
              <span>{label}</span>
              <div aria-hidden>
                <i style={{ width: q.total ? (n / q.total) * 100 + "%" : 0 }} />
              </div>
              <strong>{n} 份</strong>
            </div>
          ))}
        </div>
      </section>
      <section className="usage-panel">
        <h3>报告质量与使用</h3>
        <div className="ur-facts">
          {facts.map(([label, n, total, base]) => (
            <div className="ur-row" key={label}>
              <b>{label}</b>
              <span>
                {n} / {total} 份{base}
              </span>
              <strong>{ratio(n, total)}</strong>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function UsageReports({
  from,
  to,
  schoolId,
  refreshKey = 0,
  initialStatus,
}: UsageRange & { refreshKey?: number; initialStatus?: Status }) {
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<Status | "">(initialStatus ?? "");
  const [mode, setMode] = useState<UsageReportMode>("records");
  const params = new URLSearchParams({ from, to });
  if (schoolId) params.set("schoolId", schoolId);
  if (filters.course) params.set("courseId", filters.course.id);
  if (filters.sender) params.set("senderId", filters.sender.id);
  if (filters.source) params.set("source", filters.source);
  const query = new URLSearchParams(params);
  query.set("mode", mode);
  query.set("page", String(page));
  if (status) query.set("status", status);
  const { data, error, retry } = useReportData<Data>(query, 0, refreshKey);
  const filtered = Boolean(
    filters.course || filters.sender || filters.source || status,
  );
  const reset = () => {
    setFilters({});
    setPage(1);
    setStatus("");
    setMode("records");
  };
  const update = (next: Filters) => {
    setFilters(next);
    setPage(1);
  };
  return (
    <div className="usage-stack ur-root">
      <section className="usage-panel ur-toolbar">
        <div className="ur-row">
          <h2>教学质量报告</h2>
          <span className="usage-muted">
            按申请时间统计
            {data ? " · 发起人 " + data.summary.senders + " 人" : ""}
          </span>
          <button
            className="usage-link"
            type="button"
            disabled={!filtered}
            onClick={reset}
          >
            清除报告筛选
          </button>
        </div>
        <ReportFilters
          key={refreshKey}
          filters={filters}
          params={params}
          onChange={update}
        />
      </section>
      {error ? (
        <div className="usage-panel ur-message" role="alert">
          {error}{" "}
          <button className="usage-link" type="button" onClick={retry}>
            重新加载
          </button>
        </div>
      ) : !data ? (
        <div role="status" className="usage-panel ur-message">
          正在读取教学质量报告生成记录…
        </div>
      ) : (
        <>
          <ReportMetrics summary={data.summary} />
          <section className="usage-panel ur-board">
            <div className="ur-row">
              <div className="ur-modes" role="group" aria-label="报告展示方式">
                {(Object.keys(modes) as UsageReportMode[]).map((m) => (
                  <button
                    type="button"
                    key={m}
                    aria-pressed={mode === m}
                    onClick={() => {
                      setMode(m);
                      setPage(1);
                    }}
                  >
                    {modes[m]}
                  </button>
                ))}
              </div>
              <span className="usage-muted" role="status">
                共 {data.total}{" "}
                {mode === "records" ? "份" : mode === "sender" ? "人" : "组"}
              </span>
              <select
                aria-label="明细状态筛选"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as Status | "");
                  setPage(1);
                }}
              >
                <option value="">全部状态</option>
                {Object.entries(statuses).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            {status && (
              <p className="usage-muted">
                状态筛选只影响本表，汇总指标保留全部状态。
              </p>
            )}
            {data.total === 0 ? (
              <div className="ur-message">
                {filtered
                  ? "当前筛选条件下没有报告记录。"
                  : "该时段尚无报告申请，可切换学校或日期。"}
                {filtered && (
                  <button type="button" className="usage-link" onClick={reset}>
                    清除报告筛选
                  </button>
                )}
              </div>
            ) : (
              <ReportTable
                data={data}
                mode={mode}
                select={(key, item) => {
                  update({ ...filters, [key]: item });
                  setMode("records");
                }}
              />
            )}
            <PageBar
              page={data.page - 1}
              size={data.pageSize}
              total={data.total}
              onPage={(n) => setPage(n + 1)}
              unit={mode === "records" ? "份" : mode === "sender" ? "人" : "组"}
            />
          </section>
          {data.summary.total > 0 && <ReportQuality summary={data.summary} />}
          <details className="usage-panel ur-notes">
            <summary>统计口径与版本说明</summary>
            <p>
              按发起人所属学校和报告申请时间归集。一个版本计一份申请，重试产生的模型请求另计。
            </p>
            <p>
              成稿率按已结束的申请计算。正文采用规则回退时，若成功生成报告，仍计入成稿。
            </p>
            <p>
              初检就绪率仅统计有初检记录的成稿。正式取件按已下载正式版 DOCX
              的报告版本去重。
            </p>
            <p>
              正文请求仅统计可关联的模型日志，不含发送前拦截。无关联日志时显示「—」。
            </p>
          </details>
        </>
      )}
    </div>
  );
}
