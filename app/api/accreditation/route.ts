import { Role } from "@prisma/client";
import { apiSuccess, apiError } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { querySchema } from "@/services/accreditation/schemas";
import {
  accreditationFailure,
  readAction,
} from "@/services/accreditation/http";
import {
  readTeacherCourseOptions,
  readAccreditation,
  mutateAccreditation,
} from "@/services/accreditation/service";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const { workspaceId, cycleId, teacherId, revealReason } = querySchema.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (teacherId) {
      if (!workspaceId) return apiError("请先选择专业", 422);
      return apiSuccess(
        await readTeacherCourseOptions(user, workspaceId, teacherId, cycleId),
        200,
        { "Cache-Control": "private, no-store" },
      );
    }
    return apiSuccess(
      await readAccreditation(user, workspaceId, cycleId, revealReason),
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    return accreditationFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.ADMIN, Role.TEACHER]);
    const result = await mutateAccreditation(
      user,
      await readAction(request, 2_000_000),
    );
    return apiSuccess(
      {
        id: result.id,
        createdCycleId:
          "createdCycleId" in result ? result.createdCycleId : undefined,
        report: "report" in result ? result.report : undefined,
        comparisonReport:
          "comparisonReport" in result ? result.comparisonReport : undefined,
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  } catch (error) {
    return accreditationFailure(error);
  }
}
