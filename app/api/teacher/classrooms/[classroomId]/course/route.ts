import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { classroomApiError } from "@/lib/classroom-api";
import { definedFieldErrors } from "@/lib/zod-errors";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  bindClassroomCourseSchema,
  classroomIdSchema,
} from "@/services/classrooms/schemas";
import { updateClassroomCourseBinding } from "@/services/classrooms/service";

interface ClassroomCourseRouteContext {
  params: Promise<{ classroomId: string }>;
}

export async function PATCH(
  request: Request,
  context: ClassroomCourseRouteContext,
) {
  const { classroomId } = await context.params;
  const parsedId = classroomIdSchema.safeParse(classroomId);
  if (!parsedId.success) {
    return apiError("班级 ID 格式无效", 400);
  }

  const body: unknown = await request.json().catch(() => null);
  const parsedInput = bindClassroomCourseSchema.safeParse(body);
  if (!parsedInput.success) {
    return apiError(
      "请选择有效的关联课程",
      400,
      definedFieldErrors(parsedInput.error.flatten().fieldErrors),
    );
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const classroom = await updateClassroomCourseBinding(
      teacher.id,
      parsedId.data,
      parsedInput.data.courseId,
      auditRequestContext(request),
    );
    return apiSuccess(classroom);
  } catch (error: unknown) {
    return classroomApiError(error);
  }
}
