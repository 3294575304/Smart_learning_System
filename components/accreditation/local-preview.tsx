"use client";
import { useState, useEffect, useMemo } from "react";
import { createPreview } from "./preview-data";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { AccreditationWorkspace } from "./workspace";
export function LocalPreview() {
  const [role, setRole] = useState("major");
  const [message, setMessage] = useState("");
  const preview = useMemo(() => createPreview(role), [role]);
  useEffect(() => {
    const guard = (event: MouseEvent) => {
      const a = (event.target as Element)?.closest("a");
      if (!a) return;
      const url = new URL(a.href, window.location.href);
      if (
        url.origin === window.location.origin &&
        /^\/(teacher|notifications)(\/|$)/.test(url.pathname)
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (url.pathname === "/teacher/accreditation") {
          setMessage("");
          return;
        }
        setMessage(
          "该入口属于原智学课堂的完整教学功能，需要先初始化数据库和教师账号。当前可预览工程教育认证，尚不能使用真实课程、班级与作业数据。",
        );
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    document.addEventListener("click", guard, true);
    return () => document.removeEventListener("click", guard, true);
  }, []);
  const user = {
    id: "demo-teacher",
    email: "preview@example.test",
    displayName:
      role === "teacher"
        ? "王老师（演示）"
        : role === "college"
          ? "学院管理员（演示）"
          : "专业管理员（演示）",
    role: "TEACHER" as const,
    accreditationManager: role !== "teacher",
    mustChangePassword: false,
    schoolName: "智学课堂 · 本地预览",
  };
  return (
    <DashboardShell user={user} title="工程教育认证" platformName="智学课堂">
      {message && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm leading-7 text-sky-900"
        >
          {message}
        </div>
      )}
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <span className="mr-auto">
          本地效果预览 · 演示数据 · 不连接正式教学数据库
        </span>
        {[
          ["major", "专业管理员"],
          ["college", "学院管理员"],
          ["teacher", "任课教师"],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setRole(id)}
            className={
              "rounded-lg border px-3 py-2 " +
              (role === id
                ? "border-sky-700 bg-sky-700 text-white"
                : "border-amber-200 bg-white")
            }
          >
            {label}
          </button>
        ))}
      </div>
      {role === "teacher" ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <h1 className="text-2xl font-semibold text-slate-900">
            课程目标结果报送
          </h1>
          <p className="mt-3 text-sm leading-7 text-slate-500">
            普通教师的左侧导航不显示工程教育认证。在课程详情中查看自动汇总状态，或将本课程目标达成度报送专业管理员。
          </p>
          <div className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
            管理入口、毕业要求、跨课程汇总和专业报表仅向被授权的学院或专业管理员开放。
          </div>
        </section>
      ) : (
        <AccreditationWorkspace key={role} preview={preview} />
      )}
    </DashboardShell>
  );
}
