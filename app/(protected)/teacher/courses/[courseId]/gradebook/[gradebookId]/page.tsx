import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { GradebookWorkspace } from "@/components/courses/gradebook-workspace";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { gradebookIdSchema } from "@/services/gradebook/schemas";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherGradebookPageContext } from "@/services/gradebook/service";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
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
  let context;
  try {
    context = await getTeacherGradebookPageContext(
      teacher.id,
      courseId.data,
      gradebookId.data,
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  if (classroomIdQuery && classroomIdQuery !== context.classroomId) notFound();
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: courseId.data,
        classroomId: classroomIdQuery,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    (returnOrigin?.type === "analytics"
      ? returnOrigin.href
      : analyticsBackHref) ??
    returnOrigin?.href ??
    `/teacher/courses/${courseId.data}/gradebook`;
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : returnOrigin
      ? returnOrigin.label.replace(/^返回/u, "")
      : "形成性评价数据";
  const fromQualityReport =
    returnOrigin?.type === "course-subpage" &&
    query.fromSubpage === "quality-report";
  const initialKeyword =
    typeof query.studentNo === "string" && query.studentNo.trim()
      ? query.studentNo.trim()
      : typeof query.keyword === "string" && query.keyword.trim()
        ? query.keyword.trim()
        : "";
  const initialAbnormalOnly = query.abnormalOnly === "1";

  return (
    <section className="w-full min-w-0 space-y-4">
      <GradebookWorkspace
        key={gradebookId.data}
        gradebookId={gradebookId.data}
        courseId={courseId.data}
        backHref={backHref}
        backLabel={backLabel}
        fromQualityReport={fromQualityReport}
        initialKeyword={initialKeyword}
        initialAbnormalOnly={initialAbnormalOnly}
      />
    </section>
  );
}
