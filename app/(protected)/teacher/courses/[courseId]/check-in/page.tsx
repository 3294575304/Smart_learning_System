import { Role } from "@prisma/client";
import { School } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CourseCheckInWorkspace } from "@/components/courses/course-check-in-workspace";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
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
      <CourseFeatureGuide
        courseId={parsed.data}
        featureKey="check-in"
        classroomId={classroom?.id}
        title="课堂签到"
        autoShow={!classroom}
        steps={[
          {
            title: "选择签到验证方式",
            description:
              "支持一键直接签到、位置距离核验、数字/字母签到码与九点阵图形四种方式。",
            targetSelector: '[data-guide-target="checkin-methods"]',
          },
          {
            title: "填写场次名称并发布签到",
            description:
              "设置上课时间后点击「发布签到」，系统将在上课前 10 分钟开放、20 分钟后截止。",
            targetSelector: '[data-guide-target="checkin-publish"]',
          },
          {
            title: "实时查看本次签到与收尾",
            description:
              "进行中每 15 秒自动刷新签到名单，结束后记录会自动沉淀到本班出勤台账。",
            targetSelector: '[data-guide-target="checkin-session"]',
          },
        ]}
        prerequisites={[
          {
            label: classroom
              ? `当前已选教学班：${classroom.name}`
              : "尚未创建授课中的教学班",
            ready: Boolean(classroom),
            actionLabel: "去创建教学班",
            actionHref: `/teacher/courses/${parsed.data}/classrooms`,
          },
          {
            label: "导入本班学生名单后可准确统计实到与缺勤",
            ready: Boolean(classroom),
            actionLabel: "去核对学生名单",
            actionHref: `/teacher/courses/${parsed.data}/students${classroom ? `?classroomId=${classroom.id}` : ""}`,
          },
        ]}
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
