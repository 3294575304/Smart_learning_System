"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { assignmentDraftAction } from "@/services/assignments/draft-action";
import { EditorDialog } from "./editor-dialog";
import { requestAssignmentApi } from "./request-api";

type MenuAction =
  | NonNullable<ReturnType<typeof assignmentDraftAction>>
  | "REVOKE"
  | "REPUBLISH"
  | "COPY_REVOKED";

export function DraftManagementMenu({
  id,
  title,
  classroom,
  action,
  updatedAt,
  submissionCount,
}: {
  id: string;
  title: string;
  classroom: string;
  action:
    | NonNullable<ReturnType<typeof assignmentDraftAction>>
    | "REVOKE"
    | "COPY_REVOKED";
  submissionCount?: number;
  updatedAt: string;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [selectedAction, setSelectedAction] = useState<MenuAction>(action);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const copyRequest = useRef<string | null>(null);
  const labels: Record<MenuAction, string> = {
    DELETE_DRAFT: "删除草稿",
    CANCEL_SCHEDULE: "取消预约",
    REVOKE: "撤销作业",
    REPUBLISH: "修改重发",
    COPY_REVOKED: "复制重发",
  };
  const descriptions: Record<MenuAction, string> = {
    DELETE_DRAFT: "确认后，这份草稿将从作业管理移除。",
    CANCEL_SCHEDULE: "原预约与通知将失效，作业退回草稿可修改后重新发布。",
    REVOKE:
      "原作业将转为已撤销，学生收到通知且无法继续提交；历史记录保留供追溯。",
    REPUBLISH:
      "原作业将撤销并生成一份可编辑草稿。修改并重新发布后，已提交学生须重新完成，新作业完成进度清零。",
    COPY_REVOKED: "将在本班生成一份新草稿，核对题目与时间后即可重新发布。",
  };
  const success: Record<MenuAction, string> = {
    DELETE_DRAFT: "草稿已删除。",
    CANCEL_SCHEDULE: "预约已取消，作业已退回草稿。",
    REVOKE: "作业已撤销。",
    REPUBLISH: "已生成草稿，正在跳转编辑页…",
    COPY_REVOKED: "草稿已创建。",
  };
  const label = labels[selectedAction];
  useEffect(() => {
    if (done) closeButton.current?.focus();
  }, [done]);

  function openDialog(nextAction: MenuAction) {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
    setSelectedAction(nextAction);
    setDone(false);
    setReason("");
    setError(null);
    setOpen(true);
  }

  function close() {
    if (inFlight.current) return;
    setOpen(false);
    if (done || error) window.location.reload();
  }
  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const result = await requestAssignmentApi<{ assignmentId?: string }>(
      `/api/teacher/assignments/${id}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          selectedAction === "COPY_REVOKED"
            ? {
                action: selectedAction,
                requestId: (copyRequest.current ??= crypto.randomUUID()),
              }
            : selectedAction === "REPUBLISH"
              ? {
                  action: selectedAction,
                  expectedUpdatedAt: updatedAt,
                  requestId: (copyRequest.current ??= crypto.randomUUID()),
                }
              : {
                  action: selectedAction,
                  expectedUpdatedAt: updatedAt,
                  ...(selectedAction === "REVOKE"
                    ? { reason: reason.trim() }
                    : {}),
                },
        ),
      },
    );
    inFlight.current = false;
    setBusy(false);
    if (!result.success) setError(result.error);
    else if (
      (selectedAction === "COPY_REVOKED" || selectedAction === "REPUBLISH") &&
      result.data.assignmentId
    )
      window.location.assign(
        `/teacher/assignments/${result.data.assignmentId}/edit`,
      );
    else setDone(true);
  }
  const isDangerAction =
    selectedAction === "DELETE_DRAFT" ||
    selectedAction === "CANCEL_SCHEDULE" ||
    selectedAction === "REVOKE";

  return (
    <>
      <details
        ref={menu}
        className="group/more relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            event.currentTarget.open = false;
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            trigger.current?.focus();
          }
        }}
      >
        <summary
          ref={trigger}
          aria-label={`更多操作：${title}`}
          title="更多操作"
          className="inline-flex h-[42px] w-11 cursor-pointer list-none items-center justify-center rounded-lg border-0! bg-transparent! p-0 shadow-none! focus-visible:outline-2 focus-visible:-outline-offset-4! focus-visible:outline-sky-700 [&::-webkit-details-marker]:hidden"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 22 6"
            className="h-[6px] w-[22px] fill-current text-[#006fb5]! transition-colors group-open/more:text-[#003c82]! group-hover/more:text-[#003c82]!"
          >
            <circle cx="3" cy="3" r="2.25" />
            <circle cx="11" cy="3" r="2.25" />
            <circle cx="19" cy="3" r="2.25" />
          </svg>
        </summary>
        <div className="sl-pop-menu absolute end-0 top-full z-30 mt-1 w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
          {action === "REVOKE" ? (
            <button
              type="button"
              className="flex min-h-9 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-medium text-slate-700 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-sky-700"
              onClick={() => openDialog("REPUBLISH")}
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              修改重发
            </button>
          ) : null}
          <button
            type="button"
            className={`min-h-9 w-full rounded-lg px-3 text-start text-sm font-medium ${
              action === "COPY_REVOKED"
                ? "text-sky-700 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-700"
                : "text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700"
            }`}
            onClick={() => openDialog(action)}
          >
            {labels[action]}
          </button>
        </div>
      </details>
      <EditorDialog open={open} busy={busy} title={label} onClose={close}>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-lg bg-slate-50 p-3 text-sm">
          <dt className="text-slate-600">作业</dt>
          <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">
            {title}
          </dd>
          <dt className="text-slate-600">教学班</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{classroom}</dd>
          {(selectedAction === "REVOKE" || selectedAction === "REPUBLISH") && (
            <>
              <dt className="text-slate-600">已有提交</dt>
              <dd>{submissionCount ?? 0} 人</dd>
            </>
          )}
        </dl>
        <p role="status" className="mt-4 text-sm leading-6 text-slate-700">
          {done ? success[selectedAction] : descriptions[selectedAction]}
        </p>
        {selectedAction === "REVOKE" && !done && (
          <label className="mt-4 block space-y-1 text-sm">
            <span>
              撤销原因（选填）
              <FieldRequirement optional />
            </span>
            <textarea
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
              className="min-h-20 w-full rounded-lg border p-3"
            />
          </label>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={close}
            ref={closeButton}
            disabled={busy}
            className="h-10 rounded-xl border px-4 text-sm focus-visible:outline-2 focus-visible:outline-sky-700"
          >
            {done ? "完成" : "取消"}
          </button>
          {!done && (
            <button
              type="button"
              onClick={confirm}
              disabled={busy}
              className={`h-10 rounded-xl px-4 text-sm font-medium text-white disabled:opacity-60 ${
                isDangerAction
                  ? "bg-red-700 hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
                  : "bg-sky-700 hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              }`}
            >
              {busy
                ? "处理中…"
                : selectedAction === "REPUBLISH"
                  ? "确认并去修改"
                  : `确认${label}`}
            </button>
          )}
        </div>
      </EditorDialog>
    </>
  );
}
