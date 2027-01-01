"use client";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { EvaluationBadge, StatusIcon } from "./evaluation-status";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Cycle } from "@/services/accreditation/schemas";
import type { BatchReview } from "@/services/accreditation/batch-review";
import type { ApprovalEntry } from "@/services/accreditation/approval-flow";
import {returnSummary} from "@/services/accreditation/review-guidance";

// 记录描述的是当时发生的动作，不能沿用批次目前的状态。
function eventStatus(label: string) {
  if (label === "方案定版或撤回") return "历史审核";
  if (label.includes("退回")) return "已退回";
  if (label.includes("撤回")) return "已撤回";
  if (label.includes("撤销发布")) return "已撤销发布";
  if (label.includes("归档")) return "已归档";
  if (/通过|发布|确认/.test(label)) return "已通过";
  if (label.includes("受理")) return "学院复核中";
  if (/送审|提交/.test(label)) return "已提交";
  return "历史审核";
}

const button =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-sky-50 disabled:opacity-50";

export function ReviewBadge({
  review,
  onOpen,
  compact = false,
}: {
  review: BatchReview;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const badge = (
    <EvaluationBadge status={review.label} arrow={!!onOpen}>
      {compact ? review.label : "达成度 · " + review.label}
    </EvaluationBadge>
  );
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      title={review.identity + " · 查看审核记录"}
      className="inline-flex rounded-[7px] hover:ring-1 hover:ring-slate-300"
    >
      {badge}
    </button>
  ) : (
    badge
  );
}

export function BatchReviewDialog({
  review,
  cycle,
  busy,
  onClose,
  onContinue,
  onLocate,
  readEntries,
  teachers,
}: {
  review: BatchReview;
  cycle: Cycle;
  busy: boolean;
  onClose: () => void;
  onContinue?: (target: "report" | "wizard") => void;
  onLocate?: (index:number)=>void;
  readEntries: () => Promise<ApprovalEntry[]>;
  teachers: { id: string; name: string }[];
}) {
  const [entries, setEntries] = useState<ApprovalEntry[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 3;
  const [filter, setFilter] = useState("reports");
  // 弹窗按工作区、批次和版本重新挂载。避免后台刷新反复请求其他批次。
  const load = useRef(readEntries);
  useEffect(() => {
    let current = true;
    load
      .current()
      .then((rows) => {
        if (current) setEntries(rows);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [attempt]);
  const isPlan = (e: ApprovalEntry) => e.label.startsWith("方案");
  const reports = (entries ?? []).filter((e) => !isPlan(e));
  const plans = (entries ?? []).filter(isPlan);
  const versions = [...new Set(reports.map((e) => e.version).filter(Boolean))];
  const selected =
    filter === "legacy"
      ? plans
      : filter === "reports"
        ? reports
        : reports.filter((e) => String(e.version) === filter);
  const term = query.trim().toLowerCase();
  const names = new Map(teachers.map((teacher) => [teacher.id, teacher.name]));
  const rows = term
    ? selected.filter((entry) =>
        [
          entry.label,
          entry.version ? "V" + entry.version : "",
          names.get(entry.actorId),
          entry.role,
          new Date(entry.createdAt).toLocaleString("zh-CN", { hour12: false }),
          entry.reason,
          entry.courses?.join("、"),
          entry.issues?.map((issue) => [issue.pointId, issue.course, issue.reason].join(" ")).join(" "),
      entry.resolutions?.map(r=>[r.course,r.pointId,r.explanation].join(" ")).join(" "),
        ].join(" ").toLowerCase().includes(term),
      )
    : selected;
  const start = page * pageSize;
  const published = review.key === "APPROVED" || review.key === "LOCKED";
  const reason = review.reason;
  return (
    <AdminModal
      open
      busy={busy}
      size="xl"
      placement="center"
      onClose={onClose}
      title="审核记录"
      description={review.identity}
      badge={<ReviewBadge review={review} />}
      footer={
        <>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={onClose}
          >
            关闭
          </button>
          {onContinue && filter !== "legacy" && (
            <button
              type="button"
              className={button + " !border-sky-700 !bg-sky-700 !text-white"}
              disabled={busy}
              onClick={() => {
                onClose();
                onContinue(published ? "report" : "wizard");
              }}
            >
              {published
                ? "预览评价报告"
                : review.key === "PENDING"
                  ? "查看送审稿"
                  : review.key === "RETURNED"
                    ? "前往补正"
                    : "继续评价"}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-sm text-slate-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-xs">
            {[
              ["reports", "达成度报告", reports.length],
              ...(plans.length
                ? [["legacy", "历史方案审批", plans.length]]
                : []),
            ].map(([key, label, count]) => {
              const active =
                key === "legacy" ? filter === "legacy" : filter !== "legacy";
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(String(key));
                    setPage(0);
                  }}
                  className={
                    "rounded-md px-3 py-2 font-semibold " +
                    (active
                      ? "bg-white text-sky-800 shadow-sm"
                      : "text-slate-600")
                  }
                >
                  {label}
                  {entries && " · " + count}
                </button>
              );
            })}
          </div>
          {filter !== "legacy" && versions.length > 1 && (
            <select
              aria-label="送审版本"
              className="rounded-lg border border-slate-200 p-2 text-xs"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            >
              <option value="reports">全部报告版本</option>
              {versions.map((v) => (
                <option key={v} value={String(v)}>
                  达成度报告 V{v}
                </option>
              ))}
            </select>
          )}
        </div>
        {entries && entries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span role="status">本批次审核记录 · {term ? rows.length + " / " : ""}{selected.length} 条</span>
            <label className="relative w-full sm:w-72">
              <Search aria-hidden className="absolute top-2.5 left-3 size-4 text-slate-400" />
              <input
                type="search"
                aria-label="搜索审核记录"
                placeholder="搜索操作、审核人、意见或课程"
                className="h-9 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm focus:border-sky-500"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>
        )}
        {filter === "legacy" ? (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs">
            仅供追溯。培养方案现由专业自行维护，原审批意见不影响当前批次。
          </p>
        ) : (
          reason &&
          !reports.some(
            (e) =>
              e.label.includes("退回") &&
              e.reason === reason &&
              e.version === cycle.attainment?.version,
          ) &&
          (filter === "reports" ||
            filter === String(cycle.attainment?.version)) && (
            <p className="rounded-lg bg-rose-50 p-3 break-words whitespace-pre-wrap text-rose-900">
              本次退回意见　{reason}
            </p>
          )
        )}
        {failed ? (
          <button
            type="button"
            className={button}
            onClick={() => {
              setFailed(false);
              retry((n) => n + 1);
            }}
          >
            读取失败，重新加载
          </button>
        ) : !entries ? (
          <p>正在读取记录…</p>
        ) : !rows.length ? (
          <p className="py-8 text-center text-slate-500">
            {term ? (
              <>
                未找到匹配的审核记录
                <button
                  type="button"
                  className="ml-2 font-semibold text-sky-700 hover:underline"
                  onClick={() => { setQuery(""); setPage(0); }}
                >
                  清空搜索
                </button>
              </>
            ) : "本批次暂无达成度审核记录。"}
          </p>
        ) : (
          <>
            <ol aria-label="审核记录，最新在前" className="space-y-4">
              {rows.slice(start, start + pageSize).map((e) => {
                const actor = names.get(e.actorId);
                const status = eventStatus(e.label);
                return (
                  <li
                    key={e.id}
                    className="relative flex gap-3 after:absolute after:top-9 after:-bottom-3 after:left-4 after:border-l after:border-slate-200 last:after:hidden"
                  >
                    <StatusIcon status={status} timeline />
                    <div className="min-w-0 flex-1 space-y-1.5 wrap-anywhere">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                          {e.label}
                          {!!e.version && !isPlan(e) && (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                              V{e.version}
                            </span>
                          )}
                        </div>
                        <time className="text-xs text-slate-600 tabular-nums">
                          {new Date(e.createdAt).toLocaleString("zh-CN", {
                            hour12: false,
                          })}
                        </time>
                      </div>
                      <p className="text-xs text-slate-600">
                        {actor || "未设置姓名"}
                        {e.role && " · " + e.role}
                      </p>
                    {e.reason && (!e.issues?.length || e.reason !== returnSummary(e.issues)) && (
                        <p
                          className={
                            "text-sm leading-6 whitespace-pre-wrap " +
                            (status === "已退回"
                              ? "rounded-lg bg-rose-50 px-3 py-2 text-rose-900"
                              : "")
                          }
                        >
                          {e.reason}
                        </p>
                      )}
                      {e.issues?.map((issue, i) => (
                        <p key={i} className="text-xs leading-5">
                          第 {issue.step} 步 ·{" "}
                          {[issue.pointId, issue.course, issue.reason]
                            .filter(Boolean)
                            .join(" · ")}
                       {onLocate && e.version===cycle.attainment?.version &&
                         cycle.attainment?.returnIssues?.[i]?.reason===issue.reason &&
                         cycle.attainment?.returnIssues?.[i]?.step===issue.step &&
                         cycle.attainment?.returnIssues?.[i]?.course===issue.course &&
                         cycle.attainment?.returnIssues?.[i]?.pointId===issue.pointId &&
                         <button type="button" disabled={busy} className={button+" ml-2"} onClick={()=>onLocate(i)}>定位第 {issue.step} 步 →</button>}
                        </p>
                      ))}
                  {!!e.resolutions?.length && <details className="text-xs">
                    <summary className="cursor-pointer text-sky-800">逐项补正记录 · {e.resolutions.length} 项</summary>
                    <ol className="divide-y divide-slate-100">{e.resolutions.map((r,i)=><li className="py-2 wrap-anywhere" key={i}>
                      <b>第 {r.step} 步 · {[r.course,r.pointId&&"指标点 "+r.pointId,r.status].filter(Boolean).join(" · ")}</b>
                      <p>{r.reason}</p>{r.explanation&&<p className="text-emerald-800">专业说明　{r.explanation}</p>}
                    </li>)}</ol>
                  </details>}
                      {!!e.courses?.length && (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-sky-800">
                            关联课程 · {e.courses.length} 门
                          </summary>
                          <p>{e.courses.join("、")}</p>
                        </details>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {rows.length > pageSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span role="status" className="text-xs text-slate-600">
                  第 {start + 1}–{Math.min(start + pageSize, rows.length)}{" "}
                  条，共 {rows.length} 条
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={button}
                    disabled={!page}
                    onClick={() => setPage(page - 1)}
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={start + pageSize >= rows.length}
                    onClick={() => setPage(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AdminModal>
  );
}
