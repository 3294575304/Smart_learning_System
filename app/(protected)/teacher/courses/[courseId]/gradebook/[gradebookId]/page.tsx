import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { GradebookWorkspace } from "@/components/courses/gradebook-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { gradebookIdSchema } from "@/services/gradebook/schemas";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export default async function GradebookPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string; gradebookId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const values = await params;
  const courseId = courseIdSchema.safeParse(values.courseId);
  const gradebookId = gradebookIdSchema.safeParse(values.gradebookId);
  if (!courseId.success || !gradebookId.success) notFound();
  const query = await searchParams;
  const classroomIdQuery =
    typeof query.classroomId === "string" ? query.classroomId : undefined;
  const fromQuery = typeof query.from === "string" ? query.from : undefined;
  const sectionQuery =
    typeof query.section === "string" ? query.section : undefined;
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    courseId.data,
    classroomIdQuery,
  );
  const returnOrigin = resolveTeacherReturnOrigin(query);
  // 学情分析的「最近作业与考试」会直接跳到台账详情，返回入口要回到学情分析。
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: courseId.data,
        classroomId: classroom?.id,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    analyticsBackHref ??
    returnOrigin?.href ??
    withClassroomQuery(
      `/teacher/courses/${courseId.data}/gradebook`,
      classroom?.id,
    );
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回台账列表");
  return (
    <section className="space-y-6">
      <PageHeader
        title="班级成绩台账"
        description="查看班级成绩，按考核项目录入、核对并发布。"
        actions={<TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>}
      />
      <GradebookWorkspace
        key={gradebookId.data}
        gradebookId={gradebookId.data}
        courseId={courseId.data}
      />
    </section>
  );
}
