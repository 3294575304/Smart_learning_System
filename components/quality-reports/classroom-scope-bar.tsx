"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import Link from "next/link";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DraggableHorizontalStrip } from "@/components/ui/draggable-horizontal-strip";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { ClassroomReportOverview } from "./classroom-scope-helpers";

export function ClassroomScopeBar({
  actions,
  overviews,
  activeClassroomId,
  onSelectClassroom,
  disabled = false,
}: {
  actions?: ReactNode;
  overviews: ClassroomReportOverview[];
  activeClassroomId: string;
  disabled?: boolean;
  onSelectClassroom: (classroomId: string) => void;
}) {
  if (!overviews.length) return null;

  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-[0_1px_2px_rgb(15_23_42/0.03)]">
      <DraggableHorizontalStrip
        ariaLabel="教学班切换"
        className="flex-1"
        fadeBg="#ffffff"
      >
        {overviews.map((item) => {
          const active = activeClassroomId === item.classroomId;
          const hasApprovedReport =
            item.latestReport?.status === "SUCCEEDED" &&
            item.latestReport.reviewStatus === "APPROVED";
          const dotClass =
            hasApprovedReport || item.gradebookState === "PUBLISHED"
              ? "bg-emerald-500"
              : item.gradebookState === "DRAFT"
                ? "bg-sky-500"
                : "bg-slate-400";
          const badgeClass =
            hasApprovedReport || item.gradebookState === "PUBLISHED"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : item.gradebookState === "DRAFT"
                ? "border-sky-200 bg-sky-50 text-sky-700"
                : "border-slate-200 bg-slate-100 text-slate-600";
          const badgeLabel = hasApprovedReport
            ? `已审报告 v${item.latestReport!.classroomVersionNumber ?? item.latestReport!.versionNumber}`
            : item.gradebookState === "PUBLISHED"
              ? `形成性评价已发布 v${item.publishedVersion ?? 1}`
              : item.gradebookState === "DRAFT"
                ? "形成性评价未发布 · 可出报告"
                : "待建评价数据";

          return (
            <button
              key={item.classroomId}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              title={item.classroomName}
              onClick={() => onSelectClassroom(item.classroomId)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-xs whitespace-nowrap transition disabled:opacity-60 ${
                active
                  ? "border-sky-200 bg-[#f0f9ff] font-semibold text-[#0369a1] shadow-[0_1px_2px_rgb(15_23_42/0.05)]"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
              <span className="max-w-[140px] truncate">{item.classroomName}</span>
              <span
                className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium ${badgeClass}`}
              >
                {badgeLabel}
              </span>
            </button>
          );
        })}
      </DraggableHorizontalStrip>

      <div className="flex shrink-0 items-center gap-1.5">
        {overviews.length > 1 ? (
          <button
            type="button"
            aria-pressed={activeClassroomId === "ALL"}
            disabled={disabled}
            onClick={() => onSelectClassroom("ALL")}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs whitespace-nowrap transition disabled:opacity-60 ${
              activeClassroomId === "ALL"
                ? "border-sky-200 bg-[#f0f9ff] font-semibold text-[#0369a1]"
                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
            }`}
          >
            ← 返回全部教学班（总览）
          </button>
        ) : null}
        {actions}
      </div>
    </div>
  );
}

export function ClassroomOverviewTable({
  courseId,
  actions,
  initialClassroomId = "",
  overviews,
  onEnterClassroom,
}: {
  courseId: string;
  actions?: ReactNode;
  initialClassroomId?: string;
  overviews: ClassroomReportOverview[];
  onEnterClassroom: (classroomId: string) => void;
}) {
  const [selectedId, setSelectedId] = useState(() =>
    overviews.some((row) => row.classroomId === initialClassroomId)
      ? initialClassroomId
      : "",
  );
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const visibleOverviews = overviews.filter((row) => {
    if (selectedId && row.classroomId !== selectedId) return false;
    if (needle && !row.classroomName.toLowerCase().includes(needle))
      return false;
    return true;
  });

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            各教学班形成性评价数据与报告就绪总览
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            先筛选或搜索目标教学班，再点击「进入本班」生成新版本或查看历史记录；已有已审报告的可直接下载最新 DOCX。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {overviews.length > 0 ? (
            <>
              <select
                aria-label="按教学班筛选教学质量报告"
                value={selectedId}
                onChange={(event) => setSelectedId(event.target.value)}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900"
              >
                <option value="">全部教学班</option>
                {overviews.map((row) => (
                  <option key={row.classroomId} value={row.classroomId}>
                    {row.classroomName}
                  </option>
                ))}
              </select>
              <div className="tt-search w-48 sm:w-56">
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
          {actions}
        </div>
      </div>

      {overviews.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          当前课程尚未创建教学班，请先在课程详情中创建班级。
        </div>
      ) : visibleOverviews.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          没有匹配的教学班，请调整筛选或搜索词。
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2 font-semibold">教学班</th>
                <th className="px-3 py-2 font-semibold">形成性评价数据状态</th>
                <th className="px-3 py-2 font-semibold">结课问卷</th>
                <th className="px-3 py-2 font-semibold">最新报告</th>
                <th className="px-3 py-2 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleOverviews.map((row) => {
                const gradebookHref = withTeacherReturnOrigin(
                  `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(row.classroomId)}`,
                  {
                    type: "course-subpage",
                    courseId,
                    subpage: "quality-report",
                    classroomId: row.classroomId,
                  },
                );
                return (
                  <tr key={row.classroomId} className="hover:bg-slate-50/60">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {row.classroomName}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.gradebookState === "PUBLISHED" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          已发布 · v{row.publishedVersion ?? 1}
                        </span>
                      ) : row.gradebookState === "DRAFT" ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
                          草稿 · 核对可出报告
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                          未创建形成性评价数据
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {row.surveyCount > 0
                        ? `${row.surveyCount} 份已汇总`
                        : "暂无问卷"}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.latestReport ? (
                        <span className="rounded-md border border-sky-200 bg-[#f0f9ff] px-2 py-0.5 font-medium text-[#0369a1]">
                          v
                          {row.latestReport.classroomVersionNumber ??
                            row.latestReport.versionNumber}{" "}
                          ·{" "}
                          {row.latestReport.status === "FAILED"
                            ? "失败"
                            : row.latestReport.status === "QUEUED" ||
                                row.latestReport.status === "PROCESSING"
                              ? "生成中"
                              : row.latestReport.reviewStatus === "APPROVED"
                                ? "已审核"
                                : "待核对"}
                        </span>
                      ) : (
                        <span className="text-slate-400">暂无报告</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {row.latestReport?.status === "SUCCEEDED" &&
                        row.latestReport.reviewStatus === "APPROVED" ? (
                          <a
                            href={`/api/teacher/courses/${courseId}/quality-reports/${row.latestReport.id}/download?artifact=docx`}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-[#f0f9ff] px-2.5 py-1 font-medium text-[#0369a1] transition hover:bg-[#e0f2fe]"
                          >
                            下载最新 DOCX
                          </a>
                        ) : null}
                        {row.gradebookState === "NONE" ? (
                          <Link
                            href={gradebookHref}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/50 hover:text-[#0369a1]"
                          >
                            去创建评价数据
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onEnterClassroom(row.classroomId)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0369a1] px-2.5 py-1 font-medium text-white transition hover:bg-[#075985]"
                        >
                          进入本班
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function MissingGradebookBanner({
  courseId,
  overview,
  onSwitchToUpload,
}: {
  courseId: string;
  overview: ClassroomReportOverview;
  onSwitchToUpload: () => void;
}) {
  const gradebookHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(overview.classroomId)}`,
    {
      type: "course-subpage",
      courseId,
      subpage: "quality-report",
      classroomId: overview.classroomId,
    },
  );
  const isDraft = overview.gradebookState === "DRAFT";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200/80 bg-[#f8fbff] px-4 py-3 text-xs">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#0369a1]" />
        <div>
          <p className="font-semibold text-slate-900">
            {overview.classroomName}
            {isDraft ? "形成性评价数据尚未发布" : "尚未创建形成性评价数据"}
          </p>
          <p className="mt-0.5 text-slate-600">
            {isDraft
              ? "本班已有形成性评价数据草稿但未正式发布，无法使用平台正式数据生成报告。请先发布本班形成性评价数据，或改用外部成绩文件上传。"
              : "本班暂无形成性评价数据，无法读取本班正式成绩与课程目标达成度。请先前往形成性评价数据创建并发布，或改用外部成绩文件上传。"}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={gradebookHref}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0369a1] px-3 font-medium text-white transition hover:bg-[#075985]"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          前往本班形成性评价数据
        </Link>
        <button
          type="button"
          onClick={onSwitchToUpload}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
        >
          <Upload className="h-3.5 w-3.5" />
          改用上传成绩文件
        </button>
      </div>
    </div>
  );
}

export function MissingGradebookGuideDialog({
  open,
  courseId,
  overview,
  onClose,
  onSwitchToUpload,
}: {
  open: boolean;
  courseId: string;
  overview: ClassroomReportOverview | null;
  onClose: () => void;
  onSwitchToUpload: () => void;
}) {
  if (!overview) return null;
  const isDraft = overview.gradebookState === "DRAFT";
  const gradebookHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(overview.classroomId)}`,
    {
      type: "course-subpage",
      courseId,
      subpage: "quality-report",
      classroomId: overview.classroomId,
    },
  );

  return (
    <ConfirmDialog
      open={open}
      title={
        isDraft
          ? `${overview.classroomName}形成性评价数据尚未发布`
          : `${overview.classroomName}尚未创建形成性评价数据`
      }
      busy={false}
      tone="warning"
      confirmLabel="改用上传成绩文件"
      cancelLabel="稍后处理"
      onCancel={onClose}
      onConfirm={() => {
        onClose();
        onSwitchToUpload();
      }}
    >
      <div className="space-y-3 text-sm text-slate-600">
        <p>
          {isDraft
            ? `检测到「${overview.classroomName}」已有形成性评价数据草稿，但尚未正式发布。为避免跨班误用其他班级成绩，系统已锁定本班并暂停平台数据生成。`
            : `「${overview.classroomName}」目前还没有形成性评价数据，无法自动汇总成绩与课程目标达成度。`}
        </p>
        <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
          <p className="font-semibold text-slate-800">推荐处理路径：</p>
          <p>
            1. <strong>推荐</strong>：点击下方链接直达「{overview.classroomName}
            」形成性评价数据，{isDraft ? "核对并发布成绩" : "导入或录入并发布成绩"}
            后返回生成；
          </p>
          <p>
            2. <strong>临时替代</strong>
            ：点击「改用上传成绩文件」，上传外部 Excel/CSV
            成绩表为本班生成报告。
          </p>
          <div className="pt-1">
            <Link
              href={gradebookHref}
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0369a1] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#075985]"
            >
              前往 {overview.classroomName} 形成性评价数据
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </ConfirmDialog>
  );
}
