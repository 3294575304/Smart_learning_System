"use client";

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { AssignmentStateRefresh } from "@/components/assignments/state-refresh";

export type ExamReviewTab = "submissions" | "results";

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

  useEffect(() => {
    setActive(initialTab);
  }, [initialTab]);

  useEffect(() => {
    function restoreTab() {
      const path = window.location.pathname;
      if (path === submissionsHref.split("?")[0]) setActive("submissions");
      if (path === resultsHref.split("?")[0]) setActive("results");
    }
    window.addEventListener("popstate", restoreTab);
    return () => window.removeEventListener("popstate", restoreTab);
  }, [resultsHref, submissionsHref]);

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
    const href = link.pathname + link.search;
    const next =
      href === resultsHref
        ? "results"
        : href === submissionsHref
          ? "submissions"
          : null;
    if (!next) return;
    event.preventDefault();
    if (next === active) return;
    window.history.pushState(null, "", href);
    setActive(next);
    window.requestAnimationFrame(() => {
      workspace.current
        ?.querySelector<HTMLAnchorElement>(
          '[data-exam-review-view]:not([hidden]) a[data-local-navigation][aria-current="page"]',
        )
        ?.focus({ preventScroll: true });
    });
    // Show the selected panel first, then refresh older data in place.
    if (Date.now() - renderedAt > 10_000 && updating.current !== renderedAt) {
      updating.current = renderedAt;
      router.refresh();
    }
  }

  return (
    <div ref={workspace} onClickCapture={selectTab}>
      <AssignmentStateRefresh renderedAt={renderedAt} refreshKey={active} />
      <div data-exam-review-view hidden={active !== "submissions"}>
        {submissions}
      </div>
      <div data-exam-review-view hidden={active !== "results"}>
        {results}
      </div>
    </div>
  );
}
