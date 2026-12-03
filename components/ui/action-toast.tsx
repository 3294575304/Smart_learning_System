"use client";

import { CheckCircle2, Info, X } from "lucide-react";
import { useEffect } from "react";

interface ActionToastProps {
  message: string | null;
  tone?: "success" | "info";
  onClose: () => void;
  durationMs?: number;
}

/**
 * 方案 A 轻量操作反馈 Toast（用于重置筛选、保存成功、复制成功等即时状态提示）。
 */
export function ActionToast({
  message,
  tone = "success",
  onClose,
  durationMs = 2600,
}: ActionToastProps) {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onClose, durationMs);
    return () => window.clearTimeout(timer);
  }, [message, onClose, durationMs]);

  if (!message) return null;

  const Icon = tone === "success" ? CheckCircle2 : Info;
  return (
    <div
      role="status"
      aria-live="polite"
      className="ui-toast-enter fixed right-5 bottom-5 z-50 flex max-w-sm items-center gap-2 rounded-[6px] border border-slate-700/80 bg-slate-900 px-3.5 py-2.5 text-xs font-medium text-white shadow-lg"
    >
      <Icon
        aria-hidden="true"
        className={`h-4 w-4 shrink-0 ${tone === "success" ? "text-emerald-400" : "text-sky-400"}`}
      />
      <span className="min-w-0 leading-5">{message}</span>
      <button
        type="button"
        aria-label="关闭提示"
        onClick={onClose}
        className="ml-1 rounded-[3px] p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
