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
function ReportMetrics({
  summary: q,
  onFallback,
  showingFallback,
}: {
  summary: UsageReportSummary;
  onFallback: () => void;
  showingFallback: boolean;
}) {
  const ended = q.succeeded + q.failed;
  return (
    <>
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
          note={"已结束 " + ended + " 份 · 成稿率 " + ratio(q.succeeded, ended)}
        />
        <UsageMetric
          label="教师确认"
          value={q.approved + " 份"}
          note={"占成稿 " + ratio(q.approved, q.succeeded)}
        />
        <UsageMetric
          label="正式取件"
          value={q.downloaded + " 份"}
          tone="green"
          note={"占成稿 " + ratio(q.downloaded, q.succeeded)}
        />
      </div>
      <div className="u-split usage-muted">
        <span>
          初检就绪 {q.ready} / {q.audited} 份 · 就绪率{" "}
          {ratio(q.ready, q.audited)}
        </span>
        <button
          type="button"
          className="usage-link"
          disabled={!q.fallback && !showingFallback}
          aria-pressed={showingFallback}
          onClick={onFallback}
        >
          {showingFallback
            ? "取消回退筛选"
            : "正文规则回退 " +
              q.fallback +
              " 份 · 占成稿 " +
              ratio(q.fallback, q.succeeded) +
              " →"}
        </button>
      </div>
    </>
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
            {data
              ? "发起人 " +
                data.summary.senders +
                " 人 · 关联课程 " +
                data.summary.courses +
                " 门"
              : ""}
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
          <ReportMetrics
            summary={data.summary}
            showingFallback={status === "fallback"}
            onFallback={() => {
              setPage(1);
              setStatus(status === "fallback" ? "" : "fallback");
            }}
          />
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
        </>
      )}
    </div>
  );
}
