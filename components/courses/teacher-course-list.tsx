"use client";

import { CourseStatus } from "@prisma/client";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  LoaderCircle,
  RotateCcw,
  Search,
  School,
  SearchX,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import React, { useMemo, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestApi } from "@/components/courses/request-api";
import { CourseCover } from "@/components/courses/course-cover";
import { EmptyState } from "@/components/dashboard/empty-state";
import { useListFilterUrlSync } from "@/components/dashboard/use-list-filter-url-sync";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { ClickableCard } from "@/components/ui/clickable-card";
import {
  hasActiveFilterCondition,
  matchesFilterKeyword,
} from "@/lib/list-filter";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type {
  TeacherCourseDeletionResult,
  TeacherCourseListItem,
} from "@/services/courses/types";

const COURSE_STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: "草稿",
  ACTIVE: "启用",
  ARCHIVED: "归档",
};

const COURSE_STATUS_TONES: Record<CourseStatus, StatusTone> = {
  DRAFT: "info",
  ACTIVE: "success",
  ARCHIVED: "neutral",
};

/** 排序方式：默认按最近更新，教师最关心「哪门课刚动过」 */
const SORT_OPTIONS = [
  { value: "recent", label: "按最近更新" },
  { value: "name", label: "按课程名称" },
  { value: "term", label: "按学期" },
] as const;

type CourseSortKey = (typeof SORT_OPTIONS)[number]["value"];

/** 筛选项顺序固定，移除无业务意义的草稿态，保留启用与归档。 */
const COURSE_STATUS_FILTER_ORDER: CourseStatus[] = ["ACTIVE", "ARCHIVED"];

export interface TeacherCourseFilters {
  keyword: string;
  status: string;
  term: string;
}

/**
 * 关键词与状态、学期之间是「与」关系：任一条件不满足即排除。
 * 抽成纯函数便于直接断言组合筛选行为，不依赖 React 渲染。
 */
export function filterTeacherCourses(
  courses: TeacherCourseListItem[],
  filters: TeacherCourseFilters,
): TeacherCourseListItem[] {
  return courses.filter((course) => {
    if (filters.status && course.status !== filters.status) return false;
    if (filters.term && course.term !== filters.term) return false;
    return matchesFilterKeyword(filters.keyword, [
      course.name,
      course.courseNo,
      course.term,
      course.description,
      course.questionCategoryName,
      course.template.name,
      COURSE_STATUS_LABELS[course.status],
    ]);
  });
}

function CourseDeleteAction({
  course,
  onDeleted,
}: {
  course: TeacherCourseListItem;
  onDeleted: (result: TeacherCourseDeletionResult) => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [verifiedClassrooms, setVerifiedClassrooms] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasActiveClassrooms = course.activeClassroomCount > 0;
  const classroomCheckHref = withTeacherReturnOrigin(
    `/teacher/classrooms?courseId=${encodeURIComponent(course.id)}`,
    { type: "courses" },
  );

  function openDialog() {
    setError(null);
    setVerifiedClassrooms(false);
    setDialogOpen(true);
  }

  function closeDialog() {
    if (isDeleting) return;
    setDialogOpen(false);
    setVerifiedClassrooms(false);
    setError(null);
  }

  async function confirmDelete() {
    if (isDeleting) return;
    setIsDeleting(true);
    setError(null);

    const result = await requestApi<TeacherCourseDeletionResult>(
      `/api/teacher/courses/${course.id}`,
      { method: "DELETE" },
    );

    if (!result.success) {
      setError(result.error);
      setIsDeleting(false);
      return;
    }

    setDialogOpen(false);
    setIsDeleting(false);
    onDeleted(result.data);
  }

  return (
    <>
      <button
        aria-label={`删除课程“${course.name}”`}
        className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={openDialog}
        title={`删除课程“${course.name}”`}
        type="button"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">删除</span>
      </button>

      <EditorDialog
        open={dialogOpen}
        title="确认删除课程"
        busy={isDeleting}
        showCloseButton
        onClose={closeDialog}
      >
        <p className="text-muted-foreground mt-2 text-sm">
          归档后课程将从日常课程管理中移除，名下授课中班级将自动转为「已结课」并停用加入码；历史班级、作业、成绩和其他教学数据会完整保留。
        </p>

        {hasActiveClassrooms ? (
          <div
            className="mt-4 rounded-lg border border-amber-300/90 bg-amber-50/90 p-3.5 text-xs text-amber-950"
            role="note"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-amber-700"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="font-semibold">
                  归档前请先核对授课中班级（当前共 {course.activeClassroomCount}{" "}
                  个）
                </p>
                <p className="leading-5 text-amber-900/90">
                  归档后上述班级将自动结课并停止新学生加入、新作业与签到。建议先前往班级管理核对名单、待批改作业与未结束考试，确认无误后再归档课程。
                </p>
                <div className="pt-0.5">
                  <Link
                    className="inline-flex items-center gap-1 rounded-[7px] border border-amber-400/90 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
                    href={classroomCheckHref}
                    onClick={closeDialog}
                  >
                    前往班级管理核对
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="mt-4 rounded-lg border bg-sky-50/70 p-4 text-sm">
          <p className="font-medium">{course.name}</p>
          <p className="text-muted-foreground mt-1">
            课程号：{course.courseNo}
            {hasActiveClassrooms
              ? ` · 授课中班级：${course.activeClassroomCount} 个`
              : ""}
          </p>
        </div>

        <p className="text-destructive mt-4 text-sm font-medium">
          当前不提供恢复入口，请确认不再使用此课程开展教学。
        </p>

        {hasActiveClassrooms ? (
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/50 px-3 py-2.5 text-xs text-slate-700">
            <input
              checked={verifiedClassrooms}
              className="mt-0.5 size-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
              onChange={(event) => setVerifiedClassrooms(event.target.checked)}
              type="checkbox"
            />
            <span>
              我已前往核对名下 {course.activeClassroomCount}{" "}
              个授课中班级，确认无误后归档课程并将其自动结课。
            </span>
          </label>
        ) : null}

        {error ? (
          <div
            aria-live="polite"
            className="bg-destructive/10 text-destructive mt-4 rounded-md p-3 text-sm"
          >
            {error}
          </div>
        ) : null}

        <div className="mt-6 flex justify-end gap-3">
          <button
            className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-sky-50/70 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isDeleting}
            onClick={closeDialog}
            type="button"
          >
            取消
          </button>
          <button
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 text-sm font-semibold text-rose-800 transition-[background-color,border-color,color,scale] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700 enabled:hover:border-rose-400 enabled:hover:bg-rose-100 enabled:active:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-50 motion-safe:enabled:active:scale-[0.96]"
            disabled={
              isDeleting || (hasActiveClassrooms && !verifiedClassrooms)
            }
            onClick={() => void confirmDelete()}
            type="button"
          >
            {isDeleting ? (
              <>
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 motion-safe:animate-spin"
                />
                删除中...
              </>
            ) : (
              <>
                <Trash2 aria-hidden="true" className="size-4" strokeWidth={2} />
                确认删除
              </>
            )}
          </button>
        </div>
      </EditorDialog>
    </>
  );
}

export function TeacherCourseList({
  initialCourses,
  initialFilters = { keyword: "", status: "", term: "" },
  createEntry,
  emptyAction,
}: {
  initialCourses: TeacherCourseListItem[];
  initialFilters?: TeacherCourseFilters;
  createEntry?: React.ReactNode;
  emptyAction?: React.ReactNode;
}) {
  const [courses, setCourses] = useState(initialCourses);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [keyword, setKeyword] = useState(initialFilters.keyword);
  const [status, setStatus] = useState(initialFilters.status);
  const [term, setTerm] = useState(initialFilters.term);
  const [sortBy, setSortBy] = useState<CourseSortKey>("recent");

  // 学期选项来自当前课程数据，最新学期排在前面
  const termOptions = useMemo<{ value: string; label: string }[]>(() => {
    const terms = [...new Set(courses.map((course) => course.term))];
    return terms
      .sort((left, right) => right.localeCompare(left))
      .map((value) => ({ value, label: value }));
  }, [courses]);

  // 分享链接里的状态、学期可能已失效：不合法就当作未筛选，避免出现
  // 「tab 显示全部却一条也不显示」的死局
  const effectiveStatus = COURSE_STATUS_FILTER_ORDER.includes(
    status as CourseStatus,
  )
    ? status
    : "";
  const effectiveTerm = termOptions.some((option) => option.value === term)
    ? term
    : "";

  // tab 计数始终基于全部课程：切换 tab 时数字不应跟着变
  const statusTabs = useMemo(
    () => [
      { value: "", label: "全部", count: courses.length },
      ...COURSE_STATUS_FILTER_ORDER.map((value) => ({
        value,
        label: COURSE_STATUS_LABELS[value],
        count: courses.filter((course) => course.status === value).length,
      })),
    ],
    [courses],
  );

  const visibleCourses = useMemo(() => {
    const filtered = filterTeacherCourses(courses, {
      keyword,
      status: effectiveStatus,
      term: effectiveTerm,
    });
    const sorted = [...filtered];
    if (sortBy === "name") {
      sorted.sort((left, right) =>
        left.name.localeCompare(right.name, "zh-CN"),
      );
    } else if (sortBy === "term") {
      sorted.sort(
        (left, right) =>
          right.term.localeCompare(left.term) ||
          left.name.localeCompare(right.name, "zh-CN"),
      );
    } else {
      sorted.sort(
        (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
      );
    }
    return sorted;
  }, [courses, effectiveStatus, effectiveTerm, keyword, sortBy]);

  const isFiltered = hasActiveFilterCondition({
    keyword,
    values: [effectiveStatus, effectiveTerm],
  });

  useListFilterUrlSync({
    keyword: keyword.trim(),
    status: effectiveStatus,
    term: effectiveTerm,
  });

  const conditions = [
    ...(keyword.trim() ? [`关键词「${keyword.trim()}」`] : []),
    ...(effectiveStatus
      ? [`状态「${COURSE_STATUS_LABELS[effectiveStatus as CourseStatus]}」`]
      : []),
    ...(effectiveTerm ? [`学期「${effectiveTerm}」`] : []),
  ];

  function resetFilters() {
    setKeyword("");
    setStatus("");
    setTerm("");
  }

  function handleDeleted(result: TeacherCourseDeletionResult) {
    setCourses((items) => items.filter((course) => course.id !== result.id));
    setSuccessMessage(`课程“${result.name}”已删除，历史教学数据已保留。`);
  }

  return (
    <section className="tc-course-library space-y-4">
      {successMessage ? (
        <div
          aria-live="polite"
          className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          {successMessage}
        </div>
      ) : null}

      {courses.length === 0 ? (
        <EmptyState
          action={emptyAction}
          description="先创建一门课程，再在课程建设中创建班级。"
          icon={School}
          title="暂无课程"
        />
      ) : (
        <>
          <div
            aria-label="课程搜索与筛选"
            className="tc-course-filters tt-fbar"
          >
            <div aria-label="课程状态" className="tt-tabs" role="tablist">
              {statusTabs.map((tab) => (
                <button
                  aria-selected={effectiveStatus === tab.value}
                  className="tt-tab"
                  key={tab.value || "all"}
                  onClick={() => setStatus(tab.value)}
                  role="tab"
                  type="button"
                >
                  {tab.label}
                  <em>{tab.count}</em>
                </button>
              ))}
            </div>

            <div className="tt-search" role="search">
              <Search
                aria-hidden="true"
                className="size-3.5 shrink-0 text-slate-400"
              />
              <input
                aria-label="搜索课程"
                autoComplete="off"
                maxLength={80}
                onChange={(event) => setKeyword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && keyword.length > 0) {
                    event.preventDefault();
                    setKeyword("");
                  }
                }}
                placeholder="搜索课程名称、课程号或学期"
                type="search"
                value={keyword}
              />
              {keyword.length > 0 ? (
                <button
                  aria-label="清除搜索关键词"
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-sky-600"
                  onClick={() => setKeyword("")}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            <select
              aria-label="按学期筛选"
              disabled={termOptions.length === 0}
              onChange={(event) => setTerm(event.target.value)}
              value={effectiveTerm}
            >
              <option value="">
                {termOptions.length === 0 ? "暂无可选学期" : "全部学期"}
              </option>
              {termOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              aria-label="排序方式"
              onChange={(event) =>
                setSortBy(event.target.value as CourseSortKey)
              }
              value={sortBy}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            {isFiltered ? (
              <button
                className="tt-btn-ghost shrink-0"
                onClick={resetFilters}
                type="button"
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                重置
              </button>
            ) : null}
          </div>

          {isFiltered && visibleCourses.length > 0 ? (
            <div className="flex items-center justify-between text-sm text-slate-500">
              <span>
                筛选出 {visibleCourses.length} / {courses.length} 门课程
              </span>
            </div>
          ) : null}

          {visibleCourses.length === 0 ? (
            <EmptyState
              action={
                <button
                  className="tt-btn-line"
                  onClick={resetFilters}
                  type="button"
                >
                  清除筛选条件
                </button>
              }
              description={`当前条件：${conditions.join("、")}。可以放宽条件，或清除全部条件查看全部 ${courses.length} 门课程。`}
              icon={SearchX}
              title="没有匹配的课程"
            />
          ) : (
            <div className="grid auto-rows-fr gap-3 md:grid-cols-2 xl:grid-cols-3">
              {visibleCourses.map((course) => (
                <ClickableCard
                  as="article"
                  href={`/teacher/courses/${course.id}`}
                  className="tt-course-card flex h-full min-w-0 flex-col rounded-xl border border-slate-200 bg-white transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                  key={course.id}
                >
                  {/* 不再复用 .tt-course-cover：主题里那条规则是 align-items:flex-end，
                      会把图标和课程号压到条底，和设计稿的居中排布冲突 */}
                  <CourseCover
                    courseNo={course.courseNo}
                    coverKey={course.template.coverKey}
                    height={56}
                  />
                  <div className="tt-course-body flex flex-1 flex-col">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        className="flex min-w-0 items-center gap-2 rounded text-slate-900 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-sky-600"
                        href={`/teacher/courses/${course.id}`}
                      >
                        <BookOpenCheck
                          aria-hidden="true"
                          className="size-4 shrink-0 text-sky-600"
                        />
                        <h3 className="text-[13.5px] font-semibold break-words">
                          {course.name}
                        </h3>
                      </Link>
                      <StatusBadge tone={COURSE_STATUS_TONES[course.status]}>
                        {COURSE_STATUS_LABELS[course.status]}
                      </StatusBadge>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-500">
                      {course.courseNo} · {course.term}
                    </p>
                    {course.description && (
                      <p className="mt-1 line-clamp-1 text-xs text-slate-500">
                        {course.description}
                      </p>
                    )}
                    <div className="tt-course-facts mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600 tabular-nums">
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {course.classroomCount}
                        </strong>{" "}
                        个课程班级
                      </span>
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {course.activeClassroomCount}
                        </strong>{" "}
                        个开课班级
                      </span>
                      <span>
                        <strong className="font-semibold text-slate-900">
                          {course.activeStudentCount}
                        </strong>{" "}
                        学生人次
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <Link
                        className="tt-btn"
                        href={`/teacher/courses/${course.id}`}
                      >
                        进入课程
                        <ArrowUpRight aria-hidden="true" className="size-3.5" />
                      </Link>
                      <div className="ml-auto">
                        <CourseDeleteAction
                          course={course}
                          onDeleted={handleDeleted}
                        />
                      </div>
                    </div>
                  </div>
                </ClickableCard>
              ))}
              {createEntry ? (
                <React.Fragment key="create-entry">
                  {createEntry}
                </React.Fragment>
              ) : null}
            </div>
          )}
        </>
      )}
    </section>
  );
}
