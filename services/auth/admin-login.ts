import "server-only";

import { Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { hasAccreditationAdminGrant } from "@/services/accreditation/access";
import { roleHomePath } from "@/services/auth/authorization";
import { verifyPassword } from "@/services/auth/password";

export type AdminLoginAuthenticationResult =
  | {
      status: "authenticated";
      user: { id: string; role: Role; mustChangePassword: boolean };
      redirectTo: string;
    }
  | {
      status: "rejected";
    };

/**
 * 管理员统一入口认证：
 * - 超级管理员（SUPER_ADMIN）→ /super-admin
 * - 校级管理员（ADMIN）→ /admin
 * - 院级管理员 / 专业管理员（持有有效专业评价管理授权的账号）→ /teacher/accreditation/home
 *
 * 支持邮箱、用户名或工号登录；非管理授权的普通教师与学生一律拒绝。
 */
export async function authenticateAdminLogin(input: {
  identifier: string;
  password: string;
}): Promise<AdminLoginAuthenticationResult> {
  const matches = await prisma.user.findMany({
    where: {
      deletedAt: null,
      OR: [
        { email: input.identifier },
        { username: input.identifier },
        { profile: { teacherNo: input.identifier } },
      ],
    },
    select: {
      id: true,
      role: true,
      status: true,
      school: { select: { pausedAt: true } },
      mustChangePassword: true,
      passwordHash: true,
    },
    take: 2,
  });

  const account = matches.length === 1 ? matches[0] : null;
  const passwordIsValid = await verifyPassword(
    input.password,
    account?.passwordHash ?? null,
  );

  if (
    matches.length !== 1 ||
    !account ||
    !passwordIsValid ||
    account.status !== UserStatus.ACTIVE ||
    account.school?.pausedAt
  ) {
    return { status: "rejected" };
  }

  if (account.role === Role.ADMIN || account.role === Role.SUPER_ADMIN) {
    return {
      status: "authenticated",
      user: {
        id: account.id,
        role: account.role,
        mustChangePassword: account.mustChangePassword,
      },
      redirectTo: roleHomePath(account.role),
    };
  }

  if (account.role === Role.TEACHER) {
    const hasGrant = await hasAccreditationAdminGrant(account.id);
    if (hasGrant) {
      return {
        status: "authenticated",
        user: {
          id: account.id,
          role: account.role,
          mustChangePassword: account.mustChangePassword,
        },
        redirectTo: "/teacher/accreditation/home",
      };
    }
  }

  return { status: "rejected" };
}
