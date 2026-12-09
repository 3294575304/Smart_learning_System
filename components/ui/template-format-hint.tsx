import type { ReactNode } from "react";

export function TemplateFormatHint({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={`text-xs leading-5 text-slate-500 ${className}`}>
      {children}
    </p>
  );
}
