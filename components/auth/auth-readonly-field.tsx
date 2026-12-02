"use client";

import type { LucideIcon } from "lucide-react";
import { Lock } from "lucide-react";

export type SchoolFieldResolution =
  | { state: "pending" }
  | { state: "resolved"; name: string }
  | { state: "unresolved" };

interface AuthReadonlyFieldProps {
  className?: string;
  id: string;
  label: string;
  icon: LucideIcon;
  resolution: SchoolFieldResolution;
  pendingText?: string;
  unresolvedText?: string;
}

/**
 * 由服务端解析后只读展示的字段（当前用于登录页的学校）。
 *
 * 刻意不引入 CSS Module：这样组件可以被 node:test 静态渲染覆盖。
 * 视觉上复用登录页 `.field` 容器的既有样式，状态通过 `data-state` 区分。
 */
export function AuthReadonlyField({
  className,
  id,
  label,
  icon: Icon,
  resolution,
  pendingText = "登录时自动识别",
  unresolvedText = "未识别到学校",
}: AuthReadonlyFieldProps) {
  const text =
    resolution.state === "resolved"
      ? resolution.name
      : resolution.state === "unresolved"
        ? unresolvedText
        : pendingText;

  return (
    <div className={className}>
      {/*
        这里不是表单控件，所以用 span 而非 label —— 避免 htmlFor 指向不可标记元素。
        注意：登录页样式里 `.field > div > span { display: none }`，因此容器内的
        可见文字必须放在 p 里，不能是直接子 span。
      */}
      <span className="text-sm font-medium" id={`${id}-label`}>
        {label}
      </span>
      <div
        aria-labelledby={`${id}-label`}
        className="border-input mt-2 flex min-h-12 items-center rounded-md border bg-slate-50 px-3"
        data-state={resolution.state}
        role="group"
      >
        <Icon aria-hidden="true" className="size-5 shrink-0 text-slate-700" />
        <p className="min-w-0 flex-1 py-2" id={id} role="status">
          <span className="sr-only">学校：</span>
          {text}
        </p>
        {resolution.state === "resolved" ? (
          <Lock
            aria-hidden="true"
            className="ml-2 size-4 shrink-0 text-slate-400"
          />
        ) : null}
      </div>
    </div>
  );
}
