import { Role } from "@prisma/client";

import { adminUserApiError } from "@/lib/admin-user-api";
import { apiError, apiSuccess } from "@/lib/api-response";
import {
  adminUserIdSchema,
  resetAdminUserPasswordSchema,
} from "@/services/admin/users/schemas";
import { resetAdminUserPassword } from "@/services/admin/users/service";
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
    const input = resetAdminUserPasswordSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!input.success)
      return apiError(input.error.issues[0]?.message ?? "请检查密码", 400);
    const credential = await resetAdminUserPassword(
      admin.id,
      id.data,
      input.data.updatedAt,
      auditRequestContext(request),
      input.data.newPassword,
    );
    return apiSuccess(credential, 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error: unknown) {
    return adminUserApiError(error);
  }
}
