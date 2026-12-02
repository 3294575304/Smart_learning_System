"use client";

import { Check, Copy } from "lucide-react";
import React, { useEffect, useState } from "react";

interface CopyJoinCodeButtonProps {
  joinCode: string;
  compact?: boolean;
  labelPrefix?: string;
}

export function CopyJoinCodeButton({
  joinCode,
  compact = false,
  labelPrefix = "邀请码",
}: CopyJoinCodeButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleCopy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(joinCode);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = joinCode;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={`复制${labelPrefix} ${joinCode}`}
      title="点击复制邀请码"
      className={
        compact
          ? `inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
              copied
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800"
            }`
          : `inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
              copied
                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                : "border-sky-200/90 bg-sky-50/70 text-sky-800 hover:border-sky-400 hover:bg-sky-100/70"
            }`
      }
    >
      <span>
        {labelPrefix} {joinCode}
      </span>
      {copied ? (
        <>
          <Check aria-hidden="true" className="size-3 shrink-0" />
          <span className="font-sans" role="status" aria-live="polite">
            已复制
          </span>
        </>
      ) : (
        <Copy aria-hidden="true" className="size-3 shrink-0 opacity-70" />
      )}
    </button>
  );
}
