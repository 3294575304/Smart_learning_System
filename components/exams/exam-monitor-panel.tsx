"use client";

import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { requestAssignmentApi } from "@/components/assignments/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { examAttendanceLabels } from "@/services/exams/monitor-state";
import type { getExamMonitor } from "@/services/exams/monitor";

type Monitor = Awaited<ReturnType<typeof getExamMonitor>>;
type Filter = "ALL" | "ALERT" | "IN_PROGRESS" | "SUBMITTED";

const PAGE_SIZE = 10;

const FILTER_ORDER: Array<{ value: Filter; label: string }> = [
  { value: "ALL", label: "全部" },
  { value: "ALERT", label: "切屏超限" },
  { value: "IN_PROGRESS", label: "作答中" },
  { value: "SUBMITTED", label: "已收卷" },
];

function attendanceStatusTone(
  state: Monitor["rows"][number]["state"],
  isOverLimit: boolean,
): StatusTone {
  if (isOverLimit) return "danger";
  if (state === "SUBMITTED" || state === "AUTO_SUBMITTED") return "success";
  if (state === "IN_PROGRESS" || state === "COLLECTING") return "info";
  return "neutral";
}

function buildPageItems(
  current: number,
  total: number,
): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: (number | "ellipsis")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

const time = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("zh-CN", {
        hour12: false,
        timeZone: "Asia/Shanghai",
      })
    : "—";

export function ExamMonitorPanel({
  examId,
  initial,
  endpoint,
  monitorHref,
}: {
  examId: string;
  initial: Monitor;
  endpoint: string;
  monitorHref: string;
}) {
  const [monitor, setMonitor] = useState(initial);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(
    async (manual = false) => {
      if (manual) setBusy(true);
      if (activeRequest.current) return;
      const controller = new AbortController();
      activeRequest.current = controller;
      const result = await requestAssignmentApi<Monitor>(endpoint, {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      });
      if (controller.signal.aborted) return;
      activeRequest.current = null;
      setBusy(false);
      if (result.success) {
        setMonitor(result.data);
        setError("");
      } else setError(result.error);
    },
    [endpoint],
  );

  useEffect(() => {
    if (!monitor.live) return;
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const interval = window.setInterval(update, 5000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    };
  }, [monitor.live, refresh]);

  useEffect(
    () => () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    },
    [],
  );

  const overLimit = useCallback(
    (row: Monitor["rows"][number]) =>
      row.switches > monitor.allowedSwitches || row.reason === "SWITCH_LIMIT",
    [monitor.allowedSwitches],
  );
  const received = useCallback(
    (row: Monitor["rows"][number]) =>
      row.state === "SUBMITTED" || row.state === "AUTO_SUBMITTED",
    [],
  );

  const counts = useMemo(
    () => ({
      ALL: monitor.rows.length,
      IN_PROGRESS: monitor.rows.filter(
        (row) => row.state === "IN_PROGRESS" || row.state === "COLLECTING",
      ).length,
      SUBMITTED: monitor.rows.filter(received).length,
      ALERT: monitor.rows.filter(overLimit).length,
    }),
    [monitor.rows, overLimit, received],
  );

  const filteredRows = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const list = monitor.rows.filter((row) => {
      if (
        filter === "IN_PROGRESS" &&
        row.state !== "IN_PROGRESS" &&
        row.state !== "COLLECTING"
      ) {
        return false;
      }
      if (filter === "SUBMITTED" && !received(row)) return false;
      if (filter === "ALERT" && !overLimit(row)) return false;
      if (
        q &&
        !row.name.toLowerCase().includes(q) &&
        !(row.studentNo ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    // 切屏异常考生优先置顶，其次作答中
    return [...list].sort((a, b) => {
      const alertDiff = Number(overLimit(b)) - Number(overLimit(a));
      if (alertDiff !== 0) return alertDiff;
      const liveA = a.state === "IN_PROGRESS" || a.state === "COLLECTING";
      const liveB = b.state === "IN_PROGRESS" || b.state === "COLLECTING";
      return Number(liveB) - Number(liveA);
    });
  }, [filter, keyword, monitor.rows, overLimit, received]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const visibleRows = filteredRows.slice(startIndex, startIndex + PAGE_SIZE);
  const endIndex = startIndex + visibleRows.length;
  const pageItems = buildPageItems(safePage, totalPages);

  const submittedRate =
    counts.ALL > 0 ? `${((counts.SUBMITTED / counts.ALL) * 100).toFixed(1)}%` : "0.0%";

  return (
    <div className="space-y-4">
      {/* 4 格考场态势速览 */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="bg-card rounded-xl border border-slate-200 p-4">
          <dt className="text-xs text-slate-500">应考总人数</dt>
          <dd className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {counts.ALL}
          </dd>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            允许切屏 ≤ {monitor.allowedSwitches} 次
          </p>
        </div>
        <div className="bg-card rounded-xl border border-slate-200 p-4">
          <dt className="text-xs text-slate-500">作答中</dt>
          <dd className="mt-1 text-2xl font-bold text-sky-700 tabular-nums">
            {counts.IN_PROGRESS}
          </dd>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            {monitor.live ? (
              <>
                <span
                  aria-hidden="true"
                  className="sl-live-dot inline-block size-2 rounded-full bg-emerald-500"
                />
                <span>实时心跳同步中</span>
              </>
            ) : (
              <span>当前非实时考试时段</span>
            )}
          </p>
        </div>
        <div className="bg-card rounded-xl border border-slate-200 p-4">
          <dt className="text-xs text-slate-500">已收卷</dt>
          <dd className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
            {counts.SUBMITTED}
          </dd>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            交卷率 {submittedRate}
          </p>
        </div>
        <div className="bg-card rounded-xl border border-slate-200 p-4">
          <dt className="text-xs text-slate-500">切屏超限告警</dt>
          <dd
            className={`mt-1 text-2xl font-bold tabular-nums ${
              counts.ALERT > 0 ? "text-rose-700" : "text-slate-900"
            }`}
          >
            {counts.ALERT}
          </dd>
          <p className="mt-1 text-xs text-slate-500">
            {counts.ALERT > 0 ? "异常考生已自动置顶" : "考场秩序正常"}
          </p>
        </div>
      </dl>

      {/* 分页 + 搜索考生明细表 */}
      <section className="bg-card overflow-hidden rounded-xl border border-slate-200">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              考生作答与切屏明细
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
              <span>
                上次更新 {time(monitor.checkedAt)}
                {monitor.live ? " · 每 5 秒自动刷新" : ""}
              </span>
              <RefreshFeedback active={busy} className="ms-1" />
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void refresh(true)}
            className="tt-btn-line disabled:opacity-50"
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-3.5 ${busy ? "animate-spin" : ""}`}
            />
            刷新状态
          </button>
        </header>

        {error ? (
          <p
            role="alert"
            className="mx-5 mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
          >
            状态暂未更新，正在显示上次结果。{error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-5 py-2.5">
          <SegmentedTabs
            ariaLabel="考生状态筛选"
            items={FILTER_ORDER.map((item) => ({
              value: item.value,
              label: `${item.label} ${counts[item.value]}`,
            }))}
            onChange={(next) => {
              setFilter(next);
              setPage(1);
            }}
            value={filter}
          />
          <div className="relative flex items-center">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400"
            />
            <input
              aria-label="搜索考生姓名或学号"
              className="h-8 w-52 rounded-lg border border-slate-200 bg-white pr-7 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
              onChange={(event) => {
                setKeyword(event.target.value);
                setPage(1);
              }}
              placeholder="搜索姓名或学号…"
              type="search"
              value={keyword}
            />
            {keyword ? (
              <button
                aria-label="清空搜索"
                className="absolute right-2 text-slate-400 hover:text-slate-700"
                onClick={() => {
                  setKeyword("");
                  setPage(1);
                }}
                type="button"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {visibleRows.length ? (
          <>
            <div
              key={`${filter}-${safePage}`}
              className="sl-fade-slide overflow-x-auto"
            >
              <table className="tt-sticky-table w-full min-w-[680px] text-left text-sm">
                <thead className="text-muted-foreground border-b bg-slate-50/80 text-xs">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">学生</th>
                    <th className="px-4 py-2.5 font-medium">作答状态</th>
                    <th className="px-4 py-2.5 font-medium">切屏</th>
                    <th className="px-4 py-2.5 font-medium">最近同步／交卷</th>
                    <th className="px-5 py-2.5 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.map((row) => {
                    const isAlert = overLimit(row);
                    return (
                      <tr
                        key={row.id}
                        id={
                          row.submissionId
                            ? `monitor-${row.submissionId}`
                            : undefined
                        }
                        className={`scroll-mt-24 ${isAlert ? "bg-rose-50/40" : ""}`}
                      >
                        <td className="px-5 py-2.5">
                          <span className="font-medium text-slate-900">
                            {row.name}
                          </span>
                          <span className="ml-2 font-mono text-xs text-slate-500 tabular-nums">
                            {row.studentNo ?? "—"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge
                              tone={attendanceStatusTone(row.state, isAlert)}
                            >
                              {examAttendanceLabels[row.state]}
                            </StatusBadge>
                            {row.reason === "TIME_UP" ? (
                              <span className="text-xs text-slate-500">
                                到时收卷
                              </span>
                            ) : row.reason === "SWITCH_LIMIT" ? (
                              <span className="text-xs font-medium text-rose-700">
                                切屏超限收卷
                              </span>
                            ) : row.reason === "PAGE_EXIT" ? (
                              <span className="text-xs text-slate-500">
                                离开考试页自动交卷
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs tabular-nums">
                          <span
                            className={
                              isAlert
                                ? "font-semibold text-rose-700"
                                : "font-medium text-slate-700"
                            }
                          >
                            {row.switches} 次{isAlert ? " · 超限" : ""}
                          </span>
                          {row.windowSwitches > 0 ? (
                            <span className="ml-1.5 text-slate-400">
                              （离开 {row.windowSwitches} 次）
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                          {time(row.submittedAt ?? row.lastSavedAt)}
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          {row.submissionId ? (
                            <Link
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                              href={personalWorkHref(
                                monitor.assignmentId,
                                row.submissionId,
                                `${monitorHref}#monitor-${row.submissionId}`,
                                "ALL",
                                examId,
                              )}
                            >
                              <Eye aria-hidden="true" className="size-3.5" />
                              查看答卷
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400">
                              暂无答卷
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredRows.length > PAGE_SIZE ? (
              <nav
                aria-label="考生名单分页"
                className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/50 px-5 py-2.5"
              >
                <p className="text-xs text-slate-500 tabular-nums">
                  显示第{" "}
                  <strong className="font-semibold text-slate-700">
                    {startIndex + 1}–{endIndex}
                  </strong>{" "}
                  条，共{" "}
                  <strong className="font-semibold text-slate-700">
                    {filteredRows.length}
                  </strong>{" "}
                  名考生 · 第 {safePage} / {totalPages} 页
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" className="size-3.5" />
                    上一页
                  </button>
                  {pageItems.map((item, idx) =>
                    item === "ellipsis" ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="inline-flex h-8 min-w-6 items-center justify-center text-xs text-slate-400 select-none"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        aria-current={item === safePage ? "page" : undefined}
                        className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium tabular-nums transition-colors ${
                          item === safePage
                            ? "border-sky-700 bg-sky-700 text-white shadow-xs"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                        key={item}
                        onClick={() => setPage(item)}
                        type="button"
                      >
                        {item}
                      </button>
                    ),
                  )}
                  <button
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    type="button"
                  >
                    下一页
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              </nav>
            ) : null}
          </>
        ) : (
          <div className="p-6">
            <EmptyState
              compact
              action={
                monitor.rows.length > 0 && (filter !== "ALL" || keyword) ? (
                  <button
                    type="button"
                    className="tt-btn-line"
                    onClick={() => {
                      setFilter("ALL");
                      setKeyword("");
                      setPage(1);
                    }}
                  >
                    查看全部考生
                  </button>
                ) : undefined
              }
              description={
                monitor.rows.length
                  ? "可切换其他考生状态或清空搜索关键词查看。"
                  : "班级加入学生后，将在这里实时展示考生作答与切屏状态。"
              }
              icon={Users}
              title={
                monitor.rows.length ? "当前筛选下暂无考生" : "本班暂无在读考生"
              }
            />
          </div>
        )}
      </section>
    </div>
  );
}
