"use client";

import { CourseStatus } from "@prisma/client";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  LoaderCircle,
  RotateCcw,
  Search,
  School,
  SearchX,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { requestApi } from "@/components/courses/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherAiPromoToast } from "@/components/dashboard/teacher-ai-promo-toast";
import { useListFilterUrlSync } from "@/components/dashboard/use-list-filter-url-sync";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { ClickableCard } from "@/components/ui/clickable-card";
import {
  hasActiveFilterCondition,
  matchesFilterKeyword,
} from "@/lib/list-filter";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { courseQuestionWorkbenchHref } from "@/lib/teacher-workbench-course";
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

function ArchivedCourseCard({
  course,
  layout = "grid",
}: {
  course: TeacherCourseListItem;
  layout?: "grid" | "single";
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);
  const classrooms = course.libraryClassrooms ?? [];
  const completedCount = Math.max(
    0,
    course.classroomCount - course.activeClassroomCount,
  );

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(event: MouseEvent) {
      if (popRef.current && !popRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const reportLink = (
    <Link
      href={`/teacher/courses/${course.id}/quality-report`}
      className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800 hover:bg-sky-100"
    >
      历史教学质量报告
    </Link>
  );
  const footerAction =
    classrooms.length === 1 ? (
      <Link
        className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-[10px] border border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
        href={`/teacher/classrooms/${classrooms[0]!.id}`}
        title={`查看班级 · ${classrooms[0]!.name}`}
      >
        <span className="truncate">查看班级 · {classrooms[0]!.name}</span>
      </Link>
    ) : classrooms.length > 1 ? (
      <div className="relative" ref={popRef}>
        <button
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-slate-300 bg-white px-3.5 text-[13px] font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          onClick={() => setMenuOpen((open) => !open)}
          type="button"
        >
          <span>查看历史班级（{classrooms.length}）</span>
          <ChevronDown
            aria-hidden="true"
            className={`size-3.5 text-slate-500 transition-transform duration-150 ${menuOpen ? "rotate-180" : ""}`}
          />
        </button>

        {menuOpen ? (
          <div
            className="absolute bottom-[calc(100%+6px)] left-0 z-30 w-64 rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_14px_32px_-10px_rgba(15,23,42,0.22)]"
            role="menu"
          >
            <div className="mb-1 border-b border-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-500">
              选择要查看的历史教学班
            </div>
            <div className="max-h-52 space-y-0.5 overflow-y-auto">
              {classrooms.map((classroom) => (
                <Link
                  key={classroom.id}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-sky-50 hover:text-sky-700"
                  href={`/teacher/classrooms/${classroom.id}`}
                  onClick={() => setMenuOpen(false)}
                  role="menuitem"
                  title={classroom.name}
                >
                  <span className="truncate">{classroom.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                    {typeof classroom.studentCount === "number"
                      ? `${classroom.studentCount}人 →`
                      : "查看 →"}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    ) : (
      <span className="text-xs text-slate-400">暂无历史班级</span>
    );

  if (layout === "single") {
    return (
      <article
        className={`tt-course-card relative flex min-w-0 flex-col gap-4 rounded-[14px] border border-slate-200/90 bg-[#FAFBFD] p-5 transition duration-200 hover:border-slate-300 hover:shadow-sm ${menuOpen ? "z-30" : ""}`}
      >
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                {course.courseNo}
              </span>
              <StatusBadge tone="neutral">已归档</StatusBadge>
            </div>
            <div className="flex items-center gap-2 text-slate-700">
              <BookOpenCheck
                aria-hidden="true"
                className="size-4 shrink-0 text-slate-500"
              />
              <h3 className="text-[17px] font-bold tracking-tight break-words">
                {course.name}
                {course.description?.startsWith("[专业下发]") && (
                  <span className="ml-2 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 align-middle text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                    专业下发
                  </span>
                )}
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              {course.term} 学期
              {course.description ? ` · ${course.description}` : ""}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-3 py-2">
              <div className="text-[11px] text-slate-500">课程班级</div>
              <strong className="mt-0.5 block text-sm font-bold text-slate-700">
                {course.classroomCount}
              </strong>
            </div>
            <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-3 py-2">
              <div className="text-[11px] text-slate-500">结课班级</div>
              <strong className="mt-0.5 block text-sm font-bold text-slate-700">
                {completedCount}
              </strong>
            </div>
            <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-3 py-2">
              <div className="text-[11px] text-slate-500">学生人次</div>
              <strong className="mt-0.5 block text-sm font-bold text-slate-700">
                {course.activeStudentCount}
              </strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {footerAction}
          {reportLink}
        </div>
      </article>
    );
  }

  return (
    <article
      className={`tt-course-card relative flex h-full min-w-0 flex-col rounded-[14px] border border-slate-200/90 bg-[#FAFBFD] p-4.5 transition duration-200 hover:border-slate-300 hover:shadow-sm ${menuOpen ? "z-30" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
          {course.courseNo}
        </span>
        <StatusBadge tone="neutral">已归档</StatusBadge>
      </div>

      <div className="mt-2.5 flex items-start gap-2 text-slate-700">
        <BookOpenCheck
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-slate-500"
        />
        <h3 className="text-[15px] font-bold tracking-tight break-words">
          {course.name}
          {course.description?.startsWith("[专业下发]") && (
            <span className="ml-2 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 align-middle text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
              专业下发
            </span>
          )}
        </h3>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {course.term}
        {course.description ? ` · ${course.description}` : ""}
      </p>

      <div className="mt-auto grid grid-cols-3 gap-2 pt-3.5 text-xs tabular-nums">
        <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-2.5 py-2">
          <div className="text-[11px] text-slate-500">课程班级</div>
          <strong className="mt-0.5 block text-sm font-bold text-slate-700">
            {course.classroomCount}
          </strong>
        </div>
        <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-2.5 py-2">
          <div className="text-[11px] text-slate-500">结课班级</div>
          <strong className="mt-0.5 block text-sm font-bold text-slate-700">
            {completedCount}
          </strong>
        </div>
        <div className="rounded-lg border border-slate-200/70 bg-slate-50/90 px-2.5 py-2">
          <div className="text-[11px] text-slate-500">学生人次</div>
          <strong className="mt-0.5 block text-sm font-bold text-slate-700">
            {course.activeStudentCount}
          </strong>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        {footerAction}
        {reportLink}
      </div>
    </article>
  );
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
        aria-label={`归档课程“${course.name}”`}
        className="text-muted-foreground hover:bg-destructive/5 hover:text-destructive inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
        onClick={openDialog}
        title={`归档课程“${course.name}”`}
        type="button"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span className="hidden lg:inline">归档</span>
      </button>

      <EditorDialog
        open={dialogOpen}
        title="确认归档课程"
        busy={isDeleting}
        showCloseButton
        onClose={closeDialog}
      >
        <p className="text-muted-foreground mt-2 text-sm">
          归档后课程仍可在「我的课程」的归档列表查看，名下授课中班级将自动转为「已结课」并停用加入码；历史班级、作业、成绩和其他教学数据会完整保留。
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
                归档中...
              </>
            ) : (
              <>
                <Trash2 aria-hidden="true" className="size-4" strokeWidth={2} />
                确认归档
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
  initialFilters = {
    keyword: "",
    status: initialCourses.some((course) => course.status === "ACTIVE")
      ? "ACTIVE"
      : "",
    term: "",
  },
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
  const onlyActive = courses.every((course) => course.status === "ACTIVE");
  const effectiveStatus =
    COURSE_STATUS_FILTER_ORDER.includes(status as CourseStatus) &&
    !(onlyActive && status === "ARCHIVED")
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
    values: [
      effectiveStatus === "ACTIVE" ? "" : effectiveStatus,
      effectiveTerm,
    ],
  });

  useListFilterUrlSync({
    keyword: keyword.trim(),
    status: effectiveStatus || "ALL",
    term: effectiveTerm,
  });

  function shortcutHref(href: string) {
    return withTeacherReturnOrigin(href, {
      type: "courses",
      keyword: keyword.trim(),
      status: effectiveStatus || "ALL",
      term: effectiveTerm,
    });
  }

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
    setCourses((items) =>
      items.map((c) =>
        c.id === result.id
          ? { ...c, status: "ARCHIVED", activeClassroomCount: 0 }
          : c,
      ),
    );
    setSuccessMessage(`课程“${result.name}”已归档，历史教学数据已保留。`);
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
            {!onlyActive && (
              <SegmentedTabs
                ariaLabel="课程状态"
                items={statusTabs}
                onChange={setStatus}
                size="sm"
                value={effectiveStatus}
              />
            )}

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
            (() => {
              const active = courses.filter((c) => c.status === "ACTIVE");
              const totalClassrooms = active.reduce(
                (sum, item) => sum + item.classroomCount,
                0,
              );
              const totalActiveClassrooms = active.reduce(
                (sum, item) => sum + item.activeClassroomCount,
                0,
              );
              const totalStudents = active.reduce(
                (sum, item) => sum + item.activeStudentCount,
                0,
              );
              const latestCourse =
                visibleCourses.find((c) => c.status === "ACTIVE") ?? null;

              return (
                <div className="tt-split-b">
                  <div className="tt-split-b-main">
                    {visibleCourses.length === 1 ? (
                      <>
                        {visibleCourses.map((course) =>
                          course.status === "ARCHIVED" ? (
                            <ArchivedCourseCard
                              key={course.id}
                              course={course}
                              layout="single"
                            />
                          ) : (
                            <ClickableCard
                              as="article"
                              href={`/teacher/courses/${course.id}`}
                              className="tt-course-card flex min-w-0 flex-col gap-4 rounded-[14px] border border-slate-200/90 bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                              key={course.id}
                            >
                              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-center">
                                <div className="min-w-0 space-y-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Link
                                      className="flex min-w-0 items-center gap-2 rounded text-slate-900 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-slate-900"
                                      href={`/teacher/courses/${course.id}`}
                                    >
                                      <BookOpenCheck
                                        aria-hidden="true"
                                        className="size-4 shrink-0 text-slate-900"
                                      />
                                      <h3 className="text-[17px] font-bold tracking-tight break-words">
                                        {course.name}
                                      </h3>
                                    </Link>
                                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                      {course.courseNo}
                                    </span>
                                    <StatusBadge
                                      tone={COURSE_STATUS_TONES[course.status]}
                                    >
                                      {COURSE_STATUS_LABELS[course.status]}
                                    </StatusBadge>
                                  </div>
                                  <p className="text-xs text-slate-500">
                                    {course.term} 学期
                                    {course.description
                                      ? ` · ${course.description}`
                                      : ""}
                                  </p>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                  <div className="flex items-baseline justify-between rounded-[9px] border border-slate-100 bg-slate-50/90 px-3 py-2">
                                    <span className="text-[11.5px] text-slate-500">
                                      课程班级
                                    </span>
                                    <strong className="text-sm font-bold text-slate-900 tabular-nums">
                                      {course.classroomCount} 个
                                    </strong>
                                  </div>
                                  <div className="flex items-baseline justify-between rounded-[9px] border border-slate-100 bg-slate-50/90 px-3 py-2">
                                    <span className="text-[11.5px] text-slate-500">
                                      开课班级
                                    </span>
                                    <strong className="text-sm font-bold text-slate-900 tabular-nums">
                                      {course.activeClassroomCount} 个
                                    </strong>
                                  </div>
                                  <div className="flex items-baseline justify-between rounded-[9px] border border-slate-100 bg-slate-50/90 px-3 py-2">
                                    <span className="text-[11.5px] text-slate-500">
                                      学生人次
                                    </span>
                                    <strong className="text-sm font-bold text-slate-900 tabular-nums">
                                      {course.activeStudentCount} 人
                                    </strong>
                                  </div>
                                  <div className="flex items-baseline justify-between rounded-[9px] border border-slate-100 bg-slate-50/90 px-3 py-2">
                                    <span className="text-[11.5px] text-slate-500">
                                      所属学期
                                    </span>
                                    <strong className="text-xs font-semibold text-slate-800 tabular-nums">
                                      {course.term}
                                    </strong>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link
                                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
                                    href={shortcutHref(
                                      `/teacher/courses/${course.id}/classrooms`,
                                    )}
                                  >
                                    班级与名单
                                  </Link>
                                  <Link
                                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
                                    href={shortcutHref(
                                      `/teacher/courses/${course.id}/syllabus`,
                                    )}
                                  >
                                    教学大纲
                                  </Link>
                                  <Link
                                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
                                    href={shortcutHref(
                                      courseQuestionWorkbenchHref(course.id),
                                    )}
                                  >
                                    课程题库
                                  </Link>
                                  <Link
                                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
                                    href={shortcutHref(
                                      `/teacher/courses/${course.id}/quality-report`,
                                    )}
                                  >
                                    质量报告
                                  </Link>
                                </div>
                                <div className="flex items-center gap-2">
                                  <CourseDeleteAction
                                    course={course}
                                    onDeleted={handleDeleted}
                                  />
                                  <Link
                                    className="tt-btn"
                                    href={`/teacher/courses/${course.id}`}
                                  >
                                    进入课程
                                    <ArrowUpRight
                                      aria-hidden="true"
                                      className="size-3.5"
                                    />
                                  </Link>
                                </div>
                              </div>
                            </ClickableCard>
                          ),
                        )}
                        {createEntry ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3 text-xs text-slate-500">
                            <div>
                              <strong className="font-semibold text-slate-900">
                                需要开设新课程？
                              </strong>{" "}
                              支持新建课程并上传教学大纲，自动拆解章节与知识点。
                            </div>
                            <div className="shrink-0">{createEntry}</div>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="grid auto-rows-fr gap-3.5 md:grid-cols-2">
                        {visibleCourses.map((course) =>
                          course.status === "ARCHIVED" ? (
                            <ArchivedCourseCard
                              key={course.id}
                              course={course}
                              layout="grid"
                            />
                          ) : (
                            <ClickableCard
                              as="article"
                              href={`/teacher/courses/${course.id}`}
                              className="tt-course-card flex h-full min-w-0 flex-col rounded-[14px] border border-slate-200/90 bg-white p-4.5 transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                              key={course.id}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                  {course.courseNo}
                                </span>
                                <StatusBadge
                                  tone={COURSE_STATUS_TONES[course.status]}
                                >
                                  {COURSE_STATUS_LABELS[course.status]}
                                </StatusBadge>
                              </div>

                              <div className="mt-2.5 flex items-start gap-2">
                                <Link
                                  className="flex min-w-0 items-center gap-2 rounded text-slate-900 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-slate-900"
                                  href={`/teacher/courses/${course.id}`}
                                >
                                  <BookOpenCheck
                                    aria-hidden="true"
                                    className="size-4 shrink-0 text-slate-900"
                                  />
                                  <h3 className="text-[15px] font-bold tracking-tight break-words">
                                    {course.name}
                                    {course.description?.startsWith(
                                      "[专业下发]",
                                    ) && (
                                      <span className="ml-2 inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 align-middle text-[10px] font-bold text-indigo-700 ring-1 ring-indigo-200">
                                        专业下发
                                      </span>
                                    )}
                                  </h3>
                                </Link>
                              </div>
                              <p className="mt-1 text-xs text-slate-500">
                                {course.term}
                                {course.description
                                  ? ` · ${course.description}`
                                  : ""}
                              </p>

                              <div className="mt-auto grid grid-cols-3 gap-2 pt-3.5 text-xs tabular-nums">
                                <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2">
                                  <div className="text-[11px] text-slate-500">
                                    课程班级
                                  </div>
                                  <strong className="mt-0.5 block text-sm font-bold text-slate-900">
                                    {course.classroomCount}
                                  </strong>
                                </div>
                                <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2">
                                  <div className="text-[11px] text-slate-500">
                                    开课班级
                                  </div>
                                  <strong className="mt-0.5 block text-sm font-bold text-slate-900">
                                    {course.activeClassroomCount}
                                  </strong>
                                </div>
                                <div className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2">
                                  <div className="text-[11px] text-slate-500">
                                    学生人次
                                  </div>
                                  <strong className="mt-0.5 block text-sm font-bold text-slate-900">
                                    {course.activeStudentCount}
                                  </strong>
                                </div>
                              </div>

                              <div className="mt-3.5 flex items-center gap-2 border-t border-slate-100 pt-3">
                                <Link
                                  className="tt-btn"
                                  href={`/teacher/courses/${course.id}`}
                                >
                                  进入课程
                                  <ArrowUpRight
                                    aria-hidden="true"
                                    className="size-3.5"
                                  />
                                </Link>
                                <div className="ml-auto">
                                  <CourseDeleteAction
                                    course={course}
                                    onDeleted={handleDeleted}
                                  />
                                </div>
                              </div>
                            </ClickableCard>
                          ),
                        )}
                      </div>
                    )}
                  </div>

                  <aside
                    aria-label="本学期教学概览"
                    className="tt-split-b-side"
                  >
                    <div className="tt-side-card">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-[13.5px] font-bold text-slate-900">
                          本学期教学概览
                        </h2>
                        <span className="text-[11.5px] text-slate-400">
                          {termOptions[0]?.label ?? "当前学期"}
                        </span>
                      </div>
                      <div className="tt-side-kpi-grid">
                        <div className="tt-side-kpi">
                          <div className="tt-side-kpi-num">
                            <AnimatedNumber value={active.length} />
                          </div>
                          <div className="tt-side-kpi-lbl">在授课程</div>
                        </div>
                        <div className="tt-side-kpi">
                          <div className="tt-side-kpi-num">
                            <AnimatedNumber value={totalClassrooms} />
                          </div>
                          <div className="tt-side-kpi-lbl">教学班级</div>
                        </div>
                        <div className="tt-side-kpi">
                          <div className="tt-side-kpi-num">
                            <AnimatedNumber value={totalActiveClassrooms} />
                          </div>
                          <div className="tt-side-kpi-lbl">开课中班级</div>
                        </div>
                        <div className="tt-side-kpi">
                          <div className="tt-side-kpi-num">
                            <AnimatedNumber value={totalStudents} />
                          </div>
                          <div className="tt-side-kpi-lbl">覆盖学生</div>
                        </div>
                      </div>
                    </div>

                    {latestCourse ? (
                      <div className="tt-side-card">
                        <h2 className="text-[13px] font-bold text-slate-900">
                          常用教学直达
                        </h2>
                        <div className="tt-side-list">
                          <Link
                            className="tt-side-list-item"
                            href={shortcutHref(
                              `/teacher/courses/${latestCourse.id}/classrooms`,
                            )}
                          >
                            <span className="truncate">
                              {latestCourse.name} · 班级与名单
                            </span>
                            <span className="shrink-0 font-semibold text-slate-900">
                              前往 →
                            </span>
                          </Link>
                          <Link
                            className="tt-side-list-item"
                            href={shortcutHref(
                              courseQuestionWorkbenchHref(latestCourse.id),
                            )}
                          >
                            <span className="truncate">
                              {latestCourse.name} · 题库管理
                            </span>
                            <span className="shrink-0 font-semibold text-slate-900">
                              前往 →
                            </span>
                          </Link>
                          <Link
                            className="tt-side-list-item"
                            href={shortcutHref(
                              `/teacher/assignments?courseId=${encodeURIComponent(latestCourse.id)}`,
                            )}
                          >
                            <span className="truncate">
                              {latestCourse.name} · 作业管理
                            </span>
                            <span className="shrink-0 font-semibold text-slate-900">
                              前往 →
                            </span>
                          </Link>
                        </div>
                      </div>
                    ) : null}

                    <TeacherAiPromoToast
                      badge="AI 教学助手"
                      ctaLabel="立即体验 →"
                      description="上传形成性评价数据与模板，自动核算课程目标达成度并生成 Word 报告。"
                      href="/teacher/quality-reports/standalone"
                      storageKey="zhixue:teacher-courses-ai-report-toast-dismissed"
                      title="一键生成课程质量报告"
                    />
                  </aside>
                </div>
              );
            })()
          )}
        </>
      )}
    </section>
  );
}
