"use client";
import { ObjectiveLink } from "./objective-detail";
import { useState, useMemo, useEffect, useRef } from "react";
import { Grid2X2, Table2, Search, ArrowRight } from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { AdminModal } from "@/components/ui/admin-modal";
import type { State, Cycle } from "@/services/accreditation/schemas";
import {
  matrixCourses,
  selectedGoal,
  singleMapping,
  goalResult,
  type MatrixCourse,
  type Mapping,
} from "@/services/accreditation/alpha-matrix";
import { GoalSelect } from "./goal-select";
const styles = {
  pending: ["待核定", "bg-amber-50 text-amber-800", "bg-amber-600"],
  missing: ["缺少目标", "bg-slate-100 text-slate-600", "bg-slate-400"],
  ready: ["已配置", "bg-emerald-50 text-emerald-800", "bg-emerald-600"],
};
type Status = keyof typeof styles;
const statuses: Status[] = ["ready", "pending", "missing"];
const btn =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const primary =
  "inline-flex items-center justify-center gap-1 rounded-xl bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-40";
const link =
  "text-xs font-semibold text-sky-700 hover:underline disabled:opacity-40";
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const fmt = (x: number) => Number((x * 100).toFixed(6));
const pct = (x: number) => fmt(x) + "%";
const pageSize = 18;
type Change = {
  targetCourse: string;
  mappings: Mapping[];
  reason: string;
};
type Props = {
  plan: State;
  cycle?: Cycle;
  busy: boolean;
  readOnly: boolean;
  revision: number;
  notice: string;
  save: (input: Record<string, unknown>) => Promise<boolean>;
  onSyllabus: () => void;
};
const badge = (status: Status) => (
  <span
    className={
      "inline-flex rounded-md px-2 py-1 text-xs font-semibold " +
      styles[status][1]
    }
  >
    {styles[status][0]}
  </span>
);
export function MappingPanel({
  plan,
  cycle,
  busy,
  readOnly,
  revision,
  save,
  notice,
  onSyllabus,
}: Props) {
  const frozen =
    readOnly ||
    !cycle ||
    cycle.locked ||
    !!cycle.snapshot ||
    !!cycle.archivedReport ||
    cycle.phase === "已发布" ||
    cycle.phase === "院级审核" ||
    cycle.phase === "历史补录";
  const items = useMemo(() => matrixCourses(plan), [plan]);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState<Status | "all">("all"),
    [group, setGroup] = useState(""),
    [matrix, setMatrix] = useState(true),
    [page, setPage] = useState(0);
  const [open, setOpen] = useState<{
    name: string;
    point?: string;
    revision: number;
  } | null>(null);
  const [undo, setUndo] = useState<{ change: Change; revision: number } | null>(
    null,
  );
  const current = items.find((x) => x.course.name === open?.name);
  const queue = items
    .filter((x) => x.status === "pending")
    .concat(items.filter((x) => x.status === "missing"));
  const next = queue.find((x) => x !== current);
  const q = query.trim().toLowerCase();
  const pointFilter = plan.points.some((p) => p.id === q) ? q : "";
  const cols = plan.points.filter((p) =>
    pointFilter ? p.id === pointFilter : !group || p.id.split("-")[0] === group,
  );
  const filtered = items.filter(
    (x) =>
      (!q ||
        x.course.name.toLowerCase().includes(q) ||
        x.rows.some((r) => r.point.id === q)) &&
      (!matrix ||
        !group ||
        !!pointFilter ||
        x.rows.some((r) => r.point.id.split("-")[0] === group)),
  );
  const rows = filtered.filter((x) => filter === "all" || x.status === filter);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)),
    index = Math.min(page, pages - 1);
  const counts = (s: Status) => items.filter((x) => x.status === s).length;
  const ready = items.length - queue.length;
  const show = (x: MatrixCourse, point?: string) =>
    setOpen({
      name: x.course.name,
      point: point ?? x.rows.find((r) => !r.valid)?.point.id,
      revision,
    });
  async function revert() {
    if (!undo || undo.revision !== revision || busy || frozen) return;
    if (
      !(await adminConfirm({
        title: "撤销上次映射修改？",
        focusCancel: true,
        message:
          "仅恢复《" +
          undo.change.targetCourse +
          "》上次改动的 OBJ 映射。方案仍为草稿，审批状态不会恢复。",
        tone: "warning",
        confirmLabel: "撤销修改",
      }))
    )
      return;
    if (
      await save({
        action: "mapping",
        ...undo.change,
        undoLast: true,
        reason: "撤销上次 OBJ 映射修改：" + undo.change.targetCourse,
      })
    )
      setUndo(null);
  }
  if (!items.length)
    return (
      <div className="rounded-xl bg-white p-6 text-sm text-slate-600">
        尚无支撑课程，请先在指标点课程权重矩阵中配置课程。
      </div>
    );
  return (
    <section className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            课程目标对应矩阵
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {cycle?.name} · {items.length} 门支撑课程 / {plan.points.length}{" "}
            个指标点 / {items.reduce((s, x) => s + x.rows.length, 0)} 条支撑关系
          </p>
        </div>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              aria-pressed={matrix === v}
              onClick={() => {
                setMatrix(v);
                setPage(0);
              }}
              className={
                "flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold " +
                (matrix === v
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600")
              }
            >
              {v ? <Table2 size={15} /> : <Grid2X2 size={15} />}
              {v ? "课程 × 指标点" : "课程卡片"}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm">
        <div className="min-w-40 flex-1">
          <div className="flex items-center justify-between font-semibold">
            <span>
              映射完整　
              <strong className="text-xl text-sky-700">{ready}</strong> /{" "}
              {items.length} 门
            </span>
            <span>{Math.round((ready * 100) / items.length)}%</span>
          </div>
          <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
            {statuses.map(
              (k) =>
                counts(k) > 0 && (
                  <span
                    key={k}
                    style={{ flex: counts(k) }}
                    className={styles[k][2]}
                    title={styles[k][0] + " " + counts(k) + " 门"}
                  />
                ),
            )}
          </div>
        </div>
        <div>
          <strong>
            {frozen
              ? "当前方案只读"
              : queue.length
                ? "还有 " + queue.length + " 门需要处理"
                : "全部课程映射完整"}
          </strong>
          <p className="mt-1 text-xs text-slate-500">
            {counts("pending")} 门待核定 · {counts("missing")} 门缺少目标
          </p>
        </div>
        {!frozen && queue.length > 0 && (
          <button
            className={primary}
            disabled={busy}
            onClick={() => show(queue[0])}
          >
            连续核对 <ArrowRight size={15} />
          </button>
        )}
      </div>
      {undo?.revision === revision && !frozen && (
        <div
          role="status"
          className="flex flex-wrap justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          已保存《{undo.change.targetCourse}》的映射，方案已转为草稿。
          <button
            disabled={busy}
            onClick={() => void revert()}
            className={link}
          >
            撤销上次修改
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {(["all", "pending", "missing", "ready"] as const).map((k) => (
            <button
              key={k}
              aria-pressed={filter === k}
              className={
                "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold " +
                (filter === k
                  ? "bg-sky-700 text-white"
                  : "text-slate-600 hover:bg-slate-50")
              }
              onClick={() => {
                setFilter(k);
                setPage(0);
              }}
            >
              {k !== "all" && (
                <i className={"size-2 rounded-full " + styles[k][2]} />
              )}
              {k === "all" ? "全部" : styles[k][0]}{" "}
              {filtered.filter((x) => k === "all" || k === x.status).length}
            </button>
          ))}
        </div>
        <label className="relative">
          <Search className="absolute top-2.5 left-2.5 size-4 text-slate-400" />
          <input
            type="search"
            aria-label="搜索课程或指标点"
            className={field + " w-56 !pl-8"}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="搜索课程或指标点，如 1-1"
          />
        </label>
      </div>
      {matrix && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          <select
            aria-label="筛选毕业要求"
            className={field + " max-w-full"}
            value={pointFilter ? "" : group}
            disabled={!!pointFilter}
            onChange={(e) => setGroup(e.target.value)}
          >
            <option value="">全部毕业要求</option>
            {plan.requirements.map((name, i) => (
              <option key={i} value={i + 1}>
                GR{i + 1} · {name.split(/[：:]/)[0]}
              </option>
            ))}
          </select>
          {frozen
            ? "当前方案只读。"
            : "下拉选择后自动保存并转为草稿，原始成绩保持不变。"}
          空格表示无支撑关系。
        </div>
      )}
      {!rows.length ? (
        <div className="p-8 text-center text-sm">
          没有匹配课程。
          <button
            className={link}
            onClick={() => {
              setFilter("all");
              setQuery("");
              setGroup("");
              setPage(0);
            }}
          >
            清除筛选
          </button>
        </div>
      ) : matrix ? (
        <div className="max-h-[60vh] overflow-auto rounded-xl border border-slate-200">
          <table className="w-full border-separate border-spacing-0 text-center text-xs">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-20 min-w-36 bg-slate-100 p-3 text-left text-slate-600 sm:min-w-48">
                  支撑课程 / 指标点
                </th>
                {cols.map((p) => (
                  <th
                    key={p.id}
                    title={p.description}
                    className="sticky top-0 z-10 min-w-20 bg-slate-100 p-3 text-slate-600"
                  >
                    {p.id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => {
                const byId = new Map(x.rows.map((r) => [r.point.id, r]));
                return (
                  <tr key={x.course.name} className="hover:bg-sky-50/60">
                    <th className="sticky left-0 z-[1] max-w-48 border-t border-slate-100 bg-white px-3 py-2 text-left">
                      <button
                        onClick={() => show(x)}
                        className="text-left break-words hover:text-sky-700"
                      >
                        {x.course.name}
                      </button>
                    </th>
                    {cols.map((p) => {
                      const r = byId.get(p.id);
                      return (
                        <td
                          key={p.id}
                          className="border-t border-l border-slate-100 p-1"
                        >
                          {r &&
                            (x.course.goals.length ? (
                              <GoalSelect
                                row={r}
                                value={selectedGoal(r)}
                                disabled={frozen || busy}
                                onSelect={async (id) => {
                                  const change = {
                                    targetCourse: x.course.name,
                                    mappings: [singleMapping(r, id)],
                                    reason:
                                      "修改指标点 " + p.id + " 对应的 OBJ",
                                  };
                                  if (
                                    await save({ action: "mapping", ...change })
                                  )
                                    setUndo({ change, revision: revision + 1 });
                                }}
                              />
                            ) : (
                              <button
                                className={link + " min-w-20"}
                                onClick={() => show(x, p.id)}
                              >
                                缺少目标
                              </button>
                            ))}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {rows.slice(index * pageSize, (index + 1) * pageSize).map((x) => {
            const missing = x.status === "missing",
              bad = x.rows.filter((r) => !r.valid);
            return (
              <button
                key={x.course.name}
                onClick={() => show(x)}
                className={
                  "relative flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-xl border border-slate-200 p-3 pt-4 text-left transition hover:-translate-y-0.5 hover:shadow-md " +
                  (missing
                    ? " bg-slate-50"
                    : bad.length
                      ? " bg-amber-50/40"
                      : " bg-white")
                }
              >
                <span
                  aria-hidden
                  className={
                    "absolute inset-x-0 top-0 h-[3px] " + styles[x.status][2]
                  }
                />
                <div className="flex w-full flex-wrap items-center justify-between gap-1">
                  {badge(x.status)}
                  <span className="text-xs text-slate-500">
                    {x.course.goals.length} 个 OBJ
                  </span>
                </div>
                <strong className="text-sm break-all text-slate-900">
                  {x.course.name}
                </strong>
                <div className="mt-auto flex flex-wrap gap-1">
                  {x.rows.map((r) => (
                    <span
                      key={r.point.id}
                      title={r.point.description}
                      className={
                        "rounded border px-1.5 py-0.5 text-[11px] " +
                        (!missing && !r.valid
                          ? "border-amber-200 bg-amber-100 text-amber-800"
                          : "border-slate-200 bg-slate-50 text-slate-600")
                      }
                    >
                      {r.point.id}
                    </span>
                  ))}
                </div>
                <div className="flex w-full flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 text-xs">
                  <span
                    className={
                      bad.length && !missing
                        ? "text-amber-800"
                        : "text-slate-500"
                    }
                  >
                    {missing
                      ? "待关联大纲"
                      : bad.length
                        ? bad.length + " 项待核定"
                        : x.rows.length + " 项映射完整"}
                  </span>
                  <span className={link}>
                    {frozen
                      ? "查看详情"
                      : missing
                        ? "补充目标"
                        : bad.length
                          ? "核对目标"
                          : "查看目标"}{" "}
                    ›
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>共 {rows.length} 门 · 点击课程名称可查看达成度和贡献值。</span>
        {!matrix && pages > 1 && (
          <div className="flex flex-wrap gap-1">
            {Array.from({ length: pages }, (_, i) => (
              <button
                key={i}
                aria-current={i === index ? "page" : undefined}
                className={i === index ? primary : btn}
                onClick={() => setPage(i)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        )}
      </div>
      {current && open && (
        <GoalEditor
          key={current.course.name}
          item={current}
          point={open.point}
          cycle={cycle}
          busy={busy}
          frozen={frozen || revision !== open.revision}
          notice={notice}
          hasNext={!!next}
          onSyllabus={onSyllabus}
          close={() => setOpen(null)}
          commit={async (change, advance) => {
            const ok = await save({ action: "mapping", ...change });
            if (ok) {
              setUndo({ change, revision: revision + 1 });
              setOpen(
                advance && next
                  ? {
                      name: next.course.name,
                      revision: revision + 1,
                      point: next.rows.find((r) => !r.valid)?.point.id,
                    }
                  : null,
              );
            }
            return ok;
          }}
        />
      )}
    </section>
  );
}

function GoalEditor({
  item,
  point,
  cycle,
  busy,
  frozen,
  notice,
  hasNext,
  onSyllabus,
  close,
  commit,
}: {
  item: MatrixCourse;
  point?: string;
  cycle?: Cycle;
  busy: boolean;
  frozen: boolean;
  notice: string;
  hasNext: boolean;
  onSyllabus: () => void;
  close: () => void;
  commit: (change: Change, advance: boolean) => Promise<boolean>;
}) {
  const { course } = item;
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false),
    [checking, setChecking] = useState(false);
  const target = useRef<HTMLTableRowElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const scores = cycle?.scores[course.name];
  const changes = item.rows.flatMap((row) => {
    const id = edits[row.point.id];
    return id && id !== selectedGoal(row) ? [singleMapping(row, id)] : [];
  });
  const dirty = !!changes.length;
  const disabled = busy || checking || frozen,
    canSave = dirty && !disabled;
  useEffect(() => {
    const body = document.body,
      overflow = body.style.overflow;
    body.style.overflow = "hidden";
    const prior = document.activeElement;
    const container = panel.current?.closest<HTMLElement>('[role="dialog"]');
    const field = target.current?.querySelector("select");
    if (field && !field.disabled) field.focus({ preventScroll: true });
    else panel.current?.focus({ preventScroll: true });
    target.current?.scrollIntoView({ block: "nearest" });
    function trap(e: KeyboardEvent) {
      if (
        e.key !== "Tab" ||
        !container ||
        document.querySelectorAll('[role="dialog"]').length > 1
      )
        return;
      const list = Array.from(
        container.querySelectorAll<HTMLElement>(
          "button:enabled,select:enabled,summary",
        ),
      ).filter((x) => x.offsetWidth);
      const first = list[0],
        last = list[list.length - 1];
      if (!first) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      body.style.overflow = overflow;
      document.removeEventListener("keydown", trap);
      if (prior instanceof HTMLElement) prior.focus({ preventScroll: true });
    };
  }, []);
  async function discard(reset = false) {
    if (busy || checking) return;
    if (dirty) {
      setChecking(true);
      const ok = await adminConfirm({
        title: reset ? "还原本次修改？" : "放弃本次修改？",
        message:
          "《" +
          course.name +
          "》的修改尚未保存。" +
          (reset
            ? "将还原已保存的课程目标对应关系。"
            : "放弃后将保留原有映射。"),
        confirmLabel: reset ? "还原修改" : "放弃修改",
        cancelLabel: "继续编辑",
        focusCancel: true,
        tone: "warning",
      });
      setChecking(false);
      if (!ok) {
        panel.current?.focus({ preventScroll: true });
        return;
      }
    }
    if (reset) {
      setEdits({});

      setFailed(false);
    } else close();
  }
  async function submit(advance: boolean) {
    if (!canSave) return;
    setFailed(false);
    const ok = await commit(
      {
        targetCourse: course.name,
        mappings: changes,
        reason: "按指标点修改课程目标对应关系",
      },
      advance,
    );
    if (!ok) setFailed(true);
  }
  return (
    <AdminModal
      open
      placement="right"
      size="2xl"
      title={course.name}
      badge={badge(item.status)}
      description={
        "支撑指标点　" + item.rows.map((x) => x.point.id).join(" · ")
      }
      busy={busy || checking}
      onClose={() => void discard()}
      footer={
        <>
          <span
            role="status"
            className={
              "mr-auto max-w-full text-xs " +
              (failed ? "text-amber-800" : "text-slate-600")
            }
          >
            {failed
              ? notice || "保存失败，请稍后重试"
              : frozen
                ? "当前方案只读"
                : !course.goals.length
                  ? "请先关联课程目标"
                  : "仅保存有变化的指标点"}
          </span>
          <button
            className={btn}
            disabled={busy || checking}
            onClick={() => void discard()}
          >
            {frozen || !course.goals.length ? "关闭" : "取消"}
          </button>
          {!frozen && !!course.goals.length && (
            <>
              <button
                className={hasNext ? btn : primary}
                disabled={!canSave}
                onClick={() => void submit(false)}
              >
                保存并转为草稿
              </button>
              {hasNext && (
                <button
                  className={primary}
                  disabled={!canSave}
                  onClick={() => void submit(true)}
                >
                  保存并核对下一门 →
                </button>
              )}
            </>
          )}
        </>
      }
    >
      <div
        ref={panel}
        tabIndex={-1}
        className="space-y-4 text-xs text-slate-700 outline-none"
      >
        {!course.goals.length ? (
          <>
            <div className="rounded-xl bg-sky-50 p-4 leading-6 text-sky-900">
              <h3 className="text-sm font-bold">尚未关联课程目标</h3>
              请先在培养方案中关联教学大纲，或导入课程目标。当前课程支撑关系和权重已保留。
            </div>
            {item.rows.map(({ point: p, support }) => (
              <div
                key={p.id}
                className="rounded-lg border border-slate-200 p-3"
              >
                <b>
                  指标点 {p.id}　课程权重 {pct(support.weight)}
                </b>
                <p className="mt-1">{p.description}</p>
              </div>
            ))}
            {!frozen && (
              <button
                className={primary}
                disabled={busy}
                onClick={() => {
                  close();
                  onSyllabus();
                }}
              >
                前往管理教学大纲 →
              </button>
            )}
          </>
        ) : (
          <>
            <div className="rounded-xl bg-sky-50 px-4 py-3 leading-6 text-sky-900">
              每个指标点选择一个 OBJ。贡献值 = 课程权重 × 所选 OBJ
              达成度。修改对应关系会将方案转为草稿，保留原始成绩。
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {course.goals.map((g) => (
                <div key={g.id} className="rounded-lg bg-slate-50 px-3 py-2 hover:bg-sky-50">
                  <ObjectiveLink course={course.name} goal={g.id} className="flex w-full justify-between gap-2 font-semibold text-sky-800">
                    <span>{g.id}</span>
                    <span>{scores?.[g.id]?.toFixed(4) ?? "待出分"}</span>
                  </ObjectiveLink>
                  {g.id !== g.name && (
                    <p className="mt-1 break-words">{g.name}</p>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">指标点与课程目标</h3>
              {!frozen && (
                <button
                  disabled={disabled || !dirty}
                  className={btn}
                  onClick={() => void discard(true)}
                >
                  还原本次修改
                </button>
              )}
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[36rem] text-left tabular-nums">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    {["指标点", "课程权重", "对应 OBJ", "达成度", "贡献值"].map(
                      (k) => (
                        <th className="px-3 py-3" key={k}>
                          {k}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {item.rows.map((row) => {
                    const id = row.point.id;
                    const current = edits[id] ?? selectedGoal(row);
                    const { score, contribution } = goalResult(
                      row,
                      current,
                      scores,
                    );
                    return (
                      <tr
                        key={id}
                        ref={id === point ? target : undefined}
                        className={
                          "border-t border-slate-100 " +
                          (!current
                            ? "bg-amber-50"
                            : id === point
                              ? "bg-sky-50"
                              : "bg-white")
                        }
                      >
                        <th title={row.point.description} className="px-3 py-3">
                          {id}
                        </th>
                        <td className="px-3">{pct(row.support.weight)}</td>
                        <td className="px-3 py-2">
                          <GoalSelect
                            row={row}
                            value={current}
                            disabled={disabled}
                            onSelect={(goal) => {
                              setFailed(false);
                              setEdits((old) => ({ ...old, [id]: goal }));
                            }}
                          />
                        </td>
                        <td className="px-3"><ObjectiveLink course={course.name} goal={current}>{score?.toFixed(4) ?? "—"}</ObjectiveLink></td>
                        <td className="px-3 font-semibold text-sky-800">
                          {contribution?.toFixed(4) ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </AdminModal>
  );
}
