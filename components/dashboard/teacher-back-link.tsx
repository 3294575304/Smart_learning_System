"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Uses Next.js Link for soft SPA navigation while keeping a standard href anchor. */
export function TeacherBackLink({
  href,
  children,
  closePreviewTab = false,
}: {
  href: string;
  children: string;
  closePreviewTab?: boolean;
}) {
  return (
    <Link
      href={href}
      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:border-sky-200 hover:bg-sky-50/70 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
      onClick={(event) => {
        if (
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          !event.altKey &&
          event.button === 0
        ) {
          if (closePreviewTab && window.history.length === 1) {
            // A preview opened in its own tab can close without resetting the editor.
            window.close();
            if (window.closed) {
              event.preventDefault();
              return;
            }
          }
        }
      }}
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      <span>{children}</span>
    </Link>
  );
}
