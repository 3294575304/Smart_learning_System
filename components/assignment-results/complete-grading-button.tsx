"use client";
import { markTeacherWorkspaceDirty } from "@/components/dashboard/teacher-workspace-refresh";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestAssignmentApi } from "@/components/assignments/request-api";
import type { TeacherSubmissionDetail } from "@/services/assignments/types";
import type { GradingMutationProps } from "./submission-grading-workspace";

interface Props extends GradingMutationProps {
  assignmentId: string;
  submissionId: string;
  blockedReason?: string;
  nextPending?: { href: string; remainingCount: number } | null;
}

export function CompleteGradingButton({
  assignmentId,
  submissionId,
  blockedReason,
  nextPending,
  mutationBusy,
  beginMutation,
  endMutation,
  onUpdated,
}: Props) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function complete(goNext = false) {
    if (blockedReason || pending || !beginMutation()) return;
    setPending(true);
    setError(null);
    try {
      const result = await requestAssignmentApi<TeacherSubmissionDetail>(
        `/api/teacher/assignments/${assignmentId}/submissions/${submissionId}/complete`,
        { method: "POST" },
      );
      if (!result.success) {
        setError(result.error);
        return;
      }
      setConfirmOpen(false);
      markTeacherWorkspaceDirty();
      onUpdated(result.data);
      if (goNext && nextPending?.href) {
        router.push(nextPending.href);
      }
    } finally {
      setPending(false);
      endMutation();
    }
  }

  return (
    <div className="space-y-2">
      <button
        className="rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        disabled={mutationBusy || Boolean(blockedReason)}
        onClick={() => setConfirmOpen(true)}
        type="button"
      >
        {pending ? "正在更新批改状态…" : "完成整份批改"}
      </button>
      <EditorDialog
        open={confirmOpen}
        title="确认完成整份批改"
        busy={pending}
        onClose={() => setConfirmOpen(false)}
      >
        <p className="mt-3 text-sm leading-6 text-slate-600">
          系统将重新核验所有题目与总分。完成后仍需通过作业级公布，学生才能查看分数、答案和反馈。
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            className="h-10 rounded-lg border px-4 text-sm"
            disabled={pending}
            onClick={() => setConfirmOpen(false)}
          >
            取消
          </button>
          <button
            type="button"
            className={
              nextPending
                ? "h-10 rounded-lg border border-sky-200 bg-sky-50 px-4 text-sm font-medium text-sky-800 disabled:opacity-50"
                : "h-10 rounded-lg bg-sky-700 px-4 text-sm text-white disabled:opacity-50"
            }
            disabled={mutationBusy || Boolean(blockedReason)}
            onClick={() => void complete(false)}
          >
            {pending
              ? "正在核验…"
              : nextPending
                ? "仅完成当前批改"
                : "确认完成批改"}
          </button>
          {nextPending ? (
            <button
              type="button"
              className="h-10 rounded-lg bg-sky-700 px-4 text-sm font-medium text-white disabled:opacity-50"
              disabled={mutationBusy || Boolean(blockedReason)}
              onClick={() => void complete(true)}
            >
              {pending
                ? "正在核验…"
                : `完成并批改下一位（剩余 ${nextPending.remainingCount} 人）→`}
            </button>
          ) : null}
        </div>
      </EditorDialog>
      {blockedReason ? (
        <p className="max-w-sm text-sm text-slate-500">{blockedReason}</p>
      ) : null}
      {error ? (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
