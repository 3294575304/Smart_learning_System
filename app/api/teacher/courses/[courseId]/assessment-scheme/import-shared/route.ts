import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { courseApiError } from "@/lib/course-api";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { importSharedAssessmentSchemeToCourse } from "@/services/courses/shared-baseline";

interface RouteContext {
  params: Promise<{ courseId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const { courseId } = await context.params;
  const parsedId = courseIdSchema.safeParse(courseId);
  if (!parsedId.success) {
    return apiError("课程 ID 格式无效", 400);
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const result = await importSharedAssessmentSchemeToCourse(
      teacher.id,
      parsedId.data,
      auditRequestContext(request),
    );
    return apiSuccess(result);
  } catch (error: unknown) {
    return courseApiError(error);
  }
}
