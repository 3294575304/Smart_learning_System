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

type Filters = Pick<
  TeacherResultsOverviewQuery,
  "courseId" | "section" | "classroomId"
>;

export function getTeacherResultsFilterHref(
  filters: Filters,
  classrooms: Classroom[],
  currentParams: URLSearchParams,
) {
  const { courseId, section, classroomId } = filters;
  const params = new URLSearchParams({ courseId: courseId ?? "", section });
  const selected = classrooms.find((classroom) => classroom.id === classroomId);
  if (selected) {
    if (
      (courseId && selected.courseId !== courseId) ||
      !reportingClassroomMatches(selected, section)
    ) {
      params.set("scopeChanged", "1");
    } else {
      params.set("classroomId", selected.id);
    }
  }

  for (const key of ["from", "fromCourseId", "fromClassroomId"]) {
    const value = currentParams.get(key);
    if (value) params.set(key, value);
  }
  return `/teacher/results?${params.toString()}`;
}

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

  function navigate(filters: Filters) {
    const href = getTeacherResultsFilterHref(
      filters,
      classrooms,
      new URLSearchParams(window.location.search),
    );
    startTransition(() => router.push(href));
  }

  const courseSelectEmpty = courses.length === 0 && !query.courseId;
  const classroomSelectEmpty = options.length === 0 && !query.classroomId;
  const hasHistoryClassrooms = classrooms.some(
    (classroom) =>
      (!query.courseId || classroom.courseId === query.courseId) &&
      reportingClassroomMatches(classroom, "HISTORY"),
  );
  const showSectionFilter = hasHistoryClassrooms || query.section === "HISTORY";
  const control = "max-w-full sm:max-w-64";

  return (
    <div className="max-w-full min-w-0 space-y-2">
      <form
        aria-busy={pending}
        aria-label="学情分析筛选"
        className="tt-fbar"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="max-w-full min-w-0">
          <span className="sr-only">课程</span>
          <select
            className={control}
            disabled={pending || courseSelectEmpty}
            name="courseId"
            onChange={(event) =>
              navigate({ ...query, courseId: event.currentTarget.value })
            }
            value={query.courseId ?? ""}
          >
            {courseSelectEmpty ? (
              <option value="" disabled>
                暂无可选课程
              </option>
            ) : (
              <option value="">
                全部授课课程（{courses.length} 门 · 跨课排检）
              </option>
            )}
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name} · {course.term}
              </option>
            ))}
          </select>
        </label>
        {showSectionFilter ? (
          <label className="max-w-full min-w-0">
            <span className="sr-only">教学范围</span>
            <select
              className={control}
              disabled={pending}
              name="section"
              onChange={(event) => {
                const value = event.target.value;
                const nextSection =
                  value === "CURRENT" || value === "HISTORY" ? value : "ALL";
                navigate({ ...query, section: nextSection });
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
        ) : null}
        <label className="max-w-full min-w-0">
          <span className="sr-only">班级</span>
          <select
            className={control}
            disabled={pending || classroomSelectEmpty}
            name="classroomId"
            onChange={(event) =>
              navigate({ ...query, classroomId: event.currentTarget.value })
            }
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
            disabled={pending}
            onClick={() => navigate({ section: "ALL" })}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </button>
        ) : null}
      </form>
      {pending ? (
        <p role="status" className="tt-sub">
          正在切换学情范围…
        </p>
      ) : null}
      {scopeChanged && !pending ? (
        <p role="status" className="text-sm text-sky-800">
          原班级不属于新的课程或教学范围，已切换为该范围的全部班级。
        </p>
      ) : null}
    </div>
  );
}
