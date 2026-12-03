import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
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
      <CourseFeatureGuide
        courseId={id.data}
        featureKey="students"
        classroomId={classroom?.id}
        title="学生名单"
        autoShow={data.items.length === 0}
        steps={[
          {
            title: "选择教学班并批量导入名单",
            description:
              "点击「批量导入名单」上传模板文件，系统将按学号自动建号并绑定对应教学班。",
            targetSelector: '[data-guide-target="roster-import"]',
          },
          {
            title: "零星补录或手动添加学生",
            description:
              "如有补选或插班学生，可点击「添加学生」直接按学号与姓名加入本班名单。",
            targetSelector: '[data-guide-target="roster-add"]',
          },
          {
            title: "筛选核对认领与在读状态",
            description:
              "可按班级、待认领/已移出状态或姓名学号快速检索，维护转入与移出记录。",
            targetSelector: '[data-guide-target="roster-filters"]',
          },
        ]}
        prerequisites={[
          {
            label:
              data.classrooms.length > 0
                ? `已创建 ${data.classrooms.length} 个教学班`
                : "尚未创建教学班",
            ready: data.classrooms.length > 0,
            actionLabel: "去创建教学班",
            actionHref: `/teacher/courses/${id.data}/classrooms`,
          },
        ]}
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
