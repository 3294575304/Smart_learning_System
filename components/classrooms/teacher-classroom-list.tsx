"use client";

import type { ClassroomStatus } from "@prisma/client";
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Link2,
  RotateCcw,
  School,
  Search,
  SearchX,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";

import { ClassroomCourseBindDialog } from "./classroom-course-bind-dialog";
import { ClassroomStatusBadge } from "./classroom-status-badge";
import { CopyJoinCodeButton } from "./copy-join-code-button";
import { DeleteClassroomButton } from "./delete-classroom-button";
import { TeacherClassroomListNavigation } from "./teacher-classroom-list-navigation";

import { EmptyState } from "@/components/dashboard/empty-state";
import type { ListFilterOption } from "@/components/dashboard/list-filter-bar";
import { useListFilterUrlSync } from "@/components/dashboard/use-list-filter-url-sync";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { CLASSROOM_STATUS_LABELS } from "@/services/classrooms/presentation";
import type {
  ClassroomBindableCourseOption,
  TeacherClassroomListItem,
} from "@/services/classrooms/service";
import {
  hasActiveFilterCondition,
  matchesFilterKeyword,
} from "@/lib/list-filter";
import {
  teacherClassroomStatuses,
  type TeacherClassroomFilters,
} from "@/lib/teacher-classroom-list-route";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export const UNBOUND_COURSE_FILTER = "__UNBOUND__";

type ClassroomSortOption =
  "RECENT" | "ACTIVE_FIRST" | "STUDENTS_DESC" | "NAME_ASC";

const PAGE_SIZE = 12;

/** 教师端班级列表不返回归档班级，所以这里只列出实际可能出现的状态。 */
const CLASSROOM_STATUS_OPTIONS = teacherClassroomStatuses.map((value) => ({
  value,
  label: CLASSROOM_STATUS_LABELS[value],
}));

const STATUS_PRIORITY: Record<ClassroomStatus, number> = {
  ACTIVE: 0,
  COMPLETED: 1,
  CLOSED: 2,
  ARCHIVED: 3,
};

/** 判断班级是否处于当前授课中（课程未归档且班级状态为 ACTIVE）。 */
function isClassroomActive(classroom: TeacherClassroomListItem): boolean {
  return (
    classroom.status === "ACTIVE" && classroom.course?.status !== "ARCHIVED"
  );
}

/**
 * 关键词与状态、关联课程之间是「与」关系：任一条件不满足即排除。
 * 抽成纯函数便于直接断言组合筛选行为，不依赖 React 渲染。
 */
export function filterTeacherClassrooms(
  classrooms: TeacherClassroomListItem[],
  filters: TeacherClassroomFilters,
): TeacherClassroomListItem[] {
  const matchesKeyword = (classroom: TeacherClassroomListItem) =>
    matchesFilterKeyword(filters.keyword, [
      classroom.name,
      classroom.description,
      classroom.joinCode,
      classroom.course?.name,
      classroom.course ? "已关联课程" : "未关联课程",
      CLASSROOM_STATUS_LABELS[classroom.status],
    ]);

  return classrooms.filter((classroom) => {
    if (filters.status === "ENDED") {
      if (isClassroomActive(classroom)) return false;
    } else if (filters.status === "ACTIVE") {
      if (!isClassroomActive(classroom)) return false;
    } else if (filters.status && classroom.status !== filters.status) {
      return false;
    }
    if (filters.courseId === UNBOUND_COURSE_FILTER) {
      if (classroom.course !== null) return false;
    } else if (filters.courseId && classroom.course?.id !== filters.courseId) {
      return false;
    }
    return matchesKeyword(classroom);
  });
}

export function sortTeacherClassrooms(
  classrooms: TeacherClassroomListItem[],
  sortBy: ClassroomSortOption,
): TeacherClassroomListItem[] {
  if (sortBy === "RECENT") return classrooms;
  const copy = [...classrooms];
  if (sortBy === "ACTIVE_FIRST") {
    return copy.sort((a, b) => {
      const diff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (diff !== 0) return diff;
      return b.studentCount - a.studentCount;
    });
  }
  if (sortBy === "STUDENTS_DESC") {
    return copy.sort((a, b) => b.studentCount - a.studentCount);
  }
  return copy.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

export function TeacherClassroomList({
  initialClassrooms,
  initialFilters = { keyword: "", status: "", courseId: "" },
  availableCourses = [],
  createEntry,
  emptyAction,
}: {
  initialClassrooms: TeacherClassroomListItem[];
  initialFilters?: TeacherClassroomFilters;
  availableCourses?: ClassroomBindableCourseOption[];
  createEntry?: React.ReactNode;
  emptyAction?: React.ReactNode;
}) {
  const [classrooms, setClassrooms] = useState(initialClassrooms);
  const [keyword, setKeyword] = useState(initialFilters.keyword);
  const [status, setStatus] = useState(initialFilters.status);
  const [courseId, setCourseId] = useState(initialFilters.courseId);
  const [sortBy, setSortBy] = useState<ClassroomSortOption>("RECENT");
  const [page, setPage] = useState(1);
  const [bindingTarget, setBindingTarget] =
    useState<TeacherClassroomListItem | null>(null);
  const [bindNotice, setBindNotice] = useState<string | null>(null);

  useEffect(() => setClassrooms(initialClassrooms), [initialClassrooms]);

  useEffect(() => {
    if (!bindNotice) return;
    const timer = window.setTimeout(() => setBindNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [bindNotice]);

  // 关联课程选项来自当前数据，带学期与归档标记并按最新学期优先排序，避免同名跨学期课程歧义
  const courseOptions = useMemo<ListFilterOption[]>(() => {
    const byId = new Map<
      string,
      { name: string; term: string; archived: boolean }
    >();
    for (const classroom of classrooms) {
      if (classroom.course) {
        byId.set(classroom.course.id, {
          name: classroom.course.name,
          term: classroom.course.term?.trim() ?? "",
          archived: classroom.course.status === "ARCHIVED",
        });
      }
    }
    return [...byId.entries()]
      .sort(([, left], [, right]) => {
        if (left.archived !== right.archived) return left.archived ? 1 : -1;
        if (left.term !== right.term) {
          return right.term.localeCompare(left.term, "zh-CN", {
            numeric: true,
          });
        }
        return left.name.localeCompare(right.name, "zh-CN");
      })
      .map(([value, item]) => ({
        value,
        label: `${item.name}${item.term ? ` · ${item.term}` : ""}${
          item.archived ? "（已归档）" : ""
        }`,
      }));
  }, [classrooms]);

  const hasUnboundClassrooms = useMemo(
    () => classrooms.some((classroom) => classroom.course === null),
    [classrooms],
  );

  const canFilterUnbound = courseOptions.length > 0 && hasUnboundClassrooms;

  const statusCounts = useMemo(() => {
    const active = classrooms.filter(isClassroomActive).length;
    return {
      ALL: classrooms.length,
      ACTIVE: active,
      ENDED: Math.max(0, classrooms.length - active),
    };
  }, [classrooms]);

  const effectiveStatus =
    status === "ENDED" ||
    CLASSROOM_STATUS_OPTIONS.some((option) => option.value === status)
      ? status
      : "";
  const activeTabValue: "ALL" | "ACTIVE" | "ENDED" =
    effectiveStatus === "ACTIVE"
      ? "ACTIVE"
      : effectiveStatus === "ENDED" ||
          effectiveStatus === "COMPLETED" ||
          effectiveStatus === "CLOSED"
        ? "ENDED"
        : "ALL";
  const effectiveCourseId =
    courseId === UNBOUND_COURSE_FILTER
      ? canFilterUnbound
        ? UNBOUND_COURSE_FILTER
        : ""
      : courseOptions.some((option) => option.value === courseId)
        ? courseId
        : "";

  const filteredClassrooms = useMemo(
    () =>
      filterTeacherClassrooms(classrooms, {
        keyword,
        status: effectiveStatus,
        courseId: effectiveCourseId,
      }),
    [classrooms, effectiveCourseId, effectiveStatus, keyword],
  );

  const visibleClassrooms = useMemo(
    () => sortTeacherClassrooms(filteredClassrooms, sortBy),
    [filteredClassrooms, sortBy],
  );

  const totalPages = Math.max(
    1,
    Math.ceil(visibleClassrooms.length / PAGE_SIZE),
  );
  const safePage = Math.min(page, totalPages);
  const pagedClassrooms = useMemo(() => {
    if (visibleClassrooms.length <= PAGE_SIZE) return visibleClassrooms;
    const start = (safePage - 1) * PAGE_SIZE;
    return visibleClassrooms.slice(start, start + PAGE_SIZE);
  }, [visibleClassrooms, safePage]);

  const isFiltered = hasActiveFilterCondition({
    keyword,
    values: [effectiveStatus, effectiveCourseId],
  });

  useListFilterUrlSync({
    keyword: keyword.trim(),
    status: effectiveStatus,
    courseId: effectiveCourseId,
  });

  const conditions = [
    ...(keyword.trim() ? [`关键词「${keyword.trim()}」`] : []),
    ...(effectiveStatus === "ENDED"
      ? ["状态「已结课 / 归档」"]
      : effectiveStatus
        ? [
            `状态「${CLASSROOM_STATUS_LABELS[effectiveStatus as ClassroomStatus]}」`,
          ]
        : []),
    ...(effectiveCourseId === UNBOUND_COURSE_FILTER
      ? ["未关联课程"]
      : effectiveCourseId
        ? [
            `关联课程「${courseOptions.find((option) => option.value === effectiveCourseId)?.label ?? "已失效"}」`,
          ]
        : []),
  ];

  function resetFilters() {
    setKeyword("");
    setStatus("");
    setCourseId("");
    setSortBy("RECENT");
    setPage(1);
  }

  return (
    <section className="space-y-4">
      <TeacherClassroomListNavigation
        filters={{
          keyword,
          status: effectiveStatus,
          courseId: effectiveCourseId,
        }}
      />

      {bindNotice ? (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800"
        >
          {bindNotice}
        </p>
      ) : null}

      {classrooms.length === 0 ? (
        <EmptyState
          action={emptyAction}
          description="创建第一个班级后即可关联课程、导入名单或分享邀请码让学生加入。"
          icon={School}
          title="暂无班级"
        />
      ) : (
        <>
          <div aria-label="班级搜索与筛选" className="tt-fbar">
            <SegmentedTabs
              ariaLabel="班级状态"
              items={[
                { value: "ALL", label: `全部 ${statusCounts.ALL}` },
                { value: "ACTIVE", label: `授课中 ${statusCounts.ACTIVE}` },
                {
                  value: "ENDED",
                  label: `已结课 / 归档 ${statusCounts.ENDED}`,
                },
              ]}
              onChange={(next) => {
                setStatus(next === "ALL" ? "" : next);
                setPage(1);
              }}
              value={activeTabValue}
            />
            <div
              className="tt-search"
              role="search"
              style={{ flex: "1 1 14rem" }}
            >
              <Search
                aria-hidden="true"
                className="size-3.5 shrink-0 text-slate-400"
              />
              <input
                aria-label="搜索班级"
                autoComplete="off"
                maxLength={80}
                onChange={(event) => {
                  setKeyword(event.target.value);
                  setPage(1);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && keyword.length > 0) {
                    event.preventDefault();
                    setKeyword("");
                    setPage(1);
                  }
                }}
                placeholder="搜索班级名称、邀请码或关联课程"
                type="search"
                value={keyword}
              />
              {keyword.length > 0 ? (
                <button
                  aria-label="清除搜索关键词"
                  className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-sky-600"
                  onClick={() => {
                    setKeyword("");
                    setPage(1);
                  }}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            <select
              aria-label="关联课程"
              className="max-w-full sm:max-w-52"
              disabled={courseOptions.length === 0}
              onChange={(event) => {
                setCourseId(event.target.value);
                setPage(1);
              }}
              value={effectiveCourseId}
            >
              <option value="">
                {courseOptions.length === 0 ? "暂无可选课程" : "全部课程"}
              </option>
              {canFilterUnbound ? (
                <option value={UNBOUND_COURSE_FILTER}>未关联课程</option>
              ) : null}
              {courseOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              aria-label="排序方式"
              className="max-w-full sm:max-w-36"
              onChange={(event) => {
                setSortBy(event.target.value as ClassroomSortOption);
                setPage(1);
              }}
              value={sortBy}
            >
              <option value="RECENT">最近创建</option>
              <option value="ACTIVE_FIRST">授课中优先</option>
              <option value="STUDENTS_DESC">人数从多到少</option>
              <option value="NAME_ASC">名称排序</option>
            </select>

            {isFiltered || sortBy !== "RECENT" ? (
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

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
            <span>
              {isFiltered
                ? `筛选出 ${visibleClassrooms.length} / ${classrooms.length} 个班级`
                : `共 ${classrooms.length} 个班级`}
            </span>
            {totalPages > 1 ? (
              <span className="text-xs tabular-nums">
                第 {safePage} / {totalPages} 页
              </span>
            ) : null}
          </div>

          {visibleClassrooms.length === 0 ? (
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
              description={`当前条件：${conditions.join("、")}。可以放宽条件，或清除全部条件查看全部 ${classrooms.length} 个班级。`}
              icon={SearchX}
              title="没有匹配的班级"
            />
          ) : (
            <>
              <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                {pagedClassrooms.map((classroom) => {
                  const isCourseArchived =
                    classroom.course?.status === "ARCHIVED";
                  const effectivelyActive =
                    classroom.status === "ACTIVE" && !isCourseArchived;
                  return (
                    <article
                      className="bg-card relative flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 p-4 transition-colors hover:border-sky-300"
                      key={classroom.id}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <Link
                          className="min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                          href={`/teacher/classrooms/${classroom.id}`}
                          prefetch={true}
                        >
                          <h3 className="truncate font-bold text-slate-900 transition-colors hover:text-slate-700">
                            {classroom.name}
                          </h3>
                          <p className="text-muted-foreground mt-1 line-clamp-2 min-h-[2.5rem] text-xs leading-5">
                            {classroom.description ?? "暂无班级说明"}
                          </p>
                        </Link>
                        {classroom.status === "ACTIVE" && isCourseArchived ? (
                          <span className="inline-flex shrink-0 items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
                            课程已归档
                          </span>
                        ) : (
                          <ClassroomStatusBadge status={classroom.status} />
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          {classroom.course &&
                          classroom.course.status !== "ARCHIVED" ? (
                            <Link
                              href={withTeacherReturnOrigin(
                                `/teacher/courses/${classroom.course.id}`,
                                { type: "classrooms" },
                              )}
                              className="inline-flex max-w-full min-w-0 items-center gap-1.5 font-medium text-slate-700 transition-colors hover:text-slate-950 hover:underline"
                              title={`进入课程：${classroom.course.name}`}
                            >
                              <BookOpen
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-slate-500"
                              />
                              <span className="truncate">
                                {classroom.course.name}
                              </span>
                            </Link>
                          ) : classroom.course?.status === "ARCHIVED" ? (
                            <span className="inline-flex max-w-full min-w-0 items-center gap-1.5 text-slate-500">
                              <BookOpen
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-slate-400"
                              />
                              <span className="truncate">
                                {classroom.course.name}（已归档）
                              </span>
                            </span>
                          ) : (
                            <>
                              <span className="inline-flex shrink-0 items-center text-slate-500">
                                未关联课程
                              </span>
                              {classroom.status === "ACTIVE" ? (
                                <button
                                  type="button"
                                  onClick={() => setBindingTarget(classroom)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 transition-colors hover:border-amber-400 hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                                >
                                  <Link2
                                    aria-hidden="true"
                                    className="size-3"
                                  />
                                  去关联
                                </button>
                              ) : null}
                            </>
                          )}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 text-slate-500 tabular-nums">
                          <Users
                            aria-hidden="true"
                            className="size-3.5 text-slate-400"
                          />
                          {classroom.studentCount} 名学生
                        </span>
                      </div>

                      <div className="mt-3 mb-3">
                        {effectivelyActive ? (
                          <CopyJoinCodeButton
                            variant="bar"
                            joinCode={classroom.joinCode}
                          />
                        ) : (
                          <div className="flex w-full items-center justify-between rounded-md border border-slate-200/70 bg-slate-50/70 px-2.5 py-1.5 text-xs text-slate-400">
                            <span>
                              {isCourseArchived
                                ? "原课程已归档，已停止入班"
                                : "已停止新学生加入"}
                            </span>
                            <span>历史记录保留</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Link
                            href={`/teacher/classrooms/${classroom.id}`}
                            prefetch={true}
                            className="tt-btn inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold"
                          >
                            进入班级
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </Link>
                          <Link
                            href={`/teacher/classrooms/${classroom.id}#classroom-roster`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <Users aria-hidden="true" className="size-3" />
                            名单
                          </Link>
                          <Link
                            href={withTeacherReturnOrigin(
                              `/teacher/assignments?${new URLSearchParams({
                                classroomId: classroom.id,
                                section: effectivelyActive
                                  ? "CURRENT"
                                  : "HISTORY",
                                ...(classroom.course && !isCourseArchived
                                  ? { courseId: classroom.course.id }
                                  : {}),
                              }).toString()}`,
                              { type: "classrooms" },
                            )}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-800"
                          >
                            <ClipboardList
                              aria-hidden="true"
                              className="size-3"
                            />
                            作业
                          </Link>
                        </div>
                        <DeleteClassroomButton
                          classroomId={classroom.id}
                          classroomName={classroom.name}
                          compact
                          onDeleted={(id) =>
                            setClassrooms((rows) =>
                              rows.filter((row) => row.id !== id),
                            )
                          }
                        />
                      </div>
                    </article>
                  );
                })}
                {createEntry && safePage === totalPages ? (
                  <React.Fragment key="create-entry">
                    {createEntry}
                  </React.Fragment>
                ) : null}
              </div>

              {totalPages > 1 ? (
                <nav
                  aria-label="班级分页"
                  className="flex items-center justify-end gap-2 pt-1"
                >
                  <button
                    type="button"
                    className="tt-btn-line"
                    disabled={safePage <= 1}
                    onClick={() =>
                      setPage((current) => Math.max(1, current - 1))
                    }
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                    上一页
                  </button>
                  <span className="px-2 text-xs text-slate-600 tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="tt-btn-line"
                    disabled={safePage >= totalPages}
                    onClick={() =>
                      setPage((current) => Math.min(totalPages, current + 1))
                    }
                  >
                    下一页
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </>
      )}

      {bindingTarget ? (
        <ClassroomCourseBindDialog
          open
          classroomId={bindingTarget.id}
          classroomName={bindingTarget.name}
          currentCourseId={bindingTarget.course?.id ?? null}
          courses={availableCourses}
          onClose={() => setBindingTarget(null)}
          onBound={(boundCourse) => {
            const targetId = bindingTarget.id;
            const targetName = bindingTarget.name;
            setClassrooms((rows) =>
              rows.map((row) =>
                row.id === targetId ? { ...row, course: boundCourse } : row,
              ),
            );
            setBindNotice(
              boundCourse
                ? `已将班级「${targetName}」关联到课程「${boundCourse.name}」。`
                : `已解除班级「${targetName}」的课程关联。`,
            );
          }}
        />
      ) : null}
    </section>
  );
}
