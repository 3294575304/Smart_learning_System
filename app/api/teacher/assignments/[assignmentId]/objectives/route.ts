import { Role } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { apiError, apiSuccess } from "@/lib/api-response";
import { assignmentApiError } from "@/lib/assignment-api";
import { definedFieldErrors } from "@/lib/zod-errors";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import {
  assignmentIdSchema,
  assignmentObjectivesUpdateSchema,
} from "@/services/assignments/schemas";
import { updateTeacherAssignmentObjectives } from "@/services/assignments/service";

interface Context {
  params: Promise<{ assignmentId: string }>;
}

export async function PATCH(request: Request, context: Context) {
  const id = assignmentIdSchema.safeParse((await context.params).assignmentId);
  if (!id.success) return apiError("作业 ID 格式无效", 400);

  const body: unknown = await request.json().catch(() => null);
  const parsed = assignmentObjectivesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      "请检查课程目标关联参数",
      400,
      definedFieldErrors(parsed.error.flatten().fieldErrors),
    );
  }

  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const updated = await updateTeacherAssignmentObjectives(
      teacher.id,
      id.data,
      parsed.data.objectiveCodes,
    );
    revalidatePath("/teacher/results");
    revalidatePath("/teacher/assignments");
    return apiSuccess(updated);
  } catch (error: unknown) {
    return assignmentApiError(error);
  }
}
