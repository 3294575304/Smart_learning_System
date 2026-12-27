"use client";

import { BookOpen, SlidersHorizontal, Sparkles } from "lucide-react";
import { AssistantPanelActiveContext } from "./practice-panel-context";
import { openStudentAiAssistant } from "@/components/student-assistant/assistant-events";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";

interface Props {
  initialView: "recommended" | "generate" | "assistant";
  header?: ReactNode;
  practice: ReactNode;
  generation: ReactNode;
  assistant?: ReactNode;
}

/** Only the selected server panel loads its domain data. */
export function PracticeCenterTabs({
  initialView,
  header,
  practice,
  generation,
  assistant,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const searchParams = useSearchParams();
  const [view, setView] = useState(initialView);
  const queryView = searchParams.get("view");

  useEffect(() => {
    setView(
      queryView === "generate"
        ? "generate"
        : queryView === "assistant"
          ? "assistant"
          : "recommended",
    );
  }, [queryView]);

  useEffect(() => {
    const openPractice = (event: Event) => {
      const path = (event as CustomEvent<string>).detail;
      const url = new URL(path, window.location.origin);
      if (
        url.origin !== window.location.origin ||
        url.pathname !== window.location.pathname
      )
        return;
      url.searchParams.set("view", "generate");
      startTransition(() =>
        router.push(`${url.pathname}${url.search}`, { scroll: false }),
      );
      window.requestAnimationFrame(() => {
        document
          .getElementById("course-practice-center")
          ?.scrollIntoView({ block: "start", behavior: "smooth" });
      });
    };
    window.addEventListener("learning-assistant-practice", openPractice);
    return () =>
      window.removeEventListener("learning-assistant-practice", openPractice);
  }, [router]);

  function selectView(nextView: Props["initialView"]) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", nextView);
    if (
      nextView !== "recommended" &&
      url.searchParams.get("courseId") === "GENERAL"
    ) {
      url.searchParams.delete("courseId");
      url.searchParams.delete("chapterId");
      url.searchParams.delete("conceptId");
    }
    startTransition(() =>
      router.push(`${url.pathname}${url.search}`, { scroll: false }),
    );
  }

  return (
    <div className="st-practice-panels space-y-4" aria-busy={pending}>
      <div
        className="relative overflow-hidden rounded-[22px] border border-slate-900/[0.08] px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
        data-chart-motion="true"
        style={{
          background:
            "radial-gradient(circle at 92% 14%, rgba(14, 165, 233, 0.13), transparent 46%), radial-gradient(circle at 8% 92%, rgba(20, 184, 166, 0.09), transparent 42%), #ffffff",
          animation: "slFadeSlide 340ms cubic-bezier(0.22, 1, 0.36, 1) both",
        }}
      >
        {header}
        <div
          className={`${header ? "mt-4 border-t border-slate-900/[0.06] pt-3.5" : ""} flex flex-wrap items-center justify-between gap-3`}
        >
          <div
            role="tablist"
            aria-label="自主练习功能"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-1"
          >
            {(
              [
                ["recommended", "我的练习"],
                ["generate", "生成练习"],
              ] as const
            ).map(([value, label]) => {
              const active = view === value;
              const Icon = {
                recommended: BookOpen,
                generate: SlidersHorizontal,
              }[value];
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  id={`practice-tab-${value}`}
                  aria-selected={active}
                  aria-controls={`practice-panel-${value}`}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                    active
                      ? "bg-white text-sky-800 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  onClick={() => selectView(value)}
                  onKeyDown={(event) => {
                    if (
                      event.key !== "ArrowLeft" &&
                      event.key !== "ArrowRight" &&
                      event.key !== "Home" &&
                      event.key !== "End"
                    )
                      return;
                    event.preventDefault();
                    const order = ["recommended", "generate"] as const;
                    const index = Math.max(
                      0,
                      order.indexOf(
                        view === "generate" ? "generate" : "recommended",
                      ),
                    );
                    const next =
                      event.key === "Home"
                        ? order[0]
                        : event.key === "End"
                          ? order[order.length - 1]
                          : order[
                              (index +
                                (event.key === "ArrowRight" ? 1 : -1) +
                                order.length) %
                                order.length
                            ];
                    selectView(next);
                    document.getElementById(`practice-tab-${next}`)?.focus();
                  }}
                  tabIndex={active ? 0 : -1}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              id="practice-tab-assistant"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-gradient-to-r from-sky-50 to-indigo-50/70 px-3.5 text-xs font-semibold text-sky-800 transition hover:border-sky-300 hover:shadow-xs"
              onClick={() => {
                const cid = searchParams.get("courseId") ?? undefined;
                openStudentAiAssistant({
                  courseId: cid && cid !== "GENERAL" ? cid : undefined,
                  expand: false,
                });
              }}
              type="button"
            >
              <Sparkles aria-hidden="true" className="size-3.5 text-sky-600" />
              AI 答疑
            </button>
            {view !== "generate" ? (
              <button
                className="bg-brand hover:bg-brand-strong inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-white shadow-[0_6px_14px_-6px_rgba(2,132,199,0.5)] transition hover:-translate-y-0.5"
                onClick={() => selectView("generate")}
                type="button"
              >
                <Sparkles aria-hidden="true" className="size-3.5" />
                一键生成新练习
              </button>
            ) : null}
          </div>
        </div>
        {pending ? (
          <div
            aria-label="正在加载功能"
            className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-sky-100"
            role="status"
          >
            <span
              className="block h-full w-1/2 bg-gradient-to-r from-transparent via-sky-500 to-transparent"
              style={{ animation: "aiShimmer 1.1s ease-in-out infinite" }}
            />
          </div>
        ) : null}
      </div>
      <div
        role="tabpanel"
        id="practice-panel-recommended"
        aria-labelledby="practice-tab-recommended"
        hidden={view !== "recommended"}
      >
        {practice}
      </div>
      <div
        role="tabpanel"
        id="practice-panel-generate"
        aria-labelledby="practice-tab-generate"
        hidden={view !== "generate"}
      >
        {generation}
      </div>
      <div
        role="tabpanel"
        id="practice-panel-assistant"
        aria-labelledby="practice-tab-assistant"
        hidden={view !== "assistant"}
      >
        <AssistantPanelActiveContext.Provider value={view === "assistant"}>
          {assistant}
        </AssistantPanelActiveContext.Provider>
      </div>
    </div>
  );
}
