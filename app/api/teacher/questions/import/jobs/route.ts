import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { questionApiError } from "@/lib/question-api";
import { auditRequestContext } from "@/services/audit/request-context";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { scheduleBackgroundWorkerWakeup } from "@/services/background-jobs/wakeup";
import { enqueueQuestionImportJob } from "@/services/question-import/background-job";
import { QuestionImportError } from "@/services/question-import/errors";
import { questionImportCommitSchema } from "@/services/question-import/schemas";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = questionImportCommitSchema.safeParse(body);
  if (!parsed.success) return apiError("请检查导入题目、答案及知识点。", 400);
  try {
    const teacher = await requireAuthenticatedUser([Role.TEACHER]);
    const job = await enqueueQuestionImportJob({
      actorId: teacher.id,
      role: Role.TEACHER,
      targetLabel: "共享题库",
      input: parsed.data,
      context: auditRequestContext(request),
    });
    scheduleBackgroundWorkerWakeup();
    return apiSuccess(job, 202);
  } catch (error: unknown) {
    if (error instanceof QuestionImportError) {
      return apiError(error.message, error.status, undefined, error.code);
    }
    return questionApiError(error);
  }
}
