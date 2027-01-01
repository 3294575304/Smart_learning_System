import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { provisioningApiError } from "@/lib/super-admin-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  getWorkbench,
  getWorkbenchPage,
} from "@/services/super-admin/workbench";
import { workbenchPageSchema } from "@/services/super-admin/workbench-schemas";

export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const params = new URL(request.url).searchParams;
    const headers = { "cache-control": "private, no-store" };
    if (params.size === 0) {
      return apiSuccess(await getWorkbench(actor.id), 200, headers);
    }
    const query = Object.fromEntries(params);
    const parsed = workbenchPageSchema.safeParse(query);
    if (Object.keys(query).length !== params.size || !parsed.success) {
      return apiError("学校或分页参数无效", 400);
    }
    return apiSuccess(
      await getWorkbenchPage(actor.id, parsed.data),
      200,
      headers,
    );
  } catch (error: unknown) {
    return provisioningApiError(error);
  }
}
