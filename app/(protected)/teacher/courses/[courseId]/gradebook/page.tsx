import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseGradebooksWorkspace } from "@/components/courses/course-gradebooks-workspace";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { getTeacherCourseGradebookDirectory } from "@/services/gradebook/service";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { prisma } from "@/lib/prisma";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export default async function GradebooksPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const id = courseIdSchema.safeParse((await params).courseId);
  if (!id.success) notFound();
  const query = await searchParams;
  const classroomIdQuery =
    typeof query.classroomId === "string" ? query.classroomId : undefined;
  const sectionQuery =
    typeof query.section === "string" ? query.section : undefined;
  const fromQuery = typeof query.from === "string" ? query.from : undefined;
  let directory;
  let classroom;
  try {
    [directory, classroom] = await Promise.all([
      getTeacherCourseGradebookDirectory(teacher.id, id.data),
      getTeacherCourseClassroomForPage(teacher.id, id.data, classroomIdQuery),
    ]);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const latestScheme = directory.currentSchemeId
    ? await prisma.publishedAssessmentScheme.findUnique({
        where: { id: directory.currentSchemeId },
        select: { versionNumber: true },
      })
    : null;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: id.data,
        classroomId: classroom?.id,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    returnOrigin?.href ??
    analyticsBackHref ??
    withClassroomQuery(`/teacher/courses/${id.data}`, classroom?.id);
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");
  return (
    <CourseGradebooksWorkspace
      key={`${id.data}:${classroom?.id ?? "all"}`}
      courseId={id.data}
      classroomId={classroom?.id}
      initialData={directory}
      latestSchemeVersion={latestScheme?.versionNumber ?? null}
      teacherName={teacher.displayName ?? undefined}
      backLink={<TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>}
    />
  );
}
