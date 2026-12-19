"use client";

import { Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

const DEFAULT_DISMISS_KEY = "zhixue:teacher-ai-report-toast-dismissed";

export interface TeacherAiPromoToastProps {
  storageKey?: string;
  badge?: string;
  title?: string;
  description?: string;
  ctaLabel?: string;
  href?: string;
  prefetch?: boolean;
}

export function TeacherAiPromoToast({
  storageKey = DEFAULT_DISMISS_KEY,
  badge = "AI 教学助手",
  title = "一键生成课程质量报告",
  description = "上传形成性评价数据与模板，自动核算课程目标达成度并生成 Word 报告。",
  ctaLabel = "立即体验 →",
  href = "/teacher/quality-reports/standalone",
  prefetch,
}: TeacherAiPromoToastProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(storageKey) === "1") return;
    } catch {
      /* Ignore storage access issues in restricted contexts. */
    }
    const id = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(id);
  }, [storageKey]);

  if (!visible) return null;

  function dismissForever() {
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      /* Ignore storage access issues. */
    }
    setVisible(false);
  }

  return (
    <aside
      aria-label={`${badge}提示`}
      className="tt-side-obsidian fixed right-5 bottom-5 z-40 w-[312px] max-w-[calc(100vw-2.5rem)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="tt-side-obsidian-pill">
          <Sparkles aria-hidden="true" className="size-3.5" />
          {badge}
        </span>
        <button
          aria-label="关闭提示"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          onClick={() => setVisible(false)}
          title="关闭提示"
          type="button"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      </div>
      <div className="text-[14.5px] leading-snug font-bold text-slate-900">
        {title}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">{description}</p>
      <div className="mt-1 flex items-center gap-2.5">
        <Link
          className="tt-side-obsidian-btn flex-1"
          href={href}
          prefetch={prefetch}
        >
          {ctaLabel}
        </Link>
        <button
          className="shrink-0 px-1 py-1 text-xs font-semibold text-slate-500 transition hover:text-slate-900"
          onClick={dismissForever}
          type="button"
        >
          不再提示
        </button>
      </div>
    </aside>
  );
}
