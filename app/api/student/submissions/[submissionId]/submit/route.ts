import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { assignmentApiError } from "@/lib/assignment-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { submissionIdSchema } from "@/services/assignments/schemas";
import { scheduleBackgroundWorkerWakeup } from "@/services/background-jobs/wakeup";
import { submitStudentAssignment } from "@/services/assignments/service";

interface Context {
  params: Promise<{ submissionId: string }>;
}

export async function POST(_request: Request, context: Context) {
  const id = submissionIdSchema.safeParse((await context.params).submissionId);
  if (!id.success) return apiError("提交 ID 格式无效", 400);
  try {
    const student = await requireAuthenticatedUser([Role.STUDENT]);
    const result = await submitStudentAssignment(student.id, id.data);
    if (result.gradingInProgress) scheduleBackgroundWorkerWakeup();
    return apiSuccess(result);
  } catch (error: unknown) {
    return assignmentApiError(error);
  }
}
