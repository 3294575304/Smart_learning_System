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
import { PageBar, cny, numberText as n, percent } from "./shared";

type Props = {
  data: UsageOverview;
  issues: Issue[];
  go: (dest: Destination) => void;
  table: TableQuery;
  setTable: (v: TableQuery) => void;
};
export function Comparison({ data, issues, go, table, setTable }: Props) {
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
  const marked = new Set(issues.map((i) => i.school.schoolId));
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
        <input
          className="u-select"
          type="search"
          placeholder="在表内搜索学校"
          aria-label="在表内搜索学校"
          value={table.term}
          onChange={(e) => update({ term: e.target.value })}
        />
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
          <option value="active">活跃账号从多到少</option>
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
          {data.schools.length ? "暂无匹配的学校" : "暂无接入学校"}
        </div>
      ) : !summary && !data.features.length ? (
        <div className="u-blank">该时段没有 AI 功能日志</div>
      ) : (
        <>
          <div className="usage-table-wrap">
            <table className="usage-table u-numbers u-matrix">
              <thead>
                <tr>
                  <th>学校</th>
                  {summary
                    ? [
                        "活跃账号",
                        "AI 调用",
                        "返回 / 失败",
                        "失败率",
                        "报告申请 / 成稿",
                        "估算费用",
                        "操作",
                      ].map((value) => <th key={value}>{value}</th>)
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
                      {marked.has(s.schoolId) && (
                        <span className="u-warn">有提醒</span>
                      )}
                    </td>
                    {summary ? (
                      <>
                        <td>{n(s.activeUsers)}</td>
                        <td>
                          <b>{n(s.calls)}</b>
                        </td>
                        <td>
                          {n(s.returned)} / {n(s.failed)}
                        </td>
                        <td>{percent(s.failed, s.calls)}</td>
                        <td>
                          {link(s, 2, n(s.reports) + " / " + n(s.drafted))}
                        </td>
                        <td>{cny(s.cost)}</td>
                        <td>{s.schoolId ? link(s, 2, "查看报告") : "—"}</td>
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
        表内搜索和排序仅影响此表。
        {showFailure
          ? "失败率下方显示失败次数 / 发送次数。"
          : "点击学校查看 AI 功能明细，点击报告数量追踪生成记录。"}
        未关联学校的记录单列。
      </p>
    </section>
  );
}
