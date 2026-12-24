import { Role } from "@prisma/client";
import { School } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CourseCheckInWorkspace } from "@/components/courses/course-check-in-workspace";
import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { PageHeader } from "@/components/dashboard/page-header";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";

export default async function CourseCheckInPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsed = courseIdSchema.safeParse((await params).courseId);
  if (!parsed.success) notFound();

  let course;
  try {
    course = await getTeacherCourse(teacher.id, parsed.data);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }

  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const requestedClassroomId =
    typeof rawQuery.classroomId === "string" ? rawQuery.classroomId : undefined;
  const activeClassrooms = course.linkedClassrooms.filter(
    (item) => item.status === "ACTIVE",
  );
  const classroom = requestedClassroomId
    ? activeClassrooms.find((item) => item.id === requestedClassroomId)
    : activeClassrooms[0];
  if (requestedClassroomId && !classroom) notFound();
  const backHref =
    returnOrigin?.href ??
    withClassroomQuery(`/teacher/courses/${parsed.data}`, classroom?.id);

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="课堂签到"
        description={`${course.name}${classroom ? ` · ${classroom.name}` : ""} · 发布签到并查看本次签到。`}
        actions={
          <TeacherBackLink href={backHref}>
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      {classroom ? (
        <CourseCheckInWorkspace
          key={classroom.id}
          courseId={parsed.data}
          classroom={{ id: classroom.id, name: classroom.name }}
          classrooms={activeClassrooms.map((item) => ({
            id: item.id,
            name: item.name,
          }))}
        />
      ) : (
        <EmptyState
          action={
            <Link
              className="tt-btn"
              href={`/teacher/courses/${parsed.data}/classrooms`}
            >
              前往课程班级
            </Link>
          }
          description="请先为课程创建一个开课班级，再发起课堂签到。"
          icon={School}
          title="暂无授课中的班级"
        />
      )}
    </section>
  );
}
