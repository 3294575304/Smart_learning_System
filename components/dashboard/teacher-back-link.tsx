"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";

/** Use a document navigation when leaving a view that rewrites browser history. */
export function TeacherBackLink({
  href,
  children,
  closePreviewTab = false,
  reloadDocument = false,
  localNavigation = false,
  prefetch,
}: {
  href: string;
  children: string;
  closePreviewTab?: boolean;
  reloadDocument?: boolean;
  localNavigation?: boolean;
  prefetch?: boolean;
}) {
  const className =
    "group inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 transition-all duration-150 hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 sm:min-h-9";
  const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
      if (!localNavigation) {
        window.dispatchEvent(
          new CustomEvent(workspaceNavigationEvent, { detail: href }),
        );
      }
    }
  };
  const NavigationLink = reloadDocument ? "a" : Link;
  return (
    <NavigationLink
      href={href}
      {...(!reloadDocument && prefetch !== undefined ? { prefetch } : {})}
      data-local-navigation={localNavigation ? "true" : undefined}
      className={className}
      onClick={handleClick}
    >
      <ArrowLeft
        aria-hidden="true"
        className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5"
      />
      <span>{children}</span>
    </NavigationLink>
  );
}
