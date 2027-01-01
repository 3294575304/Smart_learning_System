"use client";
import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  History,
  Minus,
  Plus,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import {
  matchedRequirements,
  resultSide,
  storedChoices,
} from "@/services/accreditation/cohort-results";
import {
  formatAttainment,
  previewMinimum,
} from "@/services/accreditation/helpers";
import { requirementTitle } from "@/services/accreditation/requirement-comparison";
import type { Cycle, State } from "@/services/accreditation/schemas";
import {
  isChange,
  sameEvidence,
  traceContext,
  traceDelta,
  traceStatus,
  traceText,
  type TraceEvent,
  type TraceRow,
} from "@/services/accreditation/evaluation-trace";
import { useTraceQuery, traceDate } from "./use-trace-query";

const outline =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-50";
const primary =
  outline + " border-sky-700! bg-sky-700! text-white! hover:bg-sky-800!";
export function ChangeBadge({ row }: { row: TraceRow }) {
  const d = traceDelta(row);
  const tone = d
    ? d.up
      ? "bg-sky-50 text-sky-800"
      : "bg-amber-50 text-amber-800"
    : {
        新增: "bg-emerald-50 text-emerald-800",
        移除: "bg-rose-50 text-rose-700",
        已调整: "bg-violet-50 text-violet-800",
        未变化: "bg-slate-100 text-slate-600",
        资料不全: "bg-amber-50 text-amber-800",
        待核对: "bg-amber-50 text-amber-800",
      }[row.status];
  const Icon = d
    ? d.up
      ? ArrowUp
      : ArrowDown
    : row.status === "新增"
      ? Plus
      : row.status === "移除"
        ? Minus
        : null;
  return (
    <span
      className={
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-medium tabular-nums " +
        tone
      }
    >
      {Icon && <Icon size={13} aria-hidden />}
      {d ? (
        <>
          <span className="sr-only">{d.up ? "增加" : "减少"}</span>
          {d.text}
        </>
      ) : (
        row.status
      )}
    </span>
  );
}
function BeforeAfter({
  row,
  labels,
}: {
  row: TraceRow;
  labels: [string, string];
}) {
  return (
    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {[row.left, row.right].map((v, i) => (
        <div
          key={i}
          className={
            "min-w-0 space-y-1 rounded-lg px-3 py-2.5 " +
            (i ? "bg-sky-50" : "bg-slate-50")
          }
        >
          <p className="text-xs text-slate-600">{labels[i]}</p>
          <p className="text-sm leading-6 font-semibold wrap-anywhere text-slate-900 tabular-nums">
            {v ? traceText(row.field, v, true) : "无此项"}
          </p>
        </div>
      ))}
    </div>
  );
}
type Basic = { workspaceId?: string; onClose: () => void };
function RecordInfo({ event, cycle }: { event: TraceEvent; cycle?: Cycle }) {
  return (
    <dl className="grid grid-cols-[5em_1fr] gap-2 text-sm leading-6 wrap-anywhere text-slate-800 [&_dt]:text-slate-500">
      <dt>操作事项</dt>
      <dd>{event.label}</dd>
      {event.subject && (
        <>
          <dt>操作对象</dt>
          <dd>{event.subject}</dd>
        </>
      )}
      <dt>评价批次</dt>
      <dd>{cycle?.name ?? (event.cycleId ? "历史批次" : "未标注批次")}</dd>
      <dt>操作人</dt>
      <dd>{event.actor}</dd>
      <dt>操作时间</dt>
      <dd>{traceDate(event.time)}（北京时间）</dd>
      <dt>操作依据</dt>
      <dd className="whitespace-pre-wrap">{event.reason || "未记录"}</dd>
    </dl>
  );
}
export function TraceEventDialog({
  event,
  cycle,
  workspaceId,
  onClose,
  back,
}: { event: TraceEvent; cycle?: Cycle; back?: () => void } & Basic) {
  const req = useTraceQuery(
    workspaceId
      ? new URLSearchParams({ workspaceId, eventId: event.id }).toString()
      : "",
  );
  const proofs = req.data?.proofs ?? [];
  const [page, setPage] = useState(0);
  return (
    <AdminModal
      open
      title="操作记录详情"
      onClose={onClose}
      footer={
        <>
          {back && (
            <button type="button" className={outline} onClick={back}>
              返回变更详情
            </button>
          )}
          <button type="button" autoFocus className={primary} onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      <RecordInfo event={event} cycle={cycle} />
      <div
        className="mt-4 border-t border-slate-200 pt-3 text-xs text-slate-600"
        role="status"
      >
        {req.loading ? (
          "正在核对操作前后的记录…"
        ) : req.error ? (
          <>
            {req.error}
            <button className={outline} onClick={req.retry}>
              重试
            </button>
          </>
        ) : proofs.length ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <strong className="text-slate-800">
                本次变更 {proofs.length} 项
              </strong>
              {proofs.length > 3 && (
                <div className="flex items-center gap-2">
                  <button
                    className={outline}
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    上一页
                  </button>
                  {page + 1} / {Math.ceil(proofs.length / 3)}
                  <button
                    className={outline}
                    disabled={(page + 1) * 3 >= proofs.length}
                    onClick={() => setPage(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
            </div>
            {proofs.slice(page * 3, page * 3 + 3).map(({ row }, i) => (
              <div className="mt-3" key={i}>
                <strong className="wrap-anywhere text-slate-900">
                  {row.title}
                </strong>{" "}
                · {traceContext(row)}
                <BeforeAfter row={row} labels={["操作前", "操作后"]} />
              </div>
            ))}
          </>
        ) : req.data?.complete ? (
          "本次操作未改变可核对的方案、支撑关系、权重或 OBJ 映射。"
        ) : (
          "该操作没有可核对的前后方案快照。"
        )}
      </div>
    </AdminModal>
  );
}
export function TraceChangeDialog({
  row,
  base,
  target,
  events,
  workspaceId,
  onClose,
}: {
  row: TraceRow;
  base: Cycle;
  target: Cycle;
  events: TraceEvent[];
} & Basic) {
  const [linked, setLinked] = useState<TraceEvent>();
  const query = (cycle: Cycle, index: "left" | "right") => {
    const address = (row[index] ?? row[index === "right" ? "left" : "right"])
      ?.address;
    return workspaceId &&
      address &&
      isChange(row) &&
      events.some((e) => e.cycleId === cycle.id)
      ? new URLSearchParams({
          workspaceId,
          cycleId: cycle.id,
          address,
        }).toString()
      : "";
  };
  const a = useTraceQuery(query(base, "left")),
    b = useTraceQuery(query(target, "right"));
  const ids = new Set(
    [a, b].flatMap(
      (req, i) =>
        req.data?.proofs
          ?.filter((p) => sameEvidence(row, p.row, i === 0))
          .map((p) => p.eventId) ?? [],
    ),
  );
  const matches = events.filter((e) => ids.has(e.id));
  if (linked)
    return (
      <TraceEventDialog
        key={linked.id}
        workspaceId={workspaceId}
        event={linked}
        cycle={linked.cycleId === target.id ? target : base}
        onClose={onClose}
        back={() => setLinked(undefined)}
      />
    );
  const label = (c: Cycle) => c.name + " · " + traceStatus(c);
  return (
    <AdminModal
      open
      size="md"
      title="变更详情"
      onClose={onClose}
      footer={
        <>
          <button autoFocus type="button" className={outline} onClick={onClose}>
            关闭
          </button>
          {matches.length === 1 && (
            <button
              type="button"
              className={primary}
              onClick={() => setLinked(matches[0])}
            >
              <History size={15} />
              查看关联记录
            </button>
          )}
        </>
      }
    >
      <h3 className="text-base font-bold wrap-anywhere text-slate-900">
        {row.title}
      </h3>
      <p className="mt-1 text-xs text-slate-600">{traceContext(row)}</p>
      <BeforeAfter
        row={row}
        labels={["基准 · " + label(base), "对照 · " + label(target)]}
      />
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-600">
        变更情况 <ChangeBadge row={row} />
      </div>
      {row.note && (
        <p className="mt-2 text-sm leading-6 text-slate-700">{row.note}</p>
      )}
      {row.status === "资料不全" && (
        <p className="mt-2 text-sm text-slate-600">
          一侧资料不完整，无法判断变更，未计入变化数量。
        </p>
      )}
      {isChange(row) && (
        <div
          className="mt-4 space-y-3 border-t border-slate-200 pt-3 text-xs leading-5 text-slate-600"
          role="status"
        >
          {a.loading || b.loading ? (
            "正在查找关联记录…"
          ) : a.error || b.error ? (
            <>
              {a.error || b.error}{" "}
              <button
                className={outline}
                onClick={() => {
                  a.retry();
                  b.retry();
                }}
              >
                重试
              </button>
            </>
          ) : matches.length ? (
            matches.map((event) => (
              <div key={event.id}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <strong>
                    {event.cycleId === target.id ? target.name : base.name} ·{" "}
                    {event.label}
                  </strong>
                  {matches.length > 1 && (
                    <button
                      className={outline}
                      onClick={() => setLinked(event)}
                    >
                      查看关联记录
                    </button>
                  )}
                </div>
                <div>
                  {traceDate(event.time)} · {event.actor}
                </div>
                <p className="mt-1 wrap-anywhere">
                  {event.reason || "未记录操作依据"}
                </p>
              </div>
            ))
          ) : (
            "未找到能同时核实变更前后内容的操作记录。"
          )}
        </div>
      )}
    </AdminModal>
  );
}

export function TraceResults({
  state,
  base,
  target,
  onClose,
  open,
}: {
  state: State;
  base?: Cycle;
  target: Cycle;
  open: () => void;
  onClose: () => void;
}) {
  const left = base ? resultSide(state, base) : null,
    right = resultSide(state, target);
  const fmt = (n: number | null | undefined) => formatAttainment(n, 4, "—");
  const sides = left ? [left, right] : [right];
  const pairs = left
    ? matchedRequirements(left, right, storedChoices(state, left, right))
    : right.report.requirements.map((r) => ({ left: [], right: [r] }));
  return (
    <AdminModal
      open
      title="历届评价结果"
      description={sides.map((s) => s.name + " · " + s.status).join("　")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={outline} onClick={onClose}>
            返回追溯
          </button>
          <button type="button" className={primary} onClick={open}>
            历届对比与持续改进 <ArrowUpRight size={15} />
          </button>
        </>
      }
    >
      <table className="w-full table-fixed text-left text-xs text-slate-700 tabular-nums [&_td]:p-2 [&_th]:p-2">
        <thead>
          <tr className="bg-slate-100">
            <th className="w-2/5">项目</th>
            {sides.map((v) => (
              <th key={v.id} className="text-right wrap-anywhere">
                {v.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-sky-50 font-semibold">
            <td>最低达成度</td>
            {sides.map((v) => (
              <td key={v.id} className="text-right">
                {fmt(previewMinimum(v.report))}
              </td>
            ))}
          </tr>
          {pairs.map((p, i) => (
            <tr key={i} className="border-t border-slate-100">
              <td className="wrap-anywhere">
                {[
                  ...new Set(
                    [...p.left, ...p.right].map((r) =>
                      requirementTitle(r.name),
                    ),
                  ),
                ].join(" / ")}
              </td>
              {(left ? [p.left, p.right] : [p.right]).map((rs, j) => (
                <td key={j} className="text-right">
                  {rs.length ? rs.map((r) => fmt(r.value)).join(" / ") : "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs leading-5 text-slate-600">
        按原批次列出汇总值。可比性核对与差值统计请查看历届对比。
      </p>
    </AdminModal>
  );
}
