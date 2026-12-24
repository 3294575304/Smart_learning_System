import { Role } from "@prisma/client";
import { notFound } from "next/navigation";
import { CourseContentCoverage } from "@/components/courses/course-content-coverage";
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
