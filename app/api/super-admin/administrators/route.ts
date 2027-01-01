import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { definedFieldErrors } from "@/lib/zod-errors";
import {
  provisioningApiError,
  refreshSuperAdminPages,
} from "@/lib/super-admin-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import {
  createSchoolAdmin,
  provisionSchoolAdmin,
} from "@/services/super-admin/provisioning";
import { provisionAdminSchema } from "@/services/super-admin/admin-operations-schemas";
import { createSchoolAdminSchema } from "@/services/super-admin/provisioning-schemas";

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return apiError("请求格式错误", 400);
    const body: unknown = await request.json().catch(() => null);
    const manual =
      typeof body === "object" &&
      body !== null &&
      ("password" in body || "confirmPassword" in body);
    const parsed = (
      manual ? createSchoolAdminSchema : provisionAdminSchema
    ).safeParse(body);
    if (!parsed.success)
      return apiError(
        "请检查管理员信息",
        400,
        definedFieldErrors(parsed.error.flatten().fieldErrors),
      );
    const context = auditRequestContext(request);
    const result =
      "password" in parsed.data
        ? await createSchoolAdmin(actor.id, parsed.data, context)
        : await provisionSchoolAdmin(actor.id, parsed.data, context);
    refreshSuperAdminPages();
    return apiSuccess(result, 201, { "cache-control": "private, no-store" });
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}
