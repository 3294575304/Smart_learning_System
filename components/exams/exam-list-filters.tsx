"use client";

import { RotateCcw, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";

import { examTypeLabels } from "@/services/exams/exam-types";
import {
  teacherExamStatusLabels,
  type TeacherExamListScope,
} from "@/services/exams/schemas";

export function ExamListFilters({
  courses,
  classrooms,
  scope,
  section = "CURRENT",
  hasPendingItems = true,
  showHistorySourceToggle = true,
  archivedCourseSelected,
  fromCourseId,
  archivedClassroomSelected,
  onNavigate,
  returnOrigin = "",
}: {
  courses: {
    id: string;
    name: string;
    term: string;
    courseNo: string;
    archived?: boolean;
  }[];
  classrooms: { id: string; name: string; courseId: string }[];
  scope: TeacherExamListScope;
  section?: "CURRENT" | "HISTORY";
  hasPendingItems?: boolean;
  showHistorySourceToggle?: boolean;
  archivedCourseSelected: boolean;
  fromCourseId?: string;
  archivedClassroomSelected: boolean;
  onNavigate: (href: string) => void;
  returnOrigin?: string;
}) {
  const searchParams = new URLSearchParams(returnOrigin);
  const [keyword, setKeyword] = useState(scope.keyword ?? "");
  useEffect(() => {
    setKeyword(scope.keyword ?? "");
  }, [scope.keyword]);
  const selection = {
    courseId: scope.courseId ?? "",
    classroomId: scope.classroomId ?? "",
    status: scope.status ?? "",
    historySource: scope.historySource ?? "",
    type: scope.type ?? "",
    pendingOnly: Boolean(scope.pendingOnly),
  };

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
    (item) => !selection.courseId || item.courseId === selection.courseId,
  );
  const hasFilters = Boolean(
    keyword.trim() ||
    scope.keyword ||
    selection.courseId ||
    selection.classroomId ||
    selection.status ||
    selection.historySource ||
    selection.type ||
    selection.pendingOnly,
  );
  const resetParams = new URLSearchParams();
  appendReturnOrigin(resetParams);
  if (section === "HISTORY") resetParams.set("section", "HISTORY");
  const resetHref = resetParams.size
    ? `/teacher/exams?${resetParams.toString()}`
    : "/teacher/exams";

  function navigate(
    overrides: Partial<{
      keyword: string;
      courseId: string;
      classroomId: string;
      status: string;
      historySource: string;
      type: string;
      pendingOnly: boolean;
    }>,
  ) {
    const nextKeyword =
      overrides.keyword !== undefined ? overrides.keyword : keyword.trim();
    const nextCourseId =
      overrides.courseId !== undefined
        ? overrides.courseId
        : selection.courseId;
    let nextClassroomId =
      overrides.classroomId !== undefined
        ? overrides.classroomId
        : selection.classroomId;
    const nextStatus =
      overrides.status !== undefined ? overrides.status : selection.status;
    const nextHistorySource =
      overrides.historySource !== undefined
        ? overrides.historySource
        : selection.historySource;
    const nextType =
      overrides.type !== undefined ? overrides.type : selection.type;
    const nextPendingOnly =
      overrides.pendingOnly !== undefined
        ? overrides.pendingOnly
        : selection.pendingOnly;

    if (
      overrides.courseId !== undefined ||
      nextCourseId !== selection.courseId
    ) {
      const selected = classrooms.find((item) => item.id === nextClassroomId);
      if (!selected || (nextCourseId && selected.courseId !== nextCourseId)) {
        nextClassroomId = "";
      }
    }

    const query = new URLSearchParams();
    appendReturnOrigin(query);
    if (section === "HISTORY") query.set("section", "HISTORY");
    if (nextKeyword) query.set("keyword", nextKeyword);
    if (nextCourseId) query.set("courseId", nextCourseId);
    if (nextClassroomId) query.set("classroomId", nextClassroomId);
    if (section === "HISTORY") {
      if (nextHistorySource) query.set("historySource", nextHistorySource);
    } else if (nextStatus) {
      query.set("status", nextStatus);
    }
    if (nextType) query.set("type", nextType);
    if (nextPendingOnly) query.set("pendingOnly", "1");

    onNavigate(query.size ? `/teacher/exams?${query}` : "/teacher/exams");
  }

  function clearKeyword() {
    setKeyword("");
    if (scope.keyword) navigate({ keyword: "" });
  }

  function resetAll() {
    setKeyword("");
    onNavigate(resetHref);
  }

  const courseSelectEmpty =
    courses.length === 0 && !archivedCourseSelected && !selection.courseId;
  const classroomSelectEmpty =
    visibleClassrooms.length === 0 &&
    !archivedClassroomSelected &&
    !selection.classroomId;

  return (
    <form
      action="/teacher/exams"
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

      {section === "HISTORY" ? (
        showHistorySourceToggle || selection.historySource ? (
          <SegmentedTabs
            ariaLabel="历史考试来源筛选"
            items={[
              { value: "", label: "全部来源" },
              { value: "ARCHIVED_CLASS", label: "结课归档" },
              { value: "CANCELLED", label: "已取消" },
            ]}
            onChange={(next) => navigate({ historySource: next })}
            size="sm"
            value={selection.historySource}
          />
        ) : null
      ) : (
        <SegmentedTabs
          ariaLabel="考试状态快捷筛选"
          items={[
            { value: "", label: "全部" },
            {
              value: "IN_PROGRESS",
              label: teacherExamStatusLabels.IN_PROGRESS,
            },
            { value: "UPCOMING", label: teacherExamStatusLabels.UPCOMING },
            { value: "ENDED", label: teacherExamStatusLabels.ENDED },
          ]}
          onChange={(next) => navigate({ status: next })}
          size="sm"
          value={selection.status}
        />
      )}

      <div className="ms-auto flex flex-1 flex-wrap items-center justify-end gap-2">
        <div className="tt-search w-full sm:w-56 sm:flex-none" role="search">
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
            className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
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
            value={selection.courseId}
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
                {course.archived ? "（已归档）" : ""}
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
            value={selection.classroomId}
          >
            <option value="">
              {classroomSelectEmpty
                ? selection.courseId
                  ? "该课程暂无教学班"
                  : "暂无可选教学班"
                : "全部教学班"}
            </option>
            {archivedClassroomSelected ? (
              <option value={scope.classroomId}>
                已归档教学班（历史记录）
              </option>
            ) : null}
            {visibleClassrooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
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
            value={selection.type}
          >
            <option value="">全部类型</option>
            {Object.entries(examTypeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        {section !== "HISTORY" || hasPendingItems || selection.pendingOnly ? (
          <button
            aria-pressed={selection.pendingOnly}
            className={`inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-medium transition-colors ${
              selection.pendingOnly
                ? "border-sky-300 bg-sky-50 text-sky-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
            onClick={() => navigate({ pendingOnly: !selection.pendingOnly })}
            type="button"
          >
            仅看待阅卷/待公布
          </button>
        ) : null}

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
      </div>
    </form>
  );
}
