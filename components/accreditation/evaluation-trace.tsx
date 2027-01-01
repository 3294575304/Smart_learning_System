"use client";
import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  FileText,
  GitBranch,
  History,
  LayoutGrid,
  Link2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Target,
} from "lucide-react";
import { newestFirst } from "@/services/accreditation/evaluation-cycles";
import type { Cycle, State } from "@/services/accreditation/schemas";
import {
  isChange,
  traceComparison,
  traceContext,
  traceDefault,
  traceFields,
  traceGroups,
  traceMatch,
  traceSide,
  traceStatus,
  traceText,
  type TraceEvent,
  type TraceRow,
} from "@/services/accreditation/evaluation-trace";
import {
  ChangeBadge,
  TraceChangeDialog,
  TraceEventDialog,
  TraceResults,
} from "./trace-dialogs";
import { useTraceQuery, traceDate } from "./use-trace-query";
import "./evaluation-trace.css";

const size = 6;
const icons = [LayoutGrid, FileText, Link2, SlidersHorizontal, Target];
function SymbolBox({ kind }: { kind: number }) {
  const Icon = icons[kind];
  return (
    <span className={"et-ico et-c" + kind}>
      <Icon aria-hidden size={18} />
    </span>
  );
}
function Item({
  kind,
  title,
  detail,
}: {
  kind: number;
  title: string;
  detail: string;
}) {
  return (
    <div className="et-item">
      <SymbolBox kind={kind} />
      <div className="min-w-0">
        <strong>{title}</strong>
        <span className="et-meta">{detail}</span>
      </div>
    </div>
  );
}
function Pager({
  total,
  page,
  setPage,
  unit,
}: {
  total: number;
  page: number;
  setPage: (page: number) => void;
  unit: string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  return (
    <div className="et-foot">
      <span role="status">
        共 {total} {unit}
        {pages > 1 && " · 第 " + page + " / " + pages + " 页"}
      </span>
      {pages > 1 && (
        <nav className="et-pages" aria-label="追溯分页">
          <button
            type="button"
            aria-label="上一页"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          {Array.from({ length: Math.min(pages, 5) }, (_, i) => start + i).map(
            (n) => (
              <button
                type="button"
                key={n}
                aria-current={n === page ? "page" : undefined}
                aria-label={"第 " + n + " 页"}
                onClick={() => setPage(n)}
              >
                {n}
              </button>
            ),
          )}
          <button
            type="button"
            aria-label="下一页"
            disabled={page === pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </nav>
      )}
    </div>
  );
}
function Find({
  text,
  log = false,
  onChange,
}: {
  text: string;
  log?: boolean;
  onChange: (val: string) => void;
}) {
  const placeholder = log
    ? "搜索操作、人员或依据"
    : "搜索毕业要求、指标点、课程或 OBJ";
  return (
    <label className="et-search">
      <Search size={15} aria-hidden />
      <input
        type="search"
        value={text}
        maxLength={100}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
function ActionButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      className="et-link"
    >
      详情
      <ChevronRight size={14} aria-hidden />
    </button>
  );
}
function Empty({
  clear,
  children,
}: {
  clear?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div role="status" className="et-empty">
      {children}
      {clear && (
        <button type="button" className="et-btn" onClick={clear}>
          清除筛选
        </button>
      )}
    </div>
  );
}
function TableHead({ titles, cols }: { titles: string[]; cols: number[] }) {
  return (
    <>
      <colgroup>
        {cols.map((w, i) => (
          <col key={i} style={{ width: w + "%" }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {titles.map((v, i) => (
            <th key={i} scope="col">
              {v}
            </th>
          ))}
        </tr>
      </thead>
    </>
  );
}
type BoardProps = {
  state: State;
  selected: string;
  busy: boolean;
  workspaceId?: string;
  onResults: (target: string, base?: string) => void;
};
type Props = { cycles: Cycle[]; events: TraceEvent[]; workspaceId?: string };
function EventList({ events, cycles, workspaceId }: Props) {
  const [scope, setScope] = useState(""),
    [action, setAction] = useState(""),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const [opened, setOpened] = useState<TraceEvent>();
  const options = new Map(events.map((e) => [e.action, e.label]));
  const batches = new Map(cycles.map((c) => [c.id, c]));
  const filtered = useMemo(() => {
    const term = search.normalize("NFKC").toLowerCase().trim();
    return events.filter(
      (e) =>
        (!scope || (e.cycleId ?? "unscoped") === scope) &&
        (!action || e.action === action) &&
        (!term ||
          [
            e.subject,
            e.label,
            e.actor,
            e.reason,
            e.action,
            traceDate(e.time),
          ].some((v) => v.normalize("NFKC").toLowerCase().includes(term))),
    );
  }, [scope, action, search, events]);
  const active = Math.min(page, Math.max(1, Math.ceil(filtered.length / size)));
  function clear() {
    setScope("");
    setAction("");
    setSearch("");
    setPage(1);
  }
  return (
    <>
      <div className="et-tools">
        <div className="et-logpick">
          <select
            aria-label="操作批次"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部批次</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {events.some((e) => !e.cycleId) && (
              <option value="unscoped">未标注批次</option>
            )}
          </select>
          <select
            aria-label="操作类型"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
          >
            <option value="">全部操作</option>
            {Array.from(options, ([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Find
          log
          text={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
        />
      </div>
      {!filtered.length ? (
        <Empty clear={events.length ? clear : undefined}>
          {events.length ? "暂无匹配的操作记录" : "该专业暂无操作记录"}
        </Empty>
      ) : (
        <>
          <div className="et-list">
            <table aria-label="操作记录">
              <TableHead
                titles={[
                  "操作事项",
                  "操作人",
                  "操作时间（北京时间）",
                  "评价批次",
                  "操作",
                ]}
                cols={[35, 15, 23, 16, 11]}
              />
              <tbody>
                {filtered.slice((active - 1) * size, active * size).map((e) => {
                  const subject = e.subject || e.reason || "未记录操作依据";
                  return (
                    <tr key={e.id} onClick={() => setOpened(e)}>
                      <td>
                        <Item title={e.label} detail={subject} kind={0} />
                      </td>
                      <td data-small="操作人">{e.actor}</td>
                      <td data-small="操作时间">{traceDate(e.time)}</td>
                      <td>
                        <span className="et-batch">
                          {e.cycleId
                            ? (batches.get(e.cycleId)?.name ?? "历史批次")
                            : "未标注批次"}
                        </span>
                      </td>
                      <td>
                        <ActionButton label={"查看" + e.label + "记录"} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager
            total={filtered.length}
            unit="条记录"
            page={active}
            setPage={setPage}
          />
        </>
      )}
      {opened && (
        <TraceEventDialog
          workspaceId={workspaceId}
          event={opened}
          cycle={batches.get(opened.cycleId ?? "")}
          onClose={() => setOpened(undefined)}
        />
      )}
    </>
  );
}

function ChangeTable({
  rows,
  events,
  workspaceId,
  base,
  target,
}: {
  rows: TraceRow[];
  events: TraceEvent[];
  workspaceId?: string;
  base: Cycle;
  target: Cycle;
}) {
  const [only, setOnly] = useState(true),
    [category, setCategory] = useState(0),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1);
  const [opened, setOpened] = useState<TraceRow>();
  const visible = useMemo(
    () => (only ? rows.filter(isChange) : rows),
    [only, rows],
  );
  const counts = traceGroups.map((_, i) =>
    i
      ? visible.filter((r) => traceFields[r.field] === i).length
      : visible.length,
  );
  const filtered = useMemo(
    () =>
      visible.filter(
        (r) =>
          (!category || traceFields[r.field] === category) &&
          traceMatch(r, search),
      ),
    [visible, category, search],
  );
  const incomplete = rows.filter(
    (r) => r.status === "待核对" || r.status === "资料不全",
  ).length;
  const active = Math.min(page, Math.max(1, Math.ceil(filtered.length / size)));
  const clear = () => {
    setPage(1);
    setSearch("");
    setCategory(0);
    setOnly(false);
  };
  return (
    <>
      <div className="et-types" role="group" aria-label="按变更类型筛选">
        {traceGroups.map((label, i) => (
          <button
            type="button"
            key={label}
            className="et-type"
            aria-pressed={category === i}
            onClick={() => {
              setCategory(i);
              setPage(1);
            }}
          >
            <SymbolBox kind={i} />
            <span>
              {i === 0 && !only ? "全部项目" : label}
              <b>{counts[i]}</b>
            </span>
          </button>
        ))}
      </div>
      <div className="et-tools">
        <Find
          text={search}
          onChange={(term) => {
            setSearch(term);
            setPage(1);
          }}
        />
        <label className="et-only">
          <input
            type="checkbox"
            checked={only}
            onChange={(e) => {
              setOnly(e.target.checked);
              setPage(1);
            }}
          />
          只看变化
        </label>
      </div>
      {incomplete > 0 && only && (
        <div className="mb-3 flex flex-wrap items-center gap-1 text-xs text-amber-800">
          另有 {incomplete} 项资料不全或对应关系待核对，未计入变化。{" "}
          <button className="et-link" type="button" onClick={clear}>
            查看全部项目
          </button>
        </div>
      )}
      {!filtered.length ? (
        <Empty clear={clear}>
          {only && !search && !category
            ? "未发现可确认的变更"
            : "暂无匹配的对比项目"}
        </Empty>
      ) : (
        <>
          <div className="et-list">
            <table aria-label="评价数据变更">
              <TableHead
                cols={[32, 19, 19, 19, 11]}
                titles={[
                  "对比项目",
                  "基准 · " + base.name,
                  "对照 · " + target.name,
                  "变化",
                  "操作",
                ]}
              />
              <tbody>
                {filtered
                  .slice((active - 1) * size, active * size)
                  .map((r, i) => (
                    <tr key={i} onClick={() => setOpened(r)}>
                      <td>
                        <Item
                          kind={traceFields[r.field]}
                          title={r.title}
                          detail={traceContext(r)}
                        />
                      </td>
                      <td data-small={base.name}>
                        {traceText(r.field, r.left)}
                      </td>
                      <td data-small={target.name} className="et-value">
                        {traceText(r.field, r.right)}
                      </td>
                      <td>
                        <ChangeBadge row={r} />
                      </td>
                      <td>
                        <ActionButton label={"查看" + r.title + "详情"} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pager
            total={filtered.length}
            page={active}
            setPage={setPage}
            unit={only ? "项变更" : "个项目"}
          />
        </>
      )}
      {opened && (
        <TraceChangeDialog
          row={opened}
          base={base}
          target={target}
          events={events}
          workspaceId={workspaceId}
          onClose={() => setOpened(undefined)}
        />
      )}
    </>
  );
}

export function EvaluationTrace({
  state,
  selected,
  workspaceId,
  onResults,
  busy,
}: BoardProps) {
  const cycles = useMemo(
    () => [...state.cycles].sort(newestFirst),
    [state.cycles],
  );
  const [pair, setPair] = useState(() => traceDefault(cycles, selected));
  const [log, setLog] = useState(cycles.length < 2);
  const [summary, setSummary] = useState(false);
  const req = useTraceQuery(
    workspaceId ? new URLSearchParams({ workspaceId }).toString() : "",
    state,
  );
  const events = req.data?.events ?? [];
  const target = cycles.find((c) => c.id === pair.target) ?? cycles[0];
  const base =
    cycles.find((c) => c.id === pair.base && c !== target) ??
    cycles.find((c) => c !== target);
  const comparison = useMemo(() => {
    if (!base || !target) return null;
    try {
      const unavailable = [base, target].filter((c) => !traceSide(state, c));
      if (unavailable.length)
        return {
          message:
            unavailable.map((c) => c.name).join("、") +
            " 没有完整的方案快照或尚未上传培养方案，无法核对支撑关系、权重和 OBJ 映射。",
        };
      return { rows: traceComparison(state, base, target) };
    } catch {
      return {
        message: "该批次的历史方案格式无法解析，请核对原始材料或选择其他批次。",
      };
    }
  }, [base, target, state]);
  function otherPair() {
    const available = cycles.filter((c) => {
      try {
        return !!traceSide(state, c);
      } catch {
        return false;
      }
    });
    if (available.length < 2) return null;
    const next = available.find((c) => c === target) ?? available[0];
    const prev =
      available.find((c) => c === base && c !== next) ??
      available.find((c) => c !== next);
    return prev ? { base: prev.id, target: next.id } : null;
  }
  if (!target) return <Empty>还没有可追溯的评价批次。</Empty>;
  const options = (other: string) =>
    cycles.map((c) => (
      <option value={c.id} key={c.id} disabled={c.id === other}>
        {c.name} · {traceStatus(c)}
      </option>
    ));
  const available = comparison?.message ? otherPair() : null;
  return (
    <section className="evaluation-trace" aria-label="评价追溯工作区">
      <div className="et-menu">
        <div role="group" aria-label="评价追溯栏目切换">
          <button type="button" aria-pressed={log} onClick={() => setLog(true)}>
            <History size={16} />
            操作记录{req.data && <span>{events.length}</span>}
          </button>
          <button
            type="button"
            aria-pressed={!log}
            onClick={() => setLog(false)}
          >
            <GitBranch size={16} />
            评价数据变更
          </button>
        </div>
        <button
          type="button"
          aria-haspopup="dialog"
          className="et-btn"
          disabled={busy}
          onClick={() => setSummary(true)}
        >
          <ChartColumn size={15} />
          历届评价结果
          <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="et-pad">
        {req.error && (
          <p
            className="mb-3 flex items-center gap-3 text-sm text-amber-800"
            role="alert"
          >
            {req.error}
            <button type="button" className="et-btn" onClick={req.retry}>
              重试
            </button>
          </p>
        )}
        <div hidden={!log}>
          {req.loading ? (
            <p role="status" className="et-empty">
              正在读取操作记录…
            </p>
          ) : req.data ? (
            <EventList
              events={events}
              workspaceId={workspaceId}
              cycles={cycles}
            />
          ) : !workspaceId ? (
            <Empty>预览环境不读取正式操作记录。</Empty>
          ) : null}
        </div>
        <div hidden={log}>
          {!base || !comparison ? (
            <Empty>
              至少需要两个评价批次才能对比。已有批次可在操作记录中追溯。
            </Empty>
          ) : (
            <>
              <div className="et-pick">
                <label>
                  基准批次
                  <select
                    value={base.id}
                    disabled={busy}
                    onChange={(e) =>
                      setPair({ base: e.target.value, target: target.id })
                    }
                  >
                    {options(target.id)}
                  </select>
                </label>
                <button
                  className="et-swap"
                  type="button"
                  aria-label="交换基准和对照批次"
                  disabled={busy}
                  onClick={() => setPair({ base: target.id, target: base.id })}
                >
                  <ArrowLeftRight size={16} />
                </button>
                <label>
                  对照批次
                  <select
                    value={target.id}
                    disabled={busy}
                    onChange={(e) =>
                      setPair({ base: base.id, target: e.target.value })
                    }
                  >
                    {options(base.id)}
                  </select>
                </label>
                {comparison.rows && (
                  <span className="et-ok">
                    <ShieldCheck size={16} />
                    两版方案资料齐全
                  </span>
                )}
              </div>
              {comparison.rows ? (
                <ChangeTable
                  key={JSON.stringify([base.id, target.id])}
                  rows={comparison.rows}
                  base={base}
                  target={target}
                  events={events}
                  workspaceId={workspaceId}
                />
              ) : (
                <Empty>
                  {comparison.message}
                  {available && (
                    <button
                      type="button"
                      className="et-btn"
                      onClick={() => setPair(available)}
                    >
                      改用有方案的批次
                    </button>
                  )}
                </Empty>
              )}
            </>
          )}
        </div>
      </div>
      {summary && (
        <TraceResults
          target={target}
          base={base}
          state={state}
          onClose={() => setSummary(false)}
          open={() => {
            setSummary(false);
            onResults(target.id, base?.id);
          }}
        />
      )}
    </section>
  );
}
