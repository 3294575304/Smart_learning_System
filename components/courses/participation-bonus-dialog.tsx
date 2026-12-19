"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function ParticipationBonusDialog({
  student,
  courseId,
  classroomId,
  onClose,
  onSaved,
}: {
  student: { id: string; name: string };
  courseId: string;
  classroomId: string;
  onClose: () => void;
  onSaved: (points: number) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<{ points: number; id: string } | null>(null);

  async function submit() {
    const points = Number(value);
    if (busy) return;
    if (
      !/^\d+(?:\.\d{1,2})?$/.test(value.trim()) ||
      points <= 0 ||
      points > 100
    ) {
      setError("请输入 0.01 到 100 之间的分数，最多两位小数。");
      return;
    }
    if (request.current?.points !== points) {
      request.current = { points, id: crypto.randomUUID() };
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/teacher/courses/${courseId}/participation-bonuses`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroomId,
            studentId: student.id,
            points,
            requestId: request.current.id,
          }),
        },
      );
      const result: { success: boolean; error?: string } =
        await response.json();
      if (!response.ok || !result.success) {
        setError(result.error ?? "加分失败，请重试。");
        return;
      }
      onSaved(points);
    } catch {
      setError("暂时无法确认加分结果，请在此窗口重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title={`给${student.name}加平时分`}
      busy={busy}
      onCancel={onClose}
      onConfirm={submit}
      confirmLabel="确认加分"
      cancelLabel="取消"
      busyLabel="正在保存…"
    >
      <label
        htmlFor="classroom-bonus-points"
        className="mt-3 block text-sm font-medium"
      >
        本次加分
      </label>
      <input
        id="classroom-bonus-points"
        type="number"
        min="0.01"
        max="100"
        step="0.01"
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        className="border-input mt-1 w-full rounded-md border px-3 py-2"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <p className="text-muted-foreground mt-2 text-xs">
        加分直接计入平时分，平时分最高 100。正式成绩以发布版本为准。
      </p>
      {error && (
        <p className="text-destructive mt-2 text-sm" role="alert">
          {error}
        </p>
      )}
      {error && (
        <Link
          className="mt-2 inline-block text-sm text-sky-700 underline"
          href={`/teacher/courses/${courseId}/gradebook?classroomId=${classroomId}`}
        >
          查看形成性评价数据
        </Link>
      )}
    </ConfirmDialog>
  );
}
