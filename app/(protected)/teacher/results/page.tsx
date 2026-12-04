import { Role } from "@prisma/client";
import { BarChart3, BookOpenCheck } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { TeacherResultsFilters } from "@/components/assignment-results/overview-filters";
import { TeacherCourseAnalyticsView } from "@/components/courses/teacher-course-analytics";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherCourseAnalytics } from "@/services/course-analytics/service";
import {
  teacherResultsOverviewQuerySchema,
  type TeacherResultsOverviewQuery,
} from "@/services/assignment-results/schemas";
import { listTeacherResultsOverview } from "@/services/assignment-results/service";
import { getTeacherReportingScope } from "@/services/assignment-results/scope";
import { listTeacherCourses } from "@/services/courses/service";
import { getTeacherWorkbenchPreferences } from "@/services/dashboard/teacher-settings";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function TeacherResultsPage({ searchParams }: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const filters = teacherResultsOverviewQuerySchema
    .pick({ courseId: true, classroomId: true, section: true })
    .safeParse({
      courseId: firstValue(rawQuery.courseId),
      classroomId: firstValue(rawQuery.classroomId),
      section: rawQuery.section,
    });
  if (!filters.success) notFound();
  const now = new Date();
  const [courses, preferences] = await Promise.all([
    listTeacherCourses(teacher.id),
    getTeacherWorkbenchPreferences(teacher.id),
  ]);
  // 从左侧目录进入（没有显式课程/班级参数）时，默认带入「教师工作台」绑定的默认课程；
  // 显式选择「全部课程」（courseId=）或指定班级时保持原行为，不覆盖用户选择。
  const defaultCourseId =
    rawQuery.courseId === undefined && rawQuery.classroomId === undefined
      ? (courses.find((course) => course.id === preferences.defaultCourseId)
          ?.id ?? undefined)
      : undefined;
  // 左侧导航直接进入（地址没有显式课程）时不显示「返回课程管理」，避免给出不存在的上级入口；
  // 从课程工作台跳进来（?courseId=...）才展示。
  const enteredFromCourse = Boolean(firstValue(rawQuery.courseId));
  const parsedQuery: TeacherResultsOverviewQuery = {
    ...filters.data,
    courseId: filters.data.courseId ?? defaultCourseId,
    page: 1,
    pageSize: 5,
  };
  const classrooms = await getTeacherReportingScope(
    teacher.id,
    parsedQuery,
    now,
  ).catch((error: unknown) => {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  });
  const selectedCourse = parsedQuery.courseId
    ? (courses.find((course) => course.id === parsedQuery.courseId) ?? null)
    : null;
  if (parsedQuery.courseId && !selectedCourse) notFound();
  const selectedClassroom = parsedQuery.classroomId
    ? (classrooms.find(
        (classroom) => classroom.id === parsedQuery.classroomId,
      ) ?? null)
    : null;
  if (parsedQuery.classroomId && !selectedClassroom) notFound();
  const classroomId = parsedQuery.classroomId;
  const query: TeacherResultsOverviewQuery = { ...parsedQuery, classroomId };
  const [recentResults, analytics] = await Promise.all([
    selectedCourse
      ? listTeacherResultsOverview(teacher.id, query, now, true)
      : Promise.resolve(null),
    selectedCourse
      ? getTeacherCourseAnalytics(teacher.id, selectedCourse.id, classroomId, {
          section: query.section,
          now,
        })
      : Promise.resolve(null),
  ]);

  return (
    <section className="w-full min-w-0 space-y-5">
      <header className="tt-phead flex-wrap">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="tt-h1">学情分析</h1>
          <p className="tt-sub">
            {selectedCourse
              ? `${selectedCourse.name} · ${selectedCourse.courseNo} · ${selectedCourse.term}${classroomId && selectedClassroom ? ` · ${selectedClassroom.name}` : " · 当前范围的全部班级"}`
              : "选择课程和班级查看学习证据、作业与考试表现。"}
            {selectedClassroom && !selectedClassroom.courseId
              ? " 当前班级未关联课程。"
              : ""}
          </p>
        </div>
        {returnOrigin ? (
          <div className="tt-phead-act">
            <TeacherBackLink href={returnOrigin.href}>
              {returnOrigin.label}
            </TeacherBackLink>
          </div>
        ) : selectedCourse && enteredFromCourse ? (
          <div className="tt-phead-act">
            <TeacherBackLink
              href={withClassroomQuery(
                `/teacher/courses/${selectedCourse.id}`,
                classroomId,
              )}
            >
              返回课程详情
            </TeacherBackLink>
          </div>
        ) : null}
      </header>
      {courses.length > 0 ? (
        <>
          <TeacherResultsFilters
            key={JSON.stringify(query)}
            courses={courses}
            classrooms={classrooms}
            query={query}
            scopeChanged={rawQuery.scopeChanged === "1"}
          />
          {analytics ? (
            <TeacherCourseAnalyticsView
              data={analytics}
              classroomId={classroomId}
              recentAssignments={recentResults?.items ?? []}
            />
          ) : (
            <EmptyState
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {courses.slice(0, 3).map((course, index) => (
                    <Link
                      key={course.id}
                      className={index === 0 ? "tt-btn" : "tt-btn-line"}
                      href={`/teacher/results?${new URLSearchParams({
                        courseId: course.id,
                        section: query.section,
                      }).toString()}`}
                    >
                      查看「{course.name}」
                    </Link>
                  ))}
                </div>
              }
              description="学情分析按课程维度汇总作业与考试表现、成绩走势及章节掌握度。请在上方选择课程，或直接点击下方快捷入口进入。"
              icon={BarChart3}
              title="请选择一门课程查看学情分析"
            />
          )}
        </>
      ) : (
        <EmptyState
          action={
            <Link className="tt-btn" href="/teacher/courses">
              进入课程管理
            </Link>
          }
          description="先创建或关联一门课程及班级后，即可在此查看学习证据、作业与考试表现。"
          icon={BookOpenCheck}
          title="暂无可分析课程"
        />
      )}
    </section>
  );
}
