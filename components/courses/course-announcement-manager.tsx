"use client";

import { AnnouncementStatus } from "@prisma/client";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  LoaderCircle,
  Megaphone,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Trash2,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestApi } from "@/components/courses/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/toast";
import { validateMarkedFields } from "@/lib/form-validation";
import type {
  CourseAnnouncementAudience,
  CourseAnnouncementBatchResult,
  CourseAnnouncementCreateResult,
  CourseAnnouncementListResult,
  CourseAnnouncementPublishResult,
  CourseAnnouncementView,
} from "@/services/course-announcements/types";

type StatusFilter = "" | AnnouncementStatus;

type ConfirmAction =
  | { kind: "publish"; item: CourseAnnouncementView }
  | { kind: "revoke"; item: CourseAnnouncementView }
  | { kind: "remove"; item: CourseAnnouncementView }
  | { kind: "revokeBatch"; item: CourseAnnouncementView }
  | {
      kind: "duplicateConfirm";
      title: string;
      message: string;
      retry: () => Promise<void>;
    };

const STATUS_LABELS: Record<AnnouncementStatus, string> = {
  DRAFT: "草稿",
  PUBLISHED: "已发布",
  REVOKED: "已撤回",
};

const STATUS_TONES: Record<AnnouncementStatus, StatusTone> = {
  DRAFT: "neutral",
  PUBLISHED: "success",
  REVOKED: "warning",
};

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: "", label: "全部" },
  { value: AnnouncementStatus.DRAFT, label: "草稿" },
  { value: AnnouncementStatus.PUBLISHED, label: "已发布" },
  { value: AnnouncementStatus.REVOKED, label: "已撤回" },
];

const ACTION_LINK =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-sky-200/90 bg-sky-50 px-3 text-sm font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-wait disabled:opacity-50";

const ACTION_MUTED =
  "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-wait disabled:opacity-50";

const FIELD =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

function formatTime(value: Date | string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}

function formatExpiry(value: Date | string | null, status: AnnouncementStatus) {
  if (status === AnnouncementStatus.DRAFT) return "未发布";
  if (!value) return "不过期";
  return `${formatTime(value)} 过期`;
}

function isLongBody(text: string): boolean {
  return text.length > 96 || text.split("\n").length > 2;
}

export function CourseAnnouncementManager({
  courseId,
  classrooms,
  initialClassroomId,
  initialResult,
}: {
  courseId: string;
  classrooms: Array<{ id: string; name: string }>;
  initialClassroomId: string;
  initialResult: CourseAnnouncementListResult;
}) {
  const [result, setResult] = useState(initialResult);
  const [status, setStatus] = useState<StatusFilter>("");
  const [classroomId, setClassroomId] = useState(initialClassroomId);
  const [page, setPage] = useState(initialResult.pagination.page);
  const [keyword, setKeyword] = useState("");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(
    null,
  );
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [open, setOpen] = useState(false);
  const composeFields = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<CourseAnnouncementView | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [selectedClassroomIds, setSelectedClassroomIds] = useState<string[]>(
    [],
  );
  const [audience, setAudience] = useState<CourseAnnouncementAudience | null>(
    null,
  );
  const [audienceError, setAudienceError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (
      nextStatus: StatusFilter,
      nextClassroomId: string,
      nextPage = 1,
      nextKeyword?: string,
    ) => {
      setLoading(true);
      const effectiveKeyword = (nextKeyword ?? keyword).trim();
      const params = new URLSearchParams({
        courseId,
        page: String(nextPage),
        pageSize: String(result.pagination.pageSize || 20),
      });
      if (nextClassroomId) params.set("classroomId", nextClassroomId);
      if (nextStatus) params.set("status", nextStatus);
      if (effectiveKeyword) params.set("keyword", effectiveKeyword);
      const response = await requestApi<CourseAnnouncementListResult>(
        `/api/teacher/course-announcements?${params.toString()}`,
        { cache: "no-store" },
      );
      setLoading(false);
      if (response.success) {
        setResult(response.data);
        setPage(response.data.pagination.page);
        setError(null);
        return;
      }
      setError(response.error);
    },
    [courseId, keyword, result.pagination.pageSize],
  );

  const firstKeywordEffect = useRef(true);
  useEffect(() => {
    if (firstKeywordEffect.current) {
      firstKeywordEffect.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void load(status, classroomId, 1, keyword);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyword]);

  useEffect(() => {
    if (!open || selectedClassroomIds.length === 0) {
      setAudience(null);
      return;
    }
    let active = true;
    setAudience(null);
    setAudienceError(null);
    const params = new URLSearchParams({
      courseId,
      classroomIds: selectedClassroomIds.join(","),
    });
    void requestApi<CourseAnnouncementAudience>(
      `/api/teacher/course-announcements/audience?${params.toString()}`,
      { cache: "no-store" },
    ).then((response) => {
      if (!active) return;
      if (response.success) setAudience(response.data);
      else setAudienceError(response.error);
    });
    return () => {
      active = false;
    };
  }, [courseId, open, selectedClassroomIds]);

  const visibleItems = result.items;

  function resetForm() {
    setTitle("");
    setContent("");
    setExpiresInDays("7");
    setSelectedClassroomIds(
      classroomId ? [classroomId] : classrooms[0] ? [classrooms[0].id] : [],
    );
    setError(null);
  }

  function openCreate() {
    setEditing(null);
    resetForm();
    setOpen(true);
  }

  function openEdit(item: CourseAnnouncementView) {
    setEditing(item);
    setTitle(item.title);
    setContent(item.content);
    setExpiresInDays(item.expiresAt ? "7" : "0");
    setSelectedClassroomIds([item.classroom.id]);
    setError(null);
    setOpen(true);
  }

  function openDuplicate(item: CourseAnnouncementView) {
    setEditing(null);
    setTitle(`${item.title}（副本）`);
    setContent(item.content);
    setExpiresInDays("7");
    setSelectedClassroomIds([item.classroom.id]);
    setError(null);
    setOpen(true);
  }

  function toggleClassroom(id: string) {
    setSelectedClassroomIds((ids) =>
      ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id],
    );
  }

  async function publishById(
    id: string,
    confirmDuplicate = false,
  ): Promise<boolean> {
    const response = await requestApi<CourseAnnouncementPublishResult>(
      `/api/teacher/course-announcements/${id}/publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          confirmDuplicate ? { confirmDuplicate: true } : {},
        ),
      },
    );
    if (!response.success) {
      if (response.code === "DUPLICATE_CONTENT" && !confirmDuplicate) {
        setConfirmAction({
          kind: "duplicateConfirm",
          title: "24 小时内已发过相同内容",
          message: "本班 24 小时内已发布过完全一致的通知内容，仍要再发一次吗？",
          retry: async () => {
            setPendingId(id);
            const ok = await publishById(id, true);
            setPendingId(null);
            if (ok) {
              setOpen(false);
              await load(status, classroomId, page);
            }
          },
        });
        return false;
      }
      toast("error", response.error);
      return false;
    }
    toast(
      response.data.alreadyPublished ? "info" : "success",
      response.data.alreadyPublished
        ? "这条通知此前已发布，本次未重复发送。"
        : `已发送给 ${response.data.announcement.classroom.name} ${response.data.createdNotificationCount} 名学生。`,
    );
    return true;
  }

  async function save(publishNow: boolean, confirmDuplicate = false) {
    if (!title.trim() || !content.trim() || selectedClassroomIds.length === 0) {
      if (composeFields.current) validateMarkedFields(composeFields.current);
      return;
    }
    setBusy(true);
    try {
      const expiresInDaysValue =
        expiresInDays === "" ? null : Number(expiresInDays);
      if (editing) {
        const patched = await requestApi<CourseAnnouncementView>(
          `/api/teacher/course-announcements/${editing.id}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              content: content.trim(),
              classroomId: selectedClassroomIds[0],
              expiresInDays: expiresInDaysValue,
            }),
          },
        );
        if (!patched.success) {
          toast("error", patched.error);
          return;
        }
        if (publishNow) {
          if (!(await publishById(editing.id, confirmDuplicate))) return;
        } else {
          toast("success", "草稿已保存。");
        }
      } else {
        const created = await requestApi<CourseAnnouncementCreateResult>(
          "/api/teacher/course-announcements",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              title: title.trim(),
              content: content.trim(),
              classroomIds: selectedClassroomIds,
              expiresInDays: expiresInDaysValue,
              courseId,
              publish: publishNow,
              ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
            }),
          },
        );
        if (!created.success) {
          if (created.code === "DUPLICATE_CONTENT" && !confirmDuplicate) {
            setConfirmAction({
              kind: "duplicateConfirm",
              title: "24 小时内已发过相同内容",
              message:
                "所选班级 24 小时内已发过相同内容，确认仍要再次发送给学生吗？",
              retry: async () => {
                await save(publishNow, true);
              },
            });
            return;
          }
          toast("error", created.error);
          return;
        }
        const names = created.data.announcements
          .map((item) => item.classroom.name)
          .join("、");
        toast(
          "success",
          publishNow
            ? `已发送给 ${names}，共 ${created.data.createdNotificationCount} 名学生。`
            : `已存为草稿（${names}），不会给学生发送通知。`,
        );
      }
      setOpen(false);
      await load(status, classroomId, 1);
    } finally {
      setBusy(false);
    }
  }

  async function executeConfirmAction() {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmBusy(true);
    try {
      if (action.kind === "duplicateConfirm") {
        setConfirmAction(null);
        await action.retry();
        return;
      }
      if (action.kind === "publish") {
        setPendingId(action.item.id);
        setConfirmAction(null);
        const ok = await publishById(action.item.id);
        setPendingId(null);
        if (ok) await load(status, classroomId, page);
        return;
      }
      if (action.kind === "revoke") {
        setPendingId(action.item.id);
        const response = await requestApi<CourseAnnouncementPublishResult>(
          `/api/teacher/course-announcements/${action.item.id}/revoke`,
          { method: "POST" },
        );
        setPendingId(null);
        setConfirmAction(null);
        if (!response.success) {
          toast("error", response.error);
          return;
        }
        toast("success", "通知已撤回。");
        await load(status, classroomId, page);
        return;
      }
      if (action.kind === "remove") {
        setPendingId(action.item.id);
        const response = await requestApi<{ id: string }>(
          `/api/teacher/course-announcements/${action.item.id}`,
          { method: "DELETE" },
        );
        setPendingId(null);
        setConfirmAction(null);
        if (!response.success) {
          toast("error", response.error);
          return;
        }
        toast("success", "草稿已删除。");
        await load(status, classroomId, page);
        return;
      }
      if (action.kind === "revokeBatch" && action.item.batchId) {
        setPendingId(action.item.batchId);
        const response = await requestApi<CourseAnnouncementBatchResult>(
          "/api/teacher/course-announcements/batch/revoke",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ courseId, batchId: action.item.batchId }),
          },
        );
        setPendingId(null);
        setConfirmAction(null);
        if (!response.success) {
          toast("error", response.error);
          return;
        }
        toast(
          "success",
          `已整批撤回 ${response.data.revoked.length} 个班级的通知。`,
        );
        await load(status, classroomId, page);
      }
    } finally {
      setConfirmBusy(false);
    }
  }

  async function duplicateBatch(item: CourseAnnouncementView) {
    if (!item.batchId) return;
    setPendingId(item.batchId);
    const response = await requestApi<CourseAnnouncementCreateResult>(
      "/api/teacher/course-announcements/batch/duplicate",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId, batchId: item.batchId }),
      },
    );
    setPendingId(null);
    if (!response.success) {
      toast("error", response.error);
      return;
    }
    toast(
      "success",
      `已复制为草稿（${response.data.classroomCount} 个班级）。`,
    );
    await load(status, classroomId, 1);
  }

  const canSubmit = Boolean(
    title.trim() && content.trim() && selectedClassroomIds.length > 0,
  );
  const totalPages = Math.max(1, result.pagination.totalPages);

  return (
    <div className="space-y-4">
      <div
        data-guide-target="announcement-toolbar"
        className="tt-fbar-card space-y-3 px-4 py-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            data-guide-target="announcement-filters"
            aria-label="按状态筛选通知"
            className={SECTION_TABS_LIST}
            role="group"
          >
            {FILTERS.map((filter) => (
              <button
                key={filter.value || "all"}
                aria-pressed={status === filter.value}
                className={sectionTabClass(status === filter.value)}
                onClick={() => {
                  setStatus(filter.value);
                  void load(filter.value, classroomId, 1);
                }}
                type="button"
              >
                {filter.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {classrooms.length > 1 ? (
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <span className="shrink-0">班级</span>
                <select
                  aria-label="选择查看的班级"
                  className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                  onChange={(event) => {
                    setClassroomId(event.target.value);
                    void load(status, event.target.value, 1);
                  }}
                  value={classroomId}
                >
                  <option value="">全部班级（{classrooms.length} 班）</option>
                  {classrooms.map((classroom) => (
                    <option key={classroom.id} value={classroom.id}>
                      {classroom.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="tt-search min-w-[13rem]">
              <Search
                aria-hidden="true"
                className="size-3.5 shrink-0 text-slate-400"
              />
              <input
                aria-label="搜索通知标题或正文"
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="跨页搜索标题或正文"
                type="search"
                value={keyword}
              />
              {keyword ? (
                <button
                  aria-label="清除通知搜索"
                  className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                  onClick={() => setKeyword("")}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
            <button
              data-guide-target="announcement-create"
              className="tt-btn"
              disabled={classrooms.length === 0}
              onClick={openCreate}
              type="button"
            >
              <Megaphone aria-hidden="true" className="size-4" />
              写通知
            </button>
          </div>
        </div>
      </div>

      {classrooms.length === 0 ? (
        <EmptyState
          description="这门课还没有授课中的班级，请先创建或关联班级后再发布课程通知。"
          icon={Megaphone}
          title="暂无可发送通知的班级"
        />
      ) : null}

      {error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          <span>{error}</span>
          <button
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 text-xs font-medium text-rose-800 hover:bg-rose-50"
            disabled={loading}
            onClick={() => void load(status, classroomId, page)}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重试
          </button>
        </div>
      ) : null}

      {classrooms.length > 0 && visibleItems.length === 0 && !loading ? (
        <EmptyState
          action={
            keyword ? (
              <button
                className="tt-btn-line"
                onClick={() => setKeyword("")}
                type="button"
              >
                清除搜索关键词
              </button>
            ) : status === "" ? (
              <button className="tt-btn" onClick={openCreate} type="button">
                写第一条通知
              </button>
            ) : (
              <button
                className="tt-btn-line"
                onClick={() => {
                  setStatus("");
                  void load("", classroomId, 1);
                }}
                type="button"
              >
                查看全部通知
              </button>
            )
          }
          description={
            keyword
              ? "当前页未找到匹配关键词的课程通知，可清空搜索词或翻页查看。"
              : status === ""
                ? "发一条课程通知后，本班学生会立即在通知中心收到提醒。"
                : "当前筛选状态下没有课程通知。"
          }
          icon={Megaphone}
          title={keyword ? "没有匹配的通知" : "暂无课程通知"}
        />
      ) : null}

      <ul
        aria-busy={loading}
        className={`space-y-3 transition-opacity ${loading ? "opacity-60" : ""}`}
      >
        {visibleItems.map((item) => {
          const pending = pendingId === item.id;
          const expanded = Boolean(expandedIds[item.id]);
          const expandable = isLongBody(item.content);
          return (
            <li
              className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-sky-200 sm:p-5"
              key={item.id}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-semibold break-words text-slate-900">
                      {item.title}
                    </h3>
                    <StatusBadge tone={STATUS_TONES[item.status]}>
                      {STATUS_LABELS[item.status]}
                    </StatusBadge>
                    {item.batchClassrooms.length > 0 ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200/80 ring-inset">
                        <Users aria-hidden="true" className="size-3" />
                        同批 {item.batchClassrooms.length + 1} 个班级
                      </span>
                    ) : null}
                  </div>
                  <p
                    className={`mt-1.5 text-sm leading-6 break-words whitespace-pre-wrap text-slate-600 ${
                      expanded ? "" : "line-clamp-2"
                    }`}
                  >
                    {item.content}
                  </p>
                  {expandable ? (
                    <button
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900 hover:underline"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [item.id]: !prev[item.id],
                        }))
                      }
                      type="button"
                    >
                      {expanded ? (
                        <>
                          收起正文
                          <ChevronUp aria-hidden="true" className="size-3.5" />
                        </>
                      ) : (
                        <>
                          展开全文
                          <ChevronDown
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </>
                      )}
                    </button>
                  ) : null}
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">
                      {item.classroom.name}
                    </span>
                    {item.batchClassrooms.length > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-400">
                          同批：
                          {item.batchClassrooms.map((c) => c.name).join("、")}
                        </span>
                      </>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.status === AnnouncementStatus.DRAFT
                        ? `最后修改 ${formatTime(item.updatedAt)}`
                        : `${formatTime(item.publishedAt)} 发布`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatExpiry(item.expiresAt, item.status)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {item.status === AnnouncementStatus.DRAFT
                        ? `${item.audienceCount} 人待收`
                        : `已读 ${item.readCount}/${item.audienceCount}`}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {item.status === AnnouncementStatus.DRAFT ? (
                    <>
                      <button
                        className={ACTION_MUTED}
                        onClick={() => openEdit(item)}
                        type="button"
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                        编辑
                      </button>
                      <button
                        className={ACTION_LINK}
                        disabled={pending}
                        onClick={() =>
                          setConfirmAction({ kind: "publish", item })
                        }
                        type="button"
                      >
                        {pending ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-4 animate-spin"
                          />
                        ) : (
                          <Send aria-hidden="true" className="size-4" />
                        )}
                        发布
                      </button>
                      <button
                        className={ACTION_MUTED}
                        disabled={pending}
                        onClick={() =>
                          setConfirmAction({ kind: "remove", item })
                        }
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="size-4" />
                        删除
                      </button>
                      {item.batchClassrooms.length > 0 ? (
                        <button
                          className={ACTION_LINK}
                          disabled={pendingId === item.batchId}
                          onClick={() => void duplicateBatch(item)}
                          type="button"
                        >
                          <Copy aria-hidden="true" className="size-4" />
                          整批复制
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {item.status === AnnouncementStatus.PUBLISHED ? (
                    <>
                      <button
                        className={ACTION_MUTED}
                        disabled={pending}
                        onClick={() =>
                          setConfirmAction({ kind: "revoke", item })
                        }
                        type="button"
                      >
                        {pending ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="size-4 animate-spin"
                          />
                        ) : (
                          <Undo2 aria-hidden="true" className="size-4" />
                        )}
                        撤回
                      </button>
                      {item.batchClassrooms.length > 0 ? (
                        <button
                          className={ACTION_MUTED}
                          disabled={pendingId === item.batchId}
                          onClick={() =>
                            setConfirmAction({ kind: "revokeBatch", item })
                          }
                          type="button"
                        >
                          整批撤回
                        </button>
                      ) : null}
                      <button
                        className={ACTION_LINK}
                        onClick={() => openDuplicate(item)}
                        type="button"
                      >
                        <Copy aria-hidden="true" className="size-4" />
                        复制
                      </button>
                      {item.batchClassrooms.length > 0 ? (
                        <button
                          className={ACTION_LINK}
                          disabled={pendingId === item.batchId}
                          onClick={() => void duplicateBatch(item)}
                          type="button"
                        >
                          整批复制
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {item.status === AnnouncementStatus.REVOKED ? (
                    <>
                      <button
                        className={ACTION_MUTED}
                        onClick={() => openDuplicate(item)}
                        type="button"
                      >
                        <Copy aria-hidden="true" className="size-4" />
                        复制
                      </button>
                      {item.batchClassrooms.length > 0 ? (
                        <button
                          className={ACTION_LINK}
                          disabled={pendingId === item.batchId}
                          onClick={() => void duplicateBatch(item)}
                          type="button"
                        >
                          整批复制
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {result.pagination.total > 0 ? (
        <nav
          aria-label="课程通知分页"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-2.5 text-xs text-slate-600"
        >
          <span className="tabular-nums">
            共 {result.pagination.total} 条记录 · 第 {page} / {totalPages} 页
          </span>
          {totalPages > 1 ? (
            <div className="flex items-center gap-2">
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                disabled={loading || page <= 1}
                onClick={() => void load(status, classroomId, page - 1)}
                type="button"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
                上一页
              </button>
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                disabled={loading || page >= totalPages}
                onClick={() => void load(status, classroomId, page + 1)}
                type="button"
              >
                下一页
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : null}
        </nav>
      ) : null}

      <ConfirmDialog
        busy={confirmBusy}
        cancelLabel="返回核对"
        confirmLabel={
          confirmAction?.kind === "remove"
            ? "确认删除草稿"
            : confirmAction?.kind === "revoke"
              ? "确认撤回"
              : confirmAction?.kind === "revokeBatch"
                ? "确认整批撤回"
                : confirmAction?.kind === "duplicateConfirm"
                  ? "仍要发送"
                  : "确认发布"
        }
        onCancel={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
        onConfirm={() => void executeConfirmAction()}
        open={confirmAction !== null}
        title={
          confirmAction?.kind === "remove"
            ? "删除通知草稿"
            : confirmAction?.kind === "revoke"
              ? "撤回已发布通知"
              : confirmAction?.kind === "revokeBatch"
                ? "整批撤回通知"
                : confirmAction?.kind === "duplicateConfirm"
                  ? confirmAction.title
                  : "发布课程通知"
        }
        tone={
          confirmAction?.kind === "remove" ||
          confirmAction?.kind === "revokeBatch"
            ? "danger"
            : confirmAction?.kind === "revoke" ||
                confirmAction?.kind === "duplicateConfirm"
              ? "warning"
              : "info"
        }
      >
        {confirmAction?.kind === "publish" ? (
          <p>
            确认发布「
            <strong className="text-slate-900">
              {confirmAction.item.title}
            </strong>
            」给 {confirmAction.item.classroom.name}
            ？发布后本班学生将立即收到通知。
          </p>
        ) : confirmAction?.kind === "revoke" ? (
          <p>
            确认撤回「
            <strong className="text-slate-900">
              {confirmAction.item.title}
            </strong>
            」？未读学生会立即看不到这条通知，已读记录保留。
          </p>
        ) : confirmAction?.kind === "remove" ? (
          <p>
            确认删除草稿「
            <strong className="text-slate-900">
              {confirmAction.item.title}
            </strong>
            」？删除后不可恢复。
          </p>
        ) : confirmAction?.kind === "revokeBatch" ? (
          <p>
            确认整批撤回「
            <strong className="text-slate-900">
              {confirmAction.item.title}
            </strong>
            」？将撤回同批 {confirmAction.item.batchClassrooms.length + 1}{" "}
            个班级的通知，未读记录立即移除，已读记录保留。
          </p>
        ) : confirmAction?.kind === "duplicateConfirm" ? (
          <p>{confirmAction.message}</p>
        ) : null}
      </ConfirmDialog>

      <EditorDialog
        busy={busy}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        open={open}
        title={editing ? "编辑通知草稿" : "写通知"}
      >
        <div className="mt-4 space-y-4" ref={composeFields}>
          <fieldset className="space-y-1 text-sm">
            <legend className="font-medium text-slate-800">
              目标班级
              <span className="ml-1 font-normal text-slate-400">
                可多选（已选 {selectedClassroomIds.length} 个）
                <FieldRequirement />
              </span>
            </legend>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
              {classrooms.map((classroom) => {
                const checked = selectedClassroomIds.includes(classroom.id);
                return (
                  <label
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 transition hover:bg-sky-50"
                    key={classroom.id}
                  >
                    <input
                      checked={checked}
                      className="size-4 shrink-0 accent-sky-600"
                      onChange={() => toggleClassroom(classroom.id)}
                      type="checkbox"
                    />
                    <span className="min-w-0 flex-1 truncate text-slate-700">
                      {classroom.name}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-800">
              标题
              <FieldRequirement />
            </span>
            <input
              className={FIELD}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) =>
                completePlaceholderExampleOnTab(event, setTitle)
              }
              placeholder="例如：本周三实验课改到机房 302"
              value={title}
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-800">
              正文
              <FieldRequirement />
            </span>
            <textarea
              className={`${FIELD} min-h-32`}
              maxLength={2_000}
              onChange={(event) => setContent(event.target.value)}
              placeholder="写清楚时间、地点和要带的东西。"
              value={content}
            />
            <span className="flex items-center justify-between text-xs text-slate-500">
              <span className="tabular-nums">{content.length}/2000</span>
            </span>
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium text-slate-800">
              有效期
              <FieldRequirement optional />
            </span>
            <select
              className={FIELD}
              onChange={(event) => setExpiresInDays(event.target.value)}
              value={expiresInDays}
            >
              <option value="1">1 天后自动过期</option>
              <option value="7">7 天后自动过期</option>
              <option value="30">30 天后自动过期</option>
              <option value="0">不自动过期</option>
            </select>
          </label>

          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
            {audienceError
              ? audienceError
              : audience
                ? `共 ${audience.classrooms.length} 个班级、${audience.totalStudentCount} 名在读学生将收到通知。`
                : "正在统计收件人…"}
            {audience && audience.totalStudentCount === 0
              ? "所选班级均无在读学生，无法发布。"
              : ""}
          </p>

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              className={ACTION_MUTED}
              disabled={busy}
              onClick={() => setOpen(false)}
              type="button"
            >
              取消
            </button>
            <button
              className={ACTION_MUTED}
              disabled={busy}
              onClick={() => void save(false)}
              type="button"
            >
              {busy ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
              ) : null}
              存草稿
            </button>
            <button
              className="tt-btn disabled:cursor-not-allowed disabled:opacity-50"
              disabled={
                busy ||
                (canSubmit &&
                  audience !== null &&
                  audience.totalStudentCount === 0)
              }
              onClick={() => void save(true)}
              type="button"
            >
              {busy ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin"
                />
              ) : (
                <Send aria-hidden="true" className="size-4" />
              )}
              发布
            </button>
          </div>
        </div>
      </EditorDialog>
    </div>
  );
}
