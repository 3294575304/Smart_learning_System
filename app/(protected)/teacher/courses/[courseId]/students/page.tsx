import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CourseRosterManager } from "@/components/courses/course-roster-manager";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { courseIdSchema } from "@/services/courses/schemas";
import { listCourseRoster } from "@/services/course-rosters/service";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export default async function CourseStudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER),
    id = courseIdSchema.safeParse((await params).courseId);
  if (!id.success) notFound();
  const rawQuery = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const requestedClassroomId =
    typeof rawQuery.classroomId === "string" ? rawQuery.classroomId : undefined;
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    id.data,
    requestedClassroomId,
  );
  let data;
  try {
    data = await listCourseRoster(teacher.id, id.data, {
      classroomId: classroom?.id,
    });
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const fallbackBackHref = withClassroomQuery(
    `/teacher/courses/${id.data}`,
    classroom?.id,
  );
  return (
    <section className="space-y-6">
      <PageHeader
        title="学生名单管理"
        description={`${data.course.name} · 查看在读与待认领学生，维护班级名单。`}
        actions={
          <TeacherBackLink href={returnOrigin?.href ?? fallbackBackHref}>
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <CourseRosterManager
        key={`${id.data}:${classroom?.id ?? "all"}`}
        courseId={id.data}
        initialClassroomId={classroom?.id}
        initialData={data}
        importHref={
          !classroom || classroom.status === "ACTIVE"
            ? withClassroomQuery(
                `/teacher/courses/${id.data}/students/import`,
                classroom?.id,
              )
            : undefined
        }
      />
    </section>
  );
}
