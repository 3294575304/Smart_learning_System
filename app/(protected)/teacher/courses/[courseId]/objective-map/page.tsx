import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { CourseObjectiveMapWorkspace } from "@/components/courses/course-objective-map-workspace";
import { PageHeader } from "@/components/dashboard/page-header";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requirePageRole } from "@/services/auth/page-authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { getCourseObjectiveMap } from "@/services/learner-profiles/concept-objectives";

export default async function CourseObjectiveMapPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const parsed = courseIdSchema.safeParse((await params).courseId);
  if (!parsed.success) notFound();
  let map;
  try {
    map = await getCourseObjectiveMap(teacher.id, parsed.data);
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
  const query = await searchParams;
  const returnOrigin = resolveTeacherReturnOrigin(query);
  const courseBase = `/teacher/courses/${parsed.data}`;

  return (
    <section className="space-y-5">
      <PageHeader
        actions={
          <TeacherBackLink href={returnOrigin?.href ?? courseBase}>
            {returnOrigin?.label ?? "返回课程"}
          </TeacherBackLink>
        }
        description={`维护知识点与课程目标（基于正式大纲 v${map.syllabusVersion ?? "—"}）的映射。绑题、改目标或发布新图谱时自动刷新推断候选；教师确认或手动指定的映射实时同步至知识图谱与学生端「按目标查看掌握度」，不参与课程目标达成度公式计算。`}
        title={`${map.course.name} · 知识点—目标映射`}
      />

      <CourseObjectiveMapWorkspace
        courseId={parsed.data}
        initialMap={map}
        initialShowPreview={query.preview === "1"}
      />
    </section>
  );
}
