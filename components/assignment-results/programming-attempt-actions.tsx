"use client";
import { markTeacherWorkspaceDirty } from "@/components/dashboard/teacher-workspace-refresh";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { requestAssignmentApi } from "@/components/assignments/request-api";

interface Props {
  busy?: boolean;
  embedded?: boolean;
  children?: ReactNode;
  attempt: {
    id: string;
    status: string;
    score: number | null;
    maxScore: number;
    errorType: string | null;
    safeErrorSummary: string | null;
    revisionNumber: number;
  } | null;
}

const statusLabels: Record<string, string> = {
  PENDING: "等待判题",
  RUNNING: "正在判题",
  SUCCEEDED: "判题完成",
  SYSTEM_ERROR: "系统故障，可重试",
  CANCELLED: "结果已撤销",
};

export function ProgrammingAttemptActions({
  attempt,
  busy = false,
  embedded = false,
  children,
}: Props) {
  const router = useRouter();
  const [pendingAction, setPendingAction] = useState<
    "rejudge" | "revoke" | null
  >(null);
  const [dialogMode, setDialogMode] = useState<"rejudge" | "revoke" | null>(
    null,
  );
  const [reasonInput, setReasonInput] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function openDialog(mode: "rejudge" | "revoke") {
    setDialogMode(mode);
    setReasonInput(mode === "rejudge" ? "教师复核" : "判题结果无效");
    setDialogError(null);
  }

  async function submitDialog() {
    if (!attempt || !dialogMode) return;
    const reason = reasonInput.trim();
    if (reason.length < 2) {
      setDialogError("请输入至少 2 个字符的原因。");
      return;
    }
    const mode = dialogMode;
    setPendingAction(mode);
    setDialogError(null);
    setError(null);
    const result =
      mode === "rejudge"
        ? await requestAssignmentApi<{ attemptId: string }>(
            `/api/teacher/programming-attempts/${attempt.id}/rejudge`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                reason,
                idempotencyKey: crypto.randomUUID(),
              }),
            },
          )
        : await requestAssignmentApi<{ attemptId: string }>(
            `/api/teacher/programming-attempts/${attempt.id}/revoke`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ reason }),
            },
          );
    setPendingAction(null);
    if (!result.success) {
      setDialogError(result.error);
      setError(result.error);
      return;
    }
    setDialogMode(null);
    markTeacherWorkspaceDirty();
    router.refresh();
  }

  if (!attempt) {
    return (
      <p className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        尚未创建正式判题记录。
      </p>
    );
  }

  return (
    <div
      className={
        embedded
          ? "mt-3 space-y-3 text-sm"
          : "mt-4 space-y-3 rounded-md border bg-sky-50/60 p-3 text-sm"
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          第 {attempt.revisionNumber} 次判题 ·{" "}
          {statusLabels[attempt.status] ?? attempt.status}
          {!embedded &&
            (attempt.score === null
              ? ""
              : ` · ${attempt.score} / ${attempt.maxScore}`)}
        </p>
        <div className="flex gap-2">
          <button
            className="rounded border bg-white px-3 py-1.5 disabled:opacity-50"
            disabled={
              pendingAction !== null ||
              busy ||
              attempt.status === "PENDING" ||
              attempt.status === "RUNNING"
            }
            onClick={() => openDialog("rejudge")}
            type="button"
          >
            {pendingAction === "rejudge" ? "正在创建…" : "重判"}
          </button>
          <button
            className="rounded border border-red-200 bg-white px-3 py-1.5 text-red-700 disabled:opacity-50"
            disabled={
              busy || pendingAction !== null || attempt.status !== "SUCCEEDED"
            }
            onClick={() => openDialog("revoke")}
            type="button"
          >
            {pendingAction === "revoke" ? "正在撤销…" : "撤销"}
          </button>
        </div>
      </div>
      {attempt.safeErrorSummary ? (
        <p className="text-amber-800">
          {attempt.errorType ? `${attempt.errorType}：` : ""}
          {attempt.safeErrorSummary}
        </p>
      ) : null}
      {error ? (
        <p className="text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {children}
      <ConfirmDialog
        busy={pendingAction !== null}
        busyLabel={dialogMode === "revoke" ? "正在撤销…" : "正在创建…"}
        confirmLabel={dialogMode === "revoke" ? "确认撤销结果" : "确认发起重判"}
        onCancel={() => {
          if (pendingAction === null) setDialogMode(null);
        }}
        onConfirm={() => void submitDialog()}
        open={dialogMode !== null}
        title={dialogMode === "revoke" ? "撤销正式判题结果" : "发起编程题重判"}
        tone={dialogMode === "revoke" ? "danger" : "info"}
      >
        <div className="space-y-3">
          <p>
            {dialogMode === "revoke"
              ? "撤销会追加一条修订并移除当前成绩证据，历史判题记录仍会保留。请输入撤销原因："
              : "将为当前代码提交创建一次新的正式判题任务。请输入重判原因（至少 2 个字符）："}
          </p>
          <input
            aria-label={dialogMode === "revoke" ? "撤销原因" : "重判原因"}
            className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
            disabled={pendingAction !== null}
            maxLength={200}
            onChange={(event) => {
              setReasonInput(event.target.value);
              if (dialogError) setDialogError(null);
            }}
            placeholder="请输入原因（至少 2 个字符）"
            type="text"
            value={reasonInput}
          />
          {dialogError ? (
            <p className="text-xs text-rose-700" role="alert">
              {dialogError}
            </p>
          ) : null}
        </div>
      </ConfirmDialog>
    </div>
  );
}
