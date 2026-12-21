import type { ComponentType, ReactNode } from "react";
import Link from "next/link";

interface StatCardProps {
  label: string;
  value: ReactNode;
  hint?: string;
  href?: string;
  icon: ComponentType<{ className?: string }>;
}

export function StatCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
}: StatCardProps) {
  const card = (
    <article className="bg-card rounded-xl border border-sky-100 p-5 shadow-sm shadow-sky-100/70 transition-all duration-150">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-sm">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
            {value}
          </p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sky-100 bg-sky-50 text-sky-700">
          <Icon className="h-5 w-5" />
        </span>
      </div>
      {hint ? (
        <p className="text-muted-foreground mt-3 text-xs">{hint}</p>
      ) : null}
    </article>
  );
  return href ? (
    <Link
      href={href}
      aria-label={`查看${label}`}
      className="group block rounded-xl transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-sky-600 [&>article]:hover:border-sky-200 [&>article]:hover:shadow-md"
    >
      {card}
    </Link>
  ) : (
    card
  );
}
