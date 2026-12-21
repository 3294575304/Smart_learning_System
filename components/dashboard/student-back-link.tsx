import React from "react";
import { ArrowLeft } from "lucide-react";

/**
 * 学生端页面级统一返回按钮：统一白底细描边圆角胶囊，固定放在页面右上角。
 * `quiet` 仅用于已有明确面包屑且需要更低视觉权重的只读详情页。
 */
export function StudentBackLink({
  href,
  children,
  variant = "solid",
}: {
  href: string;
  children: React.ReactNode;
  variant?: "solid" | "quiet";
}) {
  if (variant === "quiet")
    return (
      <a
        href={href}
        className="inline-flex h-9 w-fit max-w-full items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white/90 px-3 text-xs font-semibold text-slate-600 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="min-w-0 break-words">{children}</span>
      </a>
    );
  return (
    <a
      href={href}
      className="inline-flex h-9 w-fit max-w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
    >
      <ArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </a>
  );
}
