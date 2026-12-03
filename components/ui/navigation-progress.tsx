"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  getWorkspaceNavigationKind,
  workspaceNavigationEvent,
} from "@/lib/workspace-navigation-feedback";

type NavigationKind = "page" | "refresh";

export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams?.toString() ?? ""}`;
  const [pending, setPending] = useState<NavigationKind | null>(null);
  const stopRef = useRef<() => void>(() => {});

  useEffect(() => {
    let timer = 0;
    const stop = () => {
      window.clearTimeout(timer);
      setPending(null);
    };
    stopRef.current = stop;

    function start(href: string) {
      const current = new URL(window.location.href);
      const kind = getWorkspaceNavigationKind(current, new URL(href, current));
      if (!kind) return;
      window.clearTimeout(timer);
      setPending(kind);
      timer = window.setTimeout(stop, 8000);
    }

    function handleClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !anchor ||
        anchor.hasAttribute("download") ||
        anchor.hasAttribute("data-local-navigation") ||
        (anchor.target && anchor.target !== "_self")
      )
        return;
      start(anchor.href);
    }

    function handleProgrammatic(event: Event) {
      const href: unknown = (event as CustomEvent<unknown>).detail;
      if (typeof href === "string") start(href);
    }

    document.addEventListener("click", handleClick, true);
    window.addEventListener(workspaceNavigationEvent, handleProgrammatic);
    window.addEventListener("pageshow", stop);
    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener(workspaceNavigationEvent, handleProgrammatic);
      window.removeEventListener("pageshow", stop);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    stopRef.current();
  }, [routeKey]);

  if (pending === "refresh")
    return (
      <div
        aria-hidden="true"
        className="ui-page-navigation pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden bg-[#1b56e8]/15"
      />
    );
  if (pending === "page")
    return (
      <div
        aria-hidden="true"
        className="ui-page-navigation pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden bg-[#1b56e8]/20"
      />
    );
  return null;
}
