import { EmptyState } from "@/components/dashboard/empty-state";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { RandomStudentPicker } from "@/components/courses/random-student-picker";
import { PageHeader } from "@/components/dashboard/page-header";
import { Role } from "@prisma/client";
import { School, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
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
          <TeacherBackLink href={backHref}>
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
      />
      <CourseFeatureGuide
        courseId={parsed.data}
        featureKey="random-picker"
        classroomId={classroom?.id}
        title="随机选人"
        autoShow={!classroom || students.length === 0}
        steps={[
          {
            title: "设置上课班级、抽取人数与投屏",
            description:
              "可切换同课程其他授课班、调整单次抽取人数（1/2/3/5 人），并一键开启提示音或全屏投屏。",
            targetSelector: '[data-guide-target="picker-controls"]',
          },
          {
            title: "点击按钮或按空格键随机抽取",
            description:
              "点击「随机抽取」或直接按键盘 Space 键即可开始滚动点名，同一轮内自动防重复。",
            targetSelector: '[data-guide-target="picker-draw"]',
          },
          {
            title: "查看本轮点名记录与重置",
            description:
              "右侧实时记录本轮已抽中同学，刷新页面自动保留进度；抽完或需重抽时可随时重置本轮。",
            targetSelector: '[data-guide-target="picker-history"]',
          },
        ]}
        prerequisites={[
          {
            label: classroom
              ? `当前班级：${classroom.name}（${students.length} 名在读学生）`
              : "尚未创建授课中班级",
            ready: Boolean(classroom) && students.length > 0,
            actionLabel: classroom ? "去导入本班名单" : "去创建教学班",
            actionHref: classroom
              ? `/teacher/courses/${parsed.data}/students?classroomId=${classroom.id}`
              : `/teacher/courses/${parsed.data}/classrooms`,
          },
        ]}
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
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Link
                className="tt-btn"
                href={withClassroomQuery(
                  `/teacher/courses/${parsed.data}/students`,
                  classroom.id,
                )}
              >
                查看学生名单
              </Link>
              {activeClassrooms
                .filter((item) => item.id !== classroom.id)
                .slice(0, 3)
                .map((other) => (
                  <Link
                    key={other.id}
                    className="tt-btn-line"
                    href={withClassroomQuery(
                      `/teacher/courses/${parsed.data}/random-picker`,
                      other.id,
                    )}
                  >
                    切换到「{other.name}」
                  </Link>
                ))}
            </div>
          }
          description="待学生加入班级或导入名单后，即可在此随机抽取课堂发言同学。"
          icon={Users}
          title="暂无可抽取的在读学生"
        />
      ) : (
        <RandomStudentPicker
          key={classroom.id}
          classroomId={classroom.id}
          classrooms={activeClassrooms.map((item) => ({
            id: item.id,
            name: item.name,
          }))}
          courseId={parsed.data}
          students={students}
        />
      )}
    </section>
  );
}
