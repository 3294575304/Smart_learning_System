import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { LearnerProfileDetail } from "@/components/learner-profiles/profile-detail";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { teacherProfilePathSchema } from "@/services/learner-profiles/schemas";
import { getTeacherStudentLearnerProfile } from "@/services/learner-profiles/service";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { keepAnalyticsOrigin } from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";

type Props = {
  params: Promise<{ courseId: string; studentId: string }>;
  searchParams: Promise<{
    classroomId?: string;
    section?: string;
    from?: string;
    analyticsTab?: string;
    obj?: string;
  }>;
};

export default async function TeacherStudentProfilePage({
  params,
  searchParams,
}: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const path = teacherProfilePathSchema.safeParse(await params);
  if (!path.success) notFound();
  const query = await searchParams;
  const origin =
    query.analyticsTab === "obj"
      ? resolveTeacherReturnOrigin({ ...query, courseId: path.data.courseId })
      : null;
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    path.data.courseId,
    query.classroomId,
  );
  try {
    const profile = await getTeacherStudentLearnerProfile(
      teacher.id,
      path.data.courseId,
      path.data.studentId,
    );
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          actions={
            <TeacherBackLink
              href={
                origin?.href ??
                keepAnalyticsOrigin(
                  withClassroomQuery(
                    `/teacher/courses/${path.data.courseId}/profiles`,
                    classroom?.id,
                  ),
                  { from: query.from, section: query.section },
                )
              }
            >
              {origin?.label ?? "返回班级画像"}
            </TeacherBackLink>
          }
          description={`${profile.course.name} · ${profile.student.studentNo ?? "无学号"}${profile.student.email ? " · " + profile.student.email : ""}`}
          title={`${profile.student.displayName} · 课程画像`}
        />
        <LearnerProfileDetail profile={profile} radar={profile.radar} />
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
