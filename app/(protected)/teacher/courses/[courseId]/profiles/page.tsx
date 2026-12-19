import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import {
  CourseProfilesListWorkspace,
  ProfileDirectory,
  ProfileBackLink,
} from "@/components/courses/course-profiles-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { PageIndex } from "@/components/dashboard/page-index";
import {
  analyticsSearchParams,
  isAnalyticsOrigin,
} from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { studentProfilePathSchema } from "@/services/learner-profiles/schemas";
import {
  listTeacherCourseLearnerProfiles,
  getCourseProfileDirectory,
} from "@/services/learner-profiles/service";

type Props = {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstString(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function TeacherCourseProfilesPage({
  params,
  searchParams,
}: Props) {
  const teacher = await requirePageRole(Role.TEACHER);
  const path = studentProfilePathSchema.safeParse(await params);
  if (!path.success) notFound();
  const rawQuery = await searchParams;
  const classroomIdQuery = firstString(rawQuery.classroomId);
  const sectionQuery = firstString(rawQuery.section);
  const fromQuery = firstString(rawQuery.from);
  const pageQuery = firstString(rawQuery.page);
  const keywordQuery = firstString(rawQuery.keyword)?.slice(0, 100);
  const evidenceStateQuery = firstString(rawQuery.evidenceState);

  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  const analyticsBackHref = isAnalyticsOrigin(fromQuery)
    ? `/teacher/results?${analyticsSearchParams({
        courseId: path.data.courseId,
        classroomId: classroomIdQuery,
        section: sectionQuery,
      }).toString()}`
    : null;
  const backHref =
    returnOrigin?.href ??
    analyticsBackHref ??
    withClassroomQuery(
      `/teacher/courses/${path.data.courseId}`,
      classroomIdQuery,
    );
  const backLabel = analyticsBackHref
    ? "返回学情分析"
    : (returnOrigin?.label ?? "返回课程");

  const pageHref = (page: number) => {
    const params = new URLSearchParams({ page: String(page) });
    if (classroomIdQuery) params.set("classroomId", classroomIdQuery);
    if (keywordQuery) params.set("keyword", keywordQuery);
    if (evidenceStateQuery) params.set("evidenceState", evidenceStateQuery);
    for (const key of [
      "from",
      "fromCourseId",
      "fromSubpage",
      "fromClassroomId",
      "section",
    ] as const) {
      const value = firstString(rawQuery[key]);
      if (value && (key !== "section" || value !== "ALL")) {
        params.set(key, value);
      }
    }
    return `?${params.toString()}`;
  };

  try {
    const directory = await getCourseProfileDirectory(
      teacher.id,
      path.data.courseId,
      classroomIdQuery,
    );
    const result =
      directory ??
      (await listTeacherCourseLearnerProfiles(teacher.id, path.data.courseId, {
        classroomId: classroomIdQuery,
        keyword: keywordQuery,
        evidenceState: evidenceStateQuery,
        page: /^\d+$/.test(pageQuery ?? "") ? Number(pageQuery) : 1,
      }));
    return (
      <section className="w-full min-w-0 space-y-5">
        <PageHeader
          actions={
            <ProfileBackLink
              href={backHref}
              label={backLabel}
              followClassroom={
                !returnOrigin || returnOrigin.type === "analytics"
              }
            />
          }
          description="按班级查看在读学生；知识掌握度是本课程的学习画像，证据不足时明确提示。"
          title={`${result.course.name} · 班级画像概览`}
        />
        <CourseFeatureGuide
          courseId={path.data.courseId}
          featureKey="profiles"
          classroomId={classroomIdQuery}
          title="课程画像"
          autoShow={result.items.length === 0}
          steps={[
            {
              title: "按教学班切换画像范围",
              description:
                "选择具体教学班查看本班在读学生的知识掌握度分布与风险预警。",
              targetSelector: '[data-guide-target="profiles-classroom"]',
            },
            {
              title: "按证据状态筛选关注对象",
              description:
                "可单独筛出「证据不足」或「可形成结论」的学生，未评估不会误判为零分。",
              targetSelector: '[data-guide-target="profiles-evidence"]',
            },
            {
              title: "检索学生并查看详情证据",
              description:
                "通过姓名或学号定位学生，点进个人画像即可查看各知识点掌握证据与更新时间。",
              targetSelector: '[data-guide-target="profiles-filterbar"]',
            },
          ]}
          prerequisites={[
            {
              label:
                result.classrooms.length > 0
                  ? `已关联 ${result.classrooms.length} 个教学班`
                  : "尚未创建教学班",
              ready: result.classrooms.length > 0,
              actionLabel: "去创建教学班",
              actionHref: `/teacher/courses/${path.data.courseId}/classrooms`,
            },
          ]}
        />
        {"pagination" in result ? (
          <>
            <CourseProfilesListWorkspace
              analyticsFrom={fromQuery}
              analyticsSection={sectionQuery}
              classrooms={result.classrooms}
              courseId={path.data.courseId}
              initialEvidenceState={evidenceStateQuery ?? ""}
              initialKeyword={keywordQuery ?? ""}
              items={result.items}
              selectedClassroomId={classroomIdQuery}
              totalCount={result.pagination.total}
            />
            <PageIndex
              ariaLabel="学生画像分页"
              hrefForPage={pageHref}
              page={result.pagination.page}
              summary={`第 ${result.pagination.page} / ${result.pagination.totalPages} 页`}
              totalPages={result.pagination.totalPages}
            />
          </>
        ) : (
          <ProfileDirectory
            courseId={path.data.courseId}
            classrooms={result.classrooms}
            directory={result.items}
            analyticsFrom={fromQuery}
            analyticsSection={sectionQuery}
          />
        )}
      </section>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
