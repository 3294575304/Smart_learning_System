import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { RandomStudentPicker } from "@/components/courses/random-student-picker";
import { PageHeader } from "@/components/dashboard/page-header";
import { Role } from "@prisma/client";
import { School, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { withClassroomQuery } from "@/lib/course-classroom";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { listTeacherClassroomRandomCandidates } from "@/services/courses/random-picker";

export default async function RandomPickerPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<{ classroomId?: string }>;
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

  const requestedClassroomId = (await searchParams).classroomId;
  const activeClassrooms = course.linkedClassrooms.filter(
    (item) => item.status === "ACTIVE",
  );
  const classroom = requestedClassroomId
    ? activeClassrooms.find((item) => item.id === requestedClassroomId)
    : activeClassrooms[0];
  if (requestedClassroomId && !classroom) notFound();

  let students: Awaited<
    ReturnType<typeof listTeacherClassroomRandomCandidates>
  > = [];
  if (classroom) {
    try {
      students = await listTeacherClassroomRandomCandidates(
        teacher.id,
        parsed.data,
        classroom.id,
      );
    } catch (error) {
      if (error instanceof ResourceNotFoundError) notFound();
      throw error;
    }
  }

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        title="随机选人"
        description={`${course.name}${classroom ? ` · ${classroom.name}` : ""} · 从当前班级的在读学生中抽取。`}
        actions={
          <TeacherBackLink href={`/teacher/courses/${parsed.data}`}>
            返回课程
          </TeacherBackLink>
        }
      />
      {!classroom ? (
        <EmptyState
          action={
            <Link
              className="tt-btn"
              href={`/teacher/courses/${parsed.data}/classrooms`}
            >
              前往课程班级
            </Link>
          }
          description="请先为课程创建一个开课班级，再使用课堂随机选人。"
          icon={School}
          title="暂无关联的启用班级"
        />
      ) : students.length === 0 ? (
        <EmptyState
          action={
            <Link
              className="tt-btn"
              href={withClassroomQuery(
                `/teacher/courses/${parsed.data}/students`,
                classroom.id,
              )}
            >
              查看学生名单
            </Link>
          }
          description="待学生加入班级或导入名单后，即可在此随机抽取课堂发言同学。"
          icon={Users}
          title="暂无可抽取的在读学生"
        />
      ) : (
        <RandomStudentPicker key={classroom.id} students={students} />
      )}
    </section>
  );
}
