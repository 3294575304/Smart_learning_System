import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import {
  provisioningApiError,
  refreshSuperAdminPages,
} from "@/lib/super-admin-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { deleteSchoolAdmin } from "@/services/super-admin/provisioning";
import { operateSchoolAdmin } from "@/services/super-admin/admin-operations";
import { adminOperationSchema } from "@/services/super-admin/admin-operations-schemas";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ adminId: string }> },
) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return apiError("请求格式错误", 400);
    const parsed = adminOperationSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) return apiError("请检查管理员操作参数", 400);
    const result = await operateSchoolAdmin(
      actor.id,
      (await params).adminId,
      parsed.data,
      auditRequestContext(request),
    );
    if (parsed.data.action !== "reveal") refreshSuperAdminPages();
    return apiSuccess(result, 200, { "cache-control": "private, no-store" });
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ adminId: string }> },
) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const result = await deleteSchoolAdmin(
      actor.id,
      (await params).adminId,
      auditRequestContext(request),
    );
    refreshSuperAdminPages();
    return apiSuccess(result, 200, { "cache-control": "no-store" });
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}
