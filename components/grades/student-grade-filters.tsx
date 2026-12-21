"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { withStudentAnalysisReturn } from "@/services/student-experience/analysis-navigation";
import React, { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { GradeCardContext } from "@/services/gradebook/student-card-filters";
import { studentGradeFilterHref } from "@/services/gradebook/student-card-filters";

const PUBLICATION_TABS = [
  { value: "ALL", label: "全部成绩" },
  { value: "PUBLISHED", label: "已发布" },
  { value: "PENDING", label: "待发布" },
] as const;

export function StudentGradeFilters({
  contexts,
  courseReturn,
  analysisReturn,
  classroomId,
  publication,
  q,
}: {
  contexts: GradeCardContext[];
  analysisReturn?: string;
  courseReturn?: { courseId: string; classroomId: string };
  courseId: string;
  classroomId: string;
  publication: string;
  q: string;
}) {
  const [classroom, setClassroom] = useState(classroomId);
  const [publicationState, setPublication] = useState(publication);
  const [search, setSearch] = useState(q);
  const router = useRouter();
  const [pending, startNavigation] = useTransition();

  useEffect(() => {
    const restore = () => {
      const params = new URLSearchParams(window.location.search);
      let selected = params.get("classroomId") ?? "";
      const scope = params.get("courseId");
      const matches = contexts.filter((x) => x.course.id === scope);
      if (!selected && scope && matches.length === 1)
        selected = matches[0].classroom.id;
      setClassroom(selected);
      setPublication(params.get("publication") || "ALL");
      setSearch(params.get("q") ?? "");
    };
    restore();
    window.addEventListener("pageshow", restore);
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("popstate", restore);
    };
  }, [contexts, classroomId, publication, q]);

  const course =
    contexts.find((x) => x.classroom.id === classroom)?.course.id ?? "";

  function navigate(nextClassroom: string, nextPublication: string, query = q) {
    startNavigation(() => {
      router.push(
        withStudentAnalysisReturn(
          studentGradeFilterHref(
            contexts,
            nextClassroom,
            nextPublication,
            query,
            courseReturn,
          ),
          analysisReturn,
        ),
        { scroll: false },
      );
    });
  }

  return (
    <form
      action="/student/results"
      onSubmit={(event) => {
        event.preventDefault();
        navigate(classroom, publicationState, search);
      }}
      autoComplete="off"
      aria-busy={pending}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/[0.08] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)]"
    >
      <input type="hidden" name="view" value="course" />
      <input type="hidden" name="publication" value={publicationState} />
      {analysisReturn && (
        <input type="hidden" name="analysisReturn" value={analysisReturn} />
      )}
      {courseReturn && (
        <>
          <input
            type="hidden"
            name="backCourseId"
            value={courseReturn.courseId}
          />
          <input
            type="hidden"
            name="backClassroomId"
            value={courseReturn.classroomId}
          />
        </>
      )}
      <input type="hidden" name="courseId" value={course} />

      <div
        aria-label="成绩状态"
        className="inline-flex rounded-xl bg-slate-100 p-1"
        role="group"
      >
        {PUBLICATION_TABS.map((tab) => {
          const selected = publicationState === tab.value;
          return (
            <button
              key={tab.value}
              aria-pressed={selected}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                selected
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-500 hover:text-slate-900"
              }`}
              disabled={pending}
              onClick={() => {
                if (!selected) {
                  setPublication(tab.value);
                  navigate(classroom, tab.value);
                }
              }}
              type="button"
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
        {classroom ? (
          <input name="classroomId" type="hidden" value={classroom} />
        ) : null}
        <input
          aria-label="搜索课程、班级或课程号"
          className="h-9 min-w-[11rem] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 shadow-xs outline-none placeholder:text-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-500/15 sm:max-w-xs"
          name="q"
          maxLength={80}
          disabled={pending}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="搜索课程、班级或课程号..."
        />
        <button
          className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-60"
          type="submit"
          disabled={pending}
        >
          搜索
        </button>
      </div>
      <RefreshFeedback active={pending} className="w-full" />
    </form>
  );
}
