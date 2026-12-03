"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban } from "lucide-react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function CancelExamButton({
  examId,
  title,
}: {
  examId: string;
  title: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/teacher/exams/${examId}/cancel`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok || !body.success)
        throw new Error(body.error ?? "取消失败");
      setOpen(false);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "取消失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3 text-sm font-medium text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-100/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:opacity-50"
        disabled={busy}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
        type="button"
      >
        <Ban aria-hidden="true" className="size-3.5" />
        取消考试
      </button>
      <ConfirmDialog
        busy={busy}
        busyLabel="取消中…"
        cancelLabel="暂不取消"
        confirmLabel="确认取消考试"
        onCancel={() => {
          if (!busy) setOpen(false);
        }}
        onConfirm={() => void cancel()}
        open={open}
        title="确认取消本场考试"
        tone="danger"
      >
        <p>
          确认取消「<strong className="text-slate-900">{title}</strong>
          」？本场考试关联的所有教学班都会受到影响，试卷题目占用将一并释放。
        </p>
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          >
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
