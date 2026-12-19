import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseSetupSubpageStepper } from "@/components/courses/course-setup-guide-controls";
import { CourseSyllabusCard } from "@/components/courses/course-syllabus-card";
import { CourseSyllabusReviewPanel } from "@/components/courses/course-syllabus-review-panel";
import { PageHeader } from "@/components/dashboard/page-header";
import { prisma } from "@/lib/prisma";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";
import {
  ensureSharedSyllabusPreloadedForCourse,
  getCourseSharedBaselineSummary,
} from "@/services/courses/shared-baseline";

export default async function CourseSyllabusPage({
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
  let course;
  let setupProgress;
  let sharedBaseline;
  try {
    course = await getTeacherCourse(teacher.id, courseId.data);
    await ensureSharedSyllabusPreloadedForCourse(teacher.id, courseId.data);
    [setupProgress, sharedBaseline] = await Promise.all([
      getTeacherCourseSetupProgress(teacher.id, courseId.data),
      getCourseSharedBaselineSummary(teacher.id, courseId.data),
    ]);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }

  const catalogCategory = course.questionCategoryId
    ? await prisma.questionCourseCategory.findUnique({
        where: { id: course.questionCategoryId },
        select: { courseNo: true },
      })
    : null;
  const catalogCourseCode = catalogCategory?.courseNo?.trim() || null;
  const offeringCourseCode = course.courseNo?.trim() || null;
  const defaultCourseCode = catalogCourseCode ?? offeringCourseCode;
  const defaultCourseCodeSource: "catalog" | "course" | null = catalogCourseCode
    ? "catalog"
    : offeringCourseCode
      ? "course"
      : null;

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <TeacherBackLink
            href={returnOrigin?.href ?? `/teacher/courses/${courseId.data}`}
          >
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
        description="上传文本型 PDF（或直接核对已预载的同校共享大纲），对照原文审核课程信息、目标、教学内容和考核占比后发布正式版本。"
        title={`${course.name} · 教学大纲解析与审核`}
      />
      <CourseSetupSubpageStepper
        courseId={courseId.data}
        currentStepId="syllabus"
        progress={setupProgress}
      />
      <CourseSyllabusCard
        courseId={courseId.data}
        sharedSyllabus={sharedBaseline?.syllabus ?? null}
      />
      <CourseSyllabusReviewPanel
        courseId={courseId.data}
        defaultCourseCode={defaultCourseCode}
        defaultCourseCodeSource={defaultCourseCodeSource}
      />
    </section>
  );
}
