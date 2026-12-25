"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { consumeCourseJustGraduated } from "@/lib/course-entry-transition";

const CEREMONY_STEPS = [
  "01 教学大纲",
  "02 授课班级",
  "03 考核方案",
  "04 知识图谱",
] as const;

export function CourseLaunchCeremony({
  courseId,
  courseName,
}: {
  courseId: string;
  courseName: string;
}) {
  const [phase, setPhase] = useState<"idle" | "active" | "exit">("idle");

  const triggerReadyBarSheen = useCallback(() => {
    const bar = document.querySelector<HTMLElement>(
      '[data-course-ready-bar="true"]',
    );
    if (!bar) return;
    bar.classList.remove("tt-grad-sheen");
    void bar.offsetWidth;
    bar.classList.add("tt-grad-sheen");
  }, []);

  const finish = useCallback(() => {
    setPhase("exit");
    triggerReadyBarSheen();
    window.setTimeout(() => {
      setPhase("idle");
    }, 440);
  }, [triggerReadyBarSheen]);

  useEffect(() => {
    if (!consumeCourseJustGraduated(courseId)) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      triggerReadyBarSheen();
      return;
    }
    setPhase("active");
    const timer = window.setTimeout(() => {
      finish();
    }, 1220);
    return () => window.clearTimeout(timer);
  }, [courseId, finish, triggerReadyBarSheen]);

  if (phase === "idle") return null;

  return (
    <div
      aria-label={`「${courseName}」开课准备已全部就绪`}
      aria-live="polite"
      role="status"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center backdrop-blur-md transition-[opacity,transform] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        phase === "exit"
          ? "pointer-events-none -translate-y-7 scale-[1.02] opacity-0"
          : "translate-y-0 scale-100 opacity-100"
      }`}
      style={{
        background:
          "radial-gradient(640px 320px at 50% 35%, rgba(14,165,233,0.14), transparent 70%), radial-gradient(520px 260px at 50% 65%, rgba(16,185,129,0.12), transparent 70%), rgba(248, 251, 255, 0.94)",
      }}
    >
      <div className="relative mb-4 size-[88px]">
        <svg
          aria-hidden="true"
          className="size-[88px] -rotate-90"
          viewBox="0 0 88 88"
        >
          <defs>
            <linearGradient
              id="ttLaunchRingGrad"
              x1="0%"
              x2="100%"
              y1="0%"
              y2="100%"
            >
              <stop offset="0%" stopColor="#0284c7" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
          </defs>
          <circle
            cx="44"
            cy="44"
            r="38"
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="5"
          />
          <circle
            cx="44"
            cy="44"
            r="38"
            fill="none"
            stroke="url(#ttLaunchRingGrad)"
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray="238.76"
            strokeDashoffset="238.76"
            className="tt-launch-ring"
          />
        </svg>
        <span
          aria-hidden="true"
          className="tt-launch-check absolute inset-0 grid place-items-center text-emerald-600"
        >
          <Check className="size-9" strokeWidth={2.8} />
        </span>
      </div>

      <h2 className="tt-ws-expand text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
        「{courseName}」开课准备已全部就绪
      </h2>
      <p
        style={{ animationDelay: "120ms" }}
        className="tt-ws-col-in mt-1.5 text-sm text-slate-600"
      >
        正在为您正式开启完整授课工作区…
      </p>

      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {CEREMONY_STEPS.map((label, idx) => (
          <span
            key={label}
            style={{ animationDelay: `${180 + idx * 75}ms` }}
            className="tt-ws-col-in inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-semibold text-emerald-800 shadow-xs"
          >
            <Check aria-hidden="true" className="size-3.5 text-emerald-600" />
            {label}
          </span>
        ))}
      </div>

      <div className="mt-5 h-1 w-56 overflow-hidden rounded-full bg-slate-200">
        <div className="tt-launch-bar h-full rounded-full bg-gradient-to-r from-sky-600 to-emerald-500" />
      </div>

      <button
        type="button"
        onClick={finish}
        className="mt-4 inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white/90 px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-white hover:text-slate-900"
      >
        跳过动画
      </button>
    </div>
  );
}
