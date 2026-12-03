"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";

import { RotateCcw, Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";

import { examTypeLabels } from "@/services/exams/exam-types";
import {
  teacherExamStatusLabels,
  type TeacherExamListScope,
} from "@/services/exams/schemas";

export function ExamListFilters({
  courses,
  classrooms,
  scope,
  archivedCourseSelected,
  fromCourseId,
  archivedClassroomSelected,
}: {
  courses: { id: string; name: string; term: string; courseNo: string }[];
  classrooms: { id: string; name: string; courseId: string }[];
  scope: TeacherExamListScope;
  archivedCourseSelected: boolean;
  fromCourseId?: string;
  archivedClassroomSelected: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [keyword, setKeyword] = useState(scope.keyword ?? "");
  const [pending, startTransition] = useTransition();

  const returnOriginFrom = searchParams?.get("from") ?? "";
  const returnOriginCourseId =
    searchParams?.get("fromCourseId") ?? fromCourseId ?? "";
  const returnOriginClassroomId = searchParams?.get("fromClassroomId") ?? "";

  function appendReturnOrigin(params: URLSearchParams) {
    if (returnOriginFrom) params.set("from", returnOriginFrom);
    if (returnOriginCourseId) params.set("fromCourseId", returnOriginCourseId);
    if (returnOriginClassroomId)
      params.set("fromClassroomId", returnOriginClassroomId);
  }

  const visibleClassrooms = classrooms.filter(
    (item) => !scope.courseId || item.courseId === scope.courseId,
  );
  const hasFilters = Boolean(
    keyword.trim() ||
    scope.keyword ||
    scope.courseId ||
    scope.classroomId ||
    scope.status ||
    scope.type,
  );
  const resetParams = new URLSearchParams();
  appendReturnOrigin(resetParams);
  const resetHref = resetParams.size
    ? `/teacher/exams?${resetParams.toString()}`
    : "/teacher/exams";

  function navigate(
    overrides: Partial<{
      keyword: string;
      courseId: string;
      classroomId: string;
      status: string;
      type: string;
    }>,
  ) {
    const nextKeyword =
      overrides.keyword !== undefined ? overrides.keyword : keyword.trim();
    const nextCourseId =
      overrides.courseId !== undefined
        ? overrides.courseId
        : (scope.courseId ?? "");
    let nextClassroomId =
      overrides.classroomId !== undefined
        ? overrides.classroomId
        : (scope.classroomId ?? "");
    const nextStatus =
      overrides.status !== undefined ? overrides.status : (scope.status ?? "");
    const nextType =
      overrides.type !== undefined ? overrides.type : (scope.type ?? "");

    if (
      overrides.courseId !== undefined ||
      nextCourseId !== (scope.courseId ?? "")
    ) {
      const selected = classrooms.find((item) => item.id === nextClassroomId);
      if (!selected || (nextCourseId && selected.courseId !== nextCourseId)) {
        nextClassroomId = "";
      }
    }

    const query = new URLSearchParams();
    appendReturnOrigin(query);
    if (nextKeyword) query.set("keyword", nextKeyword);
    if (nextCourseId) query.set("courseId", nextCourseId);
    if (nextClassroomId) query.set("classroomId", nextClassroomId);
    if (nextStatus) query.set("status", nextStatus);
    if (nextType) query.set("type", nextType);

    startTransition(() => {
      router.replace(
        query.size ? `/teacher/exams?${query}` : "/teacher/exams",
        { scroll: false },
      );
    });
  }

  function clearKeyword() {
    setKeyword("");
    if (scope.keyword) navigate({ keyword: "" });
  }

  function resetAll() {
    setKeyword("");
    startTransition(() => {
      router.replace(resetHref, { scroll: false });
    });
  }

  const courseSelectEmpty =
    courses.length === 0 && !archivedCourseSelected && !scope.courseId;
  const classroomSelectEmpty =
    visibleClassrooms.length === 0 &&
    !archivedClassroomSelected &&
    !scope.classroomId;

  return (
    <form
      action="/teacher/exams"
      aria-busy={pending}
      aria-label="筛选考试"
      className="tt-fbar"
      onSubmit={(event) => {
        event.preventDefault();
        navigate({ keyword: keyword.trim() });
      }}
    >
      {fromCourseId ? (
        <input name="fromCourseId" type="hidden" value={fromCourseId} />
      ) : null}

      <div className="tt-search" role="search" style={{ flex: "1 1 16rem" }}>
        <Search
          aria-hidden="true"
          className="size-3.5 shrink-0 text-slate-400"
        />
        <input
          aria-label="考试名称"
          autoComplete="off"
          maxLength={120}
          name="keyword"
          onChange={(event) => setKeyword(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && keyword.length > 0) {
              event.preventDefault();
              clearKeyword();
            }
          }}
          placeholder="搜索考试名称"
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
          onChange={(event) => navigate({ courseId: event.target.value })}
          value={scope.courseId ?? ""}
        >
          <option value="">
            {courseSelectEmpty ? "暂无可选课程" : "全部课程"}
          </option>
          {archivedCourseSelected ? (
            <option value={scope.courseId}>已归档课程（历史记录）</option>
          ) : null}
          {courses.map((course) => (
            <option key={course.id} value={course.id}>
              {course.name} · {course.term}
              {courses.some(
                (other) =>
                  other.id !== course.id &&
                  other.name === course.name &&
                  other.term === course.term,
              )
                ? ` · ${course.courseNo}`
                : ""}
            </option>
          ))}
        </select>
      </label>

      <label className="max-w-full min-w-0">
        <span className="sr-only">教学班</span>
        <select
          className="max-w-full sm:max-w-48"
          disabled={classroomSelectEmpty}
          name="classroomId"
          onChange={(event) => navigate({ classroomId: event.target.value })}
          value={scope.classroomId ?? ""}
        >
          <option value="">
            {classroomSelectEmpty
              ? scope.courseId
                ? "该课程暂无教学班"
                : "暂无可选教学班"
              : "全部教学班"}
          </option>
          {archivedClassroomSelected ? (
            <option value={scope.classroomId}>已归档教学班（历史记录）</option>
          ) : null}
          {visibleClassrooms.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>

      <label className="max-w-full min-w-0">
        <span className="sr-only">考试状态</span>
        <select
          className="max-w-full sm:max-w-36"
          name="status"
          onChange={(event) => navigate({ status: event.target.value })}
          value={scope.status ?? ""}
        >
          <option value="">全部状态</option>
          {Object.entries(teacherExamStatusLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>

      <label className="max-w-full min-w-0">
        <span className="sr-only">考试类型</span>
        <select
          className="max-w-full sm:max-w-36"
          name="type"
          onChange={(event) => navigate({ type: event.target.value })}
          value={scope.type ?? ""}
        >
          <option value="">全部类型</option>
          {Object.entries(examTypeLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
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
  );
}
