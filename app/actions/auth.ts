"use server";

import { Role } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { isAccreditationManagementOnly } from "@/services/accreditation/access";
import { authenticateAdminLogin } from "@/services/auth/admin-login";
import {
  getErrorStatus,
  getSafeErrorMessage,
  roleHomePath,
} from "@/services/auth/authorization";
import { validateLoginCaptcha } from "@/services/auth/captcha";
import { authenticateLogin } from "@/services/auth/login";
import type { LoginActionResult } from "@/services/auth/login-result";
import {
  claimStudentAccount,
  StudentClaimError,
} from "@/services/auth/registration";
import {
  adminLoginSchema,
  changePasswordSchema,
  changeInitialPasswordSchema,
  loginSchema,
  registerSchema,
} from "@/services/auth/schemas";
import {
  createSession,
  destroyCurrentSession,
  getCurrentUser,
} from "@/services/auth/session";
import type {
  AdminLoginInput,
  ChangePasswordInput,
  ChangeInitialPasswordInput,
  LoginInput,
  RegisterInput,
} from "@/services/auth/schemas";
import {
  changePassword,
  ChangePasswordError,
  changeInitialPassword,
  ChangeInitialPasswordError,
} from "@/services/auth/change-password";
import type { ActionResult } from "@/types/action-result";
import {
  MaintenanceModeError,
  SelfRegistrationDisabledError,
} from "@/services/system-config/errors";
import { assertRegistrationAvailable } from "@/services/system-config/policy";
import { getSystemConfig } from "@/services/system-config/service";

interface RedirectResult {
  redirectTo: string;
}

function fieldErrors(
  errors: Record<string, string[] | undefined>,
): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(errors).filter(
      (entry): entry is [string, string[]] => entry[1] !== undefined,
    ),
  );
}

export async function loginAction(
  input: LoginInput,
): Promise<LoginActionResult> {
  const parsed = loginSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: "请检查登录信息",
      status: 400,
      code: "INVALID_INPUT",
      fieldErrors: fieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  if (!(await validateLoginCaptcha(parsed.data))) {
    return {
      success: false,
      error: "验证码错误或已过期，请换一张后重试",
      status: 400,
      code: "CAPTCHA_INVALID",
      fieldErrors: { captchaAnswer: ["验证码错误或已过期"] },
    };
  }

  try {
    const authentication = await authenticateLogin({
      identifier: parsed.data.email,
      password: parsed.data.password,
    });

    if (authentication.status === "rejected") {
      if (authentication.reason === "school_unbound") {
        return {
          success: false,
          error: "该账号尚未绑定学校，请联系管理员处理",
          status: 403,
          code: "SCHOOL_UNBOUND",
          resolvedSchool: null,
        };
      }

      // 文案不区分「账号不存在 / 密码错 / 已停用」，避免文案级枚举信号。
      return {
        success: false,
        error: "账号或密码错误，或账号当前不可用",
        status: 401,
        code: "CREDENTIALS_INVALID",
        resolvedSchool: authentication.school,
      };
    }

    await prisma.user.update({
      where: { id: authentication.user.id },
      data: { lastLoginAt: new Date() },
    });
    await createSession(authentication.user.id);

    return {
      success: true,
      data: {
        redirectTo: authentication.user.mustChangePassword
          ? "/change-initial-password"
          : roleHomePath(authentication.user.role),
      },
    };
  } catch (error: unknown) {
    console.error("Failed to authenticate or create login session", error);
    return {
      success: false,
      error: getSafeErrorMessage(error),
      status: 500,
      code: "SESSION_FAILED",
    };
  }
}

/** 账号输入完成后用于只读展示学校；只接受精确标识，不返回账号信息。 */
export async function resolveLoginSchoolAction(
  identifier: string,
): Promise<{ name: string } | null> {
  const normalized = identifier.trim().includes("@")
    ? identifier.trim().toLowerCase()
    : identifier.trim().normalize("NFKC").toLocaleUpperCase("zh-CN");
  if (!normalized || normalized.length > 254) return null;

  const matches = await prisma.user.findMany({
    where: {
      role: { in: [Role.TEACHER, Role.STUDENT] },
      deletedAt: null,
      OR: [
        { email: normalized },
        { username: normalized },
        { profile: { studentNo: normalized } },
        { profile: { teacherNo: normalized } },
      ],
    },
    select: { school: { select: { name: true } } },
    take: 2,
  });
  return matches.length === 1 && matches[0].school
    ? { name: matches[0].school.name }
    : null;
}

export async function adminLoginAction(
  input: AdminLoginInput,
): Promise<ActionResult<RedirectResult>> {
  const parsed = adminLoginSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: "请检查登录信息",
      status: 400,
      fieldErrors: fieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  if (!(await validateLoginCaptcha(parsed.data))) {
    return {
      success: false,
      error: "验证码错误或已过期，请换一张后重试",
      status: 400,
      fieldErrors: { captchaAnswer: ["验证码错误或已过期"] },
    };
  }

  const authentication = await authenticateAdminLogin({
    identifier: parsed.data.email,
    password: parsed.data.password,
  });

  if (authentication.status === "rejected") {
    return {
      success: false,
      error: "账号或密码错误，或管理员账号当前不可用",
      status: 401,
    };
  }

  try {
    await prisma.user.update({
      where: { id: authentication.user.id },
      data: { lastLoginAt: new Date() },
    });
    await createSession(authentication.user.id);

    return {
      success: true,
      data: {
        redirectTo: authentication.user.mustChangePassword
          ? "/change-initial-password"
          : authentication.redirectTo,
      },
    };
  } catch (error: unknown) {
    console.error("Failed to create administrator login session", error);
    return {
      success: false,
      error: getSafeErrorMessage(error),
      status: 500,
    };
  }
}

export async function registerAction(
  input: RegisterInput,
): Promise<ActionResult<RedirectResult>> {
  const parsed = registerSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: "请检查注册信息",
      status: 400,
      fieldErrors: fieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  try {
    assertRegistrationAvailable(await getSystemConfig());
    const user = await claimStudentAccount(parsed.data);

    await createSession(user.id);

    return {
      success: true,
      data: { redirectTo: roleHomePath(user.role) },
    };
  } catch (error: unknown) {
    if (
      error instanceof SelfRegistrationDisabledError ||
      error instanceof MaintenanceModeError
    ) {
      return { success: false, error: error.message, status: error.status };
    }
    if (error instanceof StudentClaimError) {
      return {
        success: false,
        error: error.message,
        status: error.status,
        fieldErrors: error.fieldErrors,
      };
    }

    console.error("Failed to register student", error);
    return {
      success: false,
      error: "注册暂时失败，请稍后重试",
      status: 500,
    };
  }
}

export async function changeInitialPasswordAction(
  input: ChangeInitialPasswordInput,
): Promise<ActionResult<RedirectResult>> {
  const parsed = changeInitialPasswordSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: "请检查密码信息",
      status: 400,
      fieldErrors: fieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const currentUser = await getCurrentUser();
  if (!currentUser) {
    await destroyCurrentSession();
    return { success: false, error: "请先登录", status: 401 };
  }

  try {
    const result = await changeInitialPassword(currentUser.id, parsed.data);
    if (result.changed) {
      await createSession(currentUser.id);
    }

    return {
      success: true,
      data: { redirectTo: roleHomePath(result.role) },
    };
  } catch (error: unknown) {
    if (error instanceof ChangeInitialPasswordError) {
      return {
        success: false,
        error: error.message,
        status: 400,
        fieldErrors: error.fieldErrors,
      };
    }
    const status = getErrorStatus(error);
    if (status >= 500) {
      console.error("Failed to change initial password", error);
    }
    return {
      success: false,
      error: getSafeErrorMessage(error),
      status,
    };
  }
}

export async function changePasswordAction(
  input: ChangePasswordInput,
): Promise<ActionResult<{ changed: boolean }>> {
  const parsed = changePasswordSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false,
      error: "请检查密码信息",
      status: 400,
      fieldErrors: fieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const currentUser = await getCurrentUser();
  if (!currentUser) {
    await destroyCurrentSession();
    return { success: false, error: "请先登录", status: 401 };
  }

  try {
    await changePassword(currentUser.id, parsed.data);
    await createSession(currentUser.id);
    return { success: true, data: { changed: true } };
  } catch (error: unknown) {
    if (error instanceof ChangePasswordError) {
      return {
        success: false,
        error: error.message,
        status: error.status,
        fieldErrors: error.fieldErrors,
      };
    }
    const status = getErrorStatus(error);
    if (status >= 500) {
      console.error("Failed to change password", error);
    }
    return {
      success: false,
      error: getSafeErrorMessage(error),
      status,
    };
  }
}

export async function logoutAction(): Promise<ActionResult<RedirectResult>> {
  const user = await getCurrentUser();

  if (!user) {
    await destroyCurrentSession();
    return { success: false, error: "登录状态已失效", status: 401 };
  }

  const returnToAdminLogin =
    user.role === Role.ADMIN ||
    user.role === Role.SUPER_ADMIN ||
    (await isAccreditationManagementOnly(user));

  await destroyCurrentSession();
  return {
    success: true,
    data: { redirectTo: returnToAdminLogin ? "/admin-login" : "/login" },
  };
}
