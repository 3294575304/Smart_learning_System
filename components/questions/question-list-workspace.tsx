"use client";

import { ListChecks, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";

import { QuestionList } from "@/components/questions/question-list";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type {
  DeleteQuestionResult,
  QuestionListItem,
} from "@/services/questions/types";

export function QuestionListWorkspace({
  items,
  courseId = null,
  returnQuery,
  hasFilters = false,
  scopeLabel = null,
  total,
  page,
  totalPages,
}: {
  items: QuestionListItem[];
  courseId?: string | null;
  returnQuery?: string;
  hasFilters?: boolean;
  scopeLabel?: string | null;
  total: number;
  page: number;
  totalPages: number;
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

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

  return (
    <div className="space-y-3">
      {items.length > 0 || hasFilters ? (
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-3 px-0.5 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-3.5">
            {items.length > 0 ? (
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-slate-700 select-none">
                <input
                  aria-label="全选本页题目"
                  checked={allSelected}
                  className="size-3.5 cursor-pointer rounded accent-slate-900"
                  onChange={toggleAll}
                  type="checkbox"
                />
                <span>全选本页</span>
              </label>
            ) : null}
            <span className="tabular-nums">
              共{" "}
              <strong className="font-semibold text-slate-900">{total}</strong>{" "}
              道题 · 第 {page} / {Math.max(totalPages, 1)} 页
            </span>
          </div>

          {effectiveSelectedIds.length > 0 ? (
            <div className="sl-dock-spring inline-flex flex-wrap items-center gap-2 rounded-lg bg-slate-900 px-2.5 py-1 text-xs text-white shadow-md">
              <span className="tabular-nums">
                已选 <strong>{effectiveSelectedIds.length}</strong> 道
              </span>
              {courseId ? (
                <Link
                  className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11.5px] font-medium text-white transition-colors hover:bg-white/25"
                  href={withTeacherReturnOrigin(
                    `/teacher/courses/${courseId}/question-mapping`,
                    { type: "course", courseId },
                  )}
                >
                  <ListChecks aria-hidden="true" className="size-3" />
                  批量关联知识点
                </Link>
              ) : null}
              <button
                className="inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-[11.5px] font-semibold text-white transition-colors hover:bg-rose-600 disabled:opacity-50"
                disabled={bulkBusy}
                onClick={() => setBulkConfirmOpen(true)}
                type="button"
              >
                <Trash2 aria-hidden="true" className="size-3" />
                批量归档
              </button>
              <button
                className="px-1 text-[11.5px] text-slate-400 transition-colors hover:text-white"
                onClick={() => setSelectedIds([])}
                type="button"
              >
                取消
              </button>
            </div>
          ) : items.length > 0 ? (
            <span className="hidden text-[11.5px] text-slate-400 sm:inline">
              点击任意题目卡片即可查看详情与解析
            </span>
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

      <QuestionList
        returnQuery={returnQuery}
        items={items}
        courseId={courseId}
        hasFilters={hasFilters}
        scopeLabel={scopeLabel}
        selectedIds={effectiveSelectedIds}
        onToggleSelect={toggleOne}
      />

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
