"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function DeleteReportButton({
  endpoint,
  label,
  onDeleted,
}: {
  endpoint: string;
  label: string;
  onDeleted: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      const result = (await response.json()) as {
        success: boolean;
        error?: string;
      };
      if (!response.ok || !result.success)
        throw new Error(result.error ?? "删除失败，请重试。");
      setOpen(false);
      await onDeleted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除失败，请重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:border-red-300 hover:bg-red-50"
      >
        <Trash2 className="size-3.5" aria-hidden="true" /> 删除
      </button>
      <ConfirmDialog
        open={open}
        title="删除报告"
        tone="danger"
        flushBody
        busy={busy}
        confirmLabel="确认删除"
        cancelLabel="取消"
        busyLabel="删除中…"
        onCancel={() => setOpen(false)}
        onConfirm={() => void remove()}
      >
        <p>确定删除“{label}”吗？删除后无法恢复报告记录。</p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}
