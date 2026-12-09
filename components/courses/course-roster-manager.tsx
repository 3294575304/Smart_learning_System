"use client";

import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { withClassroomQuery } from "@/lib/course-classroom";
import type { RosterMutation } from "@/services/course-rosters/schemas";
import type { listCourseRoster } from "@/services/course-rosters/service";

type Data = Awaited<ReturnType<typeof listCourseRoster>>;
type Row = Data["items"][number];
type Filter = {
  classroomId: string;
  keyword: string;
  status: string;
  page: number;
};

const labels: Record<string, string> = {
  ACTIVE: "在读（已认领）",
  PENDING: "待认领（未改密）",
  REMOVED: "已移出",
};

const statusTones: Record<string, StatusTone> = {
  ACTIVE: "success",
  PENDING: "warning",
  REMOVED: "neutral",
};

export function CourseRosterManager({
  courseId,
  initialData,
  initialClassroomId,
  lockedClassroomId,
  importHref,
}: {
  courseId: string;
  initialData: Data;
  initialClassroomId?: string;
  lockedClassroomId?: string;
  importHref?: string;
}) {
  const router = useRouter();
  const [data, setData] = useState(initialData);
  const [filter, setFilter] = useState<Filter>({
    classroomId: lockedClassroomId ?? initialClassroomId ?? "",
    keyword: "",
    status: "ACTIVE",
    page: 1,
  });
  const [keyword, setKeyword] = useState("");
  const [addedStudentToast, setAddedStudentToast] = useState<string | null>(
    null,
  );
  const addButton = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  const activeRequest = useRef(0);
  const requestController = useRef<AbortController | null>(null);
  const firstQuery = useRef(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [form, setForm] = useState<{
    mode: "ADD" | "EDIT";
    row?: Row;
    classroomId: string;
    studentNo: string;
    name: string;
  } | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [bulkRemoveOpen, setBulkRemoveOpen] = useState(false);

  const removableRows = useMemo(
    () => data.items.filter((row) => row.canManage && row.status !== "REMOVED"),
    [data.items],
  );
  const selectedRemovableRows = useMemo(
    () =>
      removableRows.filter((row) =>
        selectedRowKeys.includes(row.kind + row.id),
      ),
    [removableRows, selectedRowKeys],
  );

  async function executeBulkRemove() {
    if (busy || selectedRemovableRows.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    let removed = 0;
    let failed = 0;
    try {
      for (const row of selectedRemovableRows) {
        const response = await fetch(
          `/api/teacher/courses/${courseId}/roster`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "REMOVE",
              kind: row.kind,
              id: row.id,
              expectedUpdatedAt: row.updatedAt,
            }),
          },
        );
        const body = await response.json().catch(() => null);
        if (response.ok && body?.success) removed += 1;
        else failed += 1;
      }
      setBulkRemoveOpen(false);
      setSelectedRowKeys([]);
      setNotice(
        failed > 0
          ? `已批量移出 ${removed} 名学生，${failed} 名处理失败（可刷新核对）。`
          : `已批量移出 ${removed} 名学生，历史记录保留。`,
      );
      await load(filter);
      if (lockedClassroomId) router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "网络异常，请重试");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (wasAdding.current && form?.mode !== "ADD") addButton.current?.focus();
    wasAdding.current = form?.mode === "ADD";
  }, [form?.mode]);

  function closeForm() {
    if (busy) return;
    setForm(null);
    setError("");
  }

  const resolvedImportHref = useMemo(() => {
    if (!importHref) return undefined;
    if (lockedClassroomId) return importHref;
    const selectedId = filter.classroomId;
    if (selectedId) {
      const canEditSelected = data.editableClassrooms.some(
        (c) => c.id === selectedId,
      );
      return canEditSelected
        ? withClassroomQuery(
            `/teacher/courses/${courseId}/students/import`,
            selectedId,
          )
        : undefined;
    }
    return data.editableClassrooms.length > 0
      ? `/teacher/courses/${courseId}/students/import`
      : undefined;
  }, [
    courseId,
    data.editableClassrooms,
    filter.classroomId,
    importHref,
    lockedClassroomId,
  ]);

  const selectedClassroomName = useMemo(
    () =>
      filter.classroomId
        ? data.classrooms.find((c) => c.id === filter.classroomId)?.name
        : undefined,
    [data.classrooms, filter.classroomId],
  );

  const load = useCallback(
    async (next: Filter) => {
      const requestId = ++activeRequest.current;
      requestController.current?.abort();
      const controller = new AbortController();
      requestController.current = controller;
      setLoading(true);
      setError("");
      const params = new URLSearchParams({
        keyword: next.keyword.trim(),
        status: next.status,
        page: String(next.page),
      });
      const classroomId = lockedClassroomId ?? next.classroomId;
      if (classroomId) params.set("classroomId", classroomId);
      const response = await requestApi<Data>(
        `/api/teacher/courses/${courseId}/roster?${params}`,
        { cache: "no-store", signal: controller.signal },
      );
      if (requestId !== activeRequest.current || controller.signal.aborted)
        return;
      if (response.success) setData(response.data);
      else setError(response.error);
      setLoading(false);
    },
    [courseId, lockedClassroomId],
  );

  useEffect(() => {
    if (firstQuery.current) {
      firstQuery.current = false;
      return;
    }
    void load(filter);
  }, [filter, load]);

  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilter((current) =>
          current.keyword === keyword.trim()
            ? current
            : { ...current, keyword: keyword.trim(), page: 1 },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [keyword]);

  useEffect(
    () => () => {
      activeRequest.current += 1;
      requestController.current?.abort();
    },
    [],
  );

  function handleClassroomChange(nextClassroomId: string) {
    setFilter({
      ...filter,
      classroomId: nextClassroomId,
      keyword: keyword.trim(),
      page: 1,
    });
    if (!lockedClassroomId && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextClassroomId) url.searchParams.set("classroomId", nextClassroomId);
      else url.searchParams.delete("classroomId");
      window.history.replaceState(null, "", url);
    }
  }

  async function mutate(input: RosterMutation) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/teacher/courses/${courseId}/roster`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          input.action === "ADD" && lockedClassroomId
            ? { ...input, classroomId: lockedClassroomId }
            : input,
        ),
      });
      const body = await response.json();
      if (!response.ok || !body.success) throw Error(body.error ?? "保存失败");
      setForm(null);
      setConfirm(null);
      if (input.action === "ADD") {
        setAddedStudentToast(input.name);
      }
      setNotice(
        input.action === "EDIT" || input.action === "EDIT_MEMBER"
          ? "名单信息已更新"
          : input.action === "ADD"
            ? "学生已加入名单；未注册学生可按学号与姓名认领"
            : input.action === "REMOVE"
              ? "已移出本班，历史记录保留"
              : "已恢复到本班名单",
      );
      await load(filter);
      if (lockedClassroomId) router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "网络异常，请重试");
    } finally {
      setBusy(false);
    }
  }

  function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    if (form.mode === "ADD")
      void mutate({
        action: "ADD",
        classroomId: form.classroomId,
        studentNo: form.studentNo,
        name: form.name,
      });
    else if (form.row?.kind === "MEMBER")
      void mutate({
        action: "EDIT_MEMBER",
        membershipId: form.row.id,
        expectedUpdatedAt: form.row.identityUpdatedAt,
        name: form.name,
      });
    else if (form.row && "identityUpdatedAt" in form.row)
      void mutate({
        action: "EDIT",
        assignmentId: form.row.id,
        expectedUpdatedAt: form.row.identityUpdatedAt,
        studentNo: form.studentNo,
        name: form.name,
      });
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["在读成员", data.counts.active],
          ["待认领", data.counts.pending],
          ["已移出", data.counts.removed],
        ].map(([label, count]) => (
          <div
            key={label}
            className="bg-card rounded-xl border border-slate-200 p-4"
          >
            <p className="text-muted-foreground text-sm">{label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{count}</p>
          </div>
        ))}
      </div>

      <section className="bg-card rounded-xl border border-slate-200 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900">班级人员名单</h2>
          </div>
          <div
            data-guide-target="roster-actions"
            className="flex flex-wrap items-center gap-2"
          >
            {resolvedImportHref ? (
              <Link
                data-guide-target="roster-import"
                href={resolvedImportHref}
                className="tt-btn-line"
              >
                {selectedClassroomName
                  ? `导入到「${selectedClassroomName}」`
                  : "批量导入名单"}
              </Link>
            ) : null}
            <button
              ref={addButton}
              data-guide-target="roster-add"
              type="button"
              className="tt-btn disabled:opacity-50"
              disabled={
                !(filter.classroomId
                  ? data.editableClassrooms.some(
                      (c) => c.id === filter.classroomId,
                    )
                  : data.editableClassrooms.length) ||
                busy ||
                loading
              }
              onClick={() => {
                setError("");
                setForm({
                  mode: "ADD",
                  classroomId:
                    filter.classroomId || data.editableClassrooms[0]?.id || "",
                  studentNo: "",
                  name: "",
                });
              }}
            >
              添加学生
            </button>
          </div>
        </div>

        <form
          data-guide-target="roster-filters"
          onSubmit={(e) => {
            e.preventDefault();
            const next = { ...filter, keyword: keyword.trim(), page: 1 };
            if (next.keyword === filter.keyword && filter.page === 1)
              void load(next);
            else setFilter(next);
          }}
          className="tt-fbar mt-4"
        >
          {!lockedClassroomId && (
            <select
              aria-label="班级范围"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
              value={filter.classroomId}
              disabled={busy}
              onChange={(e) => handleClassroomChange(e.target.value)}
            >
              <option value="">全部课程班级</option>
              {data.classrooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="名单状态"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            value={filter.status}
            disabled={busy}
            onChange={(e) =>
              setFilter({
                ...filter,
                status: e.target.value,
                keyword: keyword.trim(),
                page: 1,
              })
            }
          >
            <option value="ACTIVE">当前名单（在读及待认领）</option>
            <option value="PENDING">待认领</option>
            <option value="REMOVED">已移出</option>
          </select>
          <input
            aria-label="搜索姓名或学号"
            placeholder="搜索姓名或学号（输入后自动筛选）"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm sm:min-w-64"
            maxLength={100}
            value={keyword}
            disabled={busy}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <button
            type="button"
            className="tt-btn-ghost disabled:opacity-50"
            disabled={
              busy ||
              (filter.classroomId === (lockedClassroomId ?? "") &&
                filter.status === "ACTIVE" &&
                !keyword &&
                filter.page === 1)
            }
            onClick={() => {
              setKeyword("");
              handleClassroomChange(lockedClassroomId ?? "");
              setFilter({
                classroomId: lockedClassroomId ?? "",
                keyword: "",
                status: "ACTIVE",
                page: 1,
              });
            }}
          >
            重置筛选
          </button>
        </form>

        <p
          role="status"
          aria-live="polite"
          className="mt-3 text-xs text-slate-500"
        >
          {loading ? (
            "正在加载所选范围…"
          ) : error ? (
            "名单读取失败，请重试。"
          ) : (
            <>
              当前范围{" "}
              <span
                key={`roster-total-${data.total}`}
                className="ui-count-pop inline-block px-1 font-medium text-slate-700 tabular-nums"
              >
                {data.total}
              </span>{" "}
              条记录 · 选择后自动切换，搜索支持回车立即筛选。
            </>
          )}
        </p>

        {notice ? (
          <p
            role="status"
            className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
          >
            {notice}
          </p>
        ) : null}

        {error && !form ? (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          >
            <span>{error}</span>
            <button
              className="font-medium underline"
              disabled={loading || busy}
              onClick={() => void load(filter)}
              type="button"
            >
              重新加载名单
            </button>
          </div>
        ) : null}

        {selectedRemovableRows.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-sm">
            <span className="font-medium text-rose-900 tabular-nums">
              已勾选 {selectedRemovableRows.length} 名学生
            </span>
            <div className="flex items-center gap-2">
              <button
                className="inline-flex min-h-8 items-center rounded-lg bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                disabled={busy || loading}
                onClick={() => setBulkRemoveOpen(true)}
                type="button"
              >
                批量移出（{selectedRemovableRows.length}）
              </button>
              <button
                className="text-xs font-medium text-slate-600 hover:underline"
                onClick={() => setSelectedRowKeys([])}
                type="button"
              >
                取消选择
              </button>
            </div>
          </div>
        ) : null}

        <div
          className={`mt-4 overflow-x-auto rounded-[8px] border border-slate-200 transition-opacity ${
            loading ? "opacity-60" : ""
          }`}
          aria-busy={loading}
        >
          <table className="tt-sticky-table w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="w-10 border-r border-slate-200 px-3 py-3">
                  <input
                    aria-label="全选本页可移出学生"
                    checked={
                      removableRows.length > 0 &&
                      selectedRemovableRows.length === removableRows.length
                    }
                    className="size-4 accent-sky-700"
                    disabled={removableRows.length === 0 || busy || loading}
                    onChange={() => {
                      if (
                        selectedRemovableRows.length === removableRows.length
                      ) {
                        setSelectedRowKeys([]);
                      } else {
                        setSelectedRowKeys(
                          removableRows.map((row) => row.kind + row.id),
                        );
                      }
                    }}
                    type="checkbox"
                  />
                </th>
                <th className="w-14 border-r border-slate-200 px-3 py-3 text-center font-medium whitespace-nowrap">
                  序号
                </th>
                {["学号", "姓名", "班级", "状态", "操作"].map((h) => (
                  <th
                    className="border-r border-slate-200 px-3 py-3 font-medium whitespace-nowrap last:border-r-0"
                    key={h}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!error &&
                data.items.map((r, index) => {
                  const rowKey = r.kind + r.id;
                  const canBulkSelect = r.canManage && r.status !== "REMOVED";
                  const isChecked = selectedRowKeys.includes(rowKey);
                  const serialNumber = (data.page - 1) * 20 + index + 1;
                  return (
                    <tr
                      className={`border-b border-slate-200 last:border-b-0 ${isChecked ? "bg-sky-50/40" : ""}`}
                      key={rowKey}
                    >
                      <td className="border-r border-slate-200 px-3 py-3">
                        {canBulkSelect ? (
                          <input
                            aria-label={`选择学生 ${r.name}`}
                            checked={isChecked}
                            className="size-4 accent-sky-700"
                            disabled={busy || loading}
                            onChange={() =>
                              setSelectedRowKeys((prev) =>
                                prev.includes(rowKey)
                                  ? prev.filter((item) => item !== rowKey)
                                  : [...prev, rowKey],
                              )
                            }
                            type="checkbox"
                          />
                        ) : null}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 text-center text-slate-500 tabular-nums">
                        {serialNumber}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 whitespace-nowrap tabular-nums last:border-r-0">
                        {r.studentNo || "—"}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 font-medium text-slate-900 last:border-r-0">
                        {r.name}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 last:border-r-0">
                        {r.classroomName}
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 whitespace-nowrap last:border-r-0">
                        <StatusBadge tone={statusTones[r.status] ?? "neutral"}>
                          {labels[r.status] ?? r.status}
                        </StatusBadge>
                      </td>
                      <td className="border-r border-slate-200 px-3 py-3 last:border-r-0">
                        <div className="flex gap-3 whitespace-nowrap">
                          {r.canEdit && (
                            <button
                              disabled={busy || loading}
                              className="font-medium text-sky-700 hover:underline"
                              onClick={() => {
                                setError("");
                                setForm({
                                  mode: "EDIT",
                                  row: r,
                                  classroomId: r.classroomId,
                                  studentNo: r.studentNo,
                                  name: r.name,
                                });
                              }}
                              type="button"
                            >
                              编辑
                            </button>
                          )}
                          {!r.canManage ? (
                            <span className="text-slate-500">
                              历史名单 · 只读
                            </span>
                          ) : r.status === "REMOVED" ? (
                            <button
                              disabled={busy || loading}
                              className="font-medium text-sky-700 hover:underline"
                              onClick={() =>
                                void mutate({
                                  action: "RESTORE",
                                  kind: r.kind,
                                  id: r.id,
                                  expectedUpdatedAt: r.updatedAt,
                                })
                              }
                              type="button"
                            >
                              恢复
                            </button>
                          ) : (
                            <button
                              disabled={busy || loading}
                              className="font-medium text-rose-700 hover:underline"
                              onClick={() => {
                                setError("");
                                setConfirm(r);
                              }}
                              type="button"
                            >
                              移出
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {!loading && !error && !data.items.length ? (
            <div className="p-4">
              <EmptyState
                description={
                  data.classrooms.length
                    ? "当前筛选条件下暂无学生，可调整条件或点击右上角添加学生。"
                    : "请先在课程详情创建或关联一个开课班级。"
                }
                icon={Users}
                title={
                  data.classrooms.length ? "当前范围暂无学生" : "暂无开课班级"
                }
              />
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span className="tabular-nums">
            共 {data.total} 条班级名单记录 · 第 {data.page} / {data.pages} 页
          </span>
          {data.pages > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                disabled={data.page <= 1 || loading || busy || Boolean(error)}
                onClick={() => setFilter({ ...filter, page: data.page - 1 })}
                type="button"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
                上一页
              </button>
              {Array.from({ length: data.pages }, (_, idx) => idx + 1)
                .filter(
                  (num) =>
                    num === 1 ||
                    num === data.pages ||
                    Math.abs(num - data.page) <= 1,
                )
                .map((num, idx, arr) => (
                  <span className="contents" key={num}>
                    {idx > 0 && num - arr[idx - 1]! > 1 ? (
                      <span className="px-1 text-slate-400">…</span>
                    ) : null}
                    <button
                      aria-current={num === data.page ? "page" : undefined}
                      className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2 font-medium tabular-nums ${
                        num === data.page
                          ? "border-sky-700 bg-sky-700 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                      disabled={loading || busy || Boolean(error)}
                      onClick={() => setFilter({ ...filter, page: num })}
                      type="button"
                    >
                      {num}
                    </button>
                  </span>
                ))}
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                disabled={
                  data.page >= data.pages || loading || busy || Boolean(error)
                }
                onClick={() => setFilter({ ...filter, page: data.page + 1 })}
                type="button"
              >
                下一页
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <EditorDialog
        busy={busy}
        onClose={closeForm}
        open={form !== null}
        title={
          form?.mode === "ADD"
            ? "添加学生"
            : form?.row?.kind === "MEMBER"
              ? "纠正学生姓名"
              : "纠正待认领信息"
        }
      >
        {form ? (
          <form onSubmit={submitForm} className="mt-4 space-y-4">
            {form.mode === "ADD" && lockedClassroomId ? (
              <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900">
                加入班级：
                {data.classrooms.find((c) => c.id === lockedClassroomId)?.name}
              </p>
            ) : null}
            {form.mode === "ADD" && !lockedClassroomId ? (
              <label className="block text-sm">
                <span>
                  加入班级
                  <FieldRequirement />
                </span>
                <select
                  className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3"
                  disabled={busy}
                  value={form.classroomId}
                  onChange={(e) =>
                    setForm({ ...form, classroomId: e.target.value })
                  }
                >
                  {data.editableClassrooms.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <span>
                  学号
                  <FieldRequirement />
                </span>
                <input
                  required
                  disabled={busy}
                  maxLength={50}
                  className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 read-only:bg-slate-50 read-only:text-slate-500"
                  readOnly={form.mode === "EDIT" && form.row?.kind === "MEMBER"}
                  value={form.studentNo}
                  onChange={(e) =>
                    setForm({ ...form, studentNo: e.target.value })
                  }
                />
              </label>
              <label className="text-sm">
                <span>
                  姓名
                  <FieldRequirement />
                </span>
                <input
                  required
                  disabled={busy}
                  minLength={2}
                  maxLength={100}
                  className="mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </label>
            </div>
            <p className="text-muted-foreground text-xs">
              {form.mode === "ADD"
                ? "已有学生需学号与姓名匹配；新学生创建待认领信息，不生成默认密码。"
                : form.row?.kind === "MEMBER"
                  ? "姓名纠正同步到该学生的账号资料；学号保持不变，历史作答与成绩保留。"
                  : "纠正信息同时更新本教师其他班级中的同一待认领身份。"}
            </p>
            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
              >
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={busy}
                className="tt-btn-line"
                onClick={closeForm}
              >
                取消
              </button>
              <button disabled={busy} className="tt-btn" type="submit">
                {busy ? "保存中…" : "保存"}
              </button>
            </div>
          </form>
        ) : null}
      </EditorDialog>

      <ConfirmDialog
        busy={busy}
        cancelLabel="取消"
        confirmLabel="确认移出"
        onCancel={() => {
          if (!busy) setConfirm(null);
        }}
        onConfirm={() => {
          if (!confirm) return;
          void mutate({
            action: "REMOVE",
            kind: confirm.kind,
            id: confirm.id,
            expectedUpdatedAt: confirm.updatedAt,
          });
        }}
        open={confirm !== null}
        title="确认移出班级名单"
        tone="danger"
      >
        {confirm ? (
          <p>
            将{" "}
            <strong className="text-slate-900">
              {confirm.name}（{confirm.studentNo}）
            </strong>{" "}
            移出 {confirm.classroomName}？
            {confirm.kind === "PENDING"
              ? "该班级的预分配将取消，认领时不再自动加入本班。"
              : "学生将失去本班访问权限。"}
            历史记录保留，后续可从“已移出”恢复。
          </p>
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        busy={busy}
        cancelLabel="取消"
        confirmLabel={`确认批量移出 ${selectedRemovableRows.length} 人`}
        onCancel={() => {
          if (!busy) setBulkRemoveOpen(false);
        }}
        onConfirm={() => void executeBulkRemove()}
        open={bulkRemoveOpen}
        title="确认批量移出班级名单"
        tone="danger"
      >
        <p>
          确认将选中的{" "}
          <strong className="text-slate-900">
            {selectedRemovableRows.length}
          </strong>{" "}
          名学生移出对应班级？在读学生将失去本班访问权限，历史记录保留，后续可从“已移出”恢复。
        </p>
      </ConfirmDialog>
      <CourseSetupCompletionToast
        description="学生已加入课程名单。可继续添加或批量导入其他学生，或进入下一步配置考核方案。"
        onClose={() => setAddedStudentToast(null)}
        open={Boolean(addedStudentToast)}
        primaryAction={{
          label: "下一步：配置考核方案",
          href: `/teacher/courses/${courseId}/assessment-scheme`,
        }}
        progressPercent={50}
        secondaryAction={{
          label: "返回课程工作区",
          href: `/teacher/courses/${courseId}`,
        }}
        stepLabel="2 / 4"
        title={`学生「${addedStudentToast ?? ""}」已添加`}
      />
    </div>
  );
}
