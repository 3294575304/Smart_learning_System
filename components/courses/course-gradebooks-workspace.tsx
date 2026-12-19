"use client";

import {
  AlertTriangle,
  FileSpreadsheet,
  Search,
  SearchX,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { EmptyState } from "@/components/dashboard/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { withClassroomQuery } from "@/lib/course-classroom";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type {
  getTeacherCourseGradebookDirectory,
  TeacherGradebookDirectoryRow,
} from "@/services/gradebook/service";

export function CourseGradebooksWorkspace({
  courseId,
  classroomId,
  initialData,
  latestSchemeVersion = null,
  teacherName,
  backLink,
}: {
  courseId: string;
  classroomId?: string;
  initialData: Awaited<ReturnType<typeof getTeacherCourseGradebookDirectory>>;
  latestSchemeVersion?: number | null;
  teacherName?: string;
  backLink: ReactNode;
}) {
  const router = useRouter();
  const { rows, courseName, term, currentSchemeId } = initialData;
  const [scope, setScope] = useState(classroomId ?? "");
  const [showHistory, setShowHistory] = useState(false);
  const [search, setSearch] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const base = `/teacher/courses/${courseId}`;
  const listOrigin = {
    type: "course-subpage",
    courseId,
    subpage: "gradebook",
    classroomId: scope,
  } as const;
  const schemeHref = withTeacherReturnOrigin(
    `${base}/assessment-scheme`,
    listOrigin,
  );

  const classrooms = rows.filter((row) => !row.historical && row.linked);
  const hasHistory = rows.some((row) => row.historical);
  const outdatedRows = rows.filter(
    (row) => !row.historical && Boolean(row.gradebookId) && row.canCreate,
  );
  const effectiveLatestVersion =
    latestSchemeVersion ??
    (Math.max(0, ...rows.map((row) => row.schemeVersion ?? 0)) || null);
  const outdatedVersionLabel = Array.from(
    new Set(
      outdatedRows
        .map((row) => (row.schemeVersion ? `v${row.schemeVersion}` : null))
        .filter((v): v is string => Boolean(v)),
    ),
  ).join(" / ");
  const keyword = search.trim().toLocaleLowerCase();
  const visibleRows = rows.filter(
    (row) =>
      row.historical === showHistory &&
      (!scope || row.classroomId === scope) &&
      row.classroomName.toLocaleLowerCase().includes(keyword),
  );

  function detailHref(row: TeacherGradebookDirectoryRow, gradebookId: string) {
    return withTeacherReturnOrigin(
      withClassroomQuery(
        `${base}/gradebook/${gradebookId}`,
        row.linked ? row.classroomId : null,
      ),
      listOrigin,
    );
  }

  async function createAndEnter(row: TeacherGradebookDirectoryRow) {
    if (busyKey || !currentSchemeId) return;
    setBusyKey(row.classroomId);
    setError(null);
    try {
      const response = await fetch(
        `/api/teacher/courses/${courseId}/gradebooks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroomId: row.classroomId,
            expectedSchemeId: currentSchemeId,
          }),
        },
      );
      const payload = (await response.json()) as {
        success: boolean;
        data?: { id: string };
        error?: string;
      };
      if (!response.ok || !payload.success || !payload.data) {
        throw new Error(payload.error ?? "建立形成性评价数据失败，请重试。");
      }
      router.push(detailHref(row, payload.data.id));
    } catch (caught: unknown) {
      setError(
        caught instanceof Error ? caught.message : "建立形成性评价数据失败，请重试。",
      );
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section className="w-full min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            形成性评价数据
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {courseName} · {term}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rows.length > 0 ? (
            <>
              <select
                aria-label="按班级筛选形成性评价数据"
                value={scope}
                onChange={(event) => setScope(event.target.value)}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
              >
                <option value="">全部教学班</option>
                {classrooms.map((row) => (
                  <option key={row.classroomId} value={row.classroomId}>
                    {row.classroomName}
                  </option>
                ))}
              </select>
              {hasHistory ? (
                <select
                  aria-label="筛选形成性评价数据版本"
                  value={showHistory ? "history" : "current"}
                  onChange={(event) =>
                    setShowHistory(event.target.value === "history")
                  }
                  className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
                >
                  <option value="current">当前形成性评价数据</option>
                  <option value="history">历史归档形成性评价数据</option>
                </select>
              ) : null}

              <div className="tt-search w-52 sm:w-60">
                <Search
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-slate-400"
                />
                <input
                  aria-label="搜索教学班"
                  placeholder="搜索教学班…"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search ? (
                  <button
                    aria-label="清除搜索"
                    type="button"
                    onClick={() => setSearch("")}
                    className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
          {backLink}
        </div>
      </header>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          {error}
        </div>
      ) : null}

      {!showHistory && outdatedRows.length > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-amber-600"
            />
            <p className="min-w-0">
              <strong className="font-semibold text-amber-950">
                考核方案已更新
                {effectiveLatestVersion
                  ? `至 v${effectiveLatestVersion}`
                  : ""}
                ：
              </strong>
              <strong className="font-semibold">
                {outdatedRows.map((row) => row.classroomName).join("、")}
              </strong>{" "}
              仍基于旧方案{" "}
              <strong className="font-semibold">
                {outdatedVersionLabel || "旧版"}
              </strong>
              ，旧方案的形成性评价数据将自动归档保留。请{" "}
              <strong className="font-semibold">
                {teacherName?.trim() || "任课教师"}
              </strong>{" "}
              按新方案
              {effectiveLatestVersion ? ` v${effectiveLatestVersion}` : ""}{" "}
              重新生成或导入形成性评价数据。
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyKey)}
            onClick={() => void createAndEnter(outdatedRows[0])}
            className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
          >
            {busyKey === outdatedRows[0].classroomId
              ? "建立中…"
              : outdatedRows.length === 1
                ? `一键按${effectiveLatestVersion ? ` v${effectiveLatestVersion}` : "新方案"}重建`
                : `重建 ${outdatedRows[0].classroomName}`}
          </button>
        </div>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="暂无可管理的班级形成性评价数据"
          description="请先为本课程创建或关联教学班。"
          action={
            <Link
              className="tt-btn"
              href={withTeacherReturnOrigin(base + "/classrooms", listOrigin)}
            >
              前往课程班级
            </Link>
          }
        />
      ) : visibleRows.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="没有匹配的形成性评价数据"
          description="请调整教学班、形成性评价数据版本或搜索关键词后再试。"
          action={
            <button
              type="button"
              className="tt-btn-line"
              onClick={() => {
                setSearch("");
                setScope("");
                setShowHistory(false);
              }}
            >
              清除筛选条件
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">教学班 / 考核方案</th>
                  <th className="px-3 py-2.5 font-medium">人数</th>
                  <th className="px-3 py-2.5 font-medium">总评均分</th>
                  <th className="px-3 py-2.5 font-medium">不及格/缺考</th>
                  <th className="px-3 py-2.5 font-medium">课程目标达成度</th>
                  <th className="px-3 py-2.5 font-medium">状态</th>
                  <th className="px-4 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRows.map((row) => {
                  const rowKey = row.gradebookId ?? row.classroomId;
                  const isCreating = busyKey === row.classroomId;
                  const isOutdatedScheme = Boolean(
                    !row.historical && row.gradebookId && row.canCreate,
                  );
                  return (
                    <tr
                      key={rowKey}
                      className={`transition-colors ${
                        isOutdatedScheme
                          ? "bg-amber-50/35 hover:bg-amber-50/60"
                          : "hover:bg-slate-50/70"
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {row.classroomName}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-slate-500">
                          {isOutdatedScheme && row.schemeVersion ? (
                            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100/80 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                              方案 v{row.schemeVersion} → 需升至
                              {effectiveLatestVersion
                                ? ` v${effectiveLatestVersion}`
                                : "新版"}
                            </span>
                          ) : (
                            <span>
                              {row.schemeVersion
                                ? `方案 v${row.schemeVersion}${!row.historical && effectiveLatestVersion && row.schemeVersion === effectiveLatestVersion ? "（最新）" : ""}`
                                : "未发布考核方案"}
                            </span>
                          )}
                          {!row.linked ? " · 已解除课程关联" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-700 tabular-nums">
                        {row.studentCount}
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-900 tabular-nums">
                        {row.avgScore ?? "—"}
                      </td>
                      <td
                        className={`px-3 py-3 tabular-nums ${
                          row.failCount > 0
                            ? "font-semibold text-rose-700"
                            : "text-slate-500"
                        }`}
                      >
                        {row.gradebookId ? `${row.failCount} 人` : "—"}
                      </td>
                      <td className="px-3 py-3">
                        {!row.schemeVersion ? (
                          <Link
                            className="font-medium text-amber-700 hover:underline"
                            href={schemeHref}
                          >
                            待发布考核方案 →
                          </Link>
                        ) : !row.mappingReady &&
                          !row.historical &&
                          !row.canCreate ? (
                          <Link
                            className="font-medium text-amber-700 hover:underline"
                            href={schemeHref}
                          >
                            {row.outcomeSummaryText} →
                          </Link>
                        ) : (
                          <span className="text-emerald-700 tabular-nums">
                            {row.outcomeSummaryText}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {isOutdatedScheme ? (
                          <StatusBadge tone="warning">旧版待归档</StatusBadge>
                        ) : row.publishedVersion !== null ? (
                          <StatusBadge tone="success">
                            已发布 v{row.publishedVersion}
                          </StatusBadge>
                        ) : row.gradebookId ? (
                          <StatusBadge tone="neutral">草稿</StatusBadge>
                        ) : (
                          <StatusBadge tone="warning">待建立</StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {row.linked && row.gradebookId && !isOutdatedScheme ? (
                            <Link
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:text-sky-700"
                              href={withTeacherReturnOrigin(
                                `${base}/quality-report?` +
                                  new URLSearchParams({
                                    classroomId: row.classroomId,
                                    gradebookId: row.gradebookId,
                                    ...(row.publicationId
                                      ? { publicationId: row.publicationId }
                                      : {}),
                                  }).toString(),
                                listOrigin,
                              )}
                            >
                              生成质量报告
                            </Link>
                          ) : null}

                          {row.gradebookId && row.publicationId ? (
                            <a
                              className="tt-btn-line"
                              href={`/api/teacher/gradebooks/${row.gradebookId}/export`}
                            >
                              下载成绩单
                            </a>
                          ) : null}
                          {row.gradebookId ? (
                            <Link
                              className={isOutdatedScheme ? "tt-btn-line" : "tt-btn"}
                              href={detailHref(row, row.gradebookId)}
                            >
                              {isOutdatedScheme
                                ? "查看旧版数据"
                                : "进入形成性评价数据"}
                            </Link>
                          ) : null}
                          {row.canCreate ? (
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => void createAndEnter(row)}
                              className={
                                isOutdatedScheme
                                  ? "inline-flex h-8 items-center justify-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white transition hover:bg-amber-700 disabled:opacity-50"
                                  : "tt-btn-line disabled:opacity-50"
                              }
                            >
                              {isCreating
                                ? "建立中…"
                                : row.gradebookId
                                  ? `按${effectiveLatestVersion ? ` v${effectiveLatestVersion} ` : "新方案"}重建/导入`
                                  : "建立并进入"}
                            </button>
                          ) : !row.gradebookId && !currentSchemeId ? (
                            <Link className="tt-btn-line" href={schemeHref}>
                              配置方案
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
