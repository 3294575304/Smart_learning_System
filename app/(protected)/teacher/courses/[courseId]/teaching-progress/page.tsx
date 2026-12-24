import { Role } from "@prisma/client";
import { notFound } from "next/navigation";

import { TeachingProgressPanel } from "@/components/courses/teaching-progress-panel";
import { resolveTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import {
  getRecommendationPolicy,
  getTeachingProgress,
} from "@/services/course-recommendations/service";

export default async function TeachingProgressPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const teacher = await requirePageRole(Role.TEACHER);
  const { courseId } = await params;
  const rawQuery = await searchParams;
  const classroomId =
    typeof rawQuery.classroomId === "string" ? rawQuery.classroomId : undefined;
  const returnOrigin = resolveTeacherReturnOrigin(rawQuery);
  try {
    const [data, policy] = await Promise.all([
      getTeachingProgress(teacher.id, courseId, classroomId),
      getRecommendationPolicy(teacher.id, courseId),
    ]);
    return (
      <TeachingProgressPanel
        key={classroomId ?? "default"}
        backHref={returnOrigin?.href ?? `/teacher/courses/${courseId}`}
        backLabel={returnOrigin?.label ?? "返回课程"}
        courseId={courseId}
        data={data}
        policy={policy}
      />
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
