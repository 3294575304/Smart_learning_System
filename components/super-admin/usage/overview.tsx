import { useState } from "react";
import type { UsageOverview } from "@/services/super-admin/usage-overview-types";
import {
  cny,
  duration,
  numberText as n,
  PageBar,
  percent,
  UsageMetric,
} from "./shared";
import {
  identifyIssues,
  type Destination,
  type Issue,
  type TableQuery,
} from "./model";
import { schoolActivity } from "@/services/super-admin/usage-issues";
import { MeteredCost } from "./shared";
import { Comparison } from "./comparison";
import { Trend, Failures } from "./trend";

type Go = (dest: Destination) => void;
function IssueList({
  issues,
  go,
  current,
}: {
  issues: Issue[];
  go: Go;
  current?: string;
}) {
  const [index, setIndex] = useState(0);
  const size = 10;
  const groups = new Set(issues.map((i) => i.school.schoolId).filter(Boolean));
  const page = Math.min(
    index,
    Math.max(0, Math.ceil(issues.length / size) - 1),
  );
  return (
    <section className="usage-panel">
      <div className="u-split">
        <h3>
          使用提醒{" "}
          <span className="usage-muted">
            {issues.length} 项 · 涉及 {groups.size} 所学校
            {issues.some((i) => !i.school.schoolId) ? "及未关联记录" : ""}
          </span>
        </h3>
      </div>
      {issues.length ? (
        <div className="u-issues">
          {issues
            .slice(page * size, (page + 1) * size)
            .map(({ school, level, label, detail, tab, feature }) => (
              <div
                className="u-issue"
                key={school.schoolId + "-" + label}
                data-level={level}
              >
                <div>
                  <b>{school.name}</b> · {label}
                  <small>{detail}</small>
                </div>
                {school.schoolId && (!current || tab !== 3) && (
                  <button
                    className="usage-link"
                    type="button"
                    onClick={() =>
                      go({
                        tab,
                        schoolId: school.schoolId ?? undefined,
                        feature,
                      })
                    }
                  >
                    {tab === 2
                      ? "查看报告"
                      : tab === 3
                        ? "查看计量"
                        : "查看功能"}{" "}
                    →
                  </button>
                )}
              </div>
            ))}
        </div>
      ) : (
        <div className="u-blank">所选范围内暂无触发提醒的记录</div>
      )}
      <PageBar
        page={page}
        size={size}
        total={issues.length}
        onPage={setIndex}
      />
      <p className="usage-muted u-tip">
        同校同功能发送 ≥ 100 次且失败率 &gt; 5%，或该校成稿 ≥ 20
        份且正文规则回退占比 &gt; 15% 时提醒。额度预警、拦截和计量缺失单列。
      </p>
    </section>
  );
}

function Costs({
  data,
  go,
  issues,
  current,
}: {
  data: UsageOverview;
  go: Go;
  issues: Issue[];
  current?: string;
}) {
  const [page, setPage] = useState(0);
  const [bySchool, setSchool] = useState(true);
  const m = data.totals;
  const ordered = (bySchool ? [...data.schools] : [...data.features]).sort(
    (a, b) => (b.cost ?? -1) - (a.cost ?? -1) || b.calls - a.calls,
  );
  const size = 10;
  return (
    <>
      <div className="u-split u-summary-line">
        <span>
          <b>已计量费用 {cny(m.cost)}</b> ·{" "}
          {m.cost === null ? "用量未知" : n(m.tokens) + " Token"} · ¥
          {data.costPerMillion} / 百万 Token
        </span>
        <span>
          已计量 {n(m.calls - m.unmetered)} / {n(m.calls)} 次 · 缺失{" "}
          {n(m.unmetered)} 次
        </span>
        <span>
          额度预警 {n(m.quotaHits - m.rejected)} 次 · 发送前拦截 {n(m.rejected)}{" "}
          次
        </span>
      </div>
      <IssueList issues={issues} go={go} current={current} />
      <section className="usage-panel">
        <div className="u-split">
          <h3>资源消耗明细</h3>
          <div className="u-segment">
            {["按学校", "按功能"].map((v, i) => (
              <button
                type="button"
                key={v}
                aria-pressed={bySchool === !i}
                onClick={() => {
                  setSchool(!i);
                  setPage(0);
                }}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
        {!ordered.length ? (
          <div className="u-blank">暂无记录</div>
        ) : (
          <>
            <div className="usage-table-wrap">
              <table className="usage-table u-numbers">
                <thead>
                  <tr>
                    <th>{bySchool ? "学校" : "AI 功能"}</th>
                    <th>已发送</th>
                    <th>已计量 Token</th>
                    <th>用量缺失</th>
                    <th>预警 / 拦截</th>
                    <th>估算费用</th>
                    <th>费用占比</th>
                  </tr>
                </thead>
                <tbody>
                  {ordered.slice(page * size, (page + 1) * size).map((row) => {
                    const isSchool = "schoolId" in row;
                    const name = isSchool ? row.name : row.label;
                    return (
                      <tr
                        key={
                          isSchool
                            ? (row.schoolId ?? "unassigned")
                            : row.capability
                        }
                      >
                        <td>
                          {isSchool && !row.schoolId ? (
                            name
                          ) : (
                            <button
                              type="button"
                              className="usage-link"
                              onClick={() =>
                                go({
                                  tab: 1,
                                  schoolId: isSchool
                                    ? (row.schoolId ?? undefined)
                                    : current,
                                  feature: isSchool
                                    ? undefined
                                    : row.capability,
                                })
                              }
                            >
                              {name}
                            </button>
                          )}
                        </td>
                        <td>{n(row.calls)}</td>
                        <td>{row.cost === null ? "—" : n(row.tokens)}</td>
                        <td>{n(row.unmetered)}</td>
                        <td>
                          {n(row.quotaHits - row.rejected)} / {n(row.rejected)}
                        </td>
                        <td>
                          <strong>
                            <MeteredCost metric={row} />
                          </strong>
                        </td>
                        <td>
                          {m.cost && row.cost !== null
                            ? percent(row.cost, m.cost)
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PageBar
              page={page}
              onPage={setPage}
              size={size}
              total={ordered.length}
            />
          </>
        )}
        <p className="usage-muted u-tip">
          按平台当前统一费率估算，含已计量的失败请求和重试。实际费用以服务商账单为准。
        </p>
      </section>
    </>
  );
}

function Features({
  data,
  feature,
  onFeature,
  current,
  go,
}: {
  data: UsageOverview;
  feature: string;
  onFeature: (key: string) => void;
  current?: string;
  go: Go;
}) {
  const selected = data.features.find((f) => f.capability === feature);
  const m = selected ?? data.totals;
  return (
    <>
      <div className="u-split">
        <h2>{selected?.label ?? "全部 AI 功能"}</h2>
        <select
          className="u-select"
          aria-label="筛选 AI 功能"
          value={selected?.capability ?? ""}
          onChange={(e) => onFeature(e.target.value)}
        >
          <option value="">全部 AI 功能</option>
          {data.features.map((f) => (
            <option key={f.capability} value={f.capability}>
              {f.label}
            </option>
          ))}
        </select>
      </div>
      <div className="u-split u-summary-line">
        <span>
          已发送 <b>{n(m.calls)} 次</b> · 日均{" "}
          {(m.calls / m.daily.length).toFixed(1)} 次
        </span>
        <span>
          返回 {n(m.returned)} 次 · 失败 {n(m.failed)} 次 · 拦截 {n(m.rejected)}{" "}
          次
        </span>
        <span>
          返回率 <b>{percent(m.returned, m.calls)}</b> · P95 {duration(m.p95Ms)}{" "}
          · <MeteredCost metric={m} />
        </span>
      </div>
      <div className="usage-grid">
        <Trend key={feature} data={m} />
        <Failures data={m} />
      </div>
      <section className="usage-panel">
        <div className="u-split">
          <h3>全部功能对比</h3>
          <button
            type="button"
            className="usage-link"
            onClick={() => go({ tab: 2, schoolId: current })}
          >
            查看教学质量报告 →
          </button>
        </div>
        {!data.features.length ? (
          <div className="u-blank">当前范围内没有 AI 功能日志</div>
        ) : (
          <div className="usage-table-wrap">
            <table className="usage-table u-numbers">
              <thead>
                <tr>
                  <th>AI 功能</th>
                  <th>已发送</th>
                  <th>返回</th>
                  <th>失败</th>
                  <th>返回率</th>
                  <th>拦截</th>
                  <th>P95 耗时</th>
                  <th>估算费用</th>
                </tr>
              </thead>
              <tbody>
                {data.features.map((f) => (
                  <tr key={f.capability} data-current={selected === f}>
                    <td>
                      <button
                        type="button"
                        className="usage-link"
                        aria-pressed={selected === f}
                        onClick={() =>
                          onFeature(f === selected ? "" : f.capability)
                        }
                      >
                        {selected === f ? "✓ " : ""}
                        {f.label}
                      </button>
                    </td>
                    <td>{n(f.calls)}</td>
                    <td>{n(f.returned)}</td>
                    <td>{n(f.failed)}</td>
                    <td>{percent(f.returned, f.calls)}</td>
                    <td>{n(f.rejected)}</td>
                    <td>{duration(f.p95Ms)}</td>
                    <td>
                      <MeteredCost metric={f} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="usage-muted u-tip">
          点击功能名查看对应时段和失败原因。P95 表示 95%
          的已发送请求在该时长内结束。
        </p>
      </section>
    </>
  );
}

export function UsageAnalytics({
  tab,
  data,
  feature,
  onFeature,
  table,
  setTable,
  go,
  current,
}: {
  tab: number;
  data: UsageOverview;
  feature: string;
  onFeature: (key: string) => void;
  table: TableQuery;
  setTable: (t: TableQuery) => void;
  go: Go;
  current?: string;
}) {
  const { active, total, usingAI } = schoolActivity(data.schools);
  const m = data.totals;
  const issues = identifyIssues(data.schools);
  return (
    <>
      {data.quotaMode === "off" && (
        <p className="u-warning">
          当前 AI
          请求日志采集已关闭，统计仅包含已记录的请求。教学质量报告可单独查询。
        </p>
      )}
      {tab === 1 ? (
        <Features {...{ data, feature, onFeature, current, go }} />
      ) : tab === 3 ? (
        <Costs {...{ data, issues, current, go }} />
      ) : (
        <>
          <div className="usage-metrics">
            <UsageMetric
              label="期间活跃学校"
              value={active + " / " + total + " 所"}
              note={"其中 " + usingAI + " 所调用过 AI"}
            />
            <UsageMetric
              label="已发送请求"
              tone="blue"
              value={n(m.calls)}
              note={"另有 " + n(m.rejected) + " 次发送前拦截"}
            />
            <UsageMetric
              label="模型返回率"
              tone="green"
              value={percent(m.returned, m.calls)}
              note={n(m.returned) + " 次返回 · " + n(m.failed) + " 次失败"}
            />
            <UsageMetric
              label="估算费用"
              value={cny(m.cost)}
              note={
                m.unmetered
                  ? n(m.unmetered) + " 次缺少用量"
                  : "已计量 " + n(m.tokens) + " Token"
              }
            />
          </div>
          <Comparison {...{ table, setTable, issues, data, go, current }} />
        </>
      )}
      <div className="usage-muted u-footer">
        <span>
          数据更新于{" "}
          {new Date(data.generatedAt).toLocaleString("zh-CN", {
            timeZone: "Asia/Shanghai",
            hour12: false,
          })}{" "}
          · AI 日志通常保留 30 天
        </span>
      </div>
    </>
  );
}
