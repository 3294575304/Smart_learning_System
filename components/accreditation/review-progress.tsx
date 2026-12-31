"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  History,
  PanelRightClose,
} from "lucide-react";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type {
  ApprovalEntry,
  approvalFlow,
} from "@/services/accreditation/approval-flow";
import { batchReview } from "@/services/accreditation/batch-review";
import { AdminModal } from "@/components/ui/admin-modal";
import { ReviewComparison } from "./review-comparison";
import { ReviewBadge } from "./batch-review-dialog";
import { archivePaused } from "@/services/accreditation/attainment-review";

const stamp = (t?: Date | string | null, year = false) =>
  t
    ? new Date(t).toLocaleString("zh-CN", {
        year: year ? "numeric" : undefined,
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      })
    : "";
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return (
    <>
      {secs >= 3600 ? Math.floor(secs / 3600) + " 小时 " : ""}
      {secs >= 60 ? Math.floor((secs % 3600) / 60) + " 分钟" : secs + " 秒"}
    </>
  );
}
const link =
  "inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50";

export function ReviewProgress({
  workspaceId,
  cycle,
  state,
  entries,
  flow,
  teachers,
  collapsed,
  toggle,
  connected,
  onReview,
  openHistory = false,
}: {
  workspaceId: string;
  cycle: Cycle;
  state: State;
  entries: ApprovalEntry[];
  flow: ReturnType<typeof approvalFlow>;
  teachers: { id: string; name: string }[];
  collapsed: boolean;
  toggle: () => void;
  connected: boolean;
  onReview: () => void;
  openHistory?: boolean;
}) {
  const [view, setView] = useState<"history" | "summary">(
    openHistory ? "history" : "summary",
  );
  const [filter, setFilter] = useState("all");
  const [drawerOpen, setDrawerOpen] = useState(openHistory);
  useEffect(() => {
    if (openHistory) {
      setView("history");
      setDrawerOpen(true);
    }
  }, [openHistory]);
  const batch = batchReview(state, cycle);
  const review = cycle.attainment;
  const name = (id?: string) => {
    if (!id) return "";
    const display = teachers.find((t) => t.id === id)?.name;
    return display && display !== id ? display : "未设置姓名";
  };
  const history = () => {
    setView("history");
    setFilter("all");
    setDrawerOpen(true);
  };
  const versions = [...new Set(entries.map((e) => e.version).filter(Boolean))];
  const logs =
    filter === "all"
      ? entries
      : entries.filter((e) =>
          filter === "plan"
            ? e.label.startsWith("方案")
            : String(e.version) === filter && !e.label.startsWith("方案"),
        );
  const sent = flow.submitted || flow.reportReturned || flow.published;
  const latest = entries[0];
  const showAll = (
    <button
      type="button"
      onClick={history}
      className={link + " w-full border border-slate-200 bg-white"}
    >
      <History size={15} />
      全部审核记录 · {entries.length}
      <ChevronRight size={14} />
    </button>
  );
  const total = state.requirements.length;
  const percent = Math.round((flow.reviewCount * 100) / Math.max(1, total));
  const accepted = review?.acceptedAt;
  const returned = flow.reportReturned;
  const paused = archivePaused(cycle);
  const submittedAt =
    review?.submittedAt ||
    entries.find((e) => e.label === "报告送审")?.createdAt;
  const lastDecision = entries.find(
    (e) =>
      review &&
      e.version === review.version &&
      (returned
        ? e.label.startsWith("退回")
        : flow.reviewDone && e.label.startsWith("已确认毕业要求")),
  );
  const nodes = [
    {
      name: "专业提交",
      done: sent,
      by: cycle.submittedBy,
      at: sent ? submittedAt : null,
      detail: sent
        ? review && review.version > 1
          ? "重新提交达成度审核"
          : "提交达成度审核"
        : review?.withdrawn
          ? "已撤回，可修改"
          : "等待专业提交",
    },
    {
      name: "学院复核",
      done: flow.reviewDone,
      by: lastDecision?.actorId ?? review?.acceptedBy,
      at: lastDecision?.createdAt ?? accepted,
      detail: returned
        ? "退回补正"
        : flow.reviewDone
          ? "复核完成"
          : accepted
            ? "已受理 · 复核中"
            : flow.submitted
              ? "等待学院受理"
              : "等待提交",
    },
    {
      name: "审核发布",
      done: flow.published,
      by: cycle.snapshot?.publishedBy,
      at: cycle.snapshot?.publishedAt,
      detail: flow.published
        ? "已发布正式结果"
        : flow.reviewDone
          ? "待确认发布"
          : "复核通过后发布",
    },
    {
      name: "手动归档",
      done: flow.archived,
      by: entries.find((e) => e.label === "归档")?.actorId,
      at: cycle.archivedAt,
      detail: flow.archived
        ? "已归档"
        : paused
          ? "本届暂缓归档"
          : "发布后由学院办理",
    },
  ];
  const summary = (
    <>
      <div className="mb-3 space-y-2">
        <p className="leading-5 font-semibold text-slate-800">
          {batch.identity}
        </p>
        {batch.report && <p>培养方案 · {batch.planLabel}</p>}
        <ReviewBadge
          review={batch}
          onOpen={() => {
            setDrawerOpen(false);
            onReview();
          }}
        />
        {!batch.report && batch.key === "RETURNED" && (
          <p className="rounded-lg bg-amber-50 p-2 leading-5 break-words text-amber-900">
            {batch.reason || "培养方案已退回，请核对材料。"}
          </p>
        )}
      </div>
      <section
        className={
          "rounded-xl p-3.5 " +
          (returned
            ? "bg-amber-50 text-amber-900"
            : "bg-gradient-to-br from-sky-50 to-indigo-50 text-sky-950")
        }
      >
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm" role="status">
            达成度报告 · {flow.stage}
          </strong>
          <span className="shrink-0 rounded-full bg-white/80 px-2 py-0.5 text-[11px]">
            {review ? "V" + review.version : sent ? "本批次" : "草稿"}
          </span>
        </div>
        {(flow.submitted || flow.published) && (
          <>
            <div className="mt-3 h-1.5 overflow-hidden rounded bg-white">
              <div
                className="h-full rounded bg-gradient-to-r from-sky-500 to-indigo-500 transition-all"
                style={{ width: percent + "%" }}
              />
            </div>
            <div className="mt-1.5 flex justify-between">
              <span>
                已确认 {flow.reviewCount} / {total} 项
              </span>
              <b>{percent}%</b>
            </div>
          </>
        )}
        <div className="mt-3 border-t border-slate-200/80 pt-3 leading-5">
          {returned ? (
            <>
              <b>待专业补正 {review?.returnPoint}</b>
              <p className="break-words">{cycle.reportReturnReason}</p>
              {lastDecision && (
                <p>
                  退回至今{" "}
                  <Elapsed
                    since={new Date(lastDecision.createdAt).toISOString()}
                  />
                </p>
              )}
            </>
          ) : flow.published ? (
            <>
              <b>{name(cycle.snapshot?.publishedBy)} 已发布</b>
              <p>{stamp(cycle.snapshot?.publishedAt)}</p>
            </>
          ) : flow.submitted ? (
            <>
              <b>
                {accepted
                  ? name(review?.acceptedBy) + " · 院级管理员"
                  : "学院待受理"}
              </b>
              <p>
                {flow.reviewDone ? (
                  "等待学院发布"
                ) : accepted ? (
                  <>
                    复核用时 <Elapsed since={accepted} />
                  </>
                ) : review?.submittedAt ? (
                  <>
                    已等待 <Elapsed since={review.submittedAt} />
                  </>
                ) : (
                  "等待复核"
                )}
              </p>
            </>
          ) : (
            "专业管理员核对后，在第五步提交达成度审核。"
          )}
        </div>
      </section>
      <h3 className="mt-5 mb-3 font-semibold text-slate-900">办理节点</h3>
      <ol>
        {nodes.map((node, i) => {
          const active =
            !node.done &&
            flow.completed === i &&
            !returned &&
            !(paused && i === 3);
          return (
            <li
              key={node.name}
              className="relative flex items-start gap-2 pb-4 last:pb-1"
            >
              {i < 3 && (
                <div className="absolute top-5 bottom-0 left-[10px] border-l border-slate-200" />
              )}
              <span
                className={
                  "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold " +
                  (node.done
                    ? "bg-emerald-600 text-white"
                    : active
                      ? "bg-sky-600 text-white ring-4 ring-sky-100"
                      : "bg-slate-100 text-slate-500")
                }
              >
                {node.done ? (
                  <Check size={13} />
                ) : active ? (
                  <Clock3 size={13} />
                ) : (
                  i + 1
                )}
              </span>
              <div className="min-w-0 grow leading-5">
                <div className="flex flex-wrap justify-between gap-x-2">
                  <strong
                    className={active ? "text-sky-700" : "text-slate-800"}
                  >
                    {node.name}
                  </strong>
                  {node.done || node.at ? name(node.by) : null}
                </div>
                <p>{node.detail}</p>
                {node.at && (
                  <time className="tabular-nums">{stamp(node.at)}</time>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap justify-between gap-1">
          <b className="text-slate-800">最近动态</b>
          <time>{stamp(latest?.createdAt)}</time>
        </div>
        <p className="leading-5">
          {latest
            ? name(latest.actorId) + " · " + latest.label
            : "首次提交后将显示审核记录。"}
        </p>
        {showAll}
      </div>
    </>
  );
  return (
    <>
      <aside
        aria-label="审核进度"
        className={
          "order-first min-w-0 text-xs text-slate-600 " +
          (!collapsed ? "xl:sticky xl:top-20 xl:order-last xl:self-start" : "")
        }
      >
        {/* 窄屏（< xl）仍保留紧凑顶栏入口；宽屏（xl+）改为右侧边缘悬浮拉手，不占顶部纵向空间 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 xl:hidden">
          <span className="font-semibold text-sky-900">
            {cycle.name} ·{" "}
            {batch.report ? flow.stage : batch.subject + " · " + batch.label}{" "}
            {flow.submitted
              ? " · " + flow.reviewCount + "/" + total + " 项"
              : ""}
          </span>
          <div className="flex">
            <button
              type="button"
              className={link}
              onClick={() => {
                setView("summary");
                setDrawerOpen(true);
              }}
            >
              审核进度
            </button>
            <button type="button" className={link} onClick={history}>
              审核记录 · {entries.length}
            </button>
          </div>
        </div>

        {/* 宽屏收起态：固定在右边缘的悬浮拉手（零跳变、不占正文高度） */}
        {collapsed && (
          <button
            type="button"
            onClick={toggle}
            title={`展开审核进度侧栏（当前：${flow.stage} · ${entries.length} 条记录）`}
            aria-label="展开审核进度侧栏"
            className="fixed top-1/2 right-0 z-30 hidden -translate-y-1/2 cursor-pointer flex-col items-center gap-1.5 rounded-l-2xl border border-r-0 border-sky-200/90 bg-white/95 px-2 py-3.5 text-slate-700 shadow-md backdrop-blur-xs transition-all hover:border-sky-400 hover:bg-sky-50 hover:pr-2.5 hover:pl-2.5 hover:text-sky-800 xl:flex"
          >
            <ChevronLeft className="size-4 text-sky-700" />
            <span className="text-[11px] font-bold tracking-widest [writing-mode:vertical-rl]">
              审核进度
            </span>
            <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 tabular-nums">
              {entries.length}
            </span>
          </button>
        )}

        {/* 宽屏展开态：右侧粘性侧栏 + 左边缘快捷收起圆钮 */}
        {!collapsed && (
          <div className="relative hidden xl:block">
            <button
              type="button"
              onClick={toggle}
              title="收起审核进度侧栏"
              aria-label="收起审核进度侧栏"
              className="absolute top-6 -left-3.5 z-10 flex size-7 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-sky-700 shadow-sm transition hover:border-sky-400 hover:bg-sky-50"
            >
              <ChevronRight className="size-4" />
            </button>
            <div className="max-h-[calc(100dvh-7rem)] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-bold text-slate-900">审核进度</h2>
                <span className="text-[11px] text-slate-500">
                  {connected ? "实时同步" : "定时刷新"}
                </span>
                <button type="button" className={link} onClick={toggle}>
                  <PanelRightClose size={14} />
                  收起
                </button>
              </div>
              <div className="p-4">{summary}</div>
            </div>
          </div>
        )}
      </aside>
      <AdminModal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        size="md"
        placement="right"
        title={view === "history" ? "审核记录" : "审核进度"}
        description={batch.identity}
      >
        <div className="text-xs text-slate-600">
          {view === "summary" ? (
            summary
          ) : (
            <>
              <div className="mb-4">
                <ReviewComparison
                  stacked
                  entries={entries}
                  workspaceId={workspaceId}
                  cycleId={cycle.id}
                  identity={batch.identity}
                />
              </div>
              <div className="mb-5 flex items-center justify-between">
                <span>共 {logs.length} 条 · 最新在前</span>
                <select
                  aria-label="送审版本"
                  className="rounded-lg border border-slate-200 p-2"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="all">全部记录</option>
                  <option value="plan">培养方案</option>
                  {versions.map((v) => (
                    <option key={v} value={String(v)}>
                      达成度报告 V{v}
                    </option>
                  ))}
                </select>
              </div>
              {!logs.length && (
                <p>尚未送审。提交后可查看办理人、办理时间与审核意见。</p>
              )}
              {logs.map((e) => (
                <article
                  key={e.id}
                  className="relative ml-1 space-y-1 border-l border-slate-200 pb-6 pl-5 leading-5"
                >
                  <i className="absolute top-1.5 -left-1 size-2 rounded-full bg-sky-600 ring-4 ring-sky-100" />
                  <div className="flex flex-wrap justify-between">
                    <b className="rounded bg-sky-50 px-2 text-sky-800">
                      {e.label.startsWith("方案")
                        ? "培养方案"
                        : e.version
                          ? "达成度 V" + e.version
                          : "历史记录"}
                    </b>
                    <time>{stamp(e.createdAt, true)}</time>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {e.label}
                  </h3>
                  <p>
                    {name(e.actorId)}
                    {e.role && " · " + e.role}
                  </p>
                  <p className="break-words whitespace-pre-line">{e.reason}</p>
                  {e.courses?.length ? <p>{e.courses.join("、")}</p> : null}
                </article>
              ))}
            </>
          )}
        </div>
      </AdminModal>
    </>
  );
}
