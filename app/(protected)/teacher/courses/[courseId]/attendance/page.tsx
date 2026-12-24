import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { AttendanceWorkspace } from "@/components/courses/attendance-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { requirePageRole } from "@/services/auth/page-authorization";
import { getTeacherCourseAttendance } from "@/services/attendance/service";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
export default async function AttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const id = courseIdSchema.safeParse((await params).courseId);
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
  const [course, rawAttendance] = await Promise.all([
    getTeacherCourse(teacher.id, id.data),
    getTeacherCourseAttendance(teacher.id, id.data, classroom?.id),
  ]);
  const initialData = {
    sessions: rawAttendance.sessions.map((session) => ({
      id: session.id,
      title: session.title,
      status: session.status,
      signInMethod: session.signInMethod,
      locationRadiusMeters: session.locationRadiusMeters,
      revision: session.revision,
      startsAt: session.startsAt.toISOString(),
      signInOpensAt: session.signInOpensAt.toISOString(),
      signInClosesAt: session.signInClosesAt.toISOString(),
      lateAfter: session.lateAfter.toISOString(),
      createdAt: session.createdAt.toISOString(),
      classroom: { name: session.classroom.name },
      records: session.records.map((record) => ({
        id: record.id,
        studentId: record.studentId,
        currentStatus: record.currentStatus,
        currentRevisionNumber: record.currentRevisionNumber,
        student: { profile: record.student.profile },
      })),
    })),
    summaries: rawAttendance.summaries.map((row) => ({
      studentId: row.studentId,
      studentNo: row.studentNo,
      displayName: row.displayName,
      denominator: row.denominator,
      rate: row.rate,
    })),
  };
  const backHref =
    returnOrigin?.href ??
    withClassroomQuery(`/teacher/courses/${id.data}`, classroom?.id);
  return (
    <section className="space-y-6">
      <PageHeader
        title="出勤台账"
        description={`${course.name} · 查看历次签到、纠正学生出勤记录，并核对学生出勤汇总。`}
        actions={
          <TeacherBackLink href={backHref}>
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <AttendanceWorkspace
        key={`${id.data}:${classroom?.id ?? "all"}`}
        initialClassroomId={classroom?.id}
        initialData={initialData}
        courseId={id.data}
        classrooms={course.linkedClassrooms.map((item) => ({
          id: item.id,
          name: item.name,
        }))}
      />
    </section>
  );
}
