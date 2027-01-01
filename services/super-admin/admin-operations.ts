import "server-only";
import { AuditAction, Role, UserStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { adminUserIdSchema } from "@/services/admin/users/schemas";
import { writeUserAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import {
  initialReceipt,
  openReceipt,
} from "@/services/auth/initial-credential";
import { hashPassword } from "@/services/auth/password";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { generateTempPassword } from "@/services/auth/temp-password";
import { requireSuperAdmin } from "./access";
import {
  adminOperationSchema,
  type AdminOperation,
} from "./admin-operations-schemas";
import { ProvisioningError } from "./provisioning-errors";
import { lockSchool } from "./school-lock";

type Tx = Prisma.TransactionClient;

export async function lockOpenSchool(tx: Tx, id: string) {
  const school = await lockSchool(tx, id);
  if (school.pausedAt)
    throw new ProvisioningError("学校已暂停合作，请先恢复合作。");
  return { id: school.id, name: school.name };
}

const adminSelect = {
  id: true,
  schoolId: true,
  email: true,
  status: true,
  mustChangePassword: true,
  passwordChangedAt: true,
  updatedAt: true,
  handoverFromId: true,
  profile: { select: { displayName: true } },
} satisfies Prisma.UserSelect;

export async function lockSchoolAdmin(
  tx: Tx,
  rawId: string,
  allowDetached = false,
) {
  const parsed = adminUserIdSchema.safeParse(rawId);
  if (!parsed.success) throw new ProvisioningError("管理员 ID 格式无效", 400);
  const where = { id: parsed.data, role: Role.ADMIN, deletedAt: null };
  const binding = await tx.user.findFirst({
    where,
    select: { schoolId: true },
  });
  if (!binding) throw new ResourceNotFoundError("高校管理员不存在");
  if (binding.schoolId) {
    // First serialize school-wide operations, then lock the account against
    // self-service password changes. Re-read its binding after both locks.
    await lockOpenSchool(tx, binding.schoolId);
  } else if (!allowDetached) {
    throw new ProvisioningError("该管理员未绑定合作学校。");
  }
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${parsed.data} FOR UPDATE`;
  const account = await tx.user.findFirst({
    where: { ...where, schoolId: binding.schoolId },
    select: adminSelect,
  });
  if (!account) throw new ResourceNotFoundError("高校管理员不存在或归属已变更");
  return account;
}

type Account = Awaited<ReturnType<typeof lockSchoolAdmin>>;

export function adminSnapshot(a: Account) {
  return {
    schoolId: a.schoolId ?? undefined,
    email: a.email,
    displayName: a.profile?.displayName ?? null,
    role: Role.ADMIN,
    status: a.status,
  };
}

export function firstLoginPending(
  a: Pick<Account, "mustChangePassword" | "passwordChangedAt">,
) {
  return a.mustChangePassword && a.passwordChangedAt === null;
}

export async function replaceAdminCredential(
  tx: Tx,
  userId: string,
  password: string,
  hash: string,
) {
  const receipt = initialReceipt(password, hash);
  if (receipt) {
    await tx.initialCredential.upsert({
      where: { userId },
      create: { userId, ...receipt.create },
      update: receipt.create,
    });
  } else {
    // Missing key: no recoverable copy, even when an older receipt existed.
    await tx.initialCredential.deleteMany({ where: { userId } });
  }
  await tx.authSession.deleteMany({ where: { userId } });
  return Boolean(receipt);
}

async function ensureAdminRemains(
  tx: Tx,
  account: Account,
  replacementId?: string,
) {
  // A first-login invitation can be withdrawn before anyone has taken office.
  if (
    !replacementId &&
    (account.status !== UserStatus.ACTIVE ||
      firstLoginPending(account) ||
      !account.schoolId)
  )
    return;
  if (replacementId && firstLoginPending(account))
    throw new ProvisioningError("待激活管理员不能发起交接。");
  if (replacementId && account.handoverFromId)
    throw new ProvisioningError("请先完成当前接任流程。");
  if (!account.schoolId || account.id === replacementId)
    throw new ProvisioningError("请选择同校的其他管理员。");
  const replacement = await tx.user.findFirst({
    where: {
      id: replacementId ?? { not: account.id },
      schoolId: account.schoolId,
      role: Role.ADMIN,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      mustChangePassword: false,
    },
    select: {
      id: true,
      profile: { select: { displayName: true } },
      handoverFromId: true,
    },
  });
  if (!replacement) {
    throw new ProvisioningError(
      replacementId
        ? "接任人须为同校已启用且完成改密的其他管理员。"
        : "学校须保留至少一位已完成改密的管理员，请先完成交接。",
    );
  }
  if (replacementId) {
    if (replacement.handoverFromId && replacement.handoverFromId !== account.id)
      throw new ProvisioningError("该接任人已关联其他交接，请先处理原交接。");
    const invited = await tx.user.findUnique({
      where: { handoverFromId: account.id },
      select: { id: true },
    });
    if (invited && invited.id !== replacement.id)
      throw new ProvisioningError("请使用已邀请的接任人，或先撤销原邀请。");
    return replacement;
  }
}

type StatusAction =
  | { action: "delete" | "enable" | "disable" }
  | { action: "handover"; replacementId: string };

async function changeAdminStatus(
  tx: Tx,
  actorId: string,
  account: Account,
  input: StatusAction,
  context: AuditRequestContext,
) {
  const { action } = input;
  const enable = action === "enable",
    remove = action === "delete";
  const status = enable ? UserStatus.ACTIVE : UserStatus.INACTIVE;
  if (!remove && status === account.status)
    throw new ProvisioningError("账号状态已变化，请刷新后重试。");
  const replacement = enable
    ? undefined
    : await ensureAdminRemains(
        tx,
        account,
        input.action === "handover" ? input.replacementId : undefined,
      );
  const beforeData = adminSnapshot(account);
  await tx.user.update({
    where: { id: account.id },
    data: {
      status,
      ...(!enable ? { handoverFromId: null } : {}),
      ...(remove ? { deletedAt: new Date(), email: null } : {}),
    },
  });
  if (!enable) {
    await tx.user.updateMany({
      where: {
        handoverFromId: account.id,
        schoolId: account.schoolId,
        role: Role.ADMIN,
      },
      data: { handoverFromId: null },
    });
    await tx.authSession.deleteMany({ where: { userId: account.id } });
  }
  if (remove)
    await tx.initialCredential.deleteMany({ where: { userId: account.id } });
  const name = beforeData.displayName ?? account.id;
  const summary = replacement
    ? `高校管理员交接：${name} → ${replacement.profile?.displayName ?? replacement.id}`
    : `${remove ? "删除" : enable ? "启用" : "停用"}高校管理员账号：${name}`;
  await writeUserAuditLog(tx, {
    actorId,
    targetId: account.id,
    action: enable ? AuditAction.USER_ENABLED : AuditAction.USER_DISABLED,
    summary,
    beforeData,
    afterData: { ...beforeData, status, email: remove ? null : account.email },
    context,
  });
  return { id: account.id };
}

export async function deleteSchoolAdmin(
  actorId: string,
  rawId: string,
  context: AuditRequestContext,
) {
  return prisma.$transaction(async (tx) => {
    await requireSuperAdmin(tx, actorId);
    const account = await lockSchoolAdmin(tx, rawId, true);
    return changeAdminStatus(
      tx,
      actorId,
      account,
      { action: "delete" },
      context,
    );
  });
}

async function revealPassword(tx: Tx, account: Account) {
  if (!account.mustChangePassword)
    throw new ProvisioningError("管理员本人已修改密码，无法查看。");
  const receipt = await tx.initialCredential.findUnique({
    where: { userId: account.id },
    select: { envelope: true, user: { select: { passwordHash: true } } },
  });
  if (!receipt) throw new ProvisioningError("该密码未留存，可重置为临时密码。");
  const password = openReceipt(receipt.envelope, receipt.user.passwordHash);
  if (!password)
    throw new ProvisioningError("密码凭据不可用，请联系运维人员或重置密码。");
  return { password, retained: true };
}

export async function operateSchoolAdmin(
  actorId: string,
  id: string,
  input: AdminOperation,
  context: AuditRequestContext,
): Promise<
  { id: string } | { id: string; password: string; retained: boolean }
> {
  const checked = adminOperationSchema.safeParse(input);
  if (!checked.success) throw new ProvisioningError("管理员操作参数无效", 400);
  const command = checked.data;
  let issued: { password: string; hash: string } | undefined;
  if (command.action === "reset") {
    await requireSuperAdmin(prisma, actorId);
    const password = generateTempPassword();
    issued = { password, hash: await hashPassword(password) };
  }
  return prisma.$transaction(async (tx) => {
    await requireSuperAdmin(tx, actorId);
    const account = await lockSchoolAdmin(tx, id);
    if (command.action !== "reset" && command.action !== "reveal")
      return changeAdminStatus(tx, actorId, account, command, context);
    if (account.status !== UserStatus.ACTIVE)
      throw new ProvisioningError("请先启用管理员账号。");

    let credential: { password: string; retained: boolean };
    if (command.action === "reset" && issued) {
      if (account.updatedAt.getTime() !== new Date(command.updatedAt).getTime())
        throw new ProvisioningError("账号已变化，请刷新后再重置密码。");
      await tx.user.update({
        where: { id: account.id },
        data: {
          passwordHash: issued.hash,
          mustChangePassword: true,
          passwordChangedAt: firstLoginPending(account) ? null : new Date(),
        },
      });
      const retained = await replaceAdminCredential(
        tx,
        account.id,
        issued.password,
        issued.hash,
      );
      credential = { password: issued.password, retained };
    } else {
      credential = await revealPassword(tx, account);
    }
    const snapshot = adminSnapshot(account);
    const verb =
      command.action === "reset"
        ? "重置密码"
        : firstLoginPending(account)
          ? "查看初始密码"
          : "查看临时密码";
    await writeUserAuditLog(tx, {
      actorId,
      action: AuditAction.USER_UPDATED,
      targetId: account.id,
      summary: `${verb} · ${snapshot.displayName ?? account.id}`,
      beforeData: snapshot,
      afterData: snapshot,
      context,
    });
    return { id: account.id, ...credential };
  });
}
