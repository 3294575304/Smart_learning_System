import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { UsersRound } from "lucide-react";
import { notFound } from "next/navigation";

import { CourseRosterImportWizard } from "@/components/courses/course-roster-import-wizard";
import { PageHeader } from "@/components/dashboard/page-header";
import { ResourceNotFoundError } from "@/services/auth/authorization";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

interface PageProps {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TeacherCourseRosterImportPage({
  params,
  searchParams,
}: PageProps) {
  const teacher = await requirePageRole(Role.TEACHER);
  const { courseId } = await params;
  const parsedId = courseIdSchema.safeParse(courseId);
  if (!parsedId.success) notFound();
  const query = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const rawClassroomId =
    typeof query.classroomId === "string" ? query.classroomId : undefined;
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    parsedId.data,
    rawClassroomId,
  );

  let course;
  try {
    course = await getTeacherCourse(teacher.id, parsedId.data);
  } catch (error: unknown) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }

  return (
    <section className="space-y-6">
      <PageHeader
        actions={
          <TeacherBackLink
            href={
              returnOrigin?.href ??
              withClassroomQuery(
                `/teacher/courses/${course.id}/students`,
                classroom?.id,
              )
            }
          >
            {returnOrigin?.label ?? "返回名单管理"}
          </TeacherBackLink>
        }
        description="上传名单、核对字段映射、处理错误并建立待认领学生身份与班级预分配。"
        title="学生名单导入"
      />

      <div className="flex items-start gap-3 rounded-lg border bg-sky-50/70 p-4 text-sm text-gray-700">
        <UsersRound className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          仅处理当前教师课程及其关联班级。正式导入使用服务端幂等与事务保护，重复提交不会重复创建身份或班级预分配。
        </p>
      </div>

      <CourseRosterImportWizard
        key={`${course.id}:${classroom?.id ?? "all"}`}
        initialClassroomId={classroom?.id}
        courseId={course.id}
        courseName={course.name}
        courseNo={course.courseNo}
        linkedClassrooms={course.linkedClassrooms}
        term={course.term}
      />
    </section>
  );
}
