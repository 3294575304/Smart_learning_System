import type {
  UsageOverview,
  UsageSchool,
} from "@/services/super-admin/usage-overview-types";
import {
  visibleSchools,
  type Issue,
  type Destination,
  type TableQuery,
} from "./model";
import { PageBar, MeteredCost, numberText as n, percent } from "./shared";

const summaryHeaders = [
  "审计活跃账号",
  "已发送",
  "返回 / 失败",
  "模型返回率",
  "报告申请 / 成稿",
  "估算费用",
] as const;
type Props = {
  data: UsageOverview;
  current?: string;
  issues: Issue[];
  go: (dest: Destination) => void;
  table: TableQuery;
  setTable: (v: TableQuery) => void;
};
export function Comparison({
  data,
  issues,
  go,
  table,
  setTable,
  current,
}: Props) {
  const results = visibleSchools(data.schools, issues, table);
  const summary = table.mode === "summary";
  const showFailure = table.mode === "failure";
  const page = Math.min(
    table.page,
    Math.max(0, Math.ceil(results.length / table.size) - 1),
  );
  const rows = results.slice(page * table.size, (page + 1) * table.size);
  const update = (changes: Partial<TableQuery>) =>
    setTable({ ...table, page: 0, ...changes });
  const alerts = new Map(
    issues
      .slice()
      .reverse()
      .map((i) => [i.school.schoolId, i.label]),
  );
  const peak = results.reduce((v, x) => Math.max(v, x.calls), 0);
  function link(s: UsageSchool, tab: number, text: string, feature?: string) {
    const id = s.schoolId;
    return id ? (
      <button
        type="button"
        className="usage-link"
        onClick={() => go({ tab, schoolId: id, feature })}
      >
        {text}
      </button>
    ) : (
      text
    );
  }
  return (
    <section className="usage-panel">
      <div className="u-split">
        <h3>学校使用明细</h3>
        <div className="u-segment">
          {[
            ["summary", "学校汇总"],
            ["calls", "功能调用量"],
            ["failure", "功能失败率"],
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={table.mode === mode}
              onClick={() => setTable({ ...table, mode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="u-list-tools">
        <button
          type="button"
          className="usage-link u-issues-link"
          onClick={() => go({ tab: 3, schoolId: current })}
        >
          使用提醒 {issues.length} 项 →
        </button>
        <select
          className="u-select"
          aria-label="学校状态"
          value={table.status}
          onChange={(e) => update({ status: e.target.value })}
        >
          <option value="all">全部状态</option>
          <option value="alerts">有提醒</option>
          <option value="used">有 AI 调用</option>
          <option value="idle">无 AI 调用</option>
        </select>
        <select
          className="u-select"
          aria-label="排序"
          value={table.sort}
          onChange={(e) => update({ sort: e.target.value })}
        >
          <option value="calls">调用量从高到低</option>
          <option value="active">审计活跃账号从多到少</option>
          <option value="cost">费用从高到低</option>
          <option value="failure">失败率从高到低</option>
          <option value="reports">报告申请从多到少</option>
        </select>
        <select
          className="u-select"
          aria-label="每页显示"
          value={table.size}
          onChange={(e) => update({ size: Number(e.target.value) })}
        >
          {[10, 20, 50].map((k) => (
            <option key={k} value={k}>
              每页 {k} 行
            </option>
          ))}
        </select>
      </div>
      {!rows.length ? (
        <div className="u-blank">
          {data.schools.length ? "暂无匹配的学校" : "暂无登记学校"}
        </div>
      ) : !summary && !data.features.length ? (
        <div className="u-blank">该时段没有 AI 功能日志</div>
      ) : (
        <>
          <div className="usage-table-wrap">
            <table
              className="usage-table u-numbers u-matrix"
              data-summary={summary}
            >
              <thead>
                <tr>
                  <th>学校</th>
                  {summary
                    ? summaryHeaders.map((value) => (
                        <th key={value}>{value}</th>
                      ))
                    : data.features.map((f) => (
                        <th key={f.capability}>{f.label}</th>
                      ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.schoolId ?? "none"}>
                    <td>
                      {link(s, 1, s.name)}
                      {alerts.has(s.schoolId) ? (
                        <small className="u-school-alert">
                          {alerts.get(s.schoolId)}
                        </small>
                      ) : (
                        <small className="usage-muted">
                          {!s.schoolId
                            ? "单列，不计入学校数"
                            : s.calls
                              ? "有 AI 调用"
                              : s.reports
                                ? "有报告申请"
                                : s.activeUsers
                                  ? "仅有账号活动"
                                  : "暂无活动"}
                        </small>
                      )}
                    </td>
                    {summary ? (
                      <>
                        <td data-label={summaryHeaders[0]}>
                          {n(s.activeUsers)}
                        </td>
                        <td data-label={summaryHeaders[1]}>
                          <span className="u-volume">
                            {peak > 0 && (
                              <span aria-hidden className="u-track">
                                <i
                                  style={{
                                    width: (s.calls / peak) * 100 + "%",
                                  }}
                                />
                              </span>
                            )}
                            <b>{n(s.calls)}</b>
                          </span>
                        </td>
                        <td data-label={summaryHeaders[2]}>
                          {n(s.returned)} / {n(s.failed)}
                        </td>
                        <td
                          data-label={summaryHeaders[3]}
                          className={
                            s.calls >= 100 && s.failed * 20 > s.calls
                              ? "u-danger"
                              : ""
                          }
                        >
                          {percent(s.returned, s.calls)}
                        </td>
                        <td data-label={summaryHeaders[4]}>
                          {link(s, 2, n(s.reports) + " / " + n(s.drafted))}
                        </td>
                        <td data-label={summaryHeaders[5]}>
                          <MeteredCost metric={s} />
                        </td>
                      </>
                    ) : (
                      data.features.map((f) => {
                        const metric = s.features.find(
                          (x) => x.capability === f.capability,
                        );
                        return (
                          <td
                            key={f.capability}
                            data-warn={
                              metric &&
                              metric.calls >= 100 &&
                              metric.failed * 20 > metric.calls
                            }
                          >
                            {metric?.calls
                              ? link(
                                  s,
                                  1,
                                  showFailure
                                    ? percent(metric.failed, metric.calls)
                                    : n(metric.calls),
                                  f.capability,
                                )
                              : showFailure
                                ? "—"
                                : "0"}
                            {showFailure && !!metric?.calls && (
                              <small>
                                {metric.failed} / {metric.calls}
                              </small>
                            )}
                          </td>
                        );
                      })
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PageBar
            total={results.length}
            page={page}
            onPage={(page) => update({ page })}
            size={table.size}
            unit="行"
          />
        </>
      )}
      <p className="usage-muted u-tip">
        状态和排序仅影响此表。
        {showFailure
          ? "失败率下方显示失败次数 / 发送次数。"
          : "点击学校查看 AI 功能明细，点击报告数量追踪生成记录。"}
        未关联记录计入总用量，单独列示。
        {data.totals.unmetered > 0 ? " * 仅含已计量费用。" : ""}
      </p>
    </section>
  );
}
