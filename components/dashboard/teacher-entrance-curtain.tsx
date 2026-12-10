"use client";

import { useEffect, useState } from "react";

const PENDING_LOGIN_KEY = "sl_teacher_login_entrance_pending";

export function TeacherEntranceCurtain({
  platformName,
  teacherName,
}: {
  platformName: string;
  teacherName?: string;
}) {
  const [phase, setPhase] = useState<"hidden" | "running" | "exiting">("hidden");

  useEffect(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (window.sessionStorage.getItem(PENDING_LOGIN_KEY) !== "1") return;
      window.sessionStorage.removeItem(PENDING_LOGIN_KEY);
    } catch {
      return;
    }

    const startTimer = window.setTimeout(() => setPhase("running"), 16);
    const exitTimer = window.setTimeout(() => setPhase("exiting"), 480);
    const hideTimer = window.setTimeout(() => setPhase("hidden"), 1020);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3.5 text-white transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        phase === "exiting" ? "-translate-y-full pointer-events-none" : "translate-y-0"
      }`}
      style={{
        background:
          "radial-gradient(circle at 75% 22%, rgba(56, 189, 248, 0.16), transparent 44%), linear-gradient(145deg, #0b1120 0%, #0f172a 58%, #172554 100%)",
      }}
    >
      <div className="flex items-center gap-3 text-xl font-bold tracking-[0.14em] sm:text-2xl">
        <span
          className="inline-block size-3 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 30% 30%, #93c5fd, #3b82f6 55%, #7c3aed)",
            boxShadow: "0 0 18px rgba(96, 165, 250, 0.85)",
          }}
        />
        <span>{platformName || "智学系统"} · 教师工作台</span>
      </div>
      <div className="h-[2px] w-56 overflow-hidden rounded-full bg-white/15">
        <div
          className="h-full rounded-full transition-all duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: phase === "running" || phase === "exiting" ? "100%" : "0%",
            background: "linear-gradient(90deg, #38bdf8, #818cf8)",
          }}
        />
      </div>
      {teacherName ? (
        <p className="font-mono text-xs tracking-widest text-slate-400">
          WELCOME BACK · {teacherName}
        </p>
      ) : null}
    </div>
  );
}
