"use client";
import {formatStudentTerm} from "@/services/courses/active-enrollment";


import { RotateCcw, Search, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { RefreshFeedback } from "@/components/ui/refresh-feedback";
import { useEffect, useState, useTransition } from "react";

import {
  studentListHref,
  type TeacherStudentQuery,
} from "@/services/assignments/student-query";

type Classroom = {
  id: string;
  name: string;
  courseId: string | null;
  status: string;
  historicalAssignmentCount: number;
};

export function StudentAssignmentFilters({
  query,
  courses,
  classrooms,
  notice,
}: {
  query: TeacherStudentQuery;
  courses: { id: string; name: string; term: string }[];
  classrooms: Classroom[];
  notice: boolean;
}) {
  const router = useRouter();
  const [keyword, setKeyword] = useState(query.studentKeyword);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!notice) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("scopeChanged");
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
  }, [notice]);

  const visibleClassrooms = classrooms.filter(
    (item) => !query.courseId || item.courseId === query.courseId,
  );
  const hasFilters = Boolean(
    keyword.trim() ||
    query.studentKeyword ||
    query.courseId ||
    query.classroomId,
  );

  function navigate(
    overrides: Partial<{
      studentKeyword: string;
      courseId: string | undefined;
      classroomId: string | undefined;
    }>,
  ) {
    const nextCourseId =
      "courseId" in overrides ? overrides.courseId : query.courseId;
    let nextClassroomId =
      "classroomId" in overrides ? overrides.classroomId : query.classroomId;
    const nextKeyword =
      overrides.studentKeyword !== undefined
        ? overrides.studentKeyword
        : keyword.trim();

    let scopeChanged = false;
    if ("courseId" in overrides && nextClassroomId) {
      const selected = classrooms.find((item) => item.id === nextClassroomId);
      if (selected && nextCourseId && selected.courseId !== nextCourseId) {
        nextClassroomId = undefined;
        scopeChanged = true;
      }
    }

    const href = studentListHref(
      {
        ...query,
        section: "ALL",
        submissionFilter: "ALL",
        courseId: nextCourseId || undefined,
        classroomId: nextClassroomId || undefined,
        studentKeyword: nextKeyword,
      },
      1,
    );
    const target = scopeChanged ? `${href}&scopeChanged=1` : href;
    startTransition(() => {
      router.replace(target, { scroll: false });
    });
  }

  function clearKeyword() {
    setKeyword("");
    if (query.studentKeyword) navigate({ studentKeyword: "" });
  }

  function resetAll() {
    setKeyword("");
    const href = studentListHref(
      {
        ...query,
        section: "ALL",
        courseId: undefined,
        classroomId: undefined,
        studentKeyword: "",
        submissionFilter: "ALL",
      },
      1,
    );
    startTransition(() => {
      router.replace(href, { scroll: false });
    });
  }

  const courseSelectEmpty = courses.length === 0 && !query.courseId;
  const classroomSelectEmpty =
    visibleClassrooms.length === 0 && !query.classroomId;

  return (
    <div className="min-w-0 space-y-2">
      <form
        aria-busy={pending}
        aria-label="学生作业查询"
        className="tt-fbar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ studentKeyword: keyword.trim() });
        }}
      >
        <div className="tt-search" role="search" style={{ flex: "1 1 16rem" }}>
          <Search
            aria-hidden="true"
            className="size-3.5 shrink-0 text-slate-400"
          />
          <input
            aria-label="姓名或学号"
            autoComplete="off"
            maxLength={120}
            name="studentKeyword"
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && keyword.length > 0) {
                event.preventDefault();
                clearKeyword();
              }
            }}
            placeholder="搜索学生学号／姓名"
            type="search"
            value={keyword}
          />
          {keyword.length > 0 ? (
            <button
              aria-label="清除搜索关键词"
              className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-sky-600"
              onClick={clearKeyword}
              type="button"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
          <button
            className="shrink-0 text-xs font-medium text-sky-700 hover:text-sky-900"
            type="submit"
          >
            搜索
          </button>
        </div>

        <label className="max-w-full min-w-0">
          <span className="sr-only">课程</span>
          <select
            className="max-w-full sm:max-w-56"
            disabled={courseSelectEmpty}
            name="courseId"
            onChange={(event) =>
              navigate({ courseId: event.target.value || undefined })
            }
            value={query.courseId ?? ""}
          >
            <option value="">
              {courseSelectEmpty ? "暂无可选课程" : "全部课程"}
            </option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name} · {formatStudentTerm(course.term)}
              </option>
            ))}
          </select>
        </label>

        <label className="max-w-full min-w-0">
          <span className="sr-only">班级</span>
          <select
            className="max-w-full sm:max-w-56"
            disabled={classroomSelectEmpty}
            name="classroomId"
            onChange={(event) =>
              navigate({ classroomId: event.target.value || undefined })
            }
            value={query.classroomId ?? ""}
          >
            <option value="">
              {classroomSelectEmpty
                ? query.courseId
                  ? "该课程暂无班级"
                  : "暂无可选班级"
                : "全部班级"}
            </option>
            {visibleClassrooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {item.status !== "ACTIVE" ? " · 历史班级" : ""}
              </option>
            ))}
          </select>
        </label>

        {hasFilters ? (
          <button
            className="tt-btn-ghost shrink-0"
            onClick={resetAll}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </button>
        ) : null}
        <RefreshFeedback active={pending} />
      </form>
      {notice ? (
        <p role="status" className="text-sm text-sky-800">
          原班级不属于所选课程或教学范围，已切换为全部班级。
        </p>
      ) : null}
    </div>
  );
}
