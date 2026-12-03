"use client";

import { LoaderCircle, ToggleLeft, ToggleRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function CourseTemplateActions({
  templateId,
  isActive,
}: {
  templateId: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState<"enable" | "disable" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggleTemplate() {
    const nextAction = isActive ? "disable" : "enable";
    setPending(nextAction);
    setError(null);
    const result = await requestApi<{ id: string }>(
      `/api/admin/course-templates/${templateId}/${nextAction}`,
      { method: "POST" },
    );
    setPending(null);
    setConfirmOpen(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        aria-label={isActive ? "停用课程模板" : "启用课程模板"}
        className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-white px-2.5 py-2 text-xs font-medium text-blue-700 transition hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
        disabled={pending !== null}
        onClick={() => {
          setError(null);
          setConfirmOpen(true);
        }}
        title={isActive ? "停用课程模板" : "启用课程模板"}
        type="button"
      >
        {pending ? (
          <>
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            处理中...
          </>
        ) : isActive ? (
          <>
            <ToggleLeft className="h-4 w-4" />
            停用
          </>
        ) : (
          <>
            <ToggleRight className="h-4 w-4" />
            启用
          </>
        )}
      </button>
      {error ? (
        <p className="text-xs text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      <ConfirmDialog
        busy={pending !== null}
        busyLabel="处理中…"
        confirmLabel={isActive ? "确认停用" : "确认启用"}
        onCancel={() => {
          if (pending === null) setConfirmOpen(false);
        }}
        onConfirm={() => void toggleTemplate()}
        open={confirmOpen}
        title={isActive ? "停用课程模板" : "启用课程模板"}
        tone={isActive ? "warning" : "info"}
      >
        <p>
          {isActive
            ? "确认停用这个课程模板吗？停用后教师将不能用它创建新课程。"
            : "确认启用这个课程模板吗？"}
        </p>
      </ConfirmDialog>
    </div>
  );
}
