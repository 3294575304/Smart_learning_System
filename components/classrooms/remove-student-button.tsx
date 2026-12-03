"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { requestApi } from "@/components/classrooms/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface RemoveStudentButtonProps {
  classroomId: string;
  membershipId: string;
  studentName: string;
}

export function RemoveStudentButton({
  classroomId,
  membershipId,
  studentName,
}: RemoveStudentButtonProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function removeStudent() {
    setIsPending(true);
    setError(null);
    const result = await requestApi<{ membershipId: string }>(
      `/api/teacher/classrooms/${classroomId}/members/${membershipId}`,
      { method: "DELETE" },
    );
    setIsPending(false);
    if (!result.success) {
      setConfirmOpen(false);
      setError(result.error);
      return;
    }
    setConfirmOpen(false);
    router.refresh();
  }

  return (
    <div className="text-right">
      <button
        className="text-destructive text-sm underline disabled:opacity-60"
        disabled={isPending}
        onClick={() => setConfirmOpen(true)}
        type="button"
      >
        {isPending ? "正在移除…" : "移除"}
      </button>
      {error ? <p className="text-destructive mt-1 text-xs">{error}</p> : null}
      <ConfirmDialog
        busy={isPending}
        busyLabel="正在移除…"
        confirmLabel="确认移出"
        onCancel={() => {
          if (!isPending) setConfirmOpen(false);
        }}
        onConfirm={() => void removeStudent()}
        open={confirmOpen}
        title="移出班级"
        tone="danger"
      >
        <p>确定将“{studentName}”移出班级吗？历史作业和成绩会保留。</p>
      </ConfirmDialog>
    </div>
  );
}
