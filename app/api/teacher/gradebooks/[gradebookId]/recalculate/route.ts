import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { gradebookApiError } from "@/lib/gradebook-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { gradebookIdSchema } from "@/services/gradebook/schemas";
import { recalculateTeacherGradebook } from "@/services/gradebook/service";

interface RouteContext {
  params: Promise<{ gradebookId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const id = gradebookIdSchema.safeParse((await context.params).gradebookId);
  if (!id.success) return apiError("形成性评价数据 ID 格式无效", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    return apiSuccess(await recalculateTeacherGradebook(teacher.id, id.data));
  } catch (error: unknown) {
    return gradebookApiError(error);
  }
}
