import { StudentHomeLinks } from "@/components/dashboard/student-page-link";
import { studentTaskHref } from "@/services/student-experience/task-scope";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { SurveyAvailabilityRefresh } from "@/components/course-surveys/survey-availability-refresh";
import { StudentHomeInsights } from "@/components/dashboard/student-home-insights";
import { StudentHomeView } from "@/components/dashboard/student-home-view";
import type { HomeKnowledgeChapter } from "@/components/dashboard/home-knowledge-matrix";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getStudentClassAnalytics } from "@/services/dashboard/student-class-analytics";
import { getStudentHomeKnowledge } from "@/services/dashboard/student-home-knowledge";
import {
  getStudentHomePulse,
  type StudentHomePulse,
} from "@/services/dashboard/student-home-pulse";
import { getStudentSidebarMetaShared } from "@/services/dashboard/student-sidebar";
import {
  getStudentTaskOverviewShared,
  sharedNowMs,
} from "@/services/dashboard/student-task-service";
import type { StudentTaskOverview } from "@/services/dashboard/student-task-overview";
import { selectStudentEnrollment } from "@/services/courses/student-enrollment";

function StudentHomeInsightsSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="正在加载学习概览"
      className="mt-5 space-y-4"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-xl border border-slate-200/70 bg-white/80"
          />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-xl border border-slate-200/70 bg-white/80" />
        <div className="h-64 animate-pulse rounded-xl border border-slate-200/70 bg-white/80" />
      </div>
    </div>
  );
}

type StudentClassItem = Awaited<
  ReturnType<typeof getStudentClassAnalytics>
>["classes"][number];

async function StudentHomeInsightsStream({
  studentId,
  classes,
  now,
  overview,
  pulse,
  selected,
}: {
  studentId: string;
  classes: StudentClassItem[];
  now: Date;
  overview: StudentTaskOverview;
  pulse: StudentHomePulse;
  selected?: StudentClassItem;
}) {
  // 知识掌握既喂右侧卡片，也喂“知识掌握”指标，同一处查询确保两处读数一致，
  // 同时通过 Suspense 流式下沉避免阻塞顶部问候区与快捷入口首屏渲染。
  let chapters: HomeKnowledgeChapter[] = [];
  let knowledgeError = false;
  if (selected) {
    try {
      const knowledge = await getStudentHomeKnowledge(
        studentId,
        selected.course.id,
        selected.classroom.id,
      );
      chapters = knowledge.heatmap;
    } catch (error) {
      knowledgeError = true;
      if (!(error instanceof ResourceNotFoundError)) {
        console.error("student_home_knowledge_failed", {
          name: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
  }
  return (
    <StudentHomeInsights
      chapters={chapters}
      classes={classes}
      knowledgeError={knowledgeError}
      now={now}
      overview={overview}
      pulse={pulse}
      selected={selected}
    />
  );
}

export default async function StudentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = await searchParams;
  // 与外壳同一次统计：徽标、侧栏周次、正文指标都从这一次查询里来。
  const nowMs = sharedNowMs();
  const now = new Date(nowMs);
  const [overview, analytics, pulse, sidebarMeta] = await Promise.all([
    getStudentTaskOverviewShared(student.id, nowMs),
    getStudentClassAnalytics(student.id, {}, now, true),
    getStudentHomePulse(student.id, now),
    getStudentSidebarMetaShared(student.id, nowMs),
  ]);
  let selected;
  try {
    selected = selectStudentEnrollment(analytics.classes, {
      ...(raw.courseId !== undefined ? { courseId: raw.courseId } : {}),
      ...(raw.classroomId !== undefined
        ? { classroomId: raw.classroomId }
        : {}),
    });
  } catch {
    notFound();
  }

  return (
    <>
      <SurveyAvailabilityRefresh at={overview.nextChangeAt?.toISOString()} />
      <StudentHomeLinks
        home={
          selected && (raw.courseId || raw.classroomId)
            ? studentTaskHref("/student", {
                courseId: selected.course.id,
                classroomId: selected.classroom.id,
              })
            : "/student"
        }
      >
        <StudentHomeView
          insights={
            <Suspense fallback={<StudentHomeInsightsSkeleton />}>
              <StudentHomeInsightsStream
                classes={analytics.classes}
                now={now}
                overview={overview}
                pulse={pulse}
                selected={selected}
                studentId={student.id}
              />
            </Suspense>
          }
          name={student.displayName ?? "同学"}
          now={now}
          overview={overview}
          pulse={pulse}
          week={sidebarMeta.week}
        />
      </StudentHomeLinks>
    </>
  );
}
