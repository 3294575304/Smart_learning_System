import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import {
  dashboardApiError,
  privateNoStoreHeaders,
} from "@/services/admin/dashboard/errors";
import { z } from "zod";
import {
  governanceMetrics,
  type GovernanceStatus,
} from "@/services/ai/governance-metrics";
import { getUsageOverview } from "@/services/super-admin/usage-overview";
import { recentDays, beijingDay } from "@/services/super-admin/usage-range";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

const paramsSchema = z
  .object({
    days: z.enum(["7", "30"]).optional(),
    view: z.literal("status").optional(),
  })
  .strict();
export async function GET(request: Request) {
  try {
    const actor = await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const params = new URL(request.url).searchParams;
    const query = Object.fromEntries(params);
    const parsed = paramsSchema.safeParse(query);
    if (!parsed.success || Object.keys(query).length !== params.size)
      return apiError("统计参数无效", 400);
    const days = parsed.data.days === "30" ? 30 : 7;
    const data = await getUsageOverview(
      actor.id,
      recentDays(beijingDay(new Date()), days),
      { skipTrends: true },
    );
    const m = governanceMetrics(data, days);
    const status: GovernanceStatus = {
      days,
      generatedAt: m.generatedAt,
      quotaMode: m.quotaMode,
      externalCallsDisabled: m.externalCallsDisabled,
      issueCount: m.issueCount,
    };
    return apiSuccess(
      parsed.data.view ? status : m,
      200,
      privateNoStoreHeaders,
    );
  } catch (error: unknown) {
    return dashboardApiError(error);
  }
}
