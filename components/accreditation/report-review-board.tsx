"use client";
import { CorrectionMarker } from "./correction-list";

import { useEffect, useMemo, useRef } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  List,
  LocateFixed,
  Pencil,
  Plus,
  Save,
  Search,
  Table2,
  Trash2,
} from "lucide-react";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import type { BatchReportItem } from "@/services/accreditation/report-aliases";
import {
  filterReports,
  matrixGoals,
  reportReviewRows,
  validAttainment,
  type ReportSelection,
  type ReviewCourse,
  type ReportFilter,
} from "@/services/accreditation/report-review";

interface Props {
  plan: Plan;
  cycle: Cycle;
  drafts: BatchReportItem[];
  enteredOnly?: boolean;
  selection: ReportSelection;
  select: (selection: ReportSelection) => void;
  locked: boolean;
  busy: boolean;
  saving: boolean;
  onEdit: (row: ReviewCourse, goalId?: string) => void;
  match: (draft: BatchReportItem, course: string) => void;
  discard: (rows: BatchReportItem[]) => void;
  save: (item?: BatchReportItem) => void;
  source: () => void;
}
const labels: Record<ReportFilter, string> = {
  all: "全部",
  missing: "待补录",
  pending: "待保存",
  done: "已保存",
  source: "待同步",
  review: "待核对",
  optional: "选填",
};
const pageSize = 8;
function Status({ row }: { row: ReviewCourse }) {
  const status = labels[row.status];
  const Icon =
    status === "已保存" ? Check : status === "待保存" ? Clock3 : CircleAlert;
  return (
    <span className="or-badge" data-state={status}>
      {row.status !== "optional" && <Icon />}
      {status}
    </span>
  );
}
function Value({ value }: { value: number | undefined }) {
  return validAttainment(value) ? (
    <span className="or-value">{value.toFixed(4)}</span>
  ) : (
    <span className="or-none">{value === undefined ? "—" : "缺失"}</span>
  );
}
function editable(row: ReviewCourse, locked: boolean) {
  return (
    !locked &&
    !!row.course &&
    !row.bound &&
    !row.draft?.mergeIssue &&
    !row.duplicate
  );
}

export function ReportReviewBoard(props: Props) {
  const {
    plan,
    cycle,
    drafts,
    enteredOnly = false,
    selection,
    select,
    locked,
    busy,
    saving,
    onEdit,
    discard,
    save,
    source,
  } = props;
  const rows = useMemo(() => {
    const all = reportReviewRows(plan, cycle, drafts);
    return enteredOnly
      ? all.filter((row) => row.draft || cycle.submitted[row.name])
      : all;
  }, [plan, cycle, drafts, enteredOnly]);
  const { items, index, counts, selected } = filterReports(rows, selection);
  const missing = rows.filter((r) => r.status === "missing");
  const single = selection.layout === "single";
  const lookup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const selectRow = (row: ReviewCourse) =>
    select({ ...selection, key: row.key });
  function locate(edit = false) {
    const next = missing[0];
    if (!next) return;
    select({
      layout: edit ? selection.layout : "single",
      filter: next.status,
      query: "",
      key: next.key,
    });
    if (edit)
      onEdit(next, next.objectives.find((o) => !validAttainment(o.score))?.id);
  }
  useEffect(() => {
    const list = lookup.current;
    const active = list?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!list || !active) return;
    const offset =
      active.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (offset < 0 || offset + active.offsetHeight > list.clientHeight) {
      const first = list.children[Math.max(0, index - 3)] as HTMLElement;
      const targetTop =
        first.getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTop += Math.max(
        targetTop - 8,
        offset + active.offsetHeight - list.clientHeight + 4,
      );
    }
  }, [selected?.key, single, index, items.length]);

  const navigation = (
    <div className="or-move">
      <button
        type="button"
        disabled={!index}
        onClick={() => selectRow(items[index - 1])}
      >
        <ChevronLeft />
        上一门
      </button>
      <span aria-live="polite">
        {index + 1} / {items.length}
      </span>
      <button
        type="button"
        disabled={index + 1 >= items.length}
        onClick={() => selectRow(items[index + 1])}
      >
        下一门
        <ChevronRight />
      </button>
    </div>
  );
  return (
    <section
      id="course-report-details"
      className="obj-review"
      aria-label="课程目标达成值"
    >
      <div className="or-toolbar">
        <div role="group" aria-label="按报告状态筛选" className="or-filters">
          {(Object.keys(labels) as ReportFilter[]).map((f) =>
            (f === "source" ||
              f === "review" ||
              f === "optional" ||
              (enteredOnly && f === "missing")) &&
            !counts[f] &&
            selection.filter !== f ? null : (
              <button
                type="button"
                key={f}
                aria-pressed={selection.filter === f}
                disabled={!counts[f] && f !== "all" && f !== selection.filter}
                onClick={() => select({ ...selection, filter: f, key: "" })}
              >
                {labels[f]}
                <span>{counts[f]}</span>
              </button>
            ),
          )}
        </div>
        <div className="or-tools">
          <label className="workspace-search-field">
            <Search />
            <input
              ref={search}
              type="search"
              maxLength={100}
              placeholder="搜索课程名称"
              aria-label="搜索课程名称"
              value={selection.query}
              onChange={(e) =>
                select({ ...selection, query: e.target.value, key: "" })
              }
            />
          </label>
          <div role="group" aria-label="OBJ 查看方式" className="or-layout">
            <button
              type="button"
              aria-pressed={single}
              onClick={() => select({ ...selection, layout: "single" })}
            >
              <List />
              逐门核对
            </button>
            <button
              type="button"
              aria-pressed={!single}
              onClick={() => select({ ...selection, layout: "matrix" })}
            >
              <Table2 />
              课程矩阵
            </button>
          </div>
        </div>
      </div>
      {!selected ? (
        <div className="or-empty" role="status">
          <Search /> 未找到符合条件的课程
          <button
            type="button"
            onClick={() => {
              select({ ...selection, filter: "all", key: "", query: "" });
              search.current?.focus();
            }}
          >
            清除筛选
          </button>
        </div>
      ) : single ? (
        <div className="or-split">
          <aside aria-label="课程目录">
            <div className="or-cap">
              <span>课程目录</span>
              <span>{items.length} 门</span>
            </div>
            <div className="or-scroll" ref={lookup}>
              {items.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  aria-pressed={row.key === selected.key}
                  onClick={() => selectRow(row)}
                >
                  <span>
                    {row.name}
                    {row.duplicate && <small>{row.draft?.fileName}</small>}
                  </span>
                  {row.status === "done" ? (
                    <span className="or-ok">
                      <Check />
                      {row.objectives.length}/{row.objectives.length}
                    </span>
                  ) : (
                    <Status row={row} />
                  )}
                </button>
              ))}
            </div>
            {navigation}
          </aside>
          <div className="or-phone">
            <select
              aria-label="选择课程"
              value={selected.key}
              onChange={(e) => select({ ...selection, key: e.target.value })}
            >
              {items.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name}
                  {r.duplicate ? " · " + r.draft?.fileName : ""}
                </option>
              ))}
            </select>
            {navigation}
          </div>
          <ReportDetail {...props} row={selected} />
        </div>
      ) : (
        <Matrix
          rows={items}
          index={index}
          selectRow={selectRow}
          locked={locked}
          busy={busy}
          source={source}
          edit={onEdit}
          details={(row) =>
            select({ ...selection, key: row.key, layout: "single" })
          }
        />
      )}
      {(!locked || drafts.length > 0) && (
        <footer>
          <div id="report-save-summary" role="status">
            {drafts.length > 0 ? (
              <>
                <Clock3 />
                {drafts.length} 份更改待保存
                {!!missing.length && (
                  <span>· 还有 {missing.length} 门待补录</span>
                )}
              </>
            ) : missing.length ? (
              <>
                <CircleAlert />
                {missing.length} 门课程待补录
              </>
            ) : enteredOnly ? (
              <>
                <Check /> 已保存 {rows.length} 门课程的达成值
              </>
            ) : rows.some((r) => r.status === "source") ? (
              "请核对平台数据来源"
            ) : (
              <>
                <Check />
                支撑课程的 OBJ 达成值已保存，可进入第四步
              </>
            )}
          </div>
          <div className="or-actions">
            {!!missing.length && !locked && (
              <>
                <button type="button" disabled={busy} onClick={() => locate()}>
                  <LocateFixed />
                  定位待补录
                </button>
                {!drafts.length && (
                  <button
                    type="button"
                    className="or-primary"
                    disabled={busy}
                    onClick={() => locate(true)}
                  >
                    <Plus />
                    补录达成值
                  </button>
                )}
              </>
            )}
            {!!drafts.length && !locked && (
              <>
                <button
                  type="button"
                  className="or-remove"
                  disabled={busy}
                  onClick={() => discard(drafts)}
                >
                  <Trash2 />
                  清空待保存列表
                </button>
                <button
                  type="button"
                  className="or-primary"
                  aria-describedby="report-save-summary"
                  disabled={busy}
                  onClick={() => save()}
                >
                  <Save />
                  {saving ? "保存中…" : "保存更改（" + drafts.length + "）"}
                </button>
              </>
            )}
          </div>
        </footer>
      )}
    </section>
  );
}

function ReportDetail({
  row,
  locked,
  busy,
  plan,
  match,
  discard,
  save,
  drafts,
  onEdit,
  source,
  cycle,
}: Props & { row: ReviewCourse }) {
  const { draft, name, bound, duplicate, objectives } = row;
  const canEdit = editable(row, locked);
  const manual = draft?.localId.startsWith("manual-");
  return (
    <div
      className="or-detail"
      id={draft ? "report-row-" + draft.localId : "report-course-" + name}
    >
      <div className="or-title" aria-live="polite">
        <h3>{name}</h3>
        <Status row={row} />
        {canEdit && (
          <button type="button" disabled={busy} onClick={() => onEdit(row)}>
            <Pencil />
            {row.incomplete || row.status === "missing" ? "补录" : "编辑"}
          </button>
        )}
      </div>
      <CorrectionMarker step={3} course={name}/>
      {draft && !manual && (
        <div className="or-match">
          <span>{draft.detectedCourseName || draft.fileName}</span>
          <label>
            匹配课程
            <select
              aria-label="匹配课程"
              disabled={locked || busy || !!draft.sources}
              value={draft.matchedCourse}
              onChange={(e) => match(draft, e.target.value)}
            >
              <option value="">请选择对应课程</option>
              {plan.courses.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {draft?.mergeIssue && <p className="or-warning">{draft.mergeIssue}</p>}
      {duplicate && !draft?.mergeIssue && (
        <div className="or-warning">
          同一课程有多份报告，请核对后保留一份。
          {!locked && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                discard(
                  drafts.filter(
                    (d) =>
                      d.matchedCourse === name && d.localId !== draft?.localId,
                  ),
                )
              }
            >
              保留这条
            </button>
          )}
        </div>
      )}
      <div className="or-panel">
        <div className="or-cap">
          <span>课程目标</span>
          <span>达成值</span>
        </div>
        {objectives.map((o, i) => (
          <div key={o.id + "-" + i} className="or-obj">
            <strong>{o.id}</strong>
            {!validAttainment(o.score) && canEdit ? (
              <button
                type="button"
                className="or-fill"
                disabled={busy}
                onClick={() => onEdit(row, o.id)}
                aria-label={"补录 " + o.id}
              >
                <Plus />
                补录
              </button>
            ) : (
              <Value value={o.score} />
            )}
          </div>
        ))}
        {!objectives.length && (
          <div className="or-obj">
            暂无课程目标
            {canEdit && (
              <button type="button" disabled={busy} onClick={() => onEdit(row)}>
                添加 OBJ
              </button>
            )}
          </div>
        )}
      </div>
      {draft ? (
        <div className="or-info">
          <FileText />
          {draft.fileName}
        </div>
      ) : cycle.submitted[name] ? (
        <div className="or-info">
          <Check />
          已报送 ·{" "}
          {new Date(cycle.submitted[name]!).toLocaleString("zh-CN", {
            timeZone: "Asia/Shanghai",
            hour12: false,
          })}
        </div>
      ) : null}
      <div className="or-actions">
        {bound ? (
          <>
            <span className="or-info">平台正式成绩 · 只读</span>
            <button type="button" disabled={busy} onClick={source}>
              核对来源
            </button>
          </>
        ) : locked ? (
          <span className="or-info">当前批次只读</span>
        ) : null}
        {draft && !locked && (
          <>
            <button
              type="button"
              className="or-remove"
              disabled={busy}
              onClick={() => discard([draft])}
            >
              <Trash2 />
              移除该条
            </button>
            {canEdit && (
              <button
                type="button"
                className="or-line"
                disabled={busy}
                onClick={() => save(draft)}
              >
                <Save />
                保存本门
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
function Matrix({
  rows,
  index,
  selectRow,
  locked,
  busy,
  source,
  edit,
  details,
}: {
  rows: ReviewCourse[];
  index: number;
  selectRow: (row: ReviewCourse) => void;
  locked: boolean;
  busy: boolean;
  source: Props["source"];
  edit: Props["onEdit"];
  details: (row: ReviewCourse) => void;
}) {
  const ids = matrixGoals(rows);
  const page = Math.floor(index / pageSize);
  const start = page * pageSize;
  const pages = Math.ceil(rows.length / pageSize);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [page]);
  const offset = Math.min(Math.max(page - 2, 0), Math.max(0, pages - 5));
  return (
    <div className="or-matrix">
      <div className="or-table-wrap" ref={scroll}>
        <table
          aria-label="课程 OBJ 达成值矩阵"
          style={{
            minWidth: `var(--or-table-min, ${330 + ids.length * 94}px)`,
          }}
        >
          <thead>
            <tr>
              <th scope="col">课程名称</th>
              {ids.map((id) => (
                <th scope="col" key={id}>
                  {id}
                </th>
              ))}
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + pageSize).map((r) => {
              const values = new Map(
                r.objectives.map((obj) => [obj.id, obj.score]),
              );
              const canEdit = editable(r, locked);
              return (
                <tr key={r.key}>
                  <th scope="row">
                    {r.name}
                    {r.draft && <small>{r.draft.fileName}</small>}
                  </th>
                  {ids.map((id) => {
                    const v = values.get(id);
                    return (
                      <td
                        key={id}
                        data-obj={id}
                        data-absent={v === undefined || undefined}
                      >
                        {v !== undefined && !validAttainment(v) && canEdit ? (
                          <button
                            type="button"
                            disabled={busy}
                            className="or-fill"
                            aria-label={"补录 " + r.name + " " + id}
                            onClick={() => edit(r, id)}
                          >
                            补录
                          </button>
                        ) : (
                          <Value value={v} />
                        )}
                      </td>
                    );
                  })}
                  <td>
                    <Status row={r} />
                  </td>
                  <td>
                    <div className="or-options">
                      {canEdit && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => edit(r)}
                        >
                          {r.status === "missing" || r.status === "optional"
                            ? "补录"
                            : "编辑"}
                        </button>
                      )}
                      {r.draft ? (
                        <button type="button" onClick={() => details(r)}>
                          核对
                        </button>
                      ) : r.bound ? (
                        <button type="button" onClick={source} disabled={busy}>
                          核对来源
                        </button>
                      ) : locked ? (
                        "只读"
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="or-pages">
        <span>
          第 {start + 1}–{Math.min(start + pageSize, rows.length)} 门，共{" "}
          {rows.length} 门<span className="or-legend">　— 无此目标</span>
        </span>
        <nav aria-label="课程矩阵翻页">
          <button
            type="button"
            disabled={!page}
            aria-label="上一页"
            onClick={() => selectRow(rows[start - pageSize])}
          >
            <ChevronLeft />
          </button>
          {Array.from({ length: Math.min(pages, 5) }, (_, i) => offset + i).map(
            (p) => (
              <button
                key={p}
                type="button"
                aria-current={page === p ? "page" : undefined}
                onClick={() => selectRow(rows[p * pageSize])}
              >
                {p + 1}
              </button>
            ),
          )}
          <button
            type="button"
            disabled={page + 1 === pages}
            aria-label="下一页"
            onClick={() => selectRow(rows[start + pageSize])}
          >
            <ChevronRight />
          </button>
        </nav>
      </div>
    </div>
  );
}
