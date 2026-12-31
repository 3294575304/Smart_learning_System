"use client";

import Link, { useLinkStatus } from "next/link";
import { ArrowLeft, ArrowRight, LoaderCircle } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";

export const NotificationQuery = createContext("");

export function NotificationCenterBack() {
  const query = useContext(NotificationQuery);
  return (
    <Link
      className="border-line bg-card inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium text-sky-800 transition hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
      href={"/notifications" + query}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      返回通知中心
    </Link>
  );
}

function LinkFeedback({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  return (
    <span className="inline-flex items-center gap-2" aria-live="polite">
      {pending ? (
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <ArrowRight className="size-4" aria-hidden="true" />
      )}
      {pending ? "正在打开…" : label}
    </span>
  );
}
export function NotificationLink({
  href,
  label,
  children,
  className,
  onClick,
}: {
  href: string;
  label: string;
  children?: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  const query = useContext(NotificationQuery);
  // Only the list/detail round trip inherits the originating workspace. A
  // notification's own business link can refer to a completely different batch.
  const detail = /^\/notifications\/[^/?#]+$/.test(href);
  return (
    <Link
      href={detail ? href + query : href}
      aria-label={label}
      prefetch={false}
      onClick={onClick}
      className={
        className ??
        "inline-flex rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-700 transition hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-sky-600"
      }
    >
      {children}
      <LinkFeedback label={label} />
    </Link>
  );
}
