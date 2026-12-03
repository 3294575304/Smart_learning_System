"use client";

import { useEffect, useState, type ReactNode } from "react";

import { workspaceFeedbackDelayMs } from "@/lib/workspace-navigation-feedback";

export function RefreshFeedback({
  active,
  children = "正在更新…",
  className = "",
}: {
  active: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(
      () => setVisible(true),
      workspaceFeedbackDelayMs,
    );
    return () => window.clearTimeout(timer);
  }, [active]);

  if (!active || !visible) return null;
  return (
    <span
      role="status"
      className={`ui-refresh-feedback text-xs text-slate-600 ${className}`}
    >
      {children}
    </span>
  );
}
