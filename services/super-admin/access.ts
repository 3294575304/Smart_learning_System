import "server-only";
import { Role, UserStatus, type Prisma } from "@prisma/client";
import { AuthorizationError } from "@/services/auth/policy";

export async function requireSuperAdmin(
  tx: Prisma.TransactionClient,
  actorId: string,
) {
  if (!actorId) throw new AuthorizationError();
  const actor = await tx.user.findUnique({
    where: {
      id: actorId,
      role: Role.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      mustChangePassword: false,
    },
    select: { id: true },
  });
  if (!actor)
    throw new AuthorizationError("只有已启用的超级管理员可以执行此操作");
}
