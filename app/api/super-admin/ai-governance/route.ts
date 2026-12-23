import { Role } from "@prisma/client";

import { apiSuccess } from "@/lib/api-response";
import {
  dashboardApiError,
  privateNoStoreHeaders,
} from "@/services/admin/dashboard/errors";
import { getAIGovernanceMetrics } from "@/services/ai/governance-metrics";
import { requireAuthenticatedUser } from "@/services/auth/authorization";

export async function GET(request: Request) {
  try {
    await requireAuthenticatedUser([Role.SUPER_ADMIN]);
    const rawDays = new URL(request.url).searchParams.get("days");
    const days = rawDays === "30" ? 30 : 7;
    return apiSuccess(
      await getAIGovernanceMetrics(days),
      200,
      privateNoStoreHeaders,
    );
  } catch (error: unknown) {
    return dashboardApiError(error);
  }
}
