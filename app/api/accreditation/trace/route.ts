import { Role } from "@prisma/client";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { accreditationFailure } from "@/services/accreditation/http";
import { traceQuerySchema } from "@/services/accreditation/trace-events";
import { readEvaluationTrace } from "@/services/accreditation/service";
import { apiSuccess } from "@/lib/api-response";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const query = traceQuerySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return apiSuccess(await readEvaluationTrace(user, query), 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error) {
    return accreditationFailure(error);
  }
}
