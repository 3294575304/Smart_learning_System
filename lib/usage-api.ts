import { Role } from "@prisma/client";
import type { z } from "zod";
import { apiSuccess, apiError } from "@/lib/api-response";
import { provisioningApiError } from "@/lib/super-admin-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  validUsageRange,
  type UsageRange,
} from "@/services/super-admin/usage-range";

export function usageEndpoint<Q extends UsageRange>(
  schema: z.ZodType<Q, z.ZodTypeDef, unknown>,
  read: (actorId: string, query: Q) => Promise<unknown>,
) {
  return async function GET(request: Request) {
    try {
      const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
      const params = new URL(request.url).searchParams;
      const query = Object.fromEntries(params);
      const parsed = schema.safeParse(query);
      if (Object.keys(query).length !== params.size || !parsed.success)
        return apiError("筛选条件无效，请检查后重试", 400);
      if (!validUsageRange(parsed.data))
        return apiError("请选择截至今天、最多连续 31 天的日期范围", 400);
      return apiSuccess(await read(actor.id, parsed.data), 200, {
        "Cache-Control": "private, no-store",
      });
    } catch (error) {
      return provisioningApiError(error);
    }
  };
}
