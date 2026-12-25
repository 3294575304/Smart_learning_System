"use client";

import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import { Eye, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { requestAssignmentApi } from "@/components/assignments/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { examAttendanceLabels } from "@/services/exams/monitor-state";
import type { getExamMonitor } from "@/services/exams/monitor";

type Monitor = Awaited<ReturnType<typeof getExamMonitor>>;
type Filter = "ALL" | "IN_PROGRESS" | "SUBMITTED" | "ALERT";
const filters: Record<Filter, string> = {
  ALL: "全部",
  IN_PROGRESS: "作答中",
  SUBMITTED: "已收卷",
  ALERT: "切屏超限",
};

function attendanceStatusTone(
  state: Monitor["rows"][number]["state"],
  isOverLimit: boolean,
): StatusTone {
  if (isOverLimit) return "danger";
  if (state === "SUBMITTED" || state === "AUTO_SUBMITTED") return "success";
  if (state === "IN_PROGRESS" || state === "COLLECTING") return "info";
  return "neutral";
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

  const overLimit = (row: Monitor["rows"][number]) =>
    row.switches > monitor.allowedSwitches || row.reason === "SWITCH_LIMIT";
  const received = (row: Monitor["rows"][number]) =>
    row.state === "SUBMITTED" || row.state === "AUTO_SUBMITTED";
  const rows = monitor.rows.filter(
    (row) =>
      filter === "ALL" ||
      (filter === "IN_PROGRESS" &&
        (row.state === "IN_PROGRESS" || row.state === "COLLECTING")) ||
      (filter === "SUBMITTED" && received(row)) ||
      (filter === "ALERT" && overLimit(row)),
  );
  const counts = {
    ALL: monitor.rows.length,
    IN_PROGRESS: monitor.rows.filter(
      (row) => row.state === "IN_PROGRESS" || row.state === "COLLECTING",
    ).length,
    SUBMITTED: monitor.rows.filter(received).length,
    ALERT: monitor.rows.filter(overLimit).length,
  };

  return (
    <section className="bg-card space-y-4 rounded-xl border border-slate-200 p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">考生状态</h2>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs leading-5 text-slate-500 tabular-nums">
            {monitor.live ? (
              <span
                aria-hidden="true"
                className="sl-live-dot inline-block size-2 rounded-full bg-emerald-500"
              />
            ) : null}
            <span>
              上次更新 {time(monitor.checkedAt)} · 允许切屏{" "}
              {monitor.allowedSwitches} 次{monitor.live && " · 每 5 秒刷新"}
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
          <RefreshCw aria-hidden="true" className="size-3.5" />
          刷新状态
        </button>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
        >
          状态暂未更新，正在显示上次结果。{error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-medium text-slate-500">考生状态</span>
        <div role="group" aria-label="考生状态筛选" className="tt-seg-tabs">
          {(Object.keys(filters) as Filter[]).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={item === filter}
              onClick={() => setFilter(item)}
              className="tt-seg-tab tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
            >
              {filters[item]} {counts[item]}
            </button>
          ))}
        </div>
      </div>
      {rows.length ? (
        <div
          key={filter}
          className="ui-panel-enter overflow-x-auto rounded-lg border border-slate-200/85"
        >
          <table className="tt-sticky-table w-full min-w-[680px] text-left text-sm">
            <thead className="text-muted-foreground border-b bg-slate-50/80">
              <tr>
                <th className="px-5 py-3 font-medium">学生</th>
                <th className="px-4 py-3 font-medium">作答状态</th>
                <th className="px-4 py-3 font-medium">切屏</th>
                <th className="px-4 py-3 font-medium">最近同步／交卷</th>
                <th className="px-5 py-3 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  id={
                    row.submissionId ? `monitor-${row.submissionId}` : undefined
                  }
                  className="scroll-mt-24 border-b last:border-0"
                >
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-900">{row.name}</p>
                    <p className="text-muted-foreground mt-1 text-xs tabular-nums">
                      {row.studentNo ?? "—"}
                    </p>
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge
                      tone={attendanceStatusTone(row.state, overLimit(row))}
                    >
                      {examAttendanceLabels[row.state]}
                    </StatusBadge>
                    {row.reason === "TIME_UP" && (
                      <p className="mt-1 text-xs text-slate-500">到时收卷</p>
                    )}
                    {row.reason === "SWITCH_LIMIT" && (
                      <p className="mt-1 text-xs text-rose-700">切屏超限收卷</p>
                    )}
                    {row.reason === "PAGE_EXIT" && (
                      <p className="mt-1 text-xs text-slate-500">
                        离开考试页自动交卷
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums">
                    <span
                      className={
                        overLimit(row)
                          ? "font-semibold text-rose-700"
                          : "font-medium text-slate-900"
                      }
                    >
                      {row.switches} 次{overLimit(row) ? " · 超限" : ""}
                    </span>
                    {row.windowSwitches > 0 && (
                      <p className="mt-1 text-xs text-slate-500">
                        其中窗口离开 {row.windowSwitches} 次
                      </p>
                    )}
                    {(row.fullscreenExits > 0 || row.windowBlurs > 0) && (
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        退出全屏 {row.fullscreenExits} · 历史失焦记录{" "}
                        {row.windowBlurs}
                      </p>
                    )}
                    {row.lastSwitchAt && (
                      <p className="mt-0.5 text-xs text-slate-500">
                        {time(row.lastSwitchAt)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 tabular-nums">
                    {time(row.submittedAt ?? row.lastSavedAt)}
                  </td>
                  <td className="px-5 py-3.5">
                    {row.submissionId ? (
                      <Link
                        className="tt-btn-line"
                        href={personalWorkHref(
                          monitor.assignmentId,
                          row.submissionId,
                          `${monitorHref}#monitor-${row.submissionId}`,
                          "ALL",
                          examId,
                        )}
                      >
                        <Eye aria-hidden="true" className="size-4" />
                        查看答卷
                      </Link>
                    ) : (
                      <span className="text-sm text-slate-400">暂无答卷</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          compact
          action={
            monitor.rows.length > 0 && filter !== "ALL" ? (
              <button
                type="button"
                className="tt-btn-line"
                onClick={() => setFilter("ALL")}
              >
                查看全部考生
              </button>
            ) : undefined
          }
          description={
            monitor.rows.length
              ? "可切换其他考生状态，或查看本班全部考生。"
              : "班级加入学生后，将在这里实时展示考生作答与切屏状态。"
          }
          icon={Users}
          title={
            monitor.rows.length ? "当前筛选下暂无考生" : "本班暂无在读考生"
          }
        />
      )}
      <p className="text-xs text-slate-500">
        作答状态按答卷记录判断，最近同步为服务端收到答案的时间。
      </p>
    </section>
  );
}
