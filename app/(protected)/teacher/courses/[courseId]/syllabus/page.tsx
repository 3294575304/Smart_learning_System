import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseSetupSubpageStepper } from "@/components/courses/course-setup-guide-controls";
import { CourseSyllabusCard } from "@/components/courses/course-syllabus-card";
import { CourseSyllabusReviewPanel } from "@/components/courses/course-syllabus-review-panel";
import { PageHeader } from "@/components/dashboard/page-header";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";

export default async function CourseSyllabusPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const courseId = courseIdSchema.safeParse((await params).courseId);
  if (!courseId.success) notFound();
  let course;
  let setupProgress;
  try {
    [course, setupProgress] = await Promise.all([
      getTeacherCourse(teacher.id, courseId.data),
      getTeacherCourseSetupProgress(teacher.id, courseId.data),
    ]);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <TeacherBackLink href={`/teacher/courses/${courseId.data}`}>
            返回课程
          </TeacherBackLink>
        }
        description="上传文本型 PDF，查看解析进度，并对照原文审核课程信息、目标、教学内容和目标—考核方式占比后发布正式版本。"
        title={`${course.name} · 教学大纲解析与审核`}
      />
      <CourseSetupSubpageStepper
        courseId={courseId.data}
        currentStepId="syllabus"
        progress={setupProgress}
      />
      <CourseSyllabusCard courseId={courseId.data} />
      <CourseSyllabusReviewPanel courseId={courseId.data} />
    </section>
  );
}
