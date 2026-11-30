"use client";
import { EditorDialog } from "@/components/assignments/editor-dialog";

import { useRouter } from "next/navigation";
import { markTeacherWorkspaceDirty } from "@/components/dashboard/teacher-workspace-refresh";
import { useEffect, useRef, useState, useTransition } from "react";

import { requestAssignmentApi } from "@/components/assignments/request-api";
import type { PublishAssignmentResultsResult } from "@/services/assignments/types";

export function PublishResultsButton({
  assignmentId,
  publication,
  layout = "stack",
}: {
  assignmentId: string;
  publication: {
    refreshAt?: Date | string;
    availableAt?: Date | string;
    blockedReason?: string | null;
    canPublish: boolean;
    pendingCount: number;
    gradedCount: number;
    publishedCount: number;
  };
  layout?: "stack" | "bar";
}) {
  const router = useRouter();
  useEffect(() => {
    if (!publication.refreshAt) return;
    const timer = window.setTimeout(
      () => router.refresh(),
      Math.min(
        2147483647,
        Math.max(
          100,
          new Date(publication.refreshAt).getTime() - Date.now() + 100,
        ),
      ),
    );
    return () => window.clearTimeout(timer);
  }, [publication.refreshAt, router]);
  const [pending, setPending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const inFlight = useRef(false);
  const [publishedSource, setPublishedSource] = useState<
    typeof publication | null
  >(null);
  const justPublished = publishedSource === publication;
  const allPublished = publication.blockedReason === "成绩已全部公布";
  const busy = pending || refreshing;
  const canPublish = publication.canPublish && !justPublished;
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  async function publish() {
    if (inFlight.current || busy || !canPublish) return;
    inFlight.current = true;
    setPending(true);
    setMessage(null);
    const result = await requestAssignmentApi<PublishAssignmentResultsResult>(
      `/api/teacher/assignments/${assignmentId}/results/publish`,
      { method: "POST" },
    );
    setConfirmPublish(false);
    inFlight.current = false;
    setPending(false);
    if (!result.success) {
      setMessage({ kind: "error", text: result.error });
      startRefresh(() => router.refresh());
      return;
    }
    setMessage({
      kind: "success",
      text:
        result.data.publishedCount > 0
          ? `已正式发布 ${result.data.publishedCount} 份成绩`
          : "该作业成绩已经全部发布",
    });
    setPublishedSource(publication);
    markTeacherWorkspaceDirty();
    startRefresh(() => router.refresh());
  }

  const buttonLabel = pending
    ? "公布中…"
    : refreshing
      ? justPublished
        ? "已公布，正在刷新…"
        : "正在刷新…"
      : justPublished
        ? "成绩已全部公布"
        : canPublish
          ? `公布给学生（${publication.gradedCount}份）`
          : allPublished
            ? "成绩已全部公布"
            : "公布成绩";

  const statusDetail =
    !canPublish &&
    !justPublished &&
    !allPublished &&
    publication.blockedReason ? (
      <p className="text-xs leading-5 text-slate-600">
        {publication.blockedReason}
        {publication.availableAt ? (
          <>
            {" · "}最早可公布时间{" "}
            <time dateTime={new Date(publication.availableAt).toISOString()}>
              {new Date(publication.availableAt).toLocaleString("zh-CN", {
                timeZone: "Asia/Shanghai",
                hour12: false,
              })}
            </time>
          </>
        ) : null}
      </p>
    ) : null;

  const helperNote = (
    <p className="text-xs leading-5 text-slate-500">
      公布后学生可见分数、答案、解析和反馈；完成的待公布事项会从工作台移除。
      {publication.pendingCount
        ? ` 还有${publication.pendingCount}份最新提交未完成批改。`
        : ""}
    </p>
  );

  const feedbackMessage = message ? (
    <p
      className={
        message.kind === "error"
          ? "text-sm text-red-700"
          : "text-sm text-emerald-700"
      }
      role={message.kind === "error" ? "alert" : "status"}
    >
      {message.text}
    </p>
  ) : null;

  const triggerButton = (
    <button
      className="tt-btn shrink-0 disabled:opacity-50"
      disabled={busy || !canPublish}
      onClick={() => setConfirmPublish(true)}
      type="button"
      aria-busy={busy}
    >
      {buttonLabel}
    </button>
  );

  const confirmDialog = (
    <EditorDialog
      open={confirmPublish}
      title="确认公布成绩及答案"
      busy={busy}
      onClose={() => {
        if (!busy) setConfirmPublish(false);
      }}
    >
      <p className="mt-4 text-left text-sm leading-7">
        公布每名学生最新有效提交的成绩；学生将看到总分、逐题结果、答案、解析和反馈。公布后不能再对原作业延期或开放补交。
      </p>
      <div className="mt-5 flex justify-end gap-3">
        <button
          type="button"
          className="h-10 rounded-lg border px-4 text-sm"
          disabled={busy}
          onClick={() => setConfirmPublish(false)}
        >
          返回检查
        </button>
        <button
          type="button"
          className="h-10 rounded-lg bg-sky-700 px-4 text-sm text-white disabled:opacity-50"
          disabled={busy || !canPublish}
          onClick={() => void publish()}
        >
          {pending ? "公布中…" : "确认公布"}
        </button>
      </div>
    </EditorDialog>
  );

  if (layout === "bar") {
    return (
      <section
        aria-label="成绩公布管理"
        className="bg-card rounded-xl border border-slate-200 px-5 py-3.5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            {statusDetail}
            {helperNote}
            {feedbackMessage}
          </div>
          {triggerButton}
        </div>
        {confirmDialog}
      </section>
    );
  }

  return (
    <div className="space-y-2 text-right">
      {triggerButton}
      <div className="ml-auto max-w-sm space-y-1.5">
        {statusDetail}
        {helperNote}
        {feedbackMessage}
      </div>
      {confirmDialog}
    </div>
  );
}
