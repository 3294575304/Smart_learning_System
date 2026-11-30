import "server-only";

import { AuditAction, Prisma, Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import type { BindLoginEmailData } from "@/services/account/schemas";
import {
  AuthenticationError,
  AuthorizationError,
} from "@/services/auth/policy";
import { verifyPassword } from "@/services/auth/password";
import { writeUserAuditLog } from "@/services/audit/repository";
import type {
  AuditRequestContext,
  AuditUserSnapshot,
} from "@/services/audit/types";

export class BindLoginEmailError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string[]> = {},
    readonly status: 400 | 409 = 400,
  ) {
    super(message);
    this.name = "BindLoginEmailError";
  }
}

function toUserSnapshot(
  user: {
    email: string | null;
    role: Role;
    status: UserStatus;
    profile: {
      displayName: string;
      studentNo: string | null;
      teacherNo: string | null;
    } | null;
  },
  email: string | null,
): AuditUserSnapshot {
  return {
    displayName: user.profile?.displayName ?? null,
    email,
    studentNo: user.profile?.studentNo ?? null,
    teacherNo: user.profile?.teacherNo ?? null,
    role: user.role,
    status: user.status,
  };
}

/**
 * 师生自助绑定/更换登录邮箱：需要验证当前密码，邮箱全局唯一。
 * 管理员不再代设师生邮箱，历史账号可在此补齐。
 */
export async function bindLoginEmail(
  userId: string,
  input: BindLoginEmailData,
  context: AuditRequestContext,
): Promise<{ email: string; changed: boolean }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      deletedAt: true,
      passwordHash: true,
      profile: {
        select: { displayName: true, studentNo: true, teacherNo: true },
      },
    },
  });
  if (!user || user.deletedAt || user.status !== UserStatus.ACTIVE) {
    throw new AuthenticationError("登录状态已失效");
  }
  if (user.role !== Role.TEACHER && user.role !== Role.STUDENT) {
    throw new AuthorizationError("只有师生账号需要绑定登录邮箱");
  }
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new BindLoginEmailError("当前密码不正确", {
      currentPassword: ["当前密码不正确"],
    });
  }
  if (user.email === input.email) {
    return { email: input.email, changed: false };
  }

  const conflictMessage = "该邮箱已被其他账号绑定";
  try {
    await prisma.$transaction(async (transaction) => {
      const owner = await transaction.user.findFirst({
        where: {
          email: { equals: input.email, mode: "insensitive" },
          id: { not: userId },
        },
        select: { id: true },
      });
      if (owner) {
        throw new BindLoginEmailError(
          conflictMessage,
          { email: [conflictMessage] },
          409,
        );
      }

      const updated = await transaction.user.update({
        where: { id: userId },
        data: { email: input.email },
        select: { email: true },
      });
      await writeUserAuditLog(transaction, {
        actorId: userId,
        action: AuditAction.USER_UPDATED,
        targetId: userId,
        summary: `本人绑定登录邮箱：${updated.email}`,
        beforeData: toUserSnapshot(user, user.email),
        afterData: toUserSnapshot(user, updated.email),
        context,
      });
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new BindLoginEmailError(
        conflictMessage,
        { email: [conflictMessage] },
        409,
      );
    }
    throw error;
  }

  return { email: input.email, changed: true };
}
