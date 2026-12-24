import { Plus, SearchX, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listTeacherCourses } from "@/services/courses/service";
import { listTeacherStudentAssignments } from "@/services/assignments/student-service";
import {
  studentListHref,
  type TeacherStudentQuery,
} from "@/services/assignments/student-query";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import { StudentAssignmentFilters } from "./student-filters";
import { AssignmentManagementTabs } from "./management-tabs";

export async function TeacherStudentAssignmentsView({
  teacherId,
  query,
  notice,
  analyticsBackHref,
}: {
  analyticsBackHref?: string;
  teacherId: string;
  query: TeacherStudentQuery;
  notice: boolean;
}) {
  const [result, courses] = await Promise.all([
    listTeacherStudentAssignments(teacherId, query).catch((error: unknown) => {
      if (error instanceof ResourceNotFoundError) notFound();
      throw error;
    }),
    listTeacherCourses(teacherId),
  ]);
  const selectedClassroom = query.classroomId
    ? (result.classrooms.find((item) => item.id === query.classroomId) ?? null)
    : null;
  const effectiveCourseId =
    query.courseId ?? selectedClassroom?.courseId ?? undefined;
  const selectedCourse = effectiveCourseId
    ? (courses.find((course) => course.id === effectiveCourseId) ?? null)
    : null;
  const hasKeywordFilter = Boolean(query.studentKeyword.trim());
  const hasFilters = Boolean(
    query.courseId || query.classroomId || query.studentKeyword,
  );
  const showFilters = hasFilters || result.pagination.total > 0;
  const resetHref = studentListHref(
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
  const detailHref = (
    studentId: string,
    classroomId: string,
    submissionFilter = query.submissionFilter,
  ) => {
    const params = new URLSearchParams({
      classroomId,
      section: query.section,
      submissionFilter,
      returnTo: studentListHref(query),
    });
    if (query.courseId) params.set("courseId", query.courseId);
    return `/teacher/assignments/students/${studentId}?${params}`;
  };
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <>
            <Link
              className="tt-btn-cta flex items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-800"
              href="/teacher/assignments/new"
            >
              <Plus className="h-4 w-4" />
              创建作业
            </Link>
            <TeacherBackLink href="/teacher/assignments" prefetch>
              返回作业工作台
            </TeacherBackLink>
            {analyticsBackHref && (
              <TeacherBackLink href={analyticsBackHref}>
                返回学情分析
              </TeacherBackLink>
            )}
          </>
        }
        description="按姓名或学号查询学生作业。"
        title="作业管理"
      />
      <AssignmentManagementTabs
        view="STUDENTS"
        section={query.section}
        courseId={query.courseId}
        classroomId={query.classroomId}
      />
      {showFilters ? (
        <>
          <StudentAssignmentFilters
            key={JSON.stringify(query)}
            classrooms={result.classrooms}
            courses={courses.map((course) => ({
              id: course.id,
              name: course.name,
              term: course.term,
            }))}
            notice={notice}
            query={query}
          />
          <p className="text-sm text-slate-500">
            共 {result.pagination.total} 条记录 · 包含当前及历史已开放作业
          </p>
        </>
      ) : null}
      {result.items.length === 0 ? (
        hasKeywordFilter ? (
          <EmptyState
            action={
              <Link className="tt-btn-line" href={resetHref}>
                清除筛选条件
              </Link>
            }
            description="当前筛选条件下未找到匹配学生，可调整姓名/学号或一键清空查看全部。"
            icon={SearchX}
            title="没有符合条件的学生记录"
          />
        ) : selectedClassroom ? (
          <EmptyState
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  className="tt-btn"
                  href={`/teacher/classrooms/${selectedClassroom.id}#classroom-roster`}
                >
                  管理班级名单
                </Link>
                <Link className="tt-btn-line" href={resetHref}>
                  查看全部学生
                </Link>
              </div>
            }
            description="该班级目前尚未有在读学生加入，前往班级导入名单或分享邀请码后，即可在此跟踪每位学生的作答进度。"
            icon={Users}
            title={`「${selectedClassroom.name}」暂无在读学生`}
          />
        ) : selectedCourse ? (
          <EmptyState
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link
                  className="tt-btn"
                  href={`/teacher/courses/${selectedCourse.id}`}
                >
                  前往课程管理
                </Link>
                <Link className="tt-btn-line" href={resetHref}>
                  查看全部学生
                </Link>
              </div>
            }
            description="该课程下的教学班目前尚未有在读学生，前往课程管理班级与学生名单后可在此查询。"
            icon={Users}
            title={`「${selectedCourse.name}」暂无在读学生`}
          />
        ) : (
          <EmptyState
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Link className="tt-btn" href="/teacher/classrooms">
                  前往班级管理
                </Link>
                <Link className="tt-btn-line" href="/teacher/assignments/new">
                  创建作业
                </Link>
              </div>
            }
            description="当教学班有学生加入并开放作业后，可在此按姓名或学号查询提交与批改进度。"
            icon={Users}
            title="暂无学生作业记录"
          />
        )
      ) : (
        <div className="bg-card overflow-x-auto rounded-xl border border-slate-200">
          <table className="tt-sticky-table w-full min-w-[850px] text-left text-sm">
            <thead className="border-b bg-slate-50">
              <tr>
                {[
                  "学号",
                  "姓名",
                  "教学班",
                  "已交 / 应交",
                  "逾期未交",
                  "待批改",
                  "操作",
                ].map((label) => (
                  <th key={label} className="px-4 py-3 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.items.map((item) => (
                <tr
                  key={`${item.classroomId}:${item.studentId}`}
                  className="border-b last:border-0"
                >
                  <td className="px-4 py-4 tabular-nums">
                    {item.studentNo ?? "—"}
                  </td>
                  <td className="px-4 py-4">
                    <a
                      className="font-medium text-sky-700"
                      href={detailHref(item.studentId, item.classroomId)}
                    >
                      {item.name}
                    </a>
                    {!item.active && (
                      <span className="ml-2 rounded bg-slate-100 px-2 py-1 text-xs text-slate-500">
                        历史成员
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">{item.classroomName}</td>
                  <td className="px-4 py-4">
                    {item.active && item.expected
                      ? `${item.submitted} / ${item.expected}`
                      : "—"}
                    {!item.active && (
                      <span className="block text-xs text-slate-500">
                        已交 {item.submitted} 份
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {item.active ? (
                      <a
                        className="text-sky-700"
                        href={detailHref(
                          item.studentId,
                          item.classroomId,
                          "OVERDUE",
                        )}
                      >
                        {item.overdue} 份
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {item.active ? (
                      <a
                        className="text-sky-700"
                        href={detailHref(
                          item.studentId,
                          item.classroomId,
                          "PENDING_REVIEW",
                        )}
                      >
                        {item.pending} 份
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <a
                      className="inline-flex h-10 items-center rounded-lg border px-3 text-sky-700"
                      href={detailHref(item.studentId, item.classroomId)}
                    >
                      查看作业
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PageIndex
        nativeNavigation
        ariaLabel="学生作业分页"
        page={query.page}
        totalPages={result.pagination.totalPages}
        hrefForPage={(page) => studentListHref(query, page)}
      />
    </section>
  );
}
