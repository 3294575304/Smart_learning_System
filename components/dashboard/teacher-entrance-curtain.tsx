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
  const [phase, setPhase] = useState<"hidden" | "entering" | "in" | "exiting">(
    "hidden",
  );

  useEffect(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      if (window.sessionStorage.getItem(PENDING_LOGIN_KEY) !== "1") return;
      window.sessionStorage.removeItem(PENDING_LOGIN_KEY);
    } catch {
      return;
    }

    setPhase("entering");
    const inTimer = window.setTimeout(() => setPhase("in"), 24);
    const exitTimer = window.setTimeout(() => setPhase("exiting"), 700);
    const hideTimer = window.setTimeout(() => setPhase("hidden"), 1420);
    return () => {
      window.clearTimeout(inTimer);
      window.clearTimeout(exitTimer);
      window.clearTimeout(hideTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  const revealed = phase === "in" || phase === "exiting";

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center gap-3.5 bg-[#f8fafc] text-slate-900 transition-transform duration-[660ms] ease-[cubic-bezier(0.76,0,0.24,1)] ${
        phase === "exiting"
          ? "pointer-events-none -translate-y-full"
          : "translate-y-0"
      }`}
    >
      <div className="overflow-hidden px-4">
        <div
          className="text-2xl font-bold tracking-[-0.025em] text-slate-900 transition-transform duration-[520ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:text-[28px]"
          style={{
            transform: revealed ? "translateY(0%)" : "translateY(115%)",
          }}
        >
          {platformName || "智学系统"} · 教师工作台
        </div>
      </div>

      <div className="h-[1.5px] w-44 overflow-hidden rounded-full bg-slate-200">
        <div
          className="h-full rounded-full bg-slate-900 transition-[width] duration-[520ms] delay-[110ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: revealed ? "100%" : "0%",
          }}
        />
      </div>

      <div className="overflow-hidden px-4">
        <p
          className="text-xs tracking-[0.08em] text-slate-500 transition-transform duration-[520ms] delay-[90ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:text-[13px]"
          style={{
            transform: revealed ? "translateY(0%)" : "translateY(115%)",
          }}
        >
          {teacherName
            ? `欢迎回来，${teacherName} · 正在同步教学工作区`
            : "正在同步教学工作区"}
        </p>
      </div>
    </div>
  );
}
