import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseAnnouncementManager } from "@/components/courses/course-announcement-manager";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { listCourseAnnouncements } from "@/services/course-announcements/service";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";

export default async function CourseAnnouncementsPage({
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

  const initialResult = classroom
    ? await listCourseAnnouncements(teacher.id, {
        courseId: parsed.data,
        classroomId: classroom.id,
        page: 1,
        pageSize: 20,
      })
    : {
        items: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
      };

  return (
    <section className="space-y-6">
      <PageHeader
        title="课程通知"
        description={`${course.name} · 发布通知给本班学生，并查看历史与已读情况。`}
        actions={
          <TeacherBackLink
            href={returnOrigin?.href ?? `/teacher/courses/${parsed.data}`}
          >
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <CourseFeatureGuide
        courseId={parsed.data}
        featureKey="announcements"
        classroomId={classroom?.id}
        title="课程通知"
        autoShow={initialResult.items.length === 0}
        steps={[
          {
            title: "点击「写通知」创建班级通知",
            description:
              "支持单班或多班群发通知，填写标题与正文后可存为草稿或立即推送给在读学生。",
            targetSelector: '[data-guide-target="announcement-create"]',
          },
          {
            title: "按发布状态筛选草稿与已发通知",
            description:
              "快速切换全部、草稿、已发布或已撤回视图，支持重新编辑、复制或整批撤回。",
            targetSelector: '[data-guide-target="announcement-filters"]',
          },
          {
            title: "按班级与关键词检索并查看已读",
            description:
              "在工具栏切换班级或搜索标题正文，并在下方列表随时查看学生已读统计。",
            targetSelector: '[data-guide-target="announcement-toolbar"]',
          },
        ]}
        prerequisites={[
          {
            label:
              activeClassrooms.length > 0
                ? `已有 ${activeClassrooms.length} 个授课中班级`
                : "尚未创建授课中班级",
            ready: activeClassrooms.length > 0,
            actionLabel: "去创建教学班",
            actionHref: `/teacher/courses/${parsed.data}/classrooms`,
          },
        ]}
      />
      <CourseAnnouncementManager
        classrooms={activeClassrooms.map((item) => ({
          id: item.id,
          name: item.name,
        }))}
        courseId={parsed.data}
        initialClassroomId={classroom?.id ?? ""}
        initialResult={initialResult}
      />
    </section>
  );
}
