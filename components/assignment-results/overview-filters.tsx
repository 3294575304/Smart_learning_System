"use client";

import type { ClassroomStatus } from "@prisma/client";
import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

import type { TeacherResultsOverviewQuery } from "@/services/assignment-results/schemas";
import {
  reportingClassroomMatches,
  REPORTING_SECTION_LABELS,
} from "@/services/assignments/reporting";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";

type Classroom = {
  id: string;
  name: string;
  status: ClassroomStatus;
  courseId: string | null;
  historicalAssignmentCount: number;
};

export function TeacherResultsFilters({
  courses,
  classrooms,
  query,
  scopeChanged,
}: {
  courses: { id: string; name: string; term: string }[];
  classrooms: Classroom[];
  query: TeacherResultsOverviewQuery;
  scopeChanged: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!scopeChanged) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("scopeChanged");
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [scopeChanged]);

  const options = classrooms.filter(
    (classroom) =>
      (!query.courseId || classroom.courseId === query.courseId) &&
      reportingClassroomMatches(classroom, query.section),
  );

  function navigate(
    overrides: Partial<{
      courseId: string;
      section: "ALL" | "CURRENT" | "HISTORY";
      classroomId: string;
    }>,
  ) {
    const nextCourseId =
      overrides.courseId !== undefined
        ? overrides.courseId
        : (query.courseId ?? "");
    const nextSection =
      overrides.section !== undefined ? overrides.section : query.section;
    let nextClassroomId =
      overrides.classroomId !== undefined
        ? overrides.classroomId
        : (query.classroomId ?? "");

    let didScopeChange = false;
    if (nextClassroomId) {
      const selected = classrooms.find((item) => item.id === nextClassroomId);
      if (
        selected &&
        ((nextCourseId && selected.courseId !== nextCourseId) ||
          !reportingClassroomMatches(selected, nextSection))
      ) {
        nextClassroomId = "";
        didScopeChange = true;
      }
    }

    const params = new URLSearchParams({
      section: nextSection,
      pageSize: String(query.pageSize),
    });
    params.set("courseId", nextCourseId);
    if (nextClassroomId) params.set("classroomId", nextClassroomId);
    if (didScopeChange) params.set("scopeChanged", "1");

    startTransition(() => {
      router.replace(`/teacher/results?${params.toString()}`, {
        scroll: false,
      });
    });
  }

  function resetAll() {
    startTransition(() => {
      router.replace("/teacher/results?courseId=&section=ALL", {
        scroll: false,
      });
    });
  }

  const courseSelectEmpty = courses.length === 0 && !query.courseId;
  const classroomSelectEmpty = options.length === 0 && !query.classroomId;
  const control = "max-w-full sm:max-w-64";

  return (
    <div className="max-w-full min-w-0 space-y-2">
      <form
        aria-busy={pending}
        aria-label="成绩统计筛选"
        className="tt-fbar"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="max-w-full min-w-0">
          <span className="sr-only">课程</span>
          <select
            className={control}
            disabled={courseSelectEmpty}
            name="courseId"
            onChange={(event) => navigate({ courseId: event.target.value })}
            value={query.courseId ?? ""}
          >
            <option value="">
              {courseSelectEmpty ? "暂无可选课程" : "全部课程"}
            </option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name} · {course.term}
              </option>
            ))}
          </select>
        </label>
        <label className="max-w-full min-w-0">
          <span className="sr-only">教学范围</span>
          <select
            className={control}
            name="section"
            onChange={(event) => {
              const value = event.target.value;
              const nextSection =
                value === "CURRENT" || value === "HISTORY" ? value : "ALL";
              navigate({ section: nextSection });
            }}
            value={query.section}
          >
            {(["ALL", "CURRENT", "HISTORY"] as const).map((section) => (
              <option key={section} value={section}>
                {REPORTING_SECTION_LABELS[section]}
              </option>
            ))}
          </select>
        </label>
        <label className="max-w-full min-w-0">
          <span className="sr-only">班级</span>
          <select
            className={control}
            disabled={classroomSelectEmpty}
            name="classroomId"
            onChange={(event) => navigate({ classroomId: event.target.value })}
            value={query.classroomId ?? ""}
          >
            <option value="">
              {classroomSelectEmpty ? "暂无可选班级" : "全部班级"}
            </option>
            {options.map((classroom) => (
              <option key={classroom.id} value={classroom.id}>
                {classroom.name}
                {classroom.status !== "ACTIVE"
                  ? ` · ${CLASSROOM_STATUS_LABELS[classroom.status]}`
                  : ""}
              </option>
            ))}
          </select>
        </label>
        {query.courseId || query.classroomId || query.section !== "ALL" ? (
          <button
            className="tt-btn-ghost shrink-0"
            onClick={resetAll}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </button>
        ) : null}
        {pending ? (
          <span className="text-muted-foreground text-xs" role="status">
            正在更新学情…
          </span>
        ) : null}
      </form>
      {scopeChanged ? (
        <p role="status" className="text-sm text-sky-800">
          原班级不属于新的课程或教学范围，已切换为该范围的全部班级。
        </p>
      ) : null}
    </div>
  );
}
