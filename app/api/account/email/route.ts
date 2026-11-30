import { Role } from "@prisma/client";

import { apiError, apiSuccess } from "@/lib/api-response";
import { definedFieldErrors } from "@/lib/zod-errors";
import { bindLoginEmail, BindLoginEmailError } from "@/services/account/email";
import { bindLoginEmailSchema } from "@/services/account/schemas";
import {
  getErrorStatus,
  getSafeErrorMessage,
  requireAuthenticatedUser,
} from "@/services/auth/authorization";
import { auditRequestContext } from "@/services/audit/request-context";

export async function PATCH(request: Request) {
  try {
    const user = await requireAuthenticatedUser([Role.TEACHER, Role.STUDENT]);
    const parsed = bindLoginEmailSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) {
      return apiError(
        "请检查邮箱信息",
        400,
        definedFieldErrors(parsed.error.flatten().fieldErrors),
      );
    }
    return apiSuccess(
      await bindLoginEmail(user.id, parsed.data, auditRequestContext(request)),
    );
  } catch (error: unknown) {
    if (error instanceof BindLoginEmailError) {
      return apiError(error.message, error.status, error.fieldErrors);
    }
    return apiError(getSafeErrorMessage(error), getErrorStatus(error));
  }
}
