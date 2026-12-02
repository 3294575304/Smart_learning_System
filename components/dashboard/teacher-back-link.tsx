"use client";

import Link from "next/link";
import { ArrowLeft, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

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
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const reset = () => setPending(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return (
    <Link
      href={href}
      aria-busy={pending}
      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-sky-200/90 bg-white px-4 py-2 text-sm font-medium text-sky-800 transition-colors hover:border-sky-400 hover:bg-sky-50/75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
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
          const targetUrl = new URL(href, window.location.href).href;
          if (targetUrl !== window.location.href) {
            setPending(true);
          }
        }
      }}
    >
      {pending ? (
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      ) : (
        <ArrowLeft aria-hidden="true" className="size-4" />
      )}
      <span>{children}</span>
      {pending && (
        <span role="status" className="sr-only">
          正在返回，请稍候
        </span>
      )}
    </Link>
  );
}
