"use client";

import type { ClassroomStatus } from "@prisma/client";
import { ClipboardCheck, RotateCcw, Search, X } from "lucide-react";
import React, { useEffect, useState } from "react";

import { ASSIGNMENT_CATEGORY_LABELS } from "@/services/assignments/category";
import {
  ASSIGNMENT_FILTER_LABELS,
  type AssignmentFilterStatus,
} from "@/services/assignments/presentation";
import type { AssignmentListQuery } from "@/services/assignments/schemas";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";

interface CourseOption {
  id: string;
  name: string;
  term: string;
}

interface ClassroomOption {
  id: string;
  name: string;
  status: ClassroomStatus;
  courseId: string | null;
}

export function AssignmentListFilters({
  query,
  courses,
  classrooms,
  allClassrooms,
  statusOptions,
  hasPendingItems,
  notice,
  pendingToggleHref,
  resetHref,
  onNavigate,
}: {
  query: AssignmentListQuery;
  courses: CourseOption[];
  classrooms: ClassroomOption[];
  allClassrooms: Array<{ id: string; courseId: string | null }>;
  statusOptions: AssignmentFilterStatus[];
  hasPendingItems?: boolean;
  notice: boolean;
  pendingToggleHref: string;
  resetHref: string;
  onNavigate: (href: string) => void;
}) {
  const [keyword, setKeyword] = useState(query.keyword ?? "");
  const selection = {
    courseId: query.courseId ?? "",
    classroomId: query.classroomId ?? "",
    category: query.category ?? "",
    status: query.status ?? "",
    sort: query.sort,
  };
  const visibleClassrooms = classrooms.filter(
    (classroom) =>
      !selection.courseId ||
      classroom.courseId === selection.courseId ||
      classroom.id === selection.classroomId,
  );

  useEffect(() => {
    setKeyword(query.keyword ?? "");
  }, [query.keyword]);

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

  const hasFilters = Boolean(
    keyword.trim() ||
    query.keyword ||
    selection.courseId ||
    selection.classroomId ||
    selection.category ||
    selection.status ||
    query.pendingOnly ||
    selection.sort !== "CREATED_DESC",
  );

  function navigate(
    overrides: Partial<{
      keyword: string;
      courseId: string;
      classroomId: string;
      category: string;
      status: string;
      sort: string;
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
    const nextCategory =
      overrides.category !== undefined
        ? overrides.category
        : selection.category;
    const nextStatus =
      overrides.status !== undefined ? overrides.status : selection.status;
    const nextSort =
      overrides.sort !== undefined ? overrides.sort : selection.sort;

    let scopeChanged = false;
    if (overrides.courseId !== undefined && nextClassroomId) {
      const selected = allClassrooms.find(
        (item) => item.id === nextClassroomId,
      );
      if (selected && nextCourseId && selected.courseId !== nextCourseId) {
        nextClassroomId = "";
        scopeChanged = true;
      }
    }

    const params = new URLSearchParams({
      page: "1",
      pageSize: String(query.pageSize),
      sort: nextSort,
      section: query.section,
    });
    if (nextKeyword) params.set("keyword", nextKeyword);
    if (nextCourseId) params.set("courseId", nextCourseId);
    if (nextClassroomId) params.set("classroomId", nextClassroomId);
    if (nextCategory) params.set("category", nextCategory);
    if (nextStatus) params.set("status", nextStatus);
    if (query.pendingOnly) params.set("pendingOnly", "1");
    if (scopeChanged) params.set("scopeChanged", "1");

    onNavigate(`/teacher/assignments?${params}`);
  }

  function clearKeyword() {
    setKeyword("");
    if (query.keyword) navigate({ keyword: "" });
  }

  const courseSelectEmpty = courses.length === 0 && !selection.courseId;
  const classroomSelectEmpty =
    visibleClassrooms.length === 0 && !selection.classroomId;

  const isHistory = query.section === "HISTORY";
  const showStatusSelect =
    statusOptions.length > 1 || Boolean(selection.status);
  const showPendingToggle =
    !isHistory || Boolean(hasPendingItems) || Boolean(query.pendingOnly);

  function statusOptionLabel(status: AssignmentFilterStatus): string {
    if (isHistory && status === "PUBLISHED") return "结课归档";
    return ASSIGNMENT_FILTER_LABELS[status];
  }

  return (
    <div className="min-w-0 space-y-2">
      <form
        aria-label="作业列表筛选"
        className="tt-fbar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ keyword: keyword.trim() });
        }}
      >
        <div className="tt-search" role="search" style={{ flex: "1 1 16rem" }}>
          <Search
            aria-hidden="true"
            className="size-3.5 shrink-0 text-slate-400"
          />
          <input
            aria-label="搜索作业"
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
            placeholder="搜索作业名称"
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
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name} · {course.term}
              </option>
            ))}
          </select>
        </label>

        <label className="max-w-full min-w-0">
          <span className="sr-only">班级</span>
          <select
            className="max-w-full sm:max-w-52"
            disabled={classroomSelectEmpty}
            name="classroomId"
            onChange={(event) => navigate({ classroomId: event.target.value })}
            value={selection.classroomId}
          >
            <option value="">
              {classroomSelectEmpty
                ? selection.courseId
                  ? "该课程暂无班级"
                  : "暂无可选班级"
                : "全部班级"}
            </option>
            {visibleClassrooms.map((classroom) => (
              <option key={classroom.id} value={classroom.id}>
                {classroom.name}
                {classroom.status !== "ACTIVE"
                  ? ` · ${CLASSROOM_STATUS_LABELS[classroom.status]}`
                  : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="max-w-full min-w-0">
          <span className="sr-only">作业类别</span>
          <select
            className="max-w-full sm:max-w-36"
            name="category"
            onChange={(event) => navigate({ category: event.target.value })}
            value={selection.category}
          >
            <option value="">全部类别</option>
            {Object.entries(ASSIGNMENT_CATEGORY_LABELS).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>

        {showStatusSelect ? (
          <label className="max-w-full min-w-0">
            <span className="sr-only">{isHistory ? "归档来源" : "状态"}</span>
            <select
              className="max-w-full sm:max-w-36"
              name="status"
              onChange={(event) => navigate({ status: event.target.value })}
              value={selection.status}
            >
              <option value="">{isHistory ? "全部来源" : "全部状态"}</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>
                  {statusOptionLabel(status)}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="min-w-0">
          <span className="sr-only">作业排序方式</span>
          <select
            className="max-w-full sm:max-w-40"
            name="sort"
            onChange={(event) => navigate({ sort: event.target.value })}
            value={selection.sort}
          >
            <option value="CREATED_DESC">最新创建</option>
            <option value="PUBLISHED_DESC">最新发布</option>
            <option value="DUE_ASC">截止时间从早到晚</option>
            <option value="DUE_DESC">截止时间从晚到早</option>
          </select>
        </label>

        {showPendingToggle ? (
          <a
            href={pendingToggleHref}
            onClick={(event) => {
              if (
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              onNavigate(pendingToggleHref);
            }}
            className={
              query.pendingOnly
                ? "inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100/70"
                : "tt-btn-line shrink-0 text-xs"
            }
          >
            <ClipboardCheck aria-hidden="true" className="size-3.5" />
            {query.pendingOnly ? "关闭待批改筛选" : "仅看待批改"}
          </a>
        ) : null}

        {hasFilters ? (
          <a
            className="tt-btn-ghost shrink-0"
            href={resetHref}
            onClick={(event) => {
              if (
                event.ctrlKey ||
                event.metaKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              setKeyword("");
              onNavigate(resetHref);
            }}
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </a>
        ) : null}
      </form>
      {notice ? (
        <p role="status" className="text-sm text-sky-800">
          原班级不属于所选课程或教学范围，已切换为全部班级。
        </p>
      ) : null}
    </div>
  );
}
