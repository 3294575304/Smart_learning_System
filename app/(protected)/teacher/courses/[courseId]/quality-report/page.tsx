import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";

import { QualityReportWorkspace } from "@/components/quality-reports/quality-report-workspace";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { gradebookIdSchema } from "@/services/gradebook/schemas";
import { z } from "zod";
import { PageContainer } from "@/components/ui/workspace";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export default async function QualityReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const courseId = courseIdSchema.safeParse((await params).courseId);
  if (!courseId.success) notFound();
  const course = await prisma.course.findFirst({
    where: { id: courseId.data, teacherId: teacher.id },
    select: { status: true },
  });
  if (!course) notFound();
  const archived = course.status === "ARCHIVED";
  const query = await searchParams;
  const classroomIdQuery =
    typeof query.classroomId === "string" ? query.classroomId : undefined;
  const gradebookIdQuery =
    typeof query.gradebookId === "string" ? query.gradebookId : undefined;
  const reportIdQuery =
    typeof query.reportId === "string" ? query.reportId : undefined;
  const sectionQuery =
    typeof query.section === "string" ? query.section : undefined;
  const fromQuery = typeof query.from === "string" ? query.from : undefined;
  const gradebookId = gradebookIdSchema.optional().safeParse(gradebookIdQuery);
  const reportId = z.string().cuid().optional().safeParse(reportIdQuery);
  const publicationId = z
    .string()
    .cuid()
    .optional()
    .safeParse(query.publicationId);
  if (
    !gradebookId.success ||
    !reportId.success ||
    !publicationId.success ||
    (publicationId.data && !gradebookId.data)
  )
    notFound();
  if (gradebookId.data) {
    const book = await prisma.courseGradebook.findFirst({
      where: {
        id: gradebookId.data,
        courseId: courseId.data,
        course: { teacherId: teacher.id },
        classroom: { teacherId: teacher.id },
        ...(classroomIdQuery ? { classroomId: classroomIdQuery } : {}),
      },
      select: { currentPublicationId: true },
    });
    if (
      !book ||
      (publicationId.data && book.currentPublicationId !== publicationId.data)
    )
      notFound();
  }
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    courseId.data,
    classroomIdQuery,
  );
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: courseId.data,
        classroomId: classroom?.id,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    returnOrigin?.href ??
    analyticsBackHref ??
    withClassroomQuery(`/teacher/courses/${courseId.data}`, classroom?.id);
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");
  return (
    <PageContainer width="wide" density="compact">
      <QualityReportWorkspace
        archived={archived}
        backLink={
          <TeacherBackLink href={archived ? "/teacher/courses?status=ARCHIVED" : backHref}>
            {archived ? "返回归档课程" : backLabel}
          </TeacherBackLink>
        }
        key={`${courseId.data}:${classroom?.id ?? "all"}:${gradebookId.data ?? ""}:${publicationId.data ?? ""}:${reportId.data ?? ""}`}
        courseId={courseId.data}
        classroomId={classroom?.id}
        initialGradebookId={gradebookId.data}
        initialPublicationId={publicationId.data}
        focusedReportId={reportId.data}
        autoReviewed={query.reviewed === "1"}
      />
    </PageContainer>
  );
}
