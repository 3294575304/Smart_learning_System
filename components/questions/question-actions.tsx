"use client";

import { Eye, LoaderCircle, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState } from "react";

import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { DeleteQuestionResult } from "@/services/questions/types";

interface QuestionActionsProps {
  questionId: string;
  compact?: boolean;
  canEdit?: boolean;
  isEditing?: boolean;
  onEditToggle?: () => void;
}

export function QuestionActions({
  questionId,
  compact = false,
  canEdit = true,
  isEditing = false,
  onEditToggle,
}: QuestionActionsProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function executeArchive() {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await requestQuestionApi<DeleteQuestionResult>(
      `/api/teacher/questions/${questionId}`,
      { method: "DELETE" },
    );
    setPending(false);
    if (!result.success) {
      setConfirmOpen(false);
      setError(result.error);
      return;
    }
    setConfirmOpen(false);
    router.push("/teacher/questions?archived=1");
    router.refresh();
  }

  return (
    <div className="flex max-w-full shrink-0 flex-col items-end gap-1.5">
      <div className="flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
        {canEdit ? (
          onEditToggle ? (
            <button
              aria-label={isEditing ? "返回预览" : "编辑本题"}
              className={
                isEditing
                  ? "tt-btn-line"
                  : compact
                    ? "tt-btn px-2.5 py-1.5 text-xs"
                    : "tt-btn"
              }
              onClick={onEditToggle}
              title={isEditing ? "返回预览" : "编辑本题"}
              type="button"
            >
              {isEditing ? (
                <>
                  <Eye aria-hidden="true" className="size-3.5" />
                  <span>返回预览</span>
                </>
              ) : (
                <>
                  <Pencil aria-hidden="true" className="size-3.5" />
                  <span>编辑本题</span>
                </>
              )}
            </button>
          ) : (
            <Link
              aria-label="编辑题目"
              className={
                compact ? "tt-btn-line px-2.5 py-1.5 text-xs" : "tt-btn-line"
              }
              href={`/teacher/questions/${questionId}?mode=edit`}
              title="编辑题目"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              <span>编辑</span>
            </Link>
          )
        ) : null}
        <button
          aria-label={pending ? "正在归档题目" : "归档题目"}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-white font-medium text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:cursor-wait disabled:opacity-60 ${
            compact
              ? "min-h-8 px-2.5 py-1.5 text-xs"
              : "min-h-10 px-3 py-2 text-sm"
          }`}
          disabled={pending}
          onClick={() => {
            setError(null);
            setConfirmOpen(true);
          }}
          title="归档题目"
          type="button"
        >
          {pending ? (
            <LoaderCircle
              aria-hidden="true"
              className="size-3.5 animate-spin"
            />
          ) : (
            <Trash2 aria-hidden="true" className="size-3.5" />
          )}
          <span>{pending ? "处理中…" : "归档"}</span>
        </button>
      </div>

      {error ? (
        <p role="alert" className="max-w-xs text-right text-xs text-rose-700">
          {error}
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="确认归档这道题"
        confirmLabel="确认归档"
        tone="danger"
        busy={pending}
        onCancel={() => {
          if (!pending) setConfirmOpen(false);
        }}
        onConfirm={() => void executeArchive()}
      >
        <p>
          归档后该题将不再出现在新作业、组卷和练习推荐中；已发布作业的题目快照、判题配置和历史记录会继续保留，管理员也可随时恢复。
        </p>
      </ConfirmDialog>
    </div>
  );
}
