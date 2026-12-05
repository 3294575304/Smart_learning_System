"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";

import {
  Archive,
  FileText,
  RotateCcw,
  School,
  Search,
  SearchX,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ActionToast } from "@/components/ui/action-toast";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { withClassroomQuery } from "@/lib/course-classroom";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { classroomStatusLabel } from "@/services/classrooms/presentation";
import {
  groupCourseGradebooks,
  type CourseGradebookSummary,
  type GradebookClassroomSummary,
} from "@/services/gradebook/overview";

interface Overview {
  currentScheme: { id: string; versionNumber: number } | null;
  classrooms: GradebookClassroomSummary[];
  gradebooks: CourseGradebookSummary[];
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = await response.json();
  if (!response.ok || !payload.success)
    throw new Error(payload.error ?? "请求失败，请重试。");
  return payload.data as T;
}

const statuses = [
  { value: "all", label: "全部" },
  { value: "missing", label: "待建立" },
  { value: "pending", label: "待发布" },
  { value: "published", label: "已发布" },
] as const;

const statusTones: Record<string, StatusTone> = {
  published: "success",
  pending: "warning",
  missing: "neutral",
};

export function CourseGradebooksWorkspace({
  courseId,
  classroomId,
  initialData = null,
}: {
  courseId: string;
  classroomId?: string;
  initialData?: Overview | null;
}) {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(initialData);
  const [scopeClassroomId, setScopeClassroomId] = useState(classroomId ?? "");
  const [loading, setLoading] = useState(initialData === null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [activeView, setActiveView] = useState<"current" | "history">(
    "current",
  );
  const [historySchemeFilter, setHistorySchemeFilter] = useState("all");
  const [toast, setToast] = useState<string | null>(null);
  const base = `/teacher/courses/${courseId}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await json<Overview>(
          `/api/teacher/courses/${courseId}/gradebooks?view=overview`,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "加载失败。");
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (initialData !== null) return;
    void load();
  }, [initialData, load]);

  async function create(targetClassroomId: string) {
    if (busy || !data?.currentScheme) return;
    setBusy(targetClassroomId);
    setError(null);
    try {
      const created = await json<{ id: string }>(
        `/api/teacher/courses/${courseId}/gradebooks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroomId: targetClassroomId,
            expectedSchemeId: data.currentScheme.id,
          }),
        },
      );
      router.push(
        withClassroomQuery(
          `${base}/gradebook/${created.id}`,
          targetClassroomId,
        ),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "建立失败，请重试。");
      setBusy(null);
    }
  }

  const allRows = data
    ? groupCourseGradebooks(
        data.classrooms,
        data.gradebooks,
        data.currentScheme?.id ?? null,
      )
    : [];
  const rows = scopeClassroomId
    ? allRows.filter((row) => row.classroom.id === scopeClassroomId)
    : allRows;

  const visible = rows.filter(
    (row) =>
      (status === "all" || row.status === status) &&
      row.classroom.name
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );

  const historyItems = rows
    .flatMap((row) =>
      row.history.map((book) => ({
        book,
        classroom: row.classroom,
        linked: row.linked,
      })),
    )
    .sort(
      (a, b) =>
        b.book.scheme.versionNumber - a.book.scheme.versionNumber ||
        a.classroom.name.localeCompare(b.classroom.name, "zh-CN", {
          numeric: true,
        }),
    );

  const historySchemeVersions = Array.from(
    new Set(historyItems.map((item) => item.book.scheme.versionNumber)),
  ).sort((a, b) => b - a);

  const activeHistorySchemeFilter =
    historySchemeFilter === "all" ||
    historySchemeVersions.some((v) => String(v) === historySchemeFilter)
      ? historySchemeFilter
      : "all";

  const visibleHistory = historyItems.filter((item) => {
    if (
      activeHistorySchemeFilter !== "all" &&
      String(item.book.scheme.versionNumber) !== activeHistorySchemeFilter
    ) {
      return false;
    }
    const keyword = search.trim().toLocaleLowerCase();
    if (!keyword) return true;
    const versionText = `考核方案 v${item.book.scheme.versionNumber}`;
    return (
      item.classroom.name.toLocaleLowerCase().includes(keyword) ||
      versionText.toLocaleLowerCase().includes(keyword)
    );
  });

  return (
    <section className="space-y-4" aria-busy={loading}>
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          <button
            onClick={() => void load()}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 text-xs font-medium text-rose-800 hover:bg-rose-50"
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            刷新重试
          </button>
        </div>
      ) : null}

      {!data && loading ? (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-6"
        >
          <div className="h-5 w-40 animate-pulse rounded bg-slate-100" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100" />
          <div className="h-20 w-full animate-pulse rounded-lg bg-slate-100" />
        </div>
      ) : (
        data && (
          <div className="space-y-4">
            <RefreshFeedback active={loading} />
            {/* 首次使用引导 + 前置检查（带返回闭环） */}
            <CourseFeatureGuide
              courseId={courseId}
              featureKey="gradebook"
              classroomId={scopeClassroomId || undefined}
              title="成绩台账"
              autoShow={
                !data.currentScheme ||
                rows.length === 0 ||
                rows.every((r) => r.status === "missing")
              }
              steps={[
                {
                  title: "确认或配置正式考核方案",
                  description:
                    "先确保课程考核方案已发布且权重之和为 100%，这是建立班级台账的前置条件。",
                  targetSelector: '[data-guide-target="gradebook-scheme"]',
                },
                {
                  title: "在「当前方案台账」按班建立与录入",
                  description:
                    "通过班级筛选与状态标签定位教学班，点击「建立台账」或「进入台账」完成当前方案成绩录入与重算。",
                  targetSelector: '[data-guide-target="gradebook-list"]',
                },
                {
                  title: "在「历史归档台账」集中查档旧方案",
                  description:
                    "考核方案升级后，旧版考核方案生成的成绩台账会统一归档在此标签页，支持按方案版本筛选、查看与下载成绩单。",
                  targetSelector: '[data-guide-target="gradebook-history-tab"]',
                },
                {
                  title: "核对总评并发布正式成绩",
                  description:
                    "进入班级台账同步作业/考试成绩、核对特殊状态并发布后，顶部汇总自动更新，教学质量报告即可按班引用。",
                  targetSelector: '[data-guide-target="gradebook-kpi"]',
                },
              ]}
              prerequisites={[
                {
                  label: data.currentScheme
                    ? `已发布考核方案 v${data.currentScheme.versionNumber}`
                    : "尚未发布正式考核方案（建立台账前必须先配置）",
                  ready: Boolean(data.currentScheme),
                  actionLabel: "去配置考核方案",
                  actionHref: `${base}/assessment-scheme`,
                },
                {
                  label:
                    rows.length > 0
                      ? `已关联 ${rows.length} 个教学班`
                      : "当前课程尚未关联教学班",
                  ready: rows.length > 0,
                  actionLabel: "去创建教学班",
                  actionHref: `${base}/classrooms`,
                },
              ]}
            />

            {/* 顶部 4 格紧凑 KPI 摘要带 */}
            <div
              data-guide-target="gradebook-kpi"
              className="grid grid-cols-2 gap-3 lg:grid-cols-4"
            >
              <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs text-slate-500">当前考核方案</p>
                <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                  {data.currentScheme
                    ? `v${data.currentScheme.versionNumber}`
                    : "未发布"}
                </p>
              </div>
              <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs text-slate-500">已发布台账班级</p>
                <p className="mt-1 text-base font-bold text-emerald-700 tabular-nums">
                  {rows.filter((r) => r.status === "published").length}{" "}
                  <span className="text-xs font-normal text-slate-400">
                    / {rows.length}
                  </span>
                </p>
              </div>
              <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs text-slate-500">待发布（草稿）</p>
                <p className="mt-1 text-base font-bold text-amber-700 tabular-nums">
                  {rows.filter((r) => r.status === "pending").length}
                </p>
              </div>
              <div className="rounded-[6px] border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs text-slate-500">待建立台账</p>
                <p className="mt-1 text-base font-bold text-slate-700 tabular-nums">
                  {rows.filter((r) => r.status === "missing").length}
                </p>
              </div>
            </div>

            <div
              data-guide-target="gradebook-list"
              className="rounded-[6px] border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div
                  className="flex flex-wrap items-center gap-5"
                  role="tablist"
                  aria-label="台账视图切换"
                >
                  <button
                    role="tab"
                    aria-selected={activeView === "current"}
                    onClick={() => setActiveView("current")}
                    className={`relative -mb-[13px] inline-flex items-center gap-2 border-b-2 px-0.5 pb-3 text-sm transition-colors ${
                      activeView === "current"
                        ? "border-sky-700 font-semibold text-sky-700"
                        : "border-transparent font-medium text-slate-500 hover:text-slate-900"
                    }`}
                    type="button"
                  >
                    <span>
                      当前方案台账
                      {data.currentScheme
                        ? `（v${data.currentScheme.versionNumber}）`
                        : ""}
                    </span>
                    <span
                      key={`current-count-${rows.length}`}
                      className={`ui-count-pop inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                        activeView === "current"
                          ? "bg-sky-100 text-sky-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {rows.length}
                    </span>
                  </button>
                  <button
                    data-guide-target="gradebook-history-tab"
                    role="tab"
                    aria-selected={activeView === "history"}
                    onClick={() => setActiveView("history")}
                    className={`relative -mb-[13px] inline-flex items-center gap-2 border-b-2 px-0.5 pb-3 text-sm transition-colors ${
                      activeView === "history"
                        ? "border-sky-700 font-semibold text-sky-700"
                        : "border-transparent font-medium text-slate-500 hover:text-slate-900"
                    }`}
                    type="button"
                  >
                    <span>历史归档台账</span>
                    <span
                      key={`history-count-${historyItems.length}`}
                      className={`ui-count-pop inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                        activeView === "history"
                          ? "bg-sky-100 text-sky-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {historyItems.length}
                    </span>
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {allRows.length > 1 ? (
                    <label className="flex items-center gap-2 text-sm text-slate-600">
                      <span className="sr-only">按班级筛选台账</span>
                      <select
                        aria-label="按班级筛选台账"
                        className="min-h-9 rounded-[6px] border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900"
                        onChange={(event) =>
                          setScopeClassroomId(event.target.value)
                        }
                        value={scopeClassroomId}
                      >
                        <option value="">全部班级（{allRows.length}）</option>
                        {allRows.map((item) => (
                          <option
                            key={item.classroom.id}
                            value={item.classroom.id}
                          >
                            {item.classroom.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <Link
                    data-guide-target="gradebook-scheme"
                    className="tt-btn-line"
                    href={withTeacherReturnOrigin(`${base}/assessment-scheme`, {
                      type: "course-subpage",
                      courseId,
                      subpage: "gradebook",
                      classroomId: scopeClassroomId || undefined,
                    })}
                  >
                    {data.currentScheme ? "查看考核方案" : "设置考核方案"} →
                  </Link>
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-500">
                {activeView === "current"
                  ? data.currentScheme
                    ? `考核方案 v${data.currentScheme.versionNumber} · 每个教学班独立录入、重算与发布`
                    : "请先发布正式考核方案，发布后即可按班建立成绩台账。"
                  : "由旧版考核方案生成的归档台账，只读保留历史成绩，不影响当前考核方案。"}
              </p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {activeView === "current" ? (
                  <div
                    className={SECTION_TABS_LIST}
                    role="group"
                    aria-label="台账状态"
                  >
                    {statuses.map((item) => (
                      <button
                        key={item.value}
                        aria-pressed={status === item.value}
                        onClick={() => setStatus(item.value)}
                        className={sectionTabClass(status === item.value)}
                        type="button"
                      >
                        {item.label}{" "}
                        <span className="ml-1 text-xs tabular-nums opacity-75">
                          {item.value === "all"
                            ? rows.length
                            : rows.filter((row) => row.status === item.value)
                                .length}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div
                    className={SECTION_TABS_LIST}
                    role="group"
                    aria-label="历史考核方案版本"
                  >
                    <button
                      aria-pressed={activeHistorySchemeFilter === "all"}
                      onClick={() => setHistorySchemeFilter("all")}
                      className={sectionTabClass(
                        activeHistorySchemeFilter === "all",
                      )}
                      type="button"
                    >
                      全部历史方案{" "}
                      <span className="ml-1 text-xs tabular-nums opacity-75">
                        {historyItems.length}
                      </span>
                    </button>
                    {historySchemeVersions.map((version) => (
                      <button
                        key={version}
                        aria-pressed={
                          activeHistorySchemeFilter === String(version)
                        }
                        onClick={() => setHistorySchemeFilter(String(version))}
                        className={sectionTabClass(
                          activeHistorySchemeFilter === String(version),
                        )}
                        type="button"
                      >
                        方案 v{version}{" "}
                        <span className="ml-1 text-xs tabular-nums opacity-75">
                          {
                            historyItems.filter(
                              (item) =>
                                item.book.scheme.versionNumber === version,
                            ).length
                          }
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="tt-search w-full sm:w-64">
                  <Search
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-slate-400"
                  />
                  <input
                    aria-label={
                      activeView === "current"
                        ? "搜索班级"
                        : "搜索班级或考核方案版本"
                    }
                    placeholder={
                      activeView === "current"
                        ? "搜索班级名称"
                        : "搜索班级或考核方案版本"
                    }
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    type="search"
                  />
                  {search ? (
                    <button
                      aria-label="清除搜索"
                      className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                      onClick={() => setSearch("")}
                      type="button"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {activeView === "history" ? (
              !historyItems.length ? (
                <EmptyState
                  action={
                    <button
                      type="button"
                      className="tt-btn-line"
                      onClick={() => setActiveView("current")}
                    >
                      返回当前方案台账
                    </button>
                  }
                  description="当课程考核方案升级并按新方案建立台账后，旧版考核方案的成绩台账会自动归档于此，便于随时回查与导出。"
                  icon={Archive}
                  title="暂无历史归档台账"
                />
              ) : !visibleHistory.length ? (
                <EmptyState
                  action={
                    <button
                      type="button"
                      className="tt-btn-line"
                      onClick={() => {
                        setSearch("");
                        setHistorySchemeFilter("all");
                        setToast("已重置筛选条件，显示全部历史台账");
                      }}
                    >
                      清除筛选条件
                    </button>
                  }
                  description="当前考核方案版本或关键词下未找到匹配的历史台账，可调整条件或重置查看全部归档。"
                  icon={SearchX}
                  title="没有符合条件的历史台账"
                />
              ) : (
                <div
                  key={`history-${activeHistorySchemeFilter}-${scopeClassroomId || "all"}-${search.trim()}`}
                  className="ui-panel-enter overflow-x-auto rounded-[6px] border border-slate-200 bg-white"
                >
                  <table className="tt-sticky-table w-full min-w-[40rem] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-xs text-slate-500">
                      <tr>
                        <th className="px-4 py-3 font-medium">所属班级</th>
                        <th className="px-4 py-3 font-medium">考核方案版本</th>
                        <th className="px-4 py-3 font-medium">发布状态</th>
                        <th className="px-4 py-3 font-medium">发布时间</th>
                        <th className="px-4 py-3 text-right font-medium">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleHistory.map(({ book, classroom, linked }) => (
                        <tr
                          key={book.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                {classroom.name}
                              </span>
                              {!linked && (
                                <span className="text-xs text-slate-500">
                                  已解除课程关联
                                </span>
                              )}
                              {classroom.status !== "ACTIVE" && (
                                <span className="text-xs text-slate-500">
                                  {classroomStatusLabel(classroom.status)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge tone="info">
                              考核方案 v{book.scheme.versionNumber}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3.5">
                            {book.currentPublication ? (
                              <StatusBadge tone="success">
                                正式成绩 v
                                {book.currentPublication.versionNumber}
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">
                                未发布（草稿）
                              </StatusBadge>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums">
                            {book.currentPublication
                              ? new Date(
                                  book.currentPublication.publishedAt,
                                ).toLocaleString("zh-CN", {
                                  timeZone: "Asia/Shanghai",
                                  hour12: false,
                                })
                              : "—"}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              {book.currentPublication ? (
                                <a
                                  className="tt-btn-line"
                                  href={`/api/teacher/gradebooks/${book.id}/export`}
                                >
                                  下载成绩单
                                </a>
                              ) : null}
                              {book.currentPublication?.id ? (
                                <Link
                                  className="tt-btn-line"
                                  href={withTeacherReturnOrigin(
                                    base +
                                      "/quality-report?" +
                                      new URLSearchParams({
                                        classroomId: book.classroom.id,
                                        gradebookId: book.id,
                                        publicationId:
                                          book.currentPublication.id,
                                      }),
                                    {
                                      type: "course-subpage",
                                      courseId,
                                      subpage: "gradebook",
                                      classroomId: book.classroom.id,
                                    },
                                  )}
                                >
                                  生成教学质量报告
                                </Link>
                              ) : !book.currentPublication ? (
                                <span className="text-xs text-slate-500">
                                  发布后可生成报告
                                </span>
                              ) : null}
                              <Link
                                className="tt-btn-line"
                                href={withClassroomQuery(
                                  `${base}/gradebook/${book.id}`,
                                  scopeClassroomId || undefined,
                                )}
                              >
                                查看历史台账 →
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : !rows.length ? (
              <EmptyState
                action={
                  <Link className="tt-btn" href={base}>
                    返回课程管理班级
                  </Link>
                }
                description="该课程尚未关联教学班级，请先在课程工作区创建或关联班级后再建立成绩台账。"
                icon={School}
                title="暂无关联教学班"
              />
            ) : !visible.length ? (
              <EmptyState
                action={
                  <button
                    type="button"
                    className="tt-btn-line"
                    onClick={() => {
                      setSearch("");
                      setStatus("all");
                      setToast("已重置筛选条件，显示全部班级");
                    }}
                  >
                    清除筛选条件
                  </button>
                }
                description="当前台账状态或关键词下未找到匹配班级，可调整条件或重置查看全部班级。"
                icon={SearchX}
                title="没有符合条件的班级"
              />
            ) : (
              <div
                key={`gradebooks-${status}-${scopeClassroomId || "all"}-${search.trim()}`}
                className="ui-panel-enter divide-y divide-slate-200 overflow-hidden rounded-[6px] border border-slate-200 bg-white"
              >
                {visible.map((row) => (
                  <article key={row.classroom.id} className="p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold break-words text-slate-900">
                            {row.classroom.name}
                          </h3>
                          <StatusBadge
                            tone={statusTones[row.status] ?? "neutral"}
                          >
                            {
                              statuses.find((item) => item.value === row.status)
                                ?.label
                            }
                          </StatusBadge>
                          {!row.linked && (
                            <span className="text-xs text-slate-500">
                              已解除课程关联
                            </span>
                          )}
                          {row.classroom.status !== "ACTIVE" && (
                            <span className="text-xs text-slate-500">
                              {classroomStatusLabel(row.classroom.status)}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm text-slate-500 tabular-nums">
                          {row.classroom.studentCount} 名在读学生
                          {row.primary &&
                            ` · 考核方案 v${row.primary.scheme.versionNumber}`}
                          {row.primary?.currentPublication &&
                            ` · 正式成绩 v${row.primary.currentPublication.versionNumber}`}
                        </p>
                        {row.primary?.currentPublication && (
                          <p className="mt-1 text-xs text-slate-500 tabular-nums">
                            发布于{" "}
                            {new Date(
                              row.primary.currentPublication.publishedAt,
                            ).toLocaleString("zh-CN", {
                              timeZone: "Asia/Shanghai",
                              hour12: false,
                            })}
                          </p>
                        )}
                        {row.usesPreviousScheme && (
                          <p className="mt-2 text-xs text-amber-700">
                            此台账沿用历史考核方案；按新方案建立后，历史成绩仍保留。
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {row.primary?.currentPublication && (
                          <>
                            <Link
                              className="inline-flex items-center gap-1 rounded-[4px] border border-[#1b56e8]/30 bg-[#eef4ff] px-2.5 py-1.5 text-xs font-medium text-[#1b56e8] hover:bg-[#e1ecff]"
                              href={withTeacherReturnOrigin(
                                `${base}/quality-report?classroomId=${encodeURIComponent(row.classroom.id)}`,
                                {
                                  type: "course-subpage",
                                  courseId,
                                  subpage: "gradebook",
                                  classroomId: row.classroom.id,
                                },
                              )}
                            >
                              <FileText className="h-3.5 w-3.5" />
                              去出质量报告
                            </Link>
                            <a
                              className="tt-btn-line"
                              href={`/api/teacher/gradebooks/${row.primary.id}/export`}
                            >
                              下载成绩单
                            </a>
                          </>
                        )}
                        {row.primary && (
                          <Link
                            className="tt-btn"
                            href={withClassroomQuery(
                              `${base}/gradebook/${row.primary.id}`,
                              scopeClassroomId || undefined,
                            )}
                          >
                            进入台账 →
                          </Link>
                        )}
                        {row.canCreate && (
                          <button
                            disabled={!!busy}
                            onClick={() => void create(row.classroom.id)}
                            className="tt-btn-line disabled:opacity-50"
                            type="button"
                          >
                            {busy === row.classroom.id
                              ? "正在建立…"
                              : row.primary
                                ? "按新方案建立"
                                : "建立台账"}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )
      )}
      <ActionToast message={toast} onClose={() => setToast(null)} />
    </section>
  );
}
