import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { accreditationFailure } from "@/services/accreditation/http";
import {
  createTieredAccount,
  createTieredAccountSchema,
} from "@/services/accreditation/role-provisioning";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const actor = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const body: unknown = await request.json().catch(() => null);
    const parsed = createTieredAccountSchema.safeParse(body);
    if (!parsed.success) {
      const firstErr =
        Object.values(parsed.error.flatten().fieldErrors).flat()[0] ??
        "请核对账号信息";
      return apiError(firstErr, 400);
    }
    const credential = await createTieredAccount(actor, parsed.data);
    return apiSuccess(credential, 201, { "Cache-Control": "private, no-store" });
  } catch (error) {
    return accreditationFailure(error);
  }
}
