import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseClassroomManager } from "@/components/courses/course-classroom-manager";
import { CourseSetupSubpageStepper } from "@/components/courses/course-setup-guide-controls";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { getTeacherCourseSetupProgress } from "@/services/courses/setup-service";
import { listTeacherUnlinkedClassrooms } from "@/services/classrooms/service";

export default async function TeacherCourseClassroomsPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsedId = courseIdSchema.safeParse((await params).courseId);
  if (!parsedId.success) notFound();
  const returnOrigin = resolveTeacherReturnOrigin(await searchParams);

  let course;
  let setupProgress;
  try {
    [course, setupProgress] = await Promise.all([
      getTeacherCourse(teacher.id, parsedId.data),
      getTeacherCourseSetupProgress(teacher.id, parsedId.data),
    ]);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const availableClassrooms =
    course.status === "ACTIVE"
      ? await listTeacherUnlinkedClassrooms(teacher.id)
      : [];

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="课程班级"
        description={`${course.name} · ${course.courseNo} · ${course.term}。创建并管理本课程的教学班级，按班级分别维护名单与教学记录。`}
        actions={
          <TeacherBackLink
            href={returnOrigin?.href ?? `/teacher/courses/${course.id}`}
          >
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <CourseSetupSubpageStepper
        courseId={course.id}
        currentStepId="classrooms"
        progress={setupProgress}
      />
      <CourseClassroomManager
        courseId={course.id}
        courseName={course.name}
        courseNo={course.courseNo}
        term={course.term}
        courseStatus={course.status}
        linkedClassrooms={course.linkedClassrooms}
        availableClassrooms={availableClassrooms}
      />
    </section>
  );
}
