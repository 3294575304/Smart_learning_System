"use client";

import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  PlusCircle,
  RotateCcw,
  Search,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import {
  AttendanceStatusButton,
  AttendanceStatusOptions,
} from "@/components/attendance/attendance-status";
import {
  attendanceMethodLabels,
  requestAttendanceApi,
  sessionLabels,
  type AttendanceRecordRow,
  type AttendanceSessionRow,
  type AttendanceWorkspaceData,
} from "@/components/courses/attendance-client";
import { EmptyState } from "@/components/dashboard/empty-state";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { withClassroomQuery } from "@/lib/course-classroom";
import { correctAttendanceRecordSchema } from "@/services/attendance/schemas";

type ActiveTab = "summary" | "sessions";

const SESSION_TONES: Record<string, StatusTone> = {
  OPEN: "success",
  CLOSED: "neutral",
  CANCELLED: "danger",
};

function countSessionRecords(session: AttendanceSessionRow) {
  let present = 0;
  let late = 0;
  let absent = 0;
  let excused = 0;
  for (const record of session.records) {
    if (record.currentStatus === "PRESENT") present += 1;
    else if (record.currentStatus === "LATE") late += 1;
    else if (record.currentStatus === "ABSENT") absent += 1;
    else if (record.currentStatus === "EXCUSED") excused += 1;
  }
  return { present, late, absent, excused, total: session.records.length };
}

export function AttendanceWorkspace({
  courseId,
  classrooms,
  initialClassroomId,
  initialData = null,
}: {
  courseId: string;
  classrooms: Array<{ id: string; name: string }>;
  initialClassroomId?: string;
  initialData?: AttendanceWorkspaceData | null;
}) {
  const [data, setData] = useState<AttendanceWorkspaceData | null>(initialData);
  const [loading, setLoading] = useState(initialData === null);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("summary");
  const [classroomFilter, setClassroomFilter] = useState(
    initialClassroomId ?? "",
  );
  const [sessionStatusFilter, setSessionStatusFilter] = useState("");
  const [sessionKeyword, setSessionKeyword] = useState("");
  const [sessionPage, setSessionPage] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    session: AttendanceSessionRow;
    record: AttendanceRecordRow;
    status: string;
    reason: string;
  } | null>(null);
  const loadRevision = useRef(0);
  const skipInitialLoad = useRef(initialData !== null);

  const load = useCallback(async () => {
    const revision = ++loadRevision.current;
    setLoading(true);
    try {
      setError(null);
      const result = await requestAttendanceApi<AttendanceWorkspaceData>(
        `/api/teacher/courses/${courseId}/attendance${classroomFilter ? `?classroomId=${classroomFilter}` : ""}`,
      );
      if (revision === loadRevision.current) setData(result);
    } catch (caught) {
      if (revision === loadRevision.current)
        setError(caught instanceof Error ? caught.message : "加载失败。");
    } finally {
      if (revision === loadRevision.current) setLoading(false);
    }
  }, [courseId, classroomFilter]);

  useEffect(() => {
    if (skipInitialLoad.current) {
      skipInitialLoad.current = false;
      return;
    }
    void load();
  }, [load]);

  function correct(session: AttendanceSessionRow, record: AttendanceRecordRow) {
    setDialogError(null);
    setEditing({
      session,
      record,
      status:
        record.currentStatus === "PENDING" ? "PRESENT" : record.currentStatus,
      reason: "",
    });
  }

  async function saveCorrection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    const { session, record } = editing;
    const input = correctAttendanceRecordSchema.safeParse({
      status: editing.status,
      reason: editing.reason,
      expectedRevisionNumber: record.currentRevisionNumber,
    });
    if (!input.success) {
      setDialogError("请选择有效出勤状态并填写纠正原因。");
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      await requestAttendanceApi(
        `/api/teacher/attendance-sessions/${session.id}/records/${record.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input.data),
        },
      );
      await load();
      setEditing(null);
      setMessage("出勤记录已纠正，原记录与修正原因保留。");
    } catch (caught) {
      setDialogError(caught instanceof Error ? caught.message : "纠正失败。");
    } finally {
      setBusy(false);
    }
  }

  const closedSessionCount =
    data?.sessions.filter((session) => session.status === "CLOSED").length ?? 0;

  const filteredSessions = useMemo(() => {
    const list = data?.sessions ?? [];
    const q = sessionKeyword.trim().toLocaleLowerCase();
    return list.filter((session) => {
      if (sessionStatusFilter && session.status !== sessionStatusFilter)
        return false;
      if (
        q &&
        !session.title.toLocaleLowerCase().includes(q) &&
        !session.classroom.name.toLocaleLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data?.sessions, sessionKeyword, sessionStatusFilter]);
  const sessionPageSize = 10;
  const sessionTotalPages = Math.max(
    1,
    Math.ceil(filteredSessions.length / sessionPageSize),
  );
  const effectiveSessionPage = Math.min(sessionPage, sessionTotalPages);
  const pagedSessions = filteredSessions.slice(
    (effectiveSessionPage - 1) * sessionPageSize,
    effectiveSessionPage * sessionPageSize,
  );

  const averageRate = useMemo(() => {
    if (!data) return null;
    const rated = data.summaries
      .map((row) => (row.rate === null ? Number.NaN : Number(row.rate)))
      .filter((value) => Number.isFinite(value));
    if (rated.length === 0) return null;
    const sum = rated.reduce((acc, value) => acc + value, 0);
    return (sum / rated.length).toFixed(1);
  }, [data]);

  const checkInHref = withClassroomQuery(
    `/teacher/courses/${courseId}/check-in`,
    classroomFilter || classrooms[0]?.id,
  );

  return (
    <div className="space-y-5">
      <div className="tt-fbar-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0">
              <select
                data-guide-target="attendance-classroom"
                aria-label="选择班级"
                value={classroomFilter}
                onChange={(e) => {
                  setClassroomFilter(e.target.value);
                  setEditing(null);
                }}
                className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="">全部班级</option>
                {classrooms.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div
              data-guide-target="attendance-tabs"
              aria-label="切换出勤视图"
              className={SECTION_TABS_LIST}
              role="group"
            >
              <button
                aria-pressed={activeTab === "summary"}
                className={sectionTabClass(activeTab === "summary")}
                onClick={() => setActiveTab("summary")}
                type="button"
              >
                学生出勤汇总
                {data ? (
                  <span className="ml-1 text-xs tabular-nums opacity-75">
                    {data.summaries.length}
                  </span>
                ) : null}
              </button>
              <button
                aria-pressed={activeTab === "sessions"}
                className={sectionTabClass(activeTab === "sessions")}
                onClick={() => setActiveTab("sessions")}
                type="button"
              >
                签到场次与明细
                {data ? (
                  <span className="ml-1 text-xs tabular-nums opacity-75">
                    {data.sessions.length}
                  </span>
                ) : null}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {averageRate !== null ? (
              <StatusBadge tone="success">
                平均出勤率 {averageRate}%
              </StatusBadge>
            ) : null}
            <Link
              data-guide-target="attendance-checkin"
              className="tt-btn"
              href={checkInHref}
            >
              <PlusCircle aria-hidden="true" className="size-4" />
              发起课堂签到
            </Link>
          </div>
        </div>
      </div>

      {message ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {message}
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 text-xs font-medium text-rose-800 hover:bg-rose-50"
            onClick={() => void load()}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重试
          </button>
        </div>
      ) : null}

      {activeTab === "summary" ? (
        <section
          aria-busy={loading}
          className={`rounded-xl border border-slate-200 bg-white p-5 transition-opacity ${
            loading && data ? "opacity-60" : ""
          }`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">学生出勤汇总</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {data
                ? `${data.summaries.length} 名学生 · 已结束签到 ${closedSessionCount} 场`
                : "正在加载…"}
            </span>
          </div>
          <p className="mt-2 mb-4 text-xs leading-5 text-slate-500">
            “计入出勤率场次”是每位学生计算出勤率时的有效分母。请假、待确认不计入；场次创建时尚未入班的学生也没有该场记录，因此同一班级的学生可能有不同的计入场次。
          </p>
          {!data && loading ? (
            <p className="py-8 text-center text-sm text-slate-500">
              正在加载出勤汇总…
            </p>
          ) : !data || data.summaries.length === 0 ? (
            <EmptyState
              action={
                <Link
                  data-guide-target="attendance-checkin"
                  className="tt-btn"
                  href={checkInHref}
                >
                  发起课堂签到
                </Link>
              }
              compact
              description="当前范围内尚无在读学生的有效出勤记录。待学生入班并完成至少一场签到后，将在此自动统计出勤率。"
              icon={Users}
              title="暂无学生出勤记录"
            />
          ) : (
            <div className="max-h-[36rem] overflow-auto rounded-lg border border-slate-200">
              <table className="tt-sticky-table w-full min-w-[36rem] text-sm">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left font-medium">
                      学号
                    </th>
                    <th scope="col" className="px-4 py-3 text-left font-medium">
                      姓名
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right font-medium"
                    >
                      出勤率
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 text-right font-medium"
                    >
                      计入出勤率场次
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.summaries.map((row) => (
                    <tr key={row.studentId} className="hover:bg-sky-50/50">
                      <td className="px-4 py-3 whitespace-nowrap text-slate-700 tabular-nums">
                        {row.studentNo ?? "—"}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.displayName}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                        {row.rate === null ? (
                          <span className="text-slate-400">暂无有效分母</span>
                        ) : (
                          <StatusBadge
                            tone={
                              Number(row.rate) >= 85
                                ? "success"
                                : Number(row.rate) >= 60
                                  ? "warning"
                                  : "danger"
                            }
                          >
                            {row.rate}%
                          </StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap text-slate-600 tabular-nums">
                        {row.denominator} 场
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section
          aria-busy={loading}
          className={`rounded-xl border border-slate-200 bg-white p-5 transition-opacity ${
            loading && data ? "opacity-60" : ""
          }`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-slate-900">签到场次与明细</h2>
            <span className="text-xs text-slate-500">
              点击任意学生状态即可弹窗纠偏，原记录与修正原因完整留痕
            </span>
          </div>
          {data && data.sessions.length > 0 ? (
            <div className="tt-fbar mt-3">
              <select
                aria-label="按场次状态筛选"
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900"
                onChange={(event) => {
                  setSessionStatusFilter(event.target.value);
                  setSessionPage(1);
                }}
                value={sessionStatusFilter}
              >
                <option value="">全部场次状态</option>
                <option value="OPEN">签到中</option>
                <option value="CLOSED">已结算</option>
                <option value="SCHEDULED">待开放</option>
                <option value="CANCELLED">已取消</option>
              </select>
              <div className="tt-search min-w-[13rem] flex-1">
                <Search
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-slate-400"
                />
                <input
                  aria-label="搜索签到场次名称或班级"
                  onChange={(event) => {
                    setSessionKeyword(event.target.value);
                    setSessionPage(1);
                  }}
                  placeholder="搜索场次名称或班级"
                  type="search"
                  value={sessionKeyword}
                />
                {sessionKeyword ? (
                  <button
                    aria-label="清除场次搜索"
                    className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                    onClick={() => {
                      setSessionKeyword("");
                      setSessionPage(1);
                    }}
                    type="button"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                ) : null}
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                匹配 {filteredSessions.length} 场
              </span>
            </div>
          ) : null}
          {!data && loading ? (
            <p className="py-8 text-center text-sm text-slate-500">
              正在加载签到场次…
            </p>
          ) : !data || data.sessions.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                action={
                  <Link
                    data-guide-target="attendance-checkin"
                    className="tt-btn"
                    href={checkInHref}
                  >
                    发起课堂签到
                  </Link>
                }
                compact
                description="当前筛选范围内还没有课堂签到记录。点击下方按钮前往发起新签到，结束后系统会自动汇总每位学生的出勤率。"
                icon={CalendarCheck}
                title="暂无签到场次"
              />
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                action={
                  <button
                    className="tt-btn-line"
                    onClick={() => {
                      setSessionStatusFilter("");
                      setSessionKeyword("");
                      setSessionPage(1);
                    }}
                    type="button"
                  >
                    清除筛选条件
                  </button>
                }
                compact
                description="当前筛选条件下没有匹配的签到场次。"
                icon={CalendarCheck}
                title="无匹配场次"
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {pagedSessions.map((session, index) => {
                const counts = countSessionRecords(session);
                return (
                  <details
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4"
                    key={session.id}
                    open={index === 0}
                  >
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {session.title}
                        </span>
                        <span className="text-xs text-slate-600">
                          {session.classroom.name} ·{" "}
                          {attendanceMethodLabels[session.signInMethod] ??
                            session.signInMethod}
                        </span>
                        <StatusBadge
                          tone={SESSION_TONES[session.status] ?? "neutral"}
                        >
                          {sessionLabels[session.status] ?? session.status}
                        </StatusBadge>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                        <StatusBadge tone="success">
                          实到 {counts.present}/{counts.total}
                        </StatusBadge>
                        {counts.late > 0 ? (
                          <StatusBadge tone="warning">
                            迟到 {counts.late}
                          </StatusBadge>
                        ) : null}
                        {counts.absent > 0 ? (
                          <StatusBadge tone="danger">
                            缺勤 {counts.absent}
                          </StatusBadge>
                        ) : null}
                        {counts.excused > 0 ? (
                          <StatusBadge tone="info">
                            请假 {counts.excused}
                          </StatusBadge>
                        ) : null}
                      </div>
                    </summary>
                    <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white px-3">
                      {session.records.map((record) => (
                        <div
                          className="flex items-center justify-between gap-3 py-2.5 text-sm"
                          key={record.id}
                        >
                          <span className="min-w-0 truncate text-slate-800">
                            <span className="mr-2 text-slate-500 tabular-nums">
                              {record.student.profile?.studentNo ?? "—"}
                            </span>
                            {record.student.profile?.displayName ?? "未命名"}
                          </span>
                          <AttendanceStatusButton
                            status={record.currentStatus}
                            studentName={
                              record.student.profile?.displayName ?? "学生"
                            }
                            disabled={busy || session.status === "CANCELLED"}
                            onClick={() => correct(session, record)}
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })}
              {sessionTotalPages > 1 ? (
                <nav
                  aria-label="签到场次分页"
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600"
                >
                  <span className="tabular-nums">
                    共 {filteredSessions.length} 场 · 第 {effectiveSessionPage}{" "}
                    / {sessionTotalPages} 页
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                      disabled={effectiveSessionPage <= 1}
                      onClick={() => setSessionPage(effectiveSessionPage - 1)}
                      type="button"
                    >
                      <ChevronLeft aria-hidden="true" className="size-3.5" />
                      上一页
                    </button>
                    <button
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                      disabled={effectiveSessionPage >= sessionTotalPages}
                      onClick={() => setSessionPage(effectiveSessionPage + 1)}
                      type="button"
                    >
                      下一页
                      <ChevronRight aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                </nav>
              ) : null}
            </div>
          )}
        </section>
      )}

      <EditorDialog
        busy={busy}
        onClose={() => {
          if (!busy) setEditing(null);
        }}
        open={editing !== null}
        title={
          editing
            ? `纠正出勤 · ${editing.record.student.profile?.displayName ?? "学生"}`
            : "纠正出勤"
        }
      >
        {editing ? (
          <form onSubmit={saveCorrection} className="mt-4 space-y-4">
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              场次：{editing.session.title}（{editing.session.classroom.name}）
            </p>
            <AttendanceStatusOptions
              value={editing.status}
              disabled={busy}
              onChange={(status) => setEditing({ ...editing, status })}
            />
            <label className="block text-sm">
              <span className="font-medium text-slate-800">
                纠正原因
                <FieldRequirement />
              </span>
              <input
                required
                maxLength={500}
                disabled={busy}
                placeholder="例如：校医院病假条 / 现场补签核实（Tab 补全）"
                value={editing.reason}
                onKeyDown={(event) =>
                  completePlaceholderExampleOnTab(event, (example) =>
                    setEditing({ ...editing, reason: example }),
                  )
                }
                onChange={(e) =>
                  setEditing({ ...editing, reason: e.target.value })
                }
                className="mt-1 block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </label>
            {dialogError ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
              >
                {dialogError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(null)}
                className="tt-btn-line"
              >
                取消
              </button>
              <button disabled={busy} className="tt-btn" type="submit">
                {busy ? "保存中…" : "保存纠正"}
              </button>
            </div>
          </form>
        ) : null}
      </EditorDialog>
    </div>
  );
}
