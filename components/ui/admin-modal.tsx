"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const SIZE_MAP = {
  md: "max-w-lg",
  lg: "max-w-xl",
  xl: "max-w-3xl",
  "2xl": "max-w-4xl",
} as const;

export function AdminModal({
  open,
  onClose,
  title,
  description,
  badge,
  headerActions,
  footer,
  size = "lg",
  placement = "center",
  stacked = false,
  busy = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  badge?: ReactNode;
  headerActions?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof SIZE_MAP;
  placement?: "center" | "right";
  stacked?: boolean;
  busy?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        if (stacked) e.stopImmediatePropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey, stacked);
    return () => document.removeEventListener("keydown", onKey, stacked);
  }, [open, busy, onClose, stacked]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      style={stacked ? { zIndex: 150 } : undefined}
      className={placement === "right"
        ? "ai-backdrop-fade fixed inset-0 z-[80] flex justify-end bg-slate-950/35"
        : "ai-backdrop-fade fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`wizard-panel-enter flex w-full ${SIZE_MAP[size]} flex-col overflow-hidden border border-slate-200 bg-white shadow-2xl ${placement === "right" ? "h-dvh" : "max-h-[90vh] rounded-2xl"}`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
          <div className="min-w-0 flex-1">
            {badge ? (
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                {badge}
              </div>
            ) : null}
            <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
            {description ? (
              <p className="mt-0.5 text-xs leading-5 text-slate-500">
                {description}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            <button
              type="button"
              disabled={busy}
              aria-label="关闭弹窗"
              onClick={onClose}
              className="inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>

        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
