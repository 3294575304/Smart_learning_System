"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  Clock3,
  History,
  RefreshCw,
} from "lucide-react";
import { AttendanceStatusBadge } from "@/components/attendance/attendance-status";
import { requestApi } from "@/components/courses/request-api";
import { NineDotPatternInput } from "@/components/attendance/nine-dot-pattern";
import { StudentActivityPagination } from "@/components/dashboard/student-activity-list";
import { classroomFilterHref } from "@/components/dashboard/student-classroom-filter";
import type { loadActivityAttendance } from "@/services/student-experience/activity-service";
import {
  activityHref,
  withAssignmentTaskReturn,
  type ActivityQuery,
  type ActivityStatus,
} from "@/services/student-experience/activity-query";
import { attendanceSignInState } from "@/services/student-experience/task-policy";
type RecordView = {
  id: string;
  currentStatus: string;
  signedAt: Date | null;
  session: {
    id: string;
    title: string;
    status: string;
    signInMethod: "DIRECT" | "LOCATION" | "CODE" | "GRAPHIC";
    locationRadiusMeters: number | null;
    startsAt: Date;
    signInOpensAt: Date | string;
    signInClosesAt: Date | string;
    course: { name: string };
    classroom: { name: string };
  };
  revisions: Array<{
    id: string;
    previousStatus: string;
    newStatus: string;
    reason: string | null;
  }>;
};
const labels: Record<string, string> = {
  PENDING: "未签到/待确认",
  PRESENT: "已签到",
  LATE: "迟到",
  EARLY_LEAVE: "早退",
  LEAVE: "请假",
  ABSENT: "缺勤",
};

type AttendanceSummary = { rate: string | null; denominator: number };
type AttendanceCounts = Awaited<
  ReturnType<typeof loadActivityAttendance>
>["statusCounts"];
type AttendanceListOptions = {
  query: ActivityQuery;
  returnTo?: string;
  classrooms: Array<{ id: string; name: string; courseName: string | null }>;
  summary: AttendanceSummary;
  statusCounts: AttendanceCounts;
};

export function StudentAttendanceList({
  initialRecords,
  pagination,
  ...list
}: AttendanceListOptions & {
  initialRecords: RecordView[];
  pagination: { page: number; totalPages: number; total: number };
}) {
  const showSummary = useSearchParams()?.get("attendanceView") === "summary";
  const { courseId, classroomId, status } = list.query;
  return (
    <>
      <StudentAttendanceView
        key={`${courseId ?? "all"}:${classroomId ?? "all"}:${status}:${pagination.page}`}
        initialRecords={initialRecords}
        courseId={courseId}
        classroomId={classroomId}
        list={{ ...list, showSummary }}
      />
      {!showSummary && (
        <StudentActivityPagination
          view="attendance"
          query={list.query}
          returnTo={list.returnTo}
          pagination={pagination}
        />
      )}
    </>
  );
}

function AttendanceSummaryCards({
  summary: { rate, denominator },
  statusCounts: counts,
}: Pick<AttendanceListOptions, "summary" | "statusCounts">) {
  const numericRate = rate ? Number.parseFloat(rate) : 0;
  return (
    <section
      aria-label="出勤汇总"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <div className="flex flex-col justify-between gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4.5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
          <span>综合出勤率</span>
          {rate !== null ? (
            <span
              className={`font-semibold ${
                numericRate >= 90
                  ? "text-emerald-700"
                  : numericRate >= 75
                    ? "text-amber-700"
                    : "text-rose-700"
              }`}
            >
              {numericRate >= 90 ? "良好" : numericRate >= 75 ? "一般" : "偏低"}
            </span>
          ) : null}
        </div>
        <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
          {rate === null ? "—" : `${rate}%`}
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{
              width: `${rate === null ? 0 : Math.min(100, Math.max(0, numericRate))}%`,
            }}
          />
        </div>
        <p className="text-[11px] text-slate-500">
          {rate === null ? "暂无已完成的有效课堂" : "仅统计已结束的有效课堂"}
        </p>
      </div>

      <div className="flex flex-col justify-between gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4.5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="text-xs font-medium text-slate-500">有效课堂</span>
        <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
          {denominator}
          <span className="ml-1 text-xs font-medium text-slate-500">次</span>
        </p>
        <p className="text-[11px] text-slate-500">
          共 {denominator} 次有效课堂，全部记录 {counts.all} 条
        </p>
      </div>

      <div className="flex flex-col justify-between gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4.5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="text-xs font-medium text-slate-500">正常出勤</span>
        <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">
          {counts.present}
          <span className="ml-1 text-xs font-medium text-slate-500">次</span>
        </p>
        <p className="text-[11px] text-slate-500">按时完成课堂签到</p>
      </div>

      <div className="flex flex-col justify-between gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4.5 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <span className="text-xs font-medium text-slate-500">
          迟到 / 早退 / 缺勤
        </span>
        <p
          className={`text-2xl font-extrabold tabular-nums ${
            counts.issue > 0 ? "text-amber-700" : "text-slate-900"
          }`}
        >
          {counts.issue}
          <span className="ml-1 text-xs font-medium text-slate-500">次</span>
        </p>
        <p className="text-[11px] text-slate-500">待签到 {counts.todo} 次</p>
      </div>
      <p className="text-xs leading-5 text-slate-500 sm:col-span-2 lg:col-span-4">
        出勤率只统计已结束的课堂，未确认、请假和已取消的场次不计入。正常出勤和异常次数包含进行中的课堂。
      </p>
    </section>
  );
}

export function StudentAttendanceView({
  initialRecords,
  courseId,
  classroomId,
  sessionId,
  list,
}: {
  initialRecords: RecordView[];
  courseId?: string;
  classroomId?: string;
  sessionId?: string;
  list?: AttendanceListOptions & { showSummary: boolean };
}) {
  const [records, setRecords] = useState(initialRecords);
  const [expandedRevisions, setExpandedRevisions] = useState<
    Record<string, boolean>
  >({});
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [patterns, setPatterns] = useState<Record<string, number[]>>({});
  const [now, setNow] = useState(0);
  const requestInFlight = useRef(false);
  const reloadRevision = useRef(0);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => setRecords(initialRecords), [initialRecords]);
  const reload = useCallback(async () => {
    if (!sessionId) {
      setError(null);
      startRefresh(() => router.refresh());
      return;
    }
    const revision = ++reloadRevision.current;
    const attendanceUrl = `/api/student/attendance/${encodeURIComponent(sessionId)}`;
    try {
      const result = await requestApi<{
        records: RecordView[];
      }>(attendanceUrl);
      if (revision !== reloadRevision.current) return;
      if (result.success) {
        setRecords(result.data.records);
        setError(null);
      } else {
        if (sessionId) setRecords([]);
        setError("记录更新失败，请点击刷新记录重试。" + result.error);
      }
    } catch {
      if (revision === reloadRevision.current)
        setError("记录更新失败，请检查网络后重试。");
    }
  }, [router, sessionId, startRefresh]);
  useEffect(() => {
    const refresh = () => {
      if (!requestInFlight.current && document.visibilityState === "visible")
        void reload();
    };
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);
  async function sign(
    sessionId: string,
    proof:
      | { method: "DIRECT" }
      | { method: "LOCATION" }
      | { method: "CODE"; code: string }
      | { method: "GRAPHIC"; pattern: number[] },
  ) {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    reloadRevision.current += 1;
    setPending(sessionId);
    setError(null);
    setNotice(null);
    try {
      let signInProof: unknown = proof;
      if (proof.method === "LOCATION") {
        if (!navigator.geolocation) {
          setError("当前浏览器不支持定位签到。");
          return;
        }
        const position = await new Promise<GeolocationPosition>(
          (resolve, reject) =>
            navigator.geolocation.getCurrentPosition(
              resolve,
              (error) =>
                reject(
                  new Error(
                    error.code === error.PERMISSION_DENIED
                      ? "请允许浏览器使用定位后重试。"
                      : error.code === error.POSITION_UNAVAILABLE
                        ? "无法获取当前位置，请检查设备定位设置。"
                        : "定位超时，请重试。",
                  ),
                ),
              {
                enableHighAccuracy: true,
                timeout: 15_000,
                maximumAge: 0,
              },
            ),
        );
        signInProof = {
          method: "LOCATION",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        };
      }
      const response = await requestApi<{
        record: { currentStatus: string; signedAt: Date | string | null };
      }>(`/api/student/attendance/${encodeURIComponent(sessionId)}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(signInProof),
      });
      if (!response.success) {
        setError(response.error);
        return;
      }
      setNotice("签到成功。");
      setRecords((current) =>
        current.map((record) =>
          record.session.id === sessionId
            ? {
                ...record,
                currentStatus: response.data.record.currentStatus,
                signedAt: response.data.record.signedAt
                  ? new Date(response.data.record.signedAt)
                  : null,
              }
            : record,
        ),
      );
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "签到失败，请重试。");
    } finally {
      requestInFlight.current = false;
      setPending(null);
    }
  }
  const availableRecords = records.filter(
    (record) =>
      now > 0 &&
      record.currentStatus === "PENDING" &&
      attendanceSignInState(record.session, new Date(now)) === "AVAILABLE",
  );
  const availableIds = new Set(availableRecords.map((record) => record.id));
  const visibleRecords = records
    .slice()
    .sort(
      (a, b) => Number(availableIds.has(b.id)) - Number(availableIds.has(a.id)),
    );
  const activeSignInRecords = visibleRecords.filter(
    (record) => availableIds.has(record.id) || Boolean(sessionId),
  );
  const compactHistoryRecords = sessionId
    ? []
    : visibleRecords.filter((record) => !availableIds.has(record.id));

  const formatTime = (value: Date | string) =>
    new Date(value).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const formatClock = (value: Date | string) =>
    new Date(value).toLocaleString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  const formatMethod = (record: RecordView) =>
    record.session.signInMethod === "DIRECT"
      ? "普通签到"
      : record.session.signInMethod === "LOCATION"
        ? `位置签到${record.session.locationRadiusMeters ? ` · ${record.session.locationRadiusMeters}m` : ""}`
        : record.session.signInMethod === "CODE"
          ? "签到码"
          : "图形签到";

  const activeStatus = list?.query.status ?? "ALL";
  const counts = list?.statusCounts;

  function navigateStatus(nextStatus: ActivityStatus | "SUMMARY") {
    if (!list) return;
    if (nextStatus === "SUMMARY") {
      // 汇总与记录来自同一份服务端数据，切换时无需重新加载。
      const url = new URL(window.location.href);
      url.searchParams.set("attendanceView", "summary");
      window.history.replaceState(null, "", url);
      return;
    }
    const href = activityHref("attendance", {
      ...list.query,
      status: nextStatus,
      page: 1,
    });
    startRefresh(() => {
      router.push(withAssignmentTaskReturn(href, list.returnTo), {
        scroll: false,
      });
    });
  }

  function navigateClassroom(nextClassroomId: string) {
    const href = classroomFilterHref(
      "/student/attendance",
      window.location.search,
      nextClassroomId,
    );
    startRefresh(() => router.push(href, { scroll: false }));
  }

  return (
    <div className="space-y-4">
      {notice && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          <CheckCircle2 aria-hidden="true" className="size-4" />
          {notice}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <section
        aria-label={list?.showSummary ? "出勤统计" : "签到记录"}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          {!counts ? (
            <h2 className="text-sm font-semibold text-slate-800">本次签到</h2>
          ) : (
            <div
              className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100/90 p-1"
              role="group"
              aria-label="切换出勤视图"
            >
              {(
                [
                  ["ALL", "全部记录", counts.all],
                  ["TODO", "待签到", counts.todo],
                  ["UPCOMING", "待开放", counts.upcoming],
                  ["SUBMITTED", "已出勤", counts.submitted],
                  ["EXPIRED", "已结束 / 未签", counts.expired],
                  ["SUMMARY", "出勤汇总", null],
                ] as const
              ).map(([value, label, count]) => {
                const selected = list?.showSummary
                  ? value === "SUMMARY"
                  : activeStatus === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    disabled={refreshing}
                    onClick={() => navigateStatus(value)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-sky-600 ${
                      selected
                        ? "bg-white text-sky-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {label}
                    {count !== null && (
                      <span
                        className={`tabular-nums ${selected ? "text-sky-600" : "text-slate-400"}`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {list && list.classrooms.length > 0 ? (
              <select
                aria-label="按教学班筛选"
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-sky-500 focus:outline-none"
                disabled={refreshing}
                onChange={(event) => navigateClassroom(event.target.value)}
                value={classroomId ?? ""}
              >
                <option value="">全部教学班</option>
                {list.classrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.courseName ? `${cls.courseName} · ` : ""}
                    {cls.name}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              aria-busy={pending === "refresh" || refreshing}
              disabled={pending !== null || refreshing}
              onClick={() => {
                if (requestInFlight.current) return;
                requestInFlight.current = true;
                setPending("refresh");
                void reload().finally(() => {
                  requestInFlight.current = false;
                  setPending(null);
                });
              }}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw aria-hidden="true" className="size-3.5" />
              {list?.showSummary ? "刷新汇总" : "刷新记录"}
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${refreshing ? "animate-ping bg-sky-500" : "bg-emerald-500"}`}
              />
              {refreshing ? "同步中…" : "自动同步"}
            </span>
          </div>
        </div>

        {list?.showSummary ? (
          <AttendanceSummaryCards
            summary={list.summary}
            statusCounts={list.statusCounts}
          />
        ) : visibleRecords.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 px-6 py-12 text-center">
            <CalendarCheck2
              aria-hidden="true"
              className="mx-auto mb-3 size-9 text-slate-300"
            />
            <p className="text-sm font-medium text-slate-600">
              {activeStatus === "TODO"
                ? "当前没有待签到课堂"
                : activeStatus === "UPCOMING"
                  ? "当前没有待开放的签到"
                  : activeStatus === "SUBMITTED"
                    ? "还没有已确认的出勤记录"
                    : activeStatus === "EXPIRED"
                      ? "当前没有已结束或未签记录"
                      : courseId && classroomId
                        ? "本班暂无签到记录"
                        : "暂无签到记录"}
            </p>
            <p className="mt-2 text-xs text-slate-400">
              教师发布签到后，通知与记录会自动更新。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* 正在进行的「待签到」或单场详情：高亮展开操作卡 */}
            {activeSignInRecords.map((record) => {
              const active = availableIds.has(record.id);
              const cancelled = record.session.status === "CANCELLED";
              return (
                <article
                  id={`attendance-${record.session.id}`}
                  key={record.id}
                  className={`scroll-mt-24 overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                    active
                      ? "border-sky-300 ring-1 ring-sky-100"
                      : "border-slate-200"
                  }`}
                >
                  <div className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                            active
                              ? "bg-sky-100 text-sky-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          <CalendarCheck2
                            aria-hidden="true"
                            className="size-5"
                          />
                        </span>
                        <div className="min-w-0">
                          <h2 className="font-semibold text-slate-900">
                            {record.session.title}
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {record.session.course.name} ·{" "}
                            {record.session.classroom.name} ·{" "}
                            {formatTime(record.session.signInOpensAt)} –{" "}
                            {formatClock(record.session.signInClosesAt)} ·{" "}
                            {formatMethod(record)}
                          </p>
                        </div>
                      </div>
                      <AttendanceStatusBadge
                        status={cancelled ? "CANCELLED" : record.currentStatus}
                        label={
                          cancelled
                            ? "已取消"
                            : active
                              ? "待签到"
                              : labels[record.currentStatus]
                        }
                      />
                    </div>
                    <div className="mt-3 text-sm">
                      {now > 0 &&
                      attendanceSignInState(record.session, new Date(now)) ===
                        "AVAILABLE" &&
                      record.currentStatus === "PENDING" ? (
                        record.session.signInMethod === "DIRECT" ? (
                          <button
                            className="mt-1 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                            type="button"
                            disabled={pending !== null}
                            onClick={() =>
                              void sign(record.session.id, { method: "DIRECT" })
                            }
                          >
                            {pending === record.session.id
                              ? "签到中…"
                              : "立即签到"}
                          </button>
                        ) : record.session.signInMethod === "LOCATION" ? (
                          <div className="mt-1">
                            <button
                              className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                              type="button"
                              disabled={pending !== null}
                              onClick={() =>
                                void sign(record.session.id, {
                                  method: "LOCATION",
                                })
                              }
                            >
                              {pending === record.session.id
                                ? "定位并签到中…"
                                : "使用当前位置签到"}
                            </button>
                            <p className="mt-1 max-w-xs text-xs text-slate-500">
                              需在教师发布位置的{" "}
                              {record.session.locationRadiusMeters ?? "—"}{" "}
                              米范围内；定位只用于本次核验。
                            </p>
                          </div>
                        ) : record.session.signInMethod === "CODE" ? (
                          <form
                            className="mt-1 flex flex-wrap items-end justify-start gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void sign(record.session.id, {
                                method: "CODE",
                                code: codes[record.session.id] ?? "",
                              });
                            }}
                          >
                            <label className="grid gap-1 text-sm">
                              <span>
                                签到码
                                <FieldRequirement />
                              </span>
                              <input
                                autoComplete="off"
                                value={codes[record.session.id] ?? ""}
                                onChange={(event) =>
                                  setCodes({
                                    ...codes,
                                    [record.session.id]: event.target.value,
                                  })
                                }
                                minLength={4}
                                maxLength={12}
                                pattern="[A-Za-z0-9]{4,12}"
                                required
                                placeholder="输入签到码"
                                className="min-w-36 rounded-md border px-3 py-2 text-sm"
                              />
                            </label>
                            <button
                              className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                              type="submit"
                              disabled={pending !== null}
                            >
                              {pending === record.session.id
                                ? "签到中…"
                                : "提交签到码"}
                            </button>
                          </form>
                        ) : (
                          <form
                            className="mt-1 space-y-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              void sign(record.session.id, {
                                method: "GRAPHIC",
                                pattern: patterns[record.session.id] ?? [],
                              });
                            }}
                          >
                            <p className="text-xs text-slate-500">
                              按照教师展示的图形，在九点阵上依次连接至少 4
                              个点。
                            </p>
                            <NineDotPatternInput
                              value={patterns[record.session.id] ?? []}
                              onChange={(pattern) =>
                                setPatterns({
                                  ...patterns,
                                  [record.session.id]: pattern,
                                })
                              }
                              disabled={pending !== null}
                              label="绘制签到图形"
                            />
                            <button
                              className="w-full rounded-lg bg-sky-700 px-3 py-2 text-sm text-white hover:bg-sky-800 disabled:opacity-50"
                              type="submit"
                              disabled={
                                pending !== null ||
                                (patterns[record.session.id]?.length ?? 0) < 4
                              }
                            >
                              {pending === record.session.id
                                ? "签到中…"
                                : "确认图形签到"}
                            </button>
                          </form>
                        )
                      ) : record.currentStatus === "PENDING" && now > 0 ? (
                        <p className="mt-1 text-xs text-slate-500">
                          {cancelled
                            ? "本次签到已取消"
                            : record.session.status === "SCHEDULED"
                              ? "等待教师开放签到"
                              : attendanceSignInState(
                                    record.session,
                                    new Date(now),
                                  ) === "UPCOMING"
                                ? "尚未到签到时间"
                                : "签到已结束"}
                        </p>
                      ) : null}

                      {record.signedAt && !cancelled && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
                          <CheckCircle2
                            aria-hidden="true"
                            className="size-3.5"
                          />
                          已于 {formatTime(record.signedAt)} 完成签到
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}

            {/* 方案 1：历史签到记录紧凑单行列表（单行 ~66px，一屏轻松看 7–8 条） */}
            {compactHistoryRecords.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="divide-y divide-slate-100">
                  {compactHistoryRecords.map((record) => {
                    const cancelled = record.session.status === "CANCELLED";
                    const revCount = record.revisions.length;
                    const revOpen = Boolean(expandedRevisions[record.id]);
                    return (
                      <article
                        id={`attendance-${record.session.id}`}
                        key={record.id}
                        className="scroll-mt-24 transition-colors hover:bg-slate-50/70"
                      >
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_116px_96px]">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex size-8.5 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                              <CalendarCheck2
                                aria-hidden="true"
                                className="size-4"
                              />
                            </span>
                            <div className="min-w-0">
                              <h2 className="truncate text-sm font-semibold text-slate-900">
                                {record.session.title}
                              </h2>
                              <p className="truncate text-xs text-slate-500">
                                {record.session.course.name} ·{" "}
                                {record.session.classroom.name}
                              </p>
                            </div>
                          </div>

                          <div className="col-span-2 flex flex-wrap items-center gap-2 text-xs text-slate-600 tabular-nums lg:col-span-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock3
                                aria-hidden="true"
                                className="size-3.5 text-slate-400"
                              />
                              {formatTime(record.session.signInOpensAt)} –{" "}
                              {formatClock(record.session.signInClosesAt)}
                            </span>
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              {formatMethod(record)}
                            </span>
                            {record.signedAt && !cancelled ? (
                              <span
                                className="text-[11px] text-emerald-700"
                                title={`签到时间：${formatTime(record.signedAt)}`}
                              >
                                ({formatClock(record.signedAt)} 已签)
                              </span>
                            ) : null}
                          </div>

                          <div className="hidden lg:flex lg:justify-end">
                            {revCount > 0 ? (
                              <button
                                aria-expanded={revOpen}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-sky-700"
                                onClick={() =>
                                  setExpandedRevisions((prev) => ({
                                    ...prev,
                                    [record.id]: !prev[record.id],
                                  }))
                                }
                                type="button"
                              >
                                <History
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                                变更 ({revCount})
                                <ChevronDown
                                  aria-hidden="true"
                                  className={`size-3.5 transition-transform ${revOpen ? "rotate-180" : ""}`}
                                />
                              </button>
                            ) : (
                              <span className="px-2 text-xs text-slate-300">
                                —
                              </span>
                            )}
                          </div>

                          <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 lg:col-auto lg:row-auto">
                            {revCount > 0 ? (
                              <button
                                aria-expanded={revOpen}
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 lg:hidden"
                                onClick={() =>
                                  setExpandedRevisions((prev) => ({
                                    ...prev,
                                    [record.id]: !prev[record.id],
                                  }))
                                }
                                type="button"
                              >
                                变更({revCount})
                              </button>
                            ) : null}
                            <AttendanceStatusBadge
                              status={
                                cancelled ? "CANCELLED" : record.currentStatus
                              }
                              label={
                                cancelled
                                  ? "已取消"
                                  : labels[record.currentStatus]
                              }
                            />
                          </div>
                        </div>

                        {revCount > 0 && revOpen ? (
                          <div className="px-4 pb-3 pl-15 sm:px-5 sm:pl-16">
                            <ol className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-2.5">
                              {record.revisions.map((revision) => (
                                <li
                                  key={revision.id}
                                  className="flex flex-wrap items-center gap-2 text-xs text-slate-600"
                                >
                                  <span className="font-semibold text-slate-700">
                                    {labels[revision.previousStatus]} →{" "}
                                    {labels[revision.newStatus]}
                                  </span>
                                  {revision.reason ? (
                                    <span className="text-slate-500">
                                      · {revision.reason}
                                    </span>
                                  ) : null}
                                </li>
                              ))}
                            </ol>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
