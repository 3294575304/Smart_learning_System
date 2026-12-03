"use client";

import type { ReactNode } from "react";

export function RefreshFeedback({
  active,
  children = "正在更新…",
  className = "",
}: {
  active: boolean;
  children?: ReactNode;
  className?: string;
}) {
  if (!active) return null;
  return (
    <span
      role="status"
      aria-live="polite"
      className={`ui-refresh-feedback inline-flex items-center gap-1.5 text-xs font-medium text-[#1b56e8] ${className}`}
    >
      <span
        aria-hidden="true"
        className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1b56e8]"
      />
      <span>{children}</span>
    </span>
  );
}
