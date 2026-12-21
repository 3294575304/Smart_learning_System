"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { updateWrongQuestionMasteryRequest } from "@/lib/api/wrong-questions";

interface Props {
  wrongQuestionId: string;
  initialIsMastered: boolean;
  compact?: boolean;
  onMastery?: (next: boolean) => void;
}

export function MasteryToggleButton({
  wrongQuestionId,
  initialIsMastered,
  onMastery,
  compact = false,
}: Props) {
  const router = useRouter();
  const [isMastered, setIsMastered] = useState(initialIsMastered);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [undo, setUndo] = useState(false);
  useEffect(() => {
    if (!undo || isSubmitting) return;
    const timer = setTimeout(() => {
      setUndo(false);
      router.refresh();
    }, 5000);
    return () => clearTimeout(timer);
  }, [undo, isSubmitting, router]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setIsMastered(initialIsMastered);
  }, [initialIsMastered]);

  async function toggleMastery() {
    setError(null);
    setIsSubmitting(true);
    const response = await updateWrongQuestionMasteryRequest(
      wrongQuestionId,
      !isMastered,
    );
    setIsSubmitting(false);
    if (!response.success) {
      setError(response.error);
      return;
    }
    setIsMastered(response.data.isMastered);
    onMastery?.(response.data.isMastered);
    if (compact && !undo) setUndo(true);
    else {
      setUndo(false);
      router.refresh();
    }
  }

  return (
    <div className={compact ? "space-y-1" : "space-y-2"}>
      <button
        className="study-btn"
        disabled={isSubmitting}
        onClick={() => void toggleMastery()}
        type="button"
      >
        {isSubmitting
          ? "正在更新..."
          : undo
            ? "撤销"
            : isMastered
              ? "取消掌握"
              : "标记掌握"}
      </button>
      {undo && (
        <span role="status" className="sr-only">
          {isMastered ? "已标记掌握" : "已取消掌握"}
        </span>
      )}
      {error ? (
        <p className="max-w-56 text-xs text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
