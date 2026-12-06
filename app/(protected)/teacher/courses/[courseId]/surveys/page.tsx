import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { SurveyListWorkspace } from "@/components/course-surveys/survey-list-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getTeacherCourse } from "@/services/courses/service";
import { listTeacherCourseSurveys } from "@/services/course-surveys/service";
import { getTeacherCourseClassroomForPage } from "@/services/courses/page-context";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";

export default async function TeacherCourseSurveysPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const courseId = courseIdSchema.safeParse((await params).courseId);
  if (!courseId.success) notFound();
  const query = await searchParams;
  const classroomIdQuery =
    typeof query.classroomId === "string" ? query.classroomId : undefined;
  const sectionQuery =
    typeof query.section === "string" ? query.section : undefined;
  const fromQuery = typeof query.from === "string" ? query.from : undefined;
  const classroom = await getTeacherCourseClassroomForPage(
    teacher.id,
    courseId.data,
    classroomIdQuery,
  );
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: courseId.data,
        classroomId: classroom?.id,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    analyticsBackHref ??
    returnOrigin?.href ??
    withClassroomQuery(`/teacher/courses/${courseId.data}`, classroom?.id);
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");
  try {
    const [course, surveys] = await Promise.all([
      getTeacherCourse(teacher.id, courseId.data),
      listTeacherCourseSurveys(teacher.id, courseId.data, {}),
    ]);
    return (
      <section className="space-y-6">
        <PageHeader
          actions={
            <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
          }
          description={`${course.name} · 从正式教学大纲生成可审核问卷，不计入课程成绩，按小样本保护规则汇总反馈。`}
          title="结课教学质量问卷"
        />
        <SurveyListWorkspace
          key={`${courseId.data}:${classroom?.id ?? "all"}`}
          courseName={course.name}
          initialClassroomId={classroom?.id}
          classrooms={course.linkedClassrooms
            .filter(
              (item) => item.status === "ACTIVE" || item.status === "COMPLETED",
            )
            .map((item) => ({ id: item.id, name: item.name }))}
          courseId={courseId.data}
          initialSurveys={surveys}
          guide={
            <CourseFeatureGuide
              courseId={courseId.data}
              featureKey="surveys"
              classroomId={classroom?.id}
              title="结课问卷"
              autoShow={surveys.length === 0}
              steps={[
                {
                  title: "新建结课问卷草稿",
                  description:
                    "点击「新建问卷草稿」，可基于当前正式教学大纲自动生成可审核问卷（明确不计入成绩）。",
                  targetSelector: '[data-guide-target="survey-create"]',
                },
                {
                  title: "按状态筛选草稿与已发布问卷",
                  description:
                    "可按全部、草稿、收集中、已结束快速筛选，实时跟进各班问卷回收进度。",
                  targetSelector: '[data-guide-target="survey-filters"]',
                },
                {
                  title: "结束收集并汇总供质量报告引用",
                  description:
                    "进入问卷详情发布、关闭并生成汇总后，教学质量报告可直接引用匿名统计与脱敏建议。",
                  targetSelector: '[data-guide-target="survey-list"]',
                },
              ]}
              prerequisites={[
                {
                  label:
                    course.linkedClassrooms.length > 0
                      ? `已有 ${course.linkedClassrooms.length} 个可用教学班`
                      : "尚未创建教学班",
                  ready: course.linkedClassrooms.length > 0,
                  actionLabel: "去创建教学班",
                  actionHref: `/teacher/courses/${courseId.data}/classrooms`,
                },
              ]}
            />
          }
        />
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
