"use client";

import { AlertCircle, CheckCircle2, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

import { TaskProgressStrip } from "@/components/ui/task-progress-strip";

export function ConfirmDialog({
  open,
  title,
  children,
  busy,
  onCancel,
  onConfirm,
  confirmLabel,
  cancelLabel = "返回核对",
  busyLabel = "处理中…",
  tone = "info",
  hideConfirm = false,
  compactIcon = false,
  flushBody = false,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  tone?: "info" | "warning" | "danger";
  hideConfirm?: boolean;
  compactIcon?: boolean;
  flushBody?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [open]);

  const Icon =
    tone === "danger"
      ? AlertCircle
      : tone === "warning"
        ? TriangleAlert
        : CheckCircle2;
  const iconBoxClass =
    tone === "danger"
      ? "bg-red-50 text-red-600"
      : tone === "warning"
        ? "bg-amber-50 text-amber-700"
        : "bg-sky-50 text-sky-700";
  const confirmButtonClass =
    tone === "danger"
      ? "bg-red-600 hover:bg-red-700 text-white"
      : "bg-sky-700 hover:bg-sky-800 text-white";

  return (
    <dialog
      ref={ref}
      data-dialog-panel="center"
      data-dialog-tone={tone}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="bg-popover text-popover-foreground backdrop:bg-foreground/30 fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-[12px] border border-slate-200/90 p-5 shadow-[0_20px_50px_-18px_rgba(15,23,42,0.28)] backdrop:backdrop-blur-[1px]"
    >
      {flushBody ? (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className={[
                "grid shrink-0 place-items-center",
                compactIcon ? "size-7 rounded-[8px]" : "size-9 rounded-[10px]",
                iconBoxClass,
              ].join(" ")}
            >
              <Icon className={compactIcon ? "size-4" : "size-4.5"} />
            </span>
            <h2
              id={titleId}
              className="min-w-0 text-base font-semibold whitespace-nowrap text-slate-900"
            >
              {title}
            </h2>
          </div>
          <div
            id={bodyId}
            className="mt-3 space-y-2.5 text-sm leading-6 text-slate-600"
          >
            {children}
          </div>
        </>
      ) : (
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className={[
              "mt-0.5 grid shrink-0 place-items-center",
              compactIcon ? "size-7 rounded-[8px]" : "size-9 rounded-[10px]",
              iconBoxClass,
            ].join(" ")}
          >
            <Icon className={compactIcon ? "size-4" : "size-4.5"} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {title}
            </h2>
            <div
              id={bodyId}
              className="mt-2 space-y-2.5 text-sm leading-6 text-slate-600"
            >
              {children}
            </div>
          </div>
        </div>
      )}
      {busy ? (
        <TaskProgressStrip
          className="sl-fade-slide mt-4"
          hint="正在处理并同步计算相关数据，请勿关闭页面。"
          label={busyLabel}
          tone="brand"
        />
      ) : null}
      <div
        data-dialog-actions=""
        className="mt-5 flex flex-wrap justify-end gap-2.5 border-t border-slate-100 pt-4"
      >
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="min-h-10 rounded-[8px] border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          {cancelLabel}
        </button>
        {!hideConfirm ? (
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-10 rounded-[8px] px-4 text-sm font-medium transition-colors disabled:opacity-50 ${confirmButtonClass}`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        ) : null}
      </div>
    </dialog>
  );
}
