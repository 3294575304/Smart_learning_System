"use client";

import { Sparkles } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import {
  readCourseEntryKind,
  type CourseEntryKind,
} from "@/lib/course-entry-transition";

function extractCourseId(pathname: string | null): string {
  if (!pathname) return "";
  const match = pathname.match(/\/teacher\/courses\/([^/?#]+)/u);
  return match?.[1] ?? "";
}

export function CourseDetailLoadingShell() {
  const pathname = usePathname();
  const courseId = extractCourseId(pathname);
  const [kind, setKind] = useState<CourseEntryKind>(() => {
    const remembered = readCourseEntryKind(courseId);
    return remembered ?? "ready";
  });

  useEffect(() => {
    const remembered = readCourseEntryKind(courseId);
    if (remembered) {
      setKind(remembered);
    }
  }, [courseId]);

  if (kind === "onboarding") {
    return (
      <section
        aria-busy="true"
        aria-label="正在展开课程建设四步向导"
        className="w-full min-w-0 space-y-5"
      >
        <div className="tt-onboarding-expand overflow-hidden rounded-[20px] border border-sky-200/80 bg-white shadow-[0_18px_40px_-28px_rgb(15_23_42/0.16)]">
          <div
            className="flex flex-wrap items-center justify-between gap-4 border-b border-sky-100/90 px-6 py-6 sm:px-7"
            style={{
              background:
                "radial-gradient(560px 220px at 8% 0%, rgba(14,165,233,0.12), transparent 72%), linear-gradient(135deg, #eef7ff 0%, #f8fbff 56%, #ffffff 100%)",
            }}
          >
            <div className="flex items-center gap-4">
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-[13px] bg-gradient-to-br from-sky-500 to-sky-700 text-white shadow-[0_8px_18px_-8px_rgb(3_105_161/0.45)]"
              >
                <Sparkles className="size-5" />
              </span>
              <div className="space-y-2">
                <div className="h-3.5 w-24 animate-pulse rounded bg-sky-200/70" />
                <div className="h-6 w-56 animate-pulse rounded-md bg-slate-200/80" />
                <div className="h-3.5 w-72 max-w-full animate-pulse rounded bg-slate-100" />
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-sky-200/80 bg-white/90 px-4 py-2.5">
              <span className="size-10 animate-pulse rounded-full border-4 border-sky-200 border-t-sky-600" />
              <div className="space-y-1.5">
                <div className="h-4 w-20 animate-pulse rounded bg-slate-200/80" />
                <div className="h-3 w-24 animate-pulse rounded bg-sky-100" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2 sm:p-7 lg:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                style={{ animationDelay: `${idx * 45}ms` }}
                className="tt-onboarding-card-rise flex h-44 flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4"
              >
                <div className="flex items-center justify-between">
                  <div className="size-9 animate-pulse rounded-xl bg-slate-200/80" />
                  <div className="h-5 w-14 animate-pulse rounded-full bg-slate-200/70" />
                </div>
                <div className="space-y-2">
                  <div className="h-4 w-24 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
                </div>
                <div className="h-9 w-full animate-pulse rounded-lg bg-white" />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // 已开课（4/4 完成）双栏授课工作区过渡骨架，与真实页面 1:1 吻合
  return (
    <section
      aria-busy="true"
      aria-label="正在进入授课工作区"
      className="w-full min-w-0 space-y-4"
    >
      {/* 顶部课程头卡 + 绿色 4/4 就绪条骨架 */}
      <div className="tt-ws-expand overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4 p-5">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="h-6 w-36 animate-pulse rounded-md bg-slate-200/80" />
              <div className="h-5 w-14 animate-pulse rounded-full bg-emerald-100/80" />
            </div>
            <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-100" />
          </div>
          <div className="flex gap-2">
            <div className="h-9 w-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-9 w-28 animate-pulse rounded-lg border border-slate-200 bg-white" />
          </div>
        </div>
        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <div className="h-5 w-72 max-w-full animate-pulse rounded-md bg-emerald-100/70" />
        </div>
      </div>

      {/* 班级范围切换条骨架 */}
      <div
        style={{ animationDelay: "60ms" }}
        className="tt-ws-col-in rounded-xl border border-slate-200/80 bg-white px-5 py-3 shadow-xs"
      >
        <div className="h-7 w-96 max-w-full animate-pulse rounded-lg bg-slate-100" />
      </div>

      {/* 下方左宽右窄双栏骨架 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div
          style={{ animationDelay: "110ms" }}
          className="tt-ws-col-in space-y-4"
        >
          <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-100" />
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-20 animate-pulse rounded-xl border border-slate-100 bg-slate-50/70"
                />
              ))}
            </div>
          </div>
          <div className="h-28 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs" />
        </div>
        <div
          style={{ animationDelay: "160ms" }}
          className="tt-ws-col-in rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
        >
          <div className="h-5 w-24 animate-pulse rounded bg-slate-200/80" />
          <div className="mt-4 space-y-2.5">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="h-14 animate-pulse rounded-xl border border-slate-100 bg-slate-50/70"
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
