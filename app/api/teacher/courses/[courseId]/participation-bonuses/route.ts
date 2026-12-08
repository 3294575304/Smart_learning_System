import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { gradebookApiError } from "@/lib/gradebook-api";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { courseIdSchema } from "@/services/courses/schemas";
import { classroomParticipationBonusSchema } from "@/services/gradebook/schemas";
import { awardClassroomParticipationBonus } from "@/services/gradebook/service";

export async function POST(
  request: Request,
  context: { params: Promise<{ courseId: string }> },
) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const courseId = courseIdSchema.safeParse((await context.params).courseId);
    const input = classroomParticipationBonusSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!courseId.success || !input.success) {
      return apiError(
        "请选择学生并输入 0.01 到 100 之间的加分，最多保留两位小数。",
        400,
      );
    }
    return apiSuccess(
      await awardClassroomParticipationBonus(
        teacher.id,
        courseId.data,
        input.data,
        auditRequestContext(request),
      ),
    );
  } catch (error) {
    return gradebookApiError(error);
  }
}
