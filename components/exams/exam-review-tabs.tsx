"use client";

import {
  startTransition,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { AssignmentStateRefresh } from "@/components/assignments/state-refresh";

export type ExamReviewTab = "submissions" | "results";

function pathOf(href: string): string {
  return href.split("?")[0] ?? href;
}

export function ExamReviewTabs({
  initialTab,
  hrefs,
  renderedAt,
  submissions,
  results,
}: {
  initialTab: ExamReviewTab;
  hrefs: Record<ExamReviewTab, string>;
  renderedAt: number;
  submissions: ReactNode;
  results: ReactNode;
}) {
  const router = useRouter();
  const workspace = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(initialTab);
  const updating = useRef<number | null>(null);
  const submissionsHref = hrefs.submissions;
  const resultsHref = hrefs.results;
  const submissionsPath = pathOf(submissionsHref);
  const resultsPath = pathOf(resultsHref);

  useEffect(() => {
    setActive(initialTab);
  }, [initialTab]);

  useEffect(() => {
    function restoreTab() {
      const path = window.location.pathname;
      if (path === submissionsPath) setActive("submissions");
      if (path === resultsPath) setActive("results");
    }
    window.addEventListener("popstate", restoreTab);
    return () => window.removeEventListener("popstate", restoreTab);
  }, [resultsPath, submissionsPath]);

  function selectTab(event: MouseEvent<HTMLDivElement>) {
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
    const link = event.target.closest<HTMLAnchorElement>(
      "a[data-local-navigation]",
    );
    if (!link || (link.target && link.target !== "_self")) return;
    const next =
      link.pathname === resultsPath
        ? "results"
        : link.pathname === submissionsPath
          ? "submissions"
          : null;
    if (!next) return;
    event.preventDefault();
    if (next === active) return;
    const targetHref = next === "results" ? resultsHref : submissionsHref;
    window.history.pushState(null, "", targetHref);
    setActive(next);
    window.requestAnimationFrame(() => {
      workspace.current
        ?.querySelector<HTMLAnchorElement>(
          '[data-exam-review-view]:not([hidden]) a[data-local-navigation][aria-current="page"]',
        )
        ?.focus({ preventScroll: true });
    });
    // 立即切换已预渲染面板，仅当快照超过 60 秒才在后台非阻塞静默刷新，避免切页卡顿。
    if (Date.now() - renderedAt > 60_000 && updating.current !== renderedAt) {
      updating.current = renderedAt;
      startTransition(() => {
        router.refresh();
      });
    }
  }

  return (
    <div ref={workspace} onClickCapture={selectTab}>
      <AssignmentStateRefresh renderedAt={renderedAt} refreshKey={active} />
      <div
        data-exam-review-view
        hidden={active !== "submissions"}
        className={active === "submissions" ? "sl-fade-slide" : undefined}
      >
        {submissions}
      </div>
      <div
        data-exam-review-view
        hidden={active !== "results"}
        className={active === "results" ? "sl-fade-slide" : undefined}
      >
        {results}
      </div>
    </div>
  );
}
