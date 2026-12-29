import { Role } from "@prisma/client";

import { adminUserApiError } from "@/lib/admin-user-api";
import { apiError, apiSuccess } from "@/lib/api-response";
import { adminUserIdSchema } from "@/services/admin/users/schemas";
import { viewInitialPassword } from "@/services/admin/users/service";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";

export async function POST(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    const admin = await requireAuthenticatedUser([Role.ADMIN]);
    const id = adminUserIdSchema.safeParse((await context.params).userId);
    if (!id.success) return apiError("用户 ID 格式无效", 400);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return apiError("请求格式错误", 400);
    const credential = await viewInitialPassword(
      admin.id,
      id.data,
      auditRequestContext(request),
    );
    return apiSuccess(credential, 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error: unknown) {
    return adminUserApiError(error);
  }
}
