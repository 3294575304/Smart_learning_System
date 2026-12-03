import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { questionApiError } from "@/lib/question-api";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { getQuestionImportJobStatus } from "@/services/question-import/background-job";
import { QuestionImportError } from "@/services/question-import/errors";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  context: { params: Promise<{ jobId: string }> },
) {
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const { jobId } = await context.params;
    const status = await getQuestionImportJobStatus(
      jobId,
      teacher.id,
      Role.TEACHER,
    );
    return apiSuccess(status);
  } catch (error: unknown) {
    if (error instanceof QuestionImportError) {
      return apiError(error.message, error.status, undefined, error.code);
    }
    return questionApiError(error);
  }
}
