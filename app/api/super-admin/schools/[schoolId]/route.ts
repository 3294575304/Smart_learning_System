import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { definedFieldErrors } from "@/lib/zod-errors";
import {
  provisioningApiError,
  refreshSuperAdminPages,
} from "@/lib/super-admin-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";
import { deletePartnerSchool } from "@/services/super-admin/provisioning";
import { partnerSchoolIdSchema } from "@/services/super-admin/provisioning-schemas";
import { updatePartnerSchool } from "@/services/super-admin/school-operations";
import {
  terminatePartnerSchoolSchema,
  updatePartnerSchoolSchema,
} from "@/services/super-admin/school-operations-schemas";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ schoolId: string }> },
) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const parsed = partnerSchoolIdSchema.safeParse((await params).schoolId);
    if (!parsed.success) return apiError("学校标识无效", 400);
    const body = updatePartnerSchoolSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!body.success)
      return apiError(
        "请检查学校信息及操作类型",
        400,
        definedFieldErrors(body.error.flatten().fieldErrors),
      );
    const result = await updatePartnerSchool(
      actor.id,
      parsed.data,
      body.data,
      auditRequestContext(request),
    );
    refreshSuperAdminPages();
    return apiSuccess(result, 200, { "cache-control": "no-store" });
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ schoolId: string }> },
) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const parsed = partnerSchoolIdSchema.safeParse((await params).schoolId);
    if (!parsed.success) return apiError("学校标识无效", 400);
    const body = terminatePartnerSchoolSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!body.success) return apiError("请完整输入学校全称以确认解除合作", 400);
    const result = await deletePartnerSchool(
      actor.id,
      parsed.data,
      auditRequestContext(request),
      body.data.confirmName,
    );
    refreshSuperAdminPages();
    return apiSuccess(result, 200, { "cache-control": "no-store" });
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}
