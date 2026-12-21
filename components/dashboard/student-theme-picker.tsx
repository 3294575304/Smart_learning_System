"use client";

import { Check, Palette, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import {
  readStoredStudentTheme,
  STUDENT_THEME_EVENT,
  STUDENT_THEMES,
  writeStoredStudentTheme,
  type StudentThemeId,
} from "@/lib/student-theme";

export function StudentThemePicker() {
  const [current, setCurrent] = useState<StudentThemeId>("sky");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setCurrent(readStoredStudentTheme());
    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<StudentThemeId>).detail;
      if (detail) setCurrent(detail);
    };
    window.addEventListener(STUDENT_THEME_EVENT, onThemeChange);
    return () => window.removeEventListener(STUDENT_THEME_EVENT, onThemeChange);
  }, []);

  function selectTheme(id: StudentThemeId, name: string) {
    setCurrent(id);
    writeStoredStudentTheme(id);
    setNotice(`已切换为「${name}」，立即生效`);
  }

  return (
    <section
      aria-label="外观与主题"
      className="workspace-panel border-border bg-card rounded-2xl border p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <Palette aria-hidden="true" className="size-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-slate-900">外观与主题</h2>
            <p className="text-xs text-slate-500">
              自定义侧边栏与顶栏艺术风格，中间正文与题目区始终保持纯净白底。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {notice ? (
            <span
              className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700"
              role="status"
            >
              {notice}
            </span>
          ) : null}
          {current !== "sky" ? (
            <button
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
              onClick={() => selectTheme("sky", "晴空经典")}
              type="button"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" />
              恢复默认
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {STUDENT_THEMES.map((theme) => {
          const active = current === theme.id;
          return (
            <button
              key={theme.id}
              aria-pressed={active}
              className={`group relative flex flex-col rounded-xl border p-3 text-left transition ${
                active
                  ? "border-sky-500 bg-sky-50/40 ring-2 ring-sky-500/20"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50"
              }`}
              onClick={() => selectTheme(theme.id, theme.name)}
              type="button"
            >
              {/* 迷你界面缩略图：展示侧栏 + 顶栏配色 + 中间纯白工作区 */}
              <div className="mb-2.5 grid h-11 w-full grid-cols-[26%_1fr] grid-rows-[12px_1fr] overflow-hidden rounded-lg border border-slate-200/80">
                <div
                  className="row-span-2 border-r border-slate-900/10"
                  style={{ background: theme.sidebarPreview }}
                />
                <div
                  className="border-b border-slate-900/10"
                  style={{ background: theme.topbarPreview }}
                />
                <div className="flex items-center justify-end bg-white px-2">
                  <span
                    className="h-2 w-7 rounded-full opacity-85"
                    style={{ backgroundColor: theme.accentColor }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                  {theme.name}
                  {theme.badge ? (
                    <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                      {theme.badge}
                    </span>
                  ) : null}
                </span>
                {active ? (
                  <span className="flex size-5 items-center justify-center rounded-full bg-sky-600 text-white">
                    <Check aria-hidden="true" className="size-3" />
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-[11px] leading-4 text-slate-500">
                {theme.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
