import { Role } from "@prisma/client";
import { apiSuccess } from "@/lib/api-response";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  readCourseContributions,
  submitCourseContribution,
} from "@/services/accreditation/service";
import { courseParamsSchema } from "@/services/accreditation/schemas";
import {
  accreditationFailure,
  readAction,
} from "@/services/accreditation/http";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ courseId: string }> };
export async function GET(_request: Request, { params }: Context) {
  try {
    const user = await requireAuthenticatedUser([Role.TEACHER]);
    const { courseId } = courseParamsSchema.parse(await params);
    return apiSuccess(await readCourseContributions(user, courseId), 200, {
      "Cache-Control": "private, no-store",
    });
  } catch (error) {
    return accreditationFailure(error);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const user = await requireAuthenticatedUser([Role.TEACHER]);
    const { courseId } = courseParamsSchema.parse(await params);
    const result = await submitCourseContribution(
      user,
      courseId,
      await readAction(request, 100_000),
    );
    return apiSuccess({ id: result.id });
  } catch (error) {
    return accreditationFailure(error);
  }
}
