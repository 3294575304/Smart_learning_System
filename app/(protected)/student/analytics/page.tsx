import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { Role } from "@prisma/client";
import { BookOpen } from "lucide-react";
import { notFound } from "next/navigation";
import { ZodError } from "zod";
import { StudentPageHeader } from "@/components/dashboard/student-page-header";
import { EmptyState } from "@/components/dashboard/empty-state";
import { StudentAnalysisWorkspace } from "@/components/dashboard/student-analysis-workspace";
import type { CourseMasteryBrief } from "@/components/dashboard/student-analytics-overview";
import type {
  StudentPublishedGradePayload,
  StudentSchemeComponentWeight,
} from "@/components/grades/student-course-grade-modal";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  getStudentClassAnalytics,
  studentClassAnalyticsQuery,
} from "@/services/dashboard/student-class-analytics";
import { selectMostActiveStudentEnrollment } from "@/services/courses/student-enrollment";
import { listStudentPublishedCourseGradeResults } from "@/services/gradebook/service";
import { listCoursePublicSchemeWeights } from "@/services/gradebook/student-scheme-weights";
import { getStudentGrowthSummary } from "@/services/learner-profiles/growth-summary";

export default async function StudentAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requirePageRole(Role.STUDENT);
  const raw = await searchParams;

  let parsedScope: { courseId?: string; classroomId?: string };
  try {
    parsedScope = studentClassAnalyticsQuery.parse({
      ...(raw.courseId !== undefined && raw.courseId !== ""
        ? { courseId: raw.courseId }
        : {}),
      ...(raw.classroomId !== undefined && raw.classroomId !== ""
        ? { classroomId: raw.classroomId }
        : {}),
    });
  } catch (error) {
    if (error instanceof ZodError) notFound();
    throw error;
  }

  let data;
  try {
    data = await getStudentClassAnalytics(student.id, {});
  } catch (error) {
    if (error instanceof ResourceNotFoundError || error instanceof ZodError)
      notFound();
    throw error;
  }

  const scopedClasses = data.classes.filter(
    (item) =>
      (!parsedScope.courseId || item.course.id === parsedScope.courseId) &&
      (!parsedScope.classroomId ||
        item.classroom.id === parsedScope.classroomId),
  );
  if (
    (parsedScope.courseId || parsedScope.classroomId) &&
    scopedClasses.length === 0
  ) {
    notFound();
  }

  const selected = selectMostActiveStudentEnrollment(
    scopedClasses.length ? scopedClasses : data.classes,
  );
  if (!selected)
    return (
      <section className="space-y-4">
        <StudentPageHeader
          actions={<StudentHomeBack returnTo={raw.returnTo} />}
          title="学习分析"
          description="按课程与教学班查看个人学习情况。"
        />
        <EmptyState
          compact
          icon={BookOpen}
          title="暂无可查看的教学班"
          description="加入教学班后，可以在这里查看作业进度、成绩变化和出勤记录。"
        />
      </section>
    );

  const distinctCourseIds = [...new Set(data.classes.map((c) => c.course.id))];
  const [publishedGrades, schemeWeightsMap, masteryEntries] = await Promise.all(
    [
      listStudentPublishedCourseGradeResults(student.id).catch(() => []),
      listCoursePublicSchemeWeights(distinctCourseIds).catch(
        () => new Map<string, StudentSchemeComponentWeight[]>(),
      ),
      Promise.all(
        distinctCourseIds.map(async (courseId) => {
          const summary = await getStudentGrowthSummary(
            student.id,
            courseId,
          ).catch(() => null);
          return [
            courseId,
            summary
              ? ({
                  ratio: summary.masteredRatio,
                  weakCount: summary.needsSupport,
                } satisfies CourseMasteryBrief)
              : null,
          ] as const;
        }),
      ),
    ],
  );

  const gradesByClassroom: Record<string, StudentPublishedGradePayload> = {};
  for (const item of publishedGrades) {
    gradesByClassroom[item.classroom.id] = {
      score: item.result.effectiveScore?.toFixed(2) ?? null,
      status: item.result.effectiveStatus,
      publishedAt: item.publication.publishedAt.toISOString(),
      version: item.publication.versionNumber,
      components: item.result.componentResultsJson,
      snapshot: item.result.inputSnapshotJson,
    };
  }

  const schemesByCourse: Record<string, StudentSchemeComponentWeight[]> = {};
  for (const [courseId, components] of schemeWeightsMap.entries()) {
    schemesByCourse[courseId] = components;
  }

  const masteryByCourse: Record<string, CourseMasteryBrief> = {};
  for (const [courseId, brief] of masteryEntries) {
    if (brief) masteryByCourse[courseId] = brief;
  }

  // 课程学习中心仍提供课程级画像与正式知识图谱；本看板按全部课程总览与单教学班双视角展示。
  const initialChart =
    raw.chart === "assignment" ||
    raw.chart === "exam" ||
    raw.chart === "practice"
      ? raw.chart
      : "all";

  const hasExplicitCourse = Boolean(
    parsedScope.courseId || parsedScope.classroomId,
  );
  const viewMode: "overview" | "single" =
    data.classes.length >= 2 &&
    (raw.view === "overview" ||
      (!hasExplicitCourse && raw.view !== "single"))
      ? "overview"
      : "single";

  return (
    <StudentAnalysisWorkspace
      homeReturn={raw.returnTo}
      selected={selected}
      contexts={data.contexts}
      allClasses={data.classes}
      viewMode={viewMode}
      gradesByClassroom={gradesByClassroom}
      schemesByCourse={schemesByCourse}
      masteryByCourse={masteryByCourse}
      updatedAt={data.updatedAt}
      initialChart={initialChart}
      fromCourseCenter={raw.from === "course-center"}
    />
  );
}
