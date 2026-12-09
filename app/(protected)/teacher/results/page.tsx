import { Role } from "@prisma/client";
import { BookOpenCheck } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";

import { TeacherResultsFilters } from "@/components/assignment-results/overview-filters";
import { TeacherCourseAnalyticsView } from "@/components/courses/teacher-course-analytics";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { TEACHER_WORKBENCH_COURSE_COOKIE } from "@/lib/teacher-workbench-course";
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
  const workbenchCourseId = (await cookies()).get(
    TEACHER_WORKBENCH_COURSE_COOKIE,
  )?.value;
  const defaultCourseId =
    preferences.courses.find((course) => course.id === workbenchCourseId)?.id ??
    preferences.defaultCourseId ??
    preferences.courses[0]?.id ??
    courses[0]?.id;
  const enteredFromCourse = Boolean(firstValue(rawQuery.courseId));
  const parsedQuery: TeacherResultsOverviewQuery = {
    ...filters.data,
    courseId: filters.data.courseId,
    page: 1,
    pageSize: 5,
  };
  if (!parsedQuery.classroomId) parsedQuery.courseId ??= defaultCourseId;
  const classrooms = await getTeacherReportingScope(
    teacher.id,
    parsedQuery,
    now,
  ).catch((error: unknown) => {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  });
  const selectedClassroom = parsedQuery.classroomId
    ? (classrooms.find(
        (classroom) => classroom.id === parsedQuery.classroomId,
      ) ?? null)
    : null;
  if (parsedQuery.classroomId && !selectedClassroom) notFound();
  const courseId =
    parsedQuery.courseId ?? selectedClassroom?.courseId ?? undefined;
  const selectedCourse = courses.find((course) => course.id === courseId);
  if (courseId && !selectedCourse) notFound();
  const classroomId = parsedQuery.classroomId;
  const query: TeacherResultsOverviewQuery = { ...parsedQuery, courseId };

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
            <TeacherBackLink href={`/teacher/courses/${selectedCourse.id}`}>
              返回课程管理
            </TeacherBackLink>
          </div>
        ) : null}
      </header>
      {courses.length > 0 ? (
        <>
          <TeacherResultsFilters
            courses={courses}
            classrooms={classrooms}
            query={query}
            scopeChanged={rawQuery.scopeChanged === "1"}
          />
          {selectedCourse ? (
            <Suspense
              key={JSON.stringify(query)}
              fallback={
                <p role="status" className="tt-sub">
                  正在加载学情数据…
                </p>
              }
            >
              <TeacherResultsContent
                teacherId={teacher.id}
                courseId={selectedCourse.id}
                query={query}
                now={now}
              />
            </Suspense>
          ) : (
            <EmptyState
              icon={BookOpenCheck}
              title="当前班级未关联课程"
              description="选择课程后可查看对应班级的学情。"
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

async function TeacherResultsContent({
  teacherId,
  courseId,
  query,
  now,
}: {
  teacherId: string;
  courseId: string;
  query: TeacherResultsOverviewQuery;
  now: Date;
}) {
  const [recentResults, analytics] = await Promise.all([
    listTeacherResultsOverview(teacherId, query, now, true),
    getTeacherCourseAnalytics(teacherId, courseId, query.classroomId, {
      section: query.section,
      now,
    }),
  ]);

  return (
    <TeacherCourseAnalyticsView
      data={analytics}
      classroomId={query.classroomId}
      recentAssignments={recentResults.items}
    />
  );
}
