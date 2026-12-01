import { Role } from "@prisma/client";
import { z } from "zod";

import { apiError, apiSuccess } from "@/lib/api-response";
import { courseApiError } from "@/lib/course-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getTeacherCategorySharedSummary } from "@/services/courses/shared-baseline";

const categoryIdSchema = z.string().trim().min(1).max(64);

interface RouteContext {
  params: Promise<{ categoryId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { categoryId } = await context.params;
  const parsedId = categoryIdSchema.safeParse(categoryId);
  if (!parsedId.success) {
    return apiError("课程分类 ID 格式无效", 400);
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const summary = await getTeacherCategorySharedSummary(
      teacher.id,
      parsedId.data,
    );
    return apiSuccess(summary);
  } catch (error: unknown) {
    return courseApiError(error);
  }
}
