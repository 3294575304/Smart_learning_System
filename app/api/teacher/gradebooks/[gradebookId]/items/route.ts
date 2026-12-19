import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { gradebookApiError } from "@/lib/gradebook-api";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  createManualGradeItemSchema,
  gradebookIdSchema,
} from "@/services/gradebook/schemas";
import { createTeacherManualGradeItem } from "@/services/gradebook/service";

interface RouteContext {
  params: Promise<{ gradebookId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const gradebookId = gradebookIdSchema.safeParse(
    (await context.params).gradebookId,
  );
  if (!gradebookId.success) return apiError("形成性评价数据 ID 格式无效", 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("请求内容必须是合法 JSON", 400);
  }

  const input = createManualGradeItemSchema.safeParse(body);
  if (!input.success) {
    return apiError("成绩项参数无效", 400, input.error.flatten().fieldErrors);
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    return apiSuccess(
      await createTeacherManualGradeItem(
        teacher.id,
        gradebookId.data,
        input.data,
        auditRequestContext(request),
      ),
      201,
    );
  } catch (error: unknown) {
    return gradebookApiError(error);
  }
}
