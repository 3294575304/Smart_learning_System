import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { AssessmentSchemeWorkspace } from "@/components/courses/assessment-scheme-workspace";
import { CourseSetupSubpageStepper } from "@/components/courses/course-setup-guide-controls";
import { PageHeader } from "@/components/dashboard/page-header";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";
import {
  ensureSharedAssessmentPreloadedForCourse,
  getCourseSharedBaselineSummary,
} from "@/services/courses/shared-baseline";

export default async function AssessmentSchemePage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const courseId = courseIdSchema.safeParse((await params).courseId);
  if (!courseId.success) notFound();
  const returnOrigin = resolveTeacherReturnOrigin(await searchParams);
  let setupProgress;
  let sharedBaseline;
  try {
    await ensureSharedAssessmentPreloadedForCourse(teacher.id, courseId.data);
    [setupProgress, sharedBaseline] = await Promise.all([
      getTeacherCourseSetupProgress(teacher.id, courseId.data),
      getCourseSharedBaselineSummary(teacher.id, courseId.data),
    ]);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="课程考核方案"
        description="从正式教学大纲提取考核权重、课程目标比例和评分标准，审核后发布不可变版本。"
        actions={
          <TeacherBackLink
            href={returnOrigin?.href ?? `/teacher/courses/${courseId.data}`}
          >
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <CourseSetupSubpageStepper
        courseId={courseId.data}
        currentStepId="assessment"
        progress={setupProgress}
      />
      <AssessmentSchemeWorkspace
        courseId={courseId.data}
        sharedAssessment={sharedBaseline?.assessment ?? null}
      />
    </section>
  );
}
