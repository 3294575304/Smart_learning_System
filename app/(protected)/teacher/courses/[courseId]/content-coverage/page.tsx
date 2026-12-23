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
          <div className="flex flex-wrap items-center gap-2">
            <CourseFeatureGuide
              inline
              courseId={courseId}
              featureKey="content-coverage"
              title="内容覆盖检查"
              autoShow={!coverage?.graphVersion}
              steps={[
                {
                  title: "按四维诊断看板查看知识图谱闭环",
                  description:
                    "顶部四张卡片汇总题目覆盖与题量充足度、OBJ 正式确认率、学生评分覆盖及考核方案一致性，点击即可切换下方视图。",
                  targetSelector: '[data-guide-target="coverage-metrics"]',
                },
                {
                  title: "定位缺口知识点并就地补齐",
                  description:
                    "在未绑题或 OBJ 映射列表中，可直接新建题目或就地勾选确认目标，并实时同步至知识图谱。",
                  targetSelector: '[data-guide-target="coverage-gaps"]',
                },
                {
                  title: "批量关联已有题库或打开目标映射矩阵",
                  description:
                    "点击页签右侧「知识点—目标映射」或「批量关联题目」，按章节快速完善课程内容闭环。",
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
            <TeacherBackLink
              href={returnOrigin?.href ?? `/teacher/courses/${courseId}`}
            >
              {returnOrigin?.label ?? "返回课程"}
            </TeacherBackLink>
          </div>
        }
        description="核查正式知识图谱的题目覆盖、课程目标（OBJ）映射、学生评分覆盖与考核方案一致性。"
        title={`${coverage?.course.name ?? "课程"} · 内容覆盖检查`}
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
