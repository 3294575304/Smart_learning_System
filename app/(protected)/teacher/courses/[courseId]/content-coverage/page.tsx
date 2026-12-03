import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { CourseContentCoverage } from "@/components/courses/course-content-coverage";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { getTeacherCourseContentCoverage } from "@/services/courses/content-coverage";
import { courseIdSchema } from "@/services/courses/schemas";

type CoverageOpen = "gaps" | "evidence" | "all";

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseOpen(value: string | undefined): CoverageOpen | undefined {
  return value === "gaps" || value === "evidence" || value === "all"
    ? value
    : undefined;
}

export default async function CourseCoveragePage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const scope = courseIdSchema.safeParse((await params).courseId);
  if (!scope.success) notFound();
  const courseId = scope.data;
  const search = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(search);
  const open = parseOpen(firstValue(search.open));
  const createdName = firstValue(search.created)?.slice(0, 40);
  const coverage = await getTeacherCourseContentCoverage(
    teacher.id,
    courseId,
  ).catch((error: unknown) => {
    if (error instanceof ResourceNotFoundError) notFound();
    console.error("Course content coverage query failed", {
      courseId,
      error: error instanceof Error ? error.name : "UnknownError",
    });
    return null;
  });

  return (
    <section className="w-full min-w-0 space-y-5">
      <PageHeader
        actions={
          <TeacherBackLink
            href={returnOrigin?.href ?? `/teacher/courses/${courseId}`}
          >
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
        description="核查正式知识图谱与题库覆盖情况，快速定位缺口知识点。"
        title={`${coverage?.course.name ?? "课程"} · 内容覆盖自检`}
      />
      <CourseFeatureGuide
        courseId={courseId}
        featureKey="content-coverage"
        title="内容覆盖自检"
        autoShow={!coverage?.graphVersion}
        steps={[
          {
            title: "查看知识图谱题目与证据覆盖率",
            description:
              "顶部指标卡汇总当前正式知识图谱的总知识点数、已绑题比例及已有评分证据比例。",
            targetSelector: '[data-guide-target="coverage-metrics"]',
          },
          {
            title: "定位 0 题缺口知识点并直接补题",
            description:
              "在未绑题知识点列表中，可为任意缺口直接新建题目或跳转 AI 出题自动绑定。",
            targetSelector: '[data-guide-target="coverage-gaps"]',
          },
          {
            title: "批量关联已有题库或补齐目标映射",
            description:
              "点击右上角「批量关联题目」或「知识点—目标映射」，快速完善课程内容闭环。",
            targetSelector: '[data-guide-target="coverage-actions"]',
          },
        ]}
        prerequisites={[
          {
            label: coverage?.graphVersion
              ? `已发布正式知识图谱 v${coverage.graphVersion}`
              : "尚未发布正式知识图谱",
            ready: Boolean(coverage?.graphVersion),
            actionLabel: "去发布知识图谱",
            actionHref: `/teacher/courses/${courseId}/knowledge-graph`,
          },
        ]}
      />
      <CourseContentCoverage
        courseId={courseId}
        coverage={coverage}
        hideHeading
        notice={
          createdName
            ? `已创建题目并绑定到「${createdName}」，该知识点已计入覆盖。可继续补下一个。`
            : null
        }
        open={open}
        showAllGaps={
          open === "gaps" ||
          open === "all" ||
          firstValue(search.limit) === "all"
        }
      />
    </section>
  );
}
