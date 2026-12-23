"use client";

import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { TEACHER_WORKBENCH_COURSE_COOKIE } from "@/lib/teacher-workbench-course";

export function TeacherWorkspaceScope({
  courses,
  courseId,
}: {
  courses: Array<{ id: string; name: string; term: string }>;
  courseId: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.cookie = `${TEACHER_WORKBENCH_COURSE_COOKIE}=${encodeURIComponent(courseId)}; Path=/teacher; Max-Age=31536000; SameSite=Lax`;
    const url = new URL(window.location.href);
    if (url.pathname === "/teacher" && !url.searchParams.has("courseId")) {
      url.searchParams.set("courseId", courseId);
      window.history.replaceState(null, "", url);
    }
  }, [courseId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeCourse =
    courses.find((course) => course.id === courseId) ?? courses[0];

  function navigate(nextCourseId: string) {
    setOpen(false);
    if (nextCourseId === courseId) return;
    // 持久化到数据库（跨设备、跨重新登录生效）并同步写入长期 Cookie
    document.cookie = `${TEACHER_WORKBENCH_COURSE_COOKIE}=${encodeURIComponent(nextCourseId)}; Path=/teacher; Max-Age=31536000; SameSite=Lax`;
    void fetch("/api/teacher/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ defaultCourseId: nextCourseId }),
      keepalive: true,
    }).catch(() => undefined);
    const params = new URLSearchParams({ courseId: nextCourseId });
    startTransition(() => router.push(`/teacher?${params.toString()}`));
  }

  return (
    <div ref={rootRef} aria-busy={pending} className="relative">
      <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-0.5 pl-2.5 shadow-xs">
        <span className="text-[11px] font-medium whitespace-nowrap text-slate-500">
          {pending ? (
            <span className="inline-flex items-center gap-1 text-sky-700">
              <LoaderCircle
                className="size-3 animate-spin"
                aria-hidden="true"
              />
              切换中…
            </span>
          ) : (
            `当前课程 · ${courses.length}门`
          )}
        </span>

        <button
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="切换当前课程"
          className="inline-flex h-7 min-w-44 items-center justify-between gap-2 rounded-md border border-transparent bg-slate-50 px-2.5 text-left text-xs font-semibold text-slate-900 transition hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-60"
          disabled={pending}
          onClick={() => setOpen((prev) => !prev)}
          type="button"
        >
          <span className="truncate">
            {activeCourse
              ? `${activeCourse.name}（${activeCourse.term}）`
              : "选择课程"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`size-3.5 shrink-0 text-slate-500 transition-transform duration-150 ${
              open ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {open ? (
        <div
          aria-label="可选授课课程"
          className="absolute right-0 z-40 mt-2 max-h-72 w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
          role="listbox"
        >
          {courses.map((course) => {
            const selected = course.id === courseId;
            return (
              <button
                key={course.id}
                aria-selected={selected}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition ${
                  selected
                    ? "bg-[#f0f9ff] text-[#0369a1]"
                    : "text-slate-700 hover:bg-slate-50 hover:text-slate-950"
                }`}
                onClick={() => navigate(course.id)}
                role="option"
                type="button"
              >
                <div className="min-w-0">
                  <div
                    className={`truncate text-xs ${
                      selected ? "font-bold" : "font-medium"
                    }`}
                  >
                    {course.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {course.term}
                  </div>
                </div>
                {selected ? (
                  <Check
                    aria-hidden="true"
                    className="size-4 shrink-0 text-[#0369a1]"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
