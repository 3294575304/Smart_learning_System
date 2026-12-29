import { NextRequest } from "next/server";
import { Role } from "@prisma/client";
import { apiError, apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { readSchoolGovernanceOverview } from "@/services/accreditation/school-overview";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN]);
    const cycleName = request.nextUrl.searchParams.get("cycleName")?.trim() || undefined;
    const overview = await readSchoolGovernanceOverview(user, { cycleName });
    return apiSuccess(overview, 200, { "Cache-Control": "private, no-store" });
  } catch (error) {
    return apiError(
      error instanceof Error ? error.message : "读取校级治理概览失败",
      500,
    );
  }
}
