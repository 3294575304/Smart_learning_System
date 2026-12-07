import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { CourseSetupSubpageStepper } from "@/components/courses/course-setup-guide-controls";
import { KnowledgeGraphWorkspace } from "@/components/courses/knowledge-graph-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";
import {
  ensureSharedKnowledgeGraphPreloadedForCourse,
  getCourseSharedBaselineSummary,
} from "@/services/courses/shared-baseline";
import { graphConceptQuestionsPathSchema } from "@/services/question-graph-bindings/schemas";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsed = courseIdSchema.safeParse((await params).courseId);
  if (!parsed.success) notFound();
  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const { conceptId } = rawQuery;
  const point = graphConceptQuestionsPathSchema.safeParse({
    courseId: parsed.data,
    conceptId,
  });
  if (conceptId !== undefined && !point.success) notFound();
  let setupProgress = null;
  let sharedBaseline = null;
  if (!point.success) {
    try {
      await ensureSharedKnowledgeGraphPreloadedForCourse(
        teacher.id,
        parsed.data,
      );
      [setupProgress, sharedBaseline] = await Promise.all([
        getTeacherCourseSetupProgress(teacher.id, parsed.data),
        getCourseSharedBaselineSummary(teacher.id, parsed.data),
      ]);
    } catch (error: unknown) {
      if (error instanceof ResourceNotFoundError) notFound();
      throw error;
    }
  }
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title={point.success ? "知识点关联题目" : "课程知识图谱"}
        description={
          point.success
            ? "查看这个知识点在正式图谱中关联的有效题目。"
            : "基于正式教学大纲生成、审核并显式发布不可变图谱版本。"
        }
        actions={
          <TeacherBackLink
            href={
              point.success
                ? `/teacher/courses/${parsed.data}/content-coverage`
                : (returnOrigin?.href ?? `/teacher/courses/${parsed.data}`)
            }
          >
            {point.success
              ? "返回内容覆盖检查"
              : (returnOrigin?.label ?? "返回课程")}
          </TeacherBackLink>
        }
      />
      {setupProgress ? (
        <CourseSetupSubpageStepper
          courseId={parsed.data}
          currentStepId="graph"
          progress={setupProgress}
        />
      ) : null}
      <KnowledgeGraphWorkspace
        courseId={parsed.data}
        conceptId={point.success ? point.data.conceptId : undefined}
        sharedGraph={sharedBaseline?.knowledgeGraph ?? null}
      />
    </section>
  );
}
