import { Role } from "@prisma/client";
import { apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { objectiveQuery } from "@/services/accreditation/objective-evidence";
import { readObjectiveEvidence } from "@/services/accreditation/service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const query = objectiveQuery.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return apiSuccess(await readObjectiveEvidence(user, query), 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error) {
    return accreditationFailure(error);
  }
}
