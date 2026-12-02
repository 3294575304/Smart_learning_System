"use client";

import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function ReportStatusField({
  label,
  children,
  optional = false,
}: {
  label: ReactNode;
  children: ReactNode;
  optional?: boolean;
}) {
  const container = useRef<HTMLSpanElement>(null);
  const [filled, setFilled] = useState(false);

  function syncStatus() {
    const field = container.current?.querySelector<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >("input, textarea, select");
    setFilled(Boolean(field?.value.trim() && field.validity.valid));
  }

  useLayoutEffect(syncStatus);

  return (
    <label className="block min-w-0 space-y-1 text-sm">
      <span className="block">
        {label}
        {optional && (
          <span className="text-muted-foreground ml-1 text-xs">（选填）</span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <span
          className="block min-w-0 flex-1"
          ref={container}
          onChange={syncStatus}
        >
          {children}
        </span>
        <ReportStatusIcon filled={filled} hidden={optional && !filled} />
      </span>
    </label>
  );
}

export function ReportStatusIcon({
  filled,
  hidden = false,
}: {
  filled: boolean;
  hidden?: boolean;
}) {
  const Icon = filled ? CheckCircle2 : AlertCircle;
  const status = filled ? "已填写" : "待填写或核对";

  return (
    <span
      className={hidden ? "invisible" : undefined}
      role="img"
      aria-label={status}
      title={status}
    >
      <Icon
        aria-hidden="true"
        className={filled ? "size-5 text-emerald-600" : "size-5 text-red-600"}
        fill="currentColor"
        stroke="white"
        strokeWidth={2.5}
      />
    </span>
  );
}
