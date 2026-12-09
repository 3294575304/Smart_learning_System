import { apiError, apiSuccess } from "@/lib/api-response";
import { definedFieldErrors } from "@/lib/zod-errors";
import { auditRequestContext } from "@/services/audit/request-context";
import {
  registerTeacherAccount,
  TeacherRegistrationError,
} from "@/services/auth/registration";
import { teacherRegisterSchema } from "@/services/auth/schemas";
import {
  MaintenanceModeError,
  SelfRegistrationDisabledError,
} from "@/services/system-config/errors";

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const parsed = teacherRegisterSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      "请检查注册信息",
      400,
      definedFieldErrors(parsed.error.flatten().fieldErrors),
    );
  }
  try {
    await registerTeacherAccount(parsed.data, auditRequestContext(request));
    return apiSuccess(
      { message: "教师账号注册成功，请使用账号和密码登录。" },
      201,
    );
  } catch (error: unknown) {
    if (
      error instanceof TeacherRegistrationError ||
      error instanceof MaintenanceModeError ||
      error instanceof SelfRegistrationDisabledError
    ) {
      return apiError(
        error.message,
        error.status,
        error instanceof TeacherRegistrationError
          ? error.fieldErrors
          : undefined,
      );
    }
    console.error("Failed to register teacher account", error);
    return apiError("注册暂时失败，请稍后重试", 500);
  }
}
