"use client";

import type { ClassroomStatus } from "@prisma/client";
import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

import { SystemSelect } from "@/components/ui/system-select";
import type { TeacherResultsOverviewQuery } from "@/services/assignment-results/schemas";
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
  _classrooms: Classroom[],
  currentParams: URLSearchParams,
) {
  const params = new URLSearchParams({ courseId: filters.courseId ?? "" });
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
    if (
      !scopeChanged &&
      !window.location.search.includes("classroomId") &&
      !window.location.search.includes("section=")
    )
      return;
    const url = new URL(window.location.href);
    url.searchParams.delete("scopeChanged");
    url.searchParams.delete("classroomId");
    url.searchParams.delete("section");
    if (query.courseId) url.searchParams.set("courseId", query.courseId);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [scopeChanged, query.courseId]);

  function navigate(filters: Filters) {
    const href = getTeacherResultsFilterHref(
      filters,
      classrooms,
      new URLSearchParams(window.location.search),
    );
    startTransition(() => router.push(href));
  }

  const courseSelectEmpty = courses.length === 0 && !query.courseId;
  const courseOptions = courseSelectEmpty
    ? [{ value: "", label: "暂无可选课程", disabled: true }]
    : [
        {
          value: "",
          label: `全部课程（${courses.length}）`,
          sublabel: "跨课程总览",
        },
        ...courses.map((course) => ({
          value: course.id,
          label: `${course.name} · ${course.term}`,
          sublabel: course.term,
        })),
      ];

  return (
    <div className="max-w-full min-w-0 space-y-2">
      <form
        aria-busy={pending}
        aria-label="学情分析筛选"
        className="flex flex-wrap items-center gap-2.5"
        onSubmit={(event) => event.preventDefault()}
      >
        <SystemSelect
          ariaLabel="切换分析课程"
          disabled={pending || courseSelectEmpty}
          onChange={(nextCourseId) =>
            navigate({ ...query, courseId: nextCourseId })
          }
          options={courseOptions}
          prefixLabel="当前课程"
          value={query.courseId ?? ""}
        />
        {query.courseId || query.section !== "ALL" ? (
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
          正在切换课程…
        </p>
      ) : null}
    </div>
  );
}
