"use client";

import {
  AlertTriangle,
  Eye,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  UserSearch,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState, useTransition } from "react";
import { EmptyState } from "@/components/dashboard/empty-state";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { ExamManagementTabs } from "@/components/exams/management-tabs";
import { ExamTypeBadge } from "@/components/exams/exam-type-badge";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { workspaceNavigationEvent } from "@/lib/workspace-navigation-feedback";
import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import type { TeacherExamStudentQuery } from "@/services/exams/schemas";
import type {
  StudentExamAttendanceStatus,
  TeacherStudentExamQueryResult,
} from "@/services/exams/student-query";

const ATTENDANCE_META: Record<
  StudentExamAttendanceStatus,
  { label: string; tone: StatusTone }
> = {
  SUBMITTED: { label: "已交卷", tone: "success" },
  PENDING_GRADE: { label: "待批改", tone: "warning" },
  IN_PROGRESS: { label: "作答中", tone: "info" },
  ABSENT: { label: "缺考", tone: "ended" },
};

function buildStudentExamHref(
  query: Partial<TeacherExamStudentQuery>,
): string {
  const params = new URLSearchParams({ view: "STUDENTS" });
  if (query.keyword?.trim()) params.set("keyword", query.keyword.trim());
  if (query.courseId) params.set("courseId", query.courseId);
  if (query.classroomId) params.set("classroomId", query.classroomId);
  if (query.status && query.status !== "ALL")
    params.set("status", query.status);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `/teacher/exams?${params.toString()}`;
}

function formatScore(score: number | null): string {
  if (score === null) return "—";
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

export function TeacherStudentExamQueryView({
  query,
  result,
  currentCount,
  historyCount,
}: {
  query: TeacherExamStudentQuery;
  result: TeacherStudentExamQueryResult;
  currentCount: number;
  historyCount: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [keyword, setKeyword] = useState(query.keyword ?? "");

  useEffect(() => {
    setKeyword(query.keyword ?? "");
  }, [query.keyword]);

  const visibleClassrooms = result.classrooms.filter(
    (item) => !query.courseId || item.courseId === query.courseId,
  );
  const hasFilters = Boolean(
    keyword.trim() ||
    query.keyword ||
    query.courseId ||
    query.classroomId ||
    query.status !== "ALL",
  );
  const currentHref = buildStudentExamHref(query);

  function navigate(overrides: Partial<TeacherExamStudentQuery>) {
    const nextCourseId =
      overrides.courseId !== undefined ? overrides.courseId : query.courseId;
    let nextClassroomId =
      overrides.classroomId !== undefined
        ? overrides.classroomId
        : query.classroomId;

    if (overrides.courseId !== undefined && nextClassroomId) {
      const selected = result.classrooms.find(
        (item) => item.id === nextClassroomId,
      );
      if (selected && nextCourseId && selected.courseId !== nextCourseId) {
        nextClassroomId = undefined;
      }
    }

    const href = buildStudentExamHref({
      keyword: overrides.keyword !== undefined ? overrides.keyword : keyword,
      courseId: nextCourseId,
      classroomId: nextClassroomId,
      status: overrides.status !== undefined ? overrides.status : query.status,
      page: overrides.page ?? 1,
    });
    window.dispatchEvent(
      new CustomEvent(workspaceNavigationEvent, { detail: href }),
    );
    startTransition(() => {
      router.replace(href, { scroll: false });
    });
  }

  function clearKeyword() {
    setKeyword("");
    if (query.keyword) navigate({ keyword: "" });
  }

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="考试管理"
        description="按学生维度跨场次查询历次考试成绩、缺考记录与切屏预警。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              prefetch={false}
              className="tt-btn-cta"
              href="/teacher/exams/new"
            >
              <Plus aria-hidden="true" className="size-4" />
              新建考试
            </Link>
            <TeacherBackLink href="/teacher/exams">
              返回考试工作台
            </TeacherBackLink>
          </div>
        }
      />

      <ExamManagementTabs
        view="STUDENTS"
        section="CURRENT"
        courseId={query.courseId}
        classroomId={query.classroomId}
        currentCount={currentCount}
        historyCount={historyCount}
      />

      <form
        aria-label="学生考试查询筛选"
        className="tt-fbar"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ keyword: keyword.trim(), page: 1 });
        }}
      >
        <div className="tt-search" role="search" style={{ flex: "1 1 16rem" }}>
          <Search
            aria-hidden="true"
            className="size-3.5 shrink-0 text-slate-400"
          />
          <input
            aria-label="搜索学生姓名、学号或考试名称"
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
            placeholder="搜索学生姓名、学号或考试名称"
            type="search"
            value={keyword}
          />
          {keyword.length > 0 ? (
            <button
              aria-label="清除搜索关键词"
              className="shrink-0 rounded p-0.5 text-slate-400 hover:text-slate-700"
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
            disabled={result.courses.length === 0 && !query.courseId}
            name="courseId"
            onChange={(event) =>
              navigate({
                courseId: event.target.value || undefined,
                page: 1,
              })
            }
            value={query.courseId ?? ""}
          >
            <option value="">
              {result.courses.length === 0 ? "暂无可选课程" : "全部课程"}
            </option>
            {result.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name} · {course.term}
                {course.status === "ARCHIVED" ? "（已归档）" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="max-w-full min-w-0">
          <span className="sr-only">班级</span>
          <select
            className="max-w-full sm:max-w-48"
            disabled={visibleClassrooms.length === 0 && !query.classroomId}
            name="classroomId"
            onChange={(event) =>
              navigate({
                classroomId: event.target.value || undefined,
                page: 1,
              })
            }
            value={query.classroomId ?? ""}
          >
            <option value="">
              {visibleClassrooms.length === 0
                ? query.courseId
                  ? "该课程暂无班级"
                  : "暂无可选班级"
                : "全部班级"}
            </option>
            {visibleClassrooms.map((classroom) => (
              <option key={classroom.id} value={classroom.id}>
                {classroom.name}
                {classroom.status !== "ACTIVE" ? "（已结课）" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="max-w-full min-w-0">
          <span className="sr-only">参考状态</span>
          <select
            className="max-w-full sm:max-w-40"
            name="status"
            onChange={(event) =>
              navigate({
                status: event.target.value as TeacherExamStudentQuery["status"],
                page: 1,
              })
            }
            value={query.status}
          >
            <option value="ALL">全部参考状态</option>
            <option value="SUBMITTED">已交卷</option>
            <option value="PENDING_GRADE">待批改</option>
            <option value="ABSENT">缺考</option>
            <option value="SWITCH_ALERT">切屏超限</option>
          </select>
        </label>

        {hasFilters ? (
          <button
            className="tt-btn-ghost shrink-0"
            onClick={() => {
              setKeyword("");
              navigate({
                keyword: "",
                courseId: undefined,
                classroomId: undefined,
                status: "ALL",
                page: 1,
              });
            }}
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            重置
          </button>
        ) : null}
      </form>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-xl font-bold text-slate-900 tabular-nums">
            <AnimatedNumber value={result.summary.total} />
          </div>
          <div className="mt-0.5 text-xs text-slate-500">匹配考试记录</div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-xl font-bold text-emerald-700 tabular-nums">
            <AnimatedNumber value={result.summary.submittedCount} />
          </div>
          <div className="mt-0.5 text-xs text-slate-500">已交卷</div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="text-xl font-bold text-slate-600 tabular-nums">
            <AnimatedNumber value={result.summary.absentCount} />
          </div>
          <div className="mt-0.5 text-xs text-slate-500">缺考记录</div>
        </div>
        <div className="rounded-xl border border-slate-200/90 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div
            className={`text-xl font-bold tabular-nums ${
              result.summary.switchAlertCount > 0
                ? "text-rose-700"
                : "text-slate-900"
            }`}
          >
            <AnimatedNumber value={result.summary.switchAlertCount} />
          </div>
          <div className="mt-0.5 text-xs text-slate-500">切屏超限预警</div>
        </div>
      </div>

      <div
        className={`transition-opacity duration-150 ${
          isPending ? "opacity-65" : "opacity-100"
        }`}
      >
        {result.items.length > 0 ? (
          <div className="space-y-3">
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <table className="w-full min-w-[780px] text-left text-sm">
                <caption className="sr-only">学生考试明细列表</caption>
                <thead className="border-b border-slate-200/80 bg-slate-50/90 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3" scope="col">
                      学生
                    </th>
                    <th className="px-4 py-3" scope="col">
                      班级
                    </th>
                    <th className="px-4 py-3" scope="col">
                      考试名称与类型
                    </th>
                    <th className="px-4 py-3" scope="col">
                      参考状态
                    </th>
                    <th className="px-4 py-3" scope="col">
                      得分 / 满分
                    </th>
                    <th className="px-4 py-3" scope="col">
                      成绩公布
                    </th>
                    <th className="px-4 py-3" scope="col">
                      切屏记录
                    </th>
                    <th className="px-4 py-3 text-right" scope="col">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {result.items.map((row) => {
                    const attendance = ATTENDANCE_META[row.attendanceStatus];
                    return (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">
                            {row.studentName}
                          </div>
                          {row.studentNo ? (
                            <div className="text-xs text-slate-500 tabular-nums">
                              {row.studentNo}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{row.classroomName}</div>
                          <div className="text-xs text-slate-400">
                            {row.courseName}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {row.examTitle}
                          </div>
                          <div className="mt-1">
                            <ExamTypeBadge type={row.examType} />
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge tone={attendance.tone}>
                            {attendance.label}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          {row.attendanceStatus === "PENDING_GRADE" ? (
                            <span className="text-xs font-medium text-amber-700">
                              待评阅
                            </span>
                          ) : (
                            <>
                              <span className="font-semibold text-slate-900">
                                {formatScore(row.score)}
                              </span>
                              {row.maxScore !== null ? (
                                <span className="text-xs text-slate-400">
                                  {" "}
                                  / {formatScore(row.maxScore)}
                                </span>
                              ) : null}
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {row.published ? (
                            <span className="font-semibold text-emerald-700">
                              已公布
                            </span>
                          ) : (
                            <span className="text-slate-400">未公布</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums">
                          {row.switchAlert ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-700">
                              <AlertTriangle
                                aria-hidden="true"
                                className="size-3"
                              />
                              {row.switchCount} 次（超限）
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              {row.switchCount} 次
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {row.submissionId ? (
                            <Link
                              prefetch={false}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                              href={personalWorkHref(
                                row.assignmentId,
                                row.submissionId,
                                currentHref,
                                "ALL",
                                row.examId,
                              )}
                            >
                              <Eye aria-hidden="true" className="size-3.5" />
                              {row.attendanceStatus === "PENDING_GRADE"
                                ? "去批改"
                                : "查看答卷"}
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-400">
                              暂无答卷
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {result.totalPages > 1 ? (
              <PageIndex
                ariaLabel="学生考试记录分页"
                page={result.page}
                totalPages={result.totalPages}
                summary={`共 ${result.total} 条记录`}
                hrefForPage={(nextPage) =>
                  buildStudentExamHref({ ...query, page: nextPage })
                }
              />
            ) : null}
          </div>
        ) : hasFilters ? (
          <EmptyState
            title="没有符合条件的学生考试记录"
            description="可调整搜索词、课程、班级或参考状态，或点击重置查看全部记录。"
            icon={SearchX}
            action={
              <button
                className="tt-btn-line"
                onClick={() => {
                  setKeyword("");
                  navigate({
                    keyword: "",
                    courseId: undefined,
                    classroomId: undefined,
                    status: "ALL",
                    page: 1,
                  });
                }}
                type="button"
              >
                清除筛选条件
              </button>
            }
          />
        ) : (
          <EmptyState
            title="暂无学生考试记录"
            description="考试开考并产生学生作答或考勤记录后，可在此按学生维度跨场次查询成绩与切屏情况。"
            icon={UserSearch}
            action={
              <Link
                prefetch={false}
                className="tt-btn-line"
                href="/teacher/exams?section=CURRENT"
              >
                返回当前考试
              </Link>
            }
          />
        )}
      </div>
    </section>
  );
}
