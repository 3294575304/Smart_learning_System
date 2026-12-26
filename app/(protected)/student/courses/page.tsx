import { formatStudentTerm } from "@/services/courses/active-enrollment";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { Role } from "@prisma/client";
import { ArrowRight } from "lucide-react";
import { StudentJoinClassroomButton } from "@/components/classrooms/student-join-classroom-button";
import { StudentCourseFilters } from "@/components/courses/student-course-filters";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import {
  StudentCourseGradeTrigger,
  type StudentPublishedGradePayload,
} from "@/components/grades/student-course-grade-modal";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { requirePageRole } from "@/services/auth/page-authorization";
import { studentEnrollmentStatus } from "@/services/courses/student-enrollment";
import { listStudentCourseProgress } from "@/services/dashboard/student-course-progress";
import { listStudentPublishedCourseGradeResults } from "@/services/gradebook/service";
import { listCoursePublicSchemeWeights } from "@/services/gradebook/student-scheme-weights";

const MONOGRAM_TONES = [
  { bg: "bg-sky-100/90 text-sky-700", bar: "from-sky-500 to-teal-500" },
  { bg: "bg-teal-100/90 text-teal-700", bar: "from-teal-500 to-emerald-500" },
  {
    bg: "bg-indigo-100/90 text-indigo-700",
    bar: "from-indigo-500 to-violet-500",
  },
  { bg: "bg-amber-100/90 text-amber-700", bar: "from-amber-500 to-orange-500" },
] as const;

function courseMonogram(name: string): string {
  const trimmed = name.trim();
  const ascii = trimmed.match(/^[A-Za-z]{1,2}/);
  if (ascii) return ascii[0];
  return trimmed.slice(0, 1) || "课";
}

function monogramTone(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return MONOGRAM_TONES[hash % MONOGRAM_TONES.length]!;
}

export default async function StudentCoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const raw = await searchParams;
  const student = await requirePageRole(Role.STUDENT);
  const [enrollments, publishedGrades] = await Promise.all([
    listStudentCourseProgress(student.id),
    listStudentPublishedCourseGradeResults(student.id),
  ]);
  const schemeWeightsMap = await listCoursePublicSchemeWeights(
    enrollments.map(({ course }) => course.id),
  );
  const gradeByClassroom = new Map<string, StudentPublishedGradePayload>();
  for (const item of publishedGrades) {
    gradeByClassroom.set(item.classroom.id, {
      score: item.result.effectiveScore?.toFixed(2) ?? null,
      status: item.result.effectiveStatus,
      publishedAt: item.publication.publishedAt.toISOString(),
      version: item.publication.versionNumber,
      components: item.result.componentResultsJson,
      snapshot: item.result.inputSnapshotJson,
    });
  }
  const courses = enrollments.map(
    ({ course, classroom, assignmentProgress }, index) => {
      const { readOnly, label } = studentEnrollmentStatus(
        course.status,
        classroom.status,
      );
      const { total, submitted } = assignmentProgress;
      const ratio = total ? submitted / total : null;
      const percent = ratio === null ? null : Math.round(ratio * 100);
      const tone = monogramTone(course.id);
      const query = new URLSearchParams({
        courseId: course.id,
        classroomId: classroom.id,
      });
      const publishedGrade = gradeByClassroom.get(classroom.id) ?? null;
      const schemeComponents = schemeWeightsMap.get(course.id) ?? [];
      return {
        id: classroom.id,
        courseId: course.id,
        classroomName: classroom.name,
        courseName: course.name,
        readOnly,
        ratio,
        searchText: [course.name, classroom.name, course.courseNo ?? ""],
        card: (
          <article
            className="st-course-card group relative isolate flex min-w-0 flex-col overflow-hidden rounded-[18px] border border-slate-900/[0.075] bg-white p-4.5 shadow-[0_1px_2px_rgba(15,23,42,0.035),0_10px_26px_-16px_rgba(15,23,42,0.12)] transition-all duration-150 hover:-translate-y-0.5 hover:border-sky-300/80 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05),0_16px_32px_-16px_rgba(2,132,199,0.22)]"
            data-chart-motion="true"
            style={{
              animation: `slFadeSlide 380ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(index * 55, 330)}ms both`,
            }}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <span
                aria-hidden="true"
                className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${tone.bg}`}
              >
                {courseMonogram(course.name)}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${readOnly ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700"}`}
              >
                {label}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-1">
              <h2 className="text-[15.5px] font-bold [overflow-wrap:anywhere] text-slate-900">
                <StudentPageLink
                  href={`/student/courses/${course.id}/learning-center?classroomId=${encodeURIComponent(classroom.id)}`}
                  aria-label={`${readOnly ? "查看" : "进入"}教学班：${course.name} · ${classroom.name}`}
                  className="rounded underline-offset-4 group-hover:text-sky-700 after:absolute after:inset-0 after:z-10 after:rounded-[18px] after:content-[''] focus-visible:underline focus-visible:after:ring-2 focus-visible:after:ring-sky-500 focus-visible:after:ring-inset"
                >
                  {course.name}
                </StudentPageLink>
              </h2>
              <p className="text-xs font-medium [overflow-wrap:anywhere] text-slate-600">
                {classroom.name}
              </p>
              <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
                {formatStudentTerm(course.term)}
                {course.teacher.profile?.displayName
                  ? ` · ${course.teacher.profile.displayName}`
                  : ""}
              </p>

              <div className="mt-auto pt-3.5">
                {percent === null ? (
                  <p className="text-muted-foreground text-xs">暂无作业</p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${tone.bar}`}
                        data-chart-motion="true"
                        style={{
                          width: `${percent}%`,
                          transformOrigin: "left",
                          animation: `chartGrowX 600ms cubic-bezier(0.22, 1, 0.36, 1) ${Math.min(index * 65, 320)}ms both`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700 tabular-nums">
                        作业完成 <AnimatedNumber suffix="%" value={percent} />
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-semibold text-sky-700 transition-transform group-hover:translate-x-0.5">
                        {readOnly ? "查看" : "进入"}
                        <ArrowRight aria-hidden="true" className="size-3" />
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <StudentPageLink
                  href={`/student/analytics?${query}`}
                  className="relative z-20 inline-flex min-h-7 w-fit items-center rounded text-xs font-medium text-sky-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  我的学习分析
                </StudentPageLink>
                <StudentCourseGradeTrigger
                  variant="pill"
                  courseName={course.name}
                  classroomName={classroom.name}
                  publishedGrade={publishedGrade}
                  schemeComponents={schemeComponents}
                  analyticsHref={`/student/analytics?${query}`}
                />
              </div>
            </div>
          </article>
        ),
      };
    },
  );
  const activeCourseCount = new Set(
    enrollments
      .filter(
        ({ course, classroom }) =>
          course.status === "ACTIVE" && classroom.status === "ACTIVE",
      )
      .map(({ course }) => course.id),
  ).size;
  const activeCount = courses.filter(({ readOnly }) => !readOnly).length;
  const publishedGradeCount = enrollments.filter(({ classroom }) =>
    gradeByClassroom.has(classroom.id),
  ).length;

  return (
    <section className="st-courses-page text-foreground @container mx-auto max-w-7xl min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground text-2xl font-bold tracking-tight">
            我的课程
          </h1>
          <p className="text-muted-foreground mt-1 text-sm tabular-nums">
            <AnimatedNumber value={activeCourseCount} /> 门在学课程 · 共{" "}
            <AnimatedNumber value={courses.length} /> 个教学班 ·{" "}
            <AnimatedNumber value={activeCount} /> 个学习中
            {publishedGradeCount > 0 ? (
              <>
                {" "}
                ·{" "}
                <strong className="font-semibold text-sky-700">
                  已发布总评 <AnimatedNumber value={publishedGradeCount} /> /{" "}
                  {courses.length} 门
                </strong>
              </>
            ) : null}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <StudentJoinClassroomButton />
          <StudentHomeBack returnTo={raw.returnTo} />
        </div>
      </header>
      <StudentCourseFilters courses={courses} />
    </section>
  );
}
