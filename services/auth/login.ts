import "server-only";

import { Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { ResolvedSchool } from "@/services/auth/login-result";
import { verifyPassword } from "@/services/auth/password";

export type LoginRejectionReason =
  | "account_not_found"
  | "account_ambiguous"
  | "password_mismatch"
  | "account_inactive"
  | "school_unbound";

export type LoginAuthenticationResult =
  | {
      status: "authenticated";
      user: { id: string; role: Role; mustChangePassword: boolean };
      school: ResolvedSchool;
    }
  | {
      status: "rejected";
      reason: LoginRejectionReason;
      /**
       * 唯一识别到账号时回传其学校，用于"密码错但学校已识别"的展示。
       * 该值与密码是否正确无关，因此不构成密码 oracle。
       */
      school: ResolvedSchool | null;
    };

/**
 * 用登录标识（邮箱 / 自选账号 / 学号 / 工号）解析账号并校验凭据。
 *
 * 学校不再由调用方指定：登录标识在库中均为全局唯一，
 * 「标识 → 账号 → 学校」是确定性映射，因此可由服务端自行解析。
 * 学号与工号共用同一标识空间，一条 OR 查询即可覆盖。
 */
export async function authenticateLogin(input: {
  identifier: string;
  password: string;
}): Promise<LoginAuthenticationResult> {
  const matches = await prisma.user.findMany({
    where: {
      role: { in: [Role.TEACHER, Role.STUDENT] },
      // 软删除账号不参与解析：既不展示其学校，也不进入可登录集合。
      deletedAt: null,
      OR: [
        { email: input.identifier },
        { username: input.identifier },
        { profile: { studentNo: input.identifier } },
        { profile: { teacherNo: input.identifier } },
      ],
    },
    select: {
      id: true,
      role: true,
      status: true,
      mustChangePassword: true,
      passwordHash: true,
      school: { select: { id: true, name: true, pausedAt: true } },
    },
    take: 2,
  });

  const account = matches.length === 1 ? matches[0] : null;
  const school: ResolvedSchool | null = account?.school
    ? { id: account.school.id, name: account.school.name }
    : null;

  // 账号不存在时也要跑一次 bcrypt，避免用响应时间推断账号是否存在。
  const passwordIsValid = await verifyPassword(
    input.password,
    account?.passwordHash ?? null,
  );

  if (matches.length > 1) {
    // 不记录标识符本身，避免日志落入可识别的账号信息。
    console.warn("Ambiguous login identifier matched multiple accounts");
    return { status: "rejected", reason: "account_ambiguous", school: null };
  }
  if (!account) {
    return { status: "rejected", reason: "account_not_found", school: null };
  }
  if (!passwordIsValid) {
    return { status: "rejected", reason: "password_mismatch", school };
  }
  if (account.status !== UserStatus.ACTIVE || account.school?.pausedAt) {
    return { status: "rejected", reason: "account_inactive", school };
  }
  if (!school) {
    return { status: "rejected", reason: "school_unbound", school: null };
  }

  return {
    status: "authenticated",
    user: {
      id: account.id,
      role: account.role,
      mustChangePassword: account.mustChangePassword,
    },
    school,
  };
}
