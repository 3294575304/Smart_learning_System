"use client";

import {
  ArrowUpRight,
  LayoutGrid,
  List,
  ListChecks,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";

import { QuestionActions } from "@/components/questions/question-actions";
import { QuestionList } from "@/components/questions/question-list";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import {
  QUESTION_ORIGIN_LABELS,
  QUESTION_TYPE_LABELS,
} from "@/services/questions/constants";
import type {
  DeleteQuestionResult,
  QuestionListItem,
} from "@/services/questions/types";

function objectiveSummary(question: QuestionListItem): string {
  if (question.courseObjectives?.length) {
    return question.courseObjectives
      .map(({ code, title }) => (title ? `${code} · ${title}` : code))
      .join(" / ");
  }
  if (question.courseObjectives !== undefined) return "待分类";
  if (question.defaultObjectiveKind === "KNOWLEDGE") return "1 · 知识";
  if (question.defaultObjectiveKind === "ABILITY") return "2 · 能力";
  if (question.defaultObjectiveKind === "LITERACY") return "3 · 素养";
  return "待分类";
}

export function QuestionListWorkspace({
  items,
  courseId = null,
  hasFilters = false,
  scopeLabel = null,
  total,
  page,
  totalPages,
}: {
  items: QuestionListItem[];
  courseId?: string | null;
  hasFilters?: boolean;
  scopeLabel?: string | null;
  total: number;
  page: number;
  totalPages: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [viewMode, setViewMode] = useState<"card" | "compact">("card");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(
        "zhixue:teacher-question-view-mode",
      );
      if (saved === "card" || saved === "compact") setViewMode(saved);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const currentItemIds = useMemo(
    () => new Set(items.map((item) => item.id)),
    [items],
  );
  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => currentItemIds.has(id)),
    [currentItemIds, selectedIds],
  );
  const allSelected =
    items.length > 0 && effectiveSelectedIds.length === items.length;

  function changeViewMode(next: "card" | "compact") {
    setViewMode(next);
    try {
      window.localStorage.setItem("zhixue:teacher-question-view-mode", next);
    } catch {
      // Ignore storage quota errors.
    }
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleAll() {
    if (allSelected) setSelectedIds([]);
    else setSelectedIds(items.map((item) => item.id));
  }

  async function executeBulkArchive() {
    if (bulkBusy || effectiveSelectedIds.length === 0) return;
    setBulkBusy(true);
    setBulkError(null);
    setBulkMessage(null);
    let succeeded = 0;
    let failed = 0;
    for (const id of effectiveSelectedIds) {
      const result = await requestQuestionApi<DeleteQuestionResult>(
        `/api/teacher/questions/${id}`,
        { method: "DELETE" },
      );
      if (result.success) succeeded += 1;
      else failed += 1;
    }
    setBulkBusy(false);
    setBulkConfirmOpen(false);
    setSelectedIds([]);
    if (succeeded > 0) {
      setBulkMessage(
        failed > 0
          ? `已归档 ${succeeded} 道题，${failed} 道题未能归档（可能无权限或已归档）。`
          : `已成功批量归档 ${succeeded} 道题目。`,
      );
      router.refresh();
    } else if (failed > 0) {
      setBulkError("所选题目未能归档，请检查权限或刷新后重试。");
    }
  }

  const returnQueryString = searchParams?.toString() ?? "";

  return (
    <div className="space-y-3.5">
      {items.length > 0 || hasFilters ? (
        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span>共 {total} 道题</span>
            <span aria-live="polite" className="text-xs tabular-nums">
              第 {page} / {Math.max(totalPages, 1)} 页
            </span>
          </div>
          {items.length > 0 ? (
            <div className="tt-seg-tabs" role="group" aria-label="题库展示视图">
              <button
                type="button"
                aria-pressed={viewMode === "card"}
                onClick={() => changeViewMode("card")}
                className="tt-seg-tab inline-flex items-center gap-1.5"
                data-active={viewMode === "card" ? "true" : undefined}
              >
                <LayoutGrid aria-hidden="true" className="size-3.5" />
                卡片
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "compact"}
                onClick={() => changeViewMode("compact")}
                className="tt-seg-tab inline-flex items-center gap-1.5"
                data-active={viewMode === "compact" ? "true" : undefined}
              >
                <List aria-hidden="true" className="size-3.5" />
                紧凑列表
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {bulkMessage ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
        >
          {bulkMessage}
        </p>
      ) : null}

      {bulkError ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
        >
          {bulkError}
        </p>
      ) : null}

      {viewMode === "compact" && effectiveSelectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-sm">
          <span className="font-medium text-sky-900 tabular-nums">
            已选择本页 {effectiveSelectedIds.length} 道题目
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {courseId ? (
              <Link
                className="tt-btn-line"
                href={withTeacherReturnOrigin(
                  `/teacher/courses/${courseId}/question-mapping`,
                  { type: "course", courseId },
                )}
              >
                <ListChecks aria-hidden="true" className="size-4" />
                前往批量关联知识点
              </Link>
            ) : null}
            <button
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-medium text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50"
              disabled={bulkBusy}
              onClick={() => setBulkConfirmOpen(true)}
              type="button"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
              批量归档（{effectiveSelectedIds.length}）
            </button>
            <button
              className="text-xs font-medium text-slate-600 hover:underline"
              onClick={() => setSelectedIds([])}
              type="button"
            >
              取消选择
            </button>
          </div>
        </div>
      ) : null}

      {viewMode === "compact" && items.length > 0 ? (
        <div className="bg-card overflow-x-auto rounded-xl border border-slate-200">
          <table className="tt-sticky-table w-full min-w-[780px] text-left text-sm">
            <caption className="sr-only">题库紧凑列表</caption>
            <thead className="border-b bg-slate-50/85 text-xs text-slate-600">
              <tr>
                <th className="w-10 px-3 py-3">
                  <input
                    aria-label="全选本页题目"
                    checked={allSelected}
                    className="size-4 accent-sky-700"
                    onChange={toggleAll}
                    type="checkbox"
                  />
                </th>
                <th className="px-4 py-3 font-medium">题目</th>
                <th className="w-28 px-3 py-3 font-medium">题型</th>
                <th className="w-28 px-3 py-3 font-medium">状态</th>
                <th className="w-32 px-3 py-3 font-medium">课程目标</th>
                <th className="w-24 px-3 py-3 font-medium">引用</th>
                <th className="w-44 px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((question) => {
                const detailParams = new URLSearchParams();
                if (courseId) detailParams.set("courseId", courseId);
                if (returnQueryString)
                  detailParams.set("returnQuery", returnQueryString);
                const href = detailParams.size
                  ? `/teacher/questions/${question.id}?${detailParams.toString()}`
                  : `/teacher/questions/${question.id}`;
                const checked = effectiveSelectedIds.includes(question.id);
                return (
                  <tr
                    key={question.id}
                    className={`border-b last:border-0 hover:bg-slate-50/60 ${checked ? "bg-sky-50/40" : ""}`}
                  >
                    <td className="px-3 py-3">
                      <input
                        aria-label={`选择题目：${question.title}`}
                        checked={checked}
                        className="size-4 accent-sky-700"
                        onChange={() => toggleOne(question.id)}
                        type="checkbox"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={href}
                        className="line-clamp-1 font-medium text-slate-900 hover:text-sky-700 hover:underline"
                        title={question.title}
                      >
                        {question.title}
                      </Link>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                        {question.questionCategoryName ?? "待补课程分类"}
                        {question.origin !== "MANUAL"
                          ? ` · ${QUESTION_ORIGIN_LABELS[question.origin]}`
                          : ""}
                        {question.tags.length
                          ? ` · ${question.tags.map((tag) => `#${tag}`).join(" ")}`
                          : ""}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700">
                      {QUESTION_TYPE_LABELS[question.type]}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge
                        tone={
                          question.status === "ACTIVE"
                            ? "success"
                            : question.status === "DRAFT"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {question.status === "ACTIVE"
                          ? "使用中"
                          : question.status === "DRAFT"
                            ? "草稿"
                            : "已归档"}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {objectiveSummary(question)}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 tabular-nums">
                      {question.assignmentReferenceCount} 次
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={href}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                        >
                          查看
                          <ArrowUpRight
                            aria-hidden="true"
                            className="size-3.5"
                          />
                        </Link>
                        <QuestionActions compact questionId={question.id} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <QuestionList
          items={items}
          courseId={courseId}
          hasFilters={hasFilters}
          scopeLabel={scopeLabel}
        />
      )}

      <ConfirmDialog
        busy={bulkBusy}
        cancelLabel="返回核对"
        confirmLabel={`确认归档 ${effectiveSelectedIds.length} 题`}
        onCancel={() => {
          if (!bulkBusy) setBulkConfirmOpen(false);
        }}
        onConfirm={() => void executeBulkArchive()}
        open={bulkConfirmOpen}
        title="确认批量归档所选题目"
        tone="danger"
      >
        <p>
          确认归档已勾选的{" "}
          <strong className="text-slate-900">
            {effectiveSelectedIds.length}
          </strong>{" "}
          道题目？归档后不会出现在新作业或推荐中，历史作业快照与判题记录保留。
        </p>
      </ConfirmDialog>
    </div>
  );
}
