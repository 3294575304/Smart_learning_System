import React, { type ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  /** 允许传入结构化内容，便于把长描述拆成多行而不用堆分隔符。 */
  description: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
  variant?: "default" | "student";
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  variant = "default",
}: PageHeaderProps) {
  return (
    <header
      className={`flex min-w-0 gap-4 ${variant === "student" ? "flex-wrap items-start justify-between border-b pb-3" : "flex-col sm:flex-row sm:items-end sm:justify-between"}`}
    >
      <div className={variant === "student" ? "min-w-0 flex-1" : "min-w-0"}>
        {eyebrow ? (
          <p className="text-brand-strong text-xs font-medium tracking-wide">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-foreground text-2xl leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-[26px]">
          {title}
        </h1>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
          {description}
        </p>
      </div>
      {actions ? (
        <div
          className={`flex min-w-0 flex-wrap items-center gap-2 ${variant === "student" ? "ml-auto justify-end" : ""}`}
        >
          {actions}
        </div>
      ) : null}
    </header>
  );
}
