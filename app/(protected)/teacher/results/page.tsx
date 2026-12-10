import { Role } from "@prisma/client";
import { BookOpenCheck, Sparkles } from "lucide-react";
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
                courseName={selectedCourse.name}
                classroomCount={classrooms.length}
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
  courseName,
  classroomCount,
  query,
  now,
}: {
  teacherId: string;
  courseId: string;
  courseName: string;
  classroomCount: number;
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

  const assignmentCount = recentResults.items.length;

  return (
    <div className="tt-split-b">
      <div className="tt-split-b-main">
        <TeacherCourseAnalyticsView
          data={analytics}
          classroomId={query.classroomId}
          recentAssignments={recentResults.items}
        />
      </div>

      <aside aria-label="学情诊断与快捷操作" className="tt-split-b-side">
        <div className="tt-side-card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-bold text-slate-900">
              当前分析范围
            </h2>
            <span className="max-w-[130px] truncate text-[11.5px] text-slate-400">
              {courseName}
            </span>
          </div>
          <div className="tt-side-kpi-grid">
            <div className="tt-side-kpi">
              <div className="tt-side-kpi-num">{classroomCount}</div>
              <div className="tt-side-kpi-lbl">可选教学班</div>
            </div>
            <div className="tt-side-kpi">
              <div className="tt-side-kpi-num">{assignmentCount}</div>
              <div className="tt-side-kpi-lbl">近期统计作业</div>
            </div>
          </div>
        </div>

        <div className="tt-side-card">
          <h2 className="text-[13px] font-bold text-slate-900">
            教学跟进快捷入口
          </h2>
          <div className="tt-side-list">
            <Link
              className="tt-side-list-item"
              href={`/teacher/questions/ai?courseId=${encodeURIComponent(courseId)}`}
            >
              <span>针对薄弱知识点 AI 出题</span>
              <span className="font-semibold text-slate-900">出题 →</span>
            </Link>
            <Link
              className="tt-side-list-item"
              href={`/teacher/assignments?view=STUDENTS&courseId=${encodeURIComponent(courseId)}`}
            >
              <span>按学生核对作业提交明细</span>
              <span className="font-semibold text-slate-900">查看 →</span>
            </Link>
            <Link
              className="tt-side-list-item"
              href={`/teacher/courses/${courseId}`}
            >
              <span>返回课程建设与考核方案</span>
              <span className="font-semibold text-slate-900">前往 →</span>
            </Link>
          </div>
        </div>

        <div className="tt-side-obsidian">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-300">
            <Sparkles aria-hidden="true" className="size-3.5" />
            AI 学情与质量报告
          </span>
          <div className="text-[14.5px] font-bold leading-snug text-white">
            一键生成课程教学质量报告
          </div>
          <p className="text-xs leading-relaxed text-slate-300">
            结合课程目标权重与成绩台账，自动完成异常校验、达成度分析与 Word
            报告导出。
          </p>
          <Link
            className="tt-side-obsidian-btn mt-1"
            href="/teacher/quality-reports/standalone"
          >
            立即生成报告 →
          </Link>
        </div>
      </aside>
    </div>
  );
}
