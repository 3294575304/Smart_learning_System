import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseGradebooksWorkspace } from "@/components/courses/course-gradebooks-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { getTeacherCourse } from "@/services/courses/service";
import { getTeacherGradebookOverview } from "@/services/gradebook/service";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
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
  let course;
  let overview;
  try {
    [course, overview] = await Promise.all([
      getTeacherCourse(teacher.id, id.data),
      getTeacherGradebookOverview(teacher.id, id.data),
    ]);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const initialData = {
    currentScheme: overview.currentScheme,
    classrooms: overview.classrooms,
    gradebooks: overview.gradebooks.map((book) => ({
      ...book,
      currentPublication: book.currentPublication
        ? {
            versionNumber: book.currentPublication.versionNumber,
            publishedAt: new Date(
              book.currentPublication.publishedAt,
            ).toISOString(),
          }
        : null,
    })),
  };
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    id.data,
    classroomIdQuery,
  );
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: id.data,
        classroomId: classroom?.id,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    analyticsBackHref ??
    returnOrigin?.href ??
    withClassroomQuery(`/teacher/courses/${id.data}`, classroom?.id);
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");
  return (
    <section className="space-y-6">
      <PageHeader
        title="课程成绩台账"
        description={`${course.name}${classroom ? ` · ${classroom.name}` : " · 全部教学班"} · 按教学班查看、维护和发布成绩，下载完整成绩单。`}
        actions={<TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>}
      />
      <CourseGradebooksWorkspace
        key={`${id.data}:${classroom?.id ?? "all"}`}
        courseId={id.data}
        classroomId={classroom?.id}
        initialData={initialData}
      />
    </section>
  );
}
