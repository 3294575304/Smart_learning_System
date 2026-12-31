import { Role } from "@prisma/client";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { querySchema } from "@/services/accreditation/schemas";
import { readReviewComparison } from "@/services/accreditation/service";
import { apiSuccess } from "@/lib/api-response";
import { z } from "zod";

const comparisonQuery = querySchema
  .pick({ workspaceId: true, cycleId: true })
  .required()
  .extend({ eventId: z.string().trim().min(1).max(100) });
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const { workspaceId, cycleId, eventId } = comparisonQuery.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return apiSuccess(
      await readReviewComparison(user, workspaceId, cycleId, eventId),
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    return accreditationFailure(error);
  }
}
