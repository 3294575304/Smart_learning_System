"use client";

import { useEffect, useState } from "react";
import { GitCompareArrows, Loader2, Search } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { ApprovalEntry } from "@/services/accreditation/approval-flow";
import {
  reviewPairs,
  type ReviewDiff,
  type ReviewKind,
} from "@/services/accreditation/review-comparison";

type Pair = ReturnType<typeof reviewPairs>[number];
const field =
  "min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-700";
function versions(pair: Pair) {
  const label = pair.kind === "plan" ? "培养方案" : "达成度报告";
  const from =
    pair.kind === "report" && pair.before.version
      ? "V" + pair.before.version
      : "第 " + pair.from + " 次";
  const to =
    pair.kind === "report" && pair.after.version
      ? "V" + pair.after.version
      : "第 " + pair.to + " 次";
  return (
    label +
    " · " +
    from +
    " → " +
    to +
    " · " +
    new Date(pair.after.createdAt).toLocaleDateString("zh-CN")
  );
}
function time(e: ApprovalEntry) {
  return new Date(e.createdAt).toLocaleString("zh-CN", { hour12: false });
}

export function ReviewComparison({
  entries,
  workspaceId,
  cycleId,
  identity,
  kind,
  stacked = false,
}: {
  entries: ApprovalEntry[];
  workspaceId: string;
  cycleId: string;
  identity: string;
  kind?: ReviewKind;
  stacked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const pairs = reviewPairs(entries).filter((p) => !kind || p.kind === kind);
  const pair = pairs.find((p) => p.after.id === selected) ?? pairs[0];
  if (!pair) return null;
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
        onClick={() => {
          setSelected(pairs[0].after.id);
          setOpen(true);
        }}
      >
        <GitCompareArrows size={15} />
        查看修改对比
      </button>
      <AdminModal
        open={open}
        stacked={stacked}
        onClose={() => setOpen(false)}
        title="重新送审前后对比"
        description={"当前批次　" + identity}
        size="2xl"
        footer={
          <button
            type="button"
            className={field}
            onClick={() => setOpen(false)}
          >
            关闭
          </button>
        }
      >
        <div className="space-y-4 text-xs text-slate-600">
          <label className="flex flex-wrap items-center gap-2">
            对比版本
            <select
              className={field}
              value={pair.after.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {pairs.map((p) => (
                <option key={p.after.id} value={p.after.id}>
                  {versions(p)}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-amber-50 p-3 leading-5 text-amber-900">
              <b>{pair.returned?.label || "上次送审说明"}</b>
              <p className="break-words whitespace-pre-wrap">
                {(pair.returned ?? pair.before).reason}
              </p>
            </div>
            <div className="rounded-xl bg-sky-50 p-3 leading-5 text-sky-900">
              <b>本次送审说明</b>
              <p className="break-words whitespace-pre-wrap">
                {pair.after.reason}
              </p>
            </div>
          </div>
          <ChangeTable
            key={pair.after.id}
            pair={pair}
            workspaceId={workspaceId}
            cycleId={cycleId}
          />
        </div>
      </AdminModal>
    </>
  );
}

function ChangeTable({
  pair,
  workspaceId,
  cycleId,
}: {
  pair: Pair;
  workspaceId: string;
  cycleId: string;
}) {
  const [data, setData] = useState<ReviewDiff>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState("变化");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [limit, setLimit] = useState(60);
  const eventId = pair.after.id;
  useEffect(() => {
    const cancel = new AbortController();
    async function load() {
      setError(false);
      try {
        const params = new URLSearchParams({ workspaceId, cycleId, eventId });
        const response = await fetch(
          "/api/accreditation/comparison?" + params,
          { signal: cancel.signal, cache: "no-store" },
        );
        const result = await response.json();
        if (!response.ok || !result.success) throw Error();
        if (!cancel.signal.aborted) setData(result.data);
      } catch {
        if (!cancel.signal.aborted) setError(true);
      }
    }
    void load();
    return () => cancel.abort();
  }, [attempt, workspaceId, cycleId, eventId]);
  if (error)
    return (
      <div role="alert">
        读取对比失败，请检查权限和网络。{" "}
        <button
          type="button"
          className={field}
          onClick={() => setAttempt((v) => v + 1)}
        >
          重试
        </button>
      </div>
    );
  if (!data)
    return (
      <p role="status">
        <Loader2 className="mr-2 inline size-4 animate-spin" />
        正在对比送审记录…
      </p>
    );
  if (!data.available)
    return (
      <p className="rounded-xl bg-amber-50 p-4 text-amber-900">
        历史材料不完整，无法还原两次送审数据。原审批记录仍可查阅。
      </p>
    );
  const changes = data.rows.filter(
    (r) => r.status !== "未变" && r.status !== "无法对比",
  );
  const unknown = data.rows.filter((r) => r.status === "无法对比");
  const source =
    filter === "全部" ? data.rows : filter === "变化" ? changes : unknown;
  const rows = source.filter(
    (r) =>
      (!group || group === r.group) &&
      r.item.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className={field}
          aria-label="筛选对比内容"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="变化">仅看变化（{changes.length}）</option>
          <option value="全部">全部（{data.rows.length}）</option>
          {!!unknown.length && (
            <option value="未知">无法对比（{unknown.length}）</option>
          )}
        </select>
        <select
          className={field}
          aria-label="筛选数据类型"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">全部类型</option>
          {[...new Set(data.rows.map((r) => r.group))].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <label className="relative flex min-w-0 flex-1 basis-44 items-center">
          <Search className="absolute left-2.5 size-4 text-slate-400" />
          <input
            className={field + " w-full pl-8"}
            type="search"
            aria-label="搜索修改项"
            placeholder="课程、指标点或 OBJ"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {!!unknown.length && (
        <p className="text-amber-800">
          有 {unknown.length}{" "}
          项历史数据不足或标识重复，未计为修改。可切换到「无法对比」查看。
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[560px] table-fixed text-left leading-5">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="w-[32%] p-3">核对项</th>
              {[pair.before, pair.after].map((e, i) => (
                <th className="p-3" key={e.id}>
                  {i ? "本次" : "上次"}送审
                  {pair.kind === "report" && e.version ? " V" + e.version : ""}
                  <time className="block text-[11px] font-normal">
                    {time(e)}
                  </time>
                </th>
              ))}
              <th className="w-20 p-2">变化</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, limit).map((r, i) => (
              <tr key={i} className="break-words">
                <td className="p-3">
                  <span className="block text-[11px] text-slate-500">
                    {r.group}
                  </span>
                  <strong className="text-slate-800">{r.item}</strong>
                </td>
                <td className="p-3">{r.before}</td>
                <td className="p-3 font-semibold text-slate-800">{r.after}</td>
                <td
                  className={
                    "p-2 font-medium " +
                    (r.status === "新增"
                      ? "text-emerald-700"
                      : r.status === "修改"
                        ? "text-sky-700"
                        : r.status === "未变"
                          ? "text-slate-500"
                          : "text-amber-800")
                  }
                >
                  {r.status}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={4} className="py-6 text-center">
                  {!changes.length && filter === "变化"
                    ? "可对比项中未发现修改。"
                    : "没有符合筛选条件的记录。"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <button
          type="button"
          className={field}
          onClick={() => setLimit((n) => n + 60)}
        >
          继续查看（剩余 {rows.length - limit} 项）
        </button>
      )}
    </div>
  );
}
