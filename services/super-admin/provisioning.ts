import "server-only";

import { schoolKey } from "@/services/schools/key";
import { AuditAction, Prisma, Role, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { generateTempPassword } from "@/services/auth/temp-password";
import { initialReceipt } from "@/services/auth/initial-credential";
import { requireSuperAdmin } from "./access";
import {
  adminSnapshot,
  firstLoginPending,
  lockSchoolAdmin,
  lockOpenSchool,
  replaceAdminCredential,
} from "./admin-operations";
import {
  provisionAdminSchema,
  type ProvisionAdminData,
} from "./admin-operations-schemas";
import { hashPassword } from "@/services/auth/password";
import {
  writeSystemConfigAuditLog,
  writeUserAuditLog,
} from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { ProvisioningError } from "@/services/super-admin/provisioning-errors";
import {
  createPartnerSchoolSchema,
  createSchoolAdminSchema,
  updateSchoolAdminSchema,
  partnerSchoolIdSchema,
  type CreatePartnerSchoolData,
  type CreateSchoolAdminData,
  type UpdateSchoolAdminData,
} from "@/services/super-admin/provisioning-schemas";
import type {
  CreatedPartnerSchool,
  CreatedSchoolAdmin,
} from "@/services/super-admin/provisioning-types";
import { deleteSchoolAssetIfUnused } from "@/services/schools/service";
import { lockSchool } from "./school-lock";

export { requireSuperAdmin };
export { deleteSchoolAdmin } from "./admin-operations";

export async function deletePartnerSchool(
  actorId: string,
  rawSchoolId: string,
  context: AuditRequestContext,
  confirmName: string,
): Promise<{ id: string }> {
  const schoolId = partnerSchoolIdSchema.parse(rawSchoolId);
  let deleted: {
    id: string;
    logoStorageKey: string | null;
    nameImageStorageKey: string | null;
  };
  try {
    deleted = await prisma.$transaction(async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const school = await lockSchool(tx, schoolId);
      if (!confirmName || confirmName.trim() !== school.name)
        throw new ProvisioningError("校名不匹配，请重新核对学校全称", 400);
      if (await tx.accreditationCollege.count({ where: { schoolId } }))
        throw new ProvisioningError(
          "该校仍关联认证学院，无法解除合作。请先处理关联数据，或暂停合作。",
        );
      const unboundByRole = await tx.user.groupBy({
        by: ["role"],
        where: { schoolId: school.id },
        _count: { _all: true },
      });
      const detachedCounts = Object.fromEntries(
        unboundByRole.map(({ role, _count }) => [role, _count._all]),
      );
      // Preserve catalog rows and historical course references while removing
      // the school tenant. Deactivate the rows so private catalogs do not become
      // available as shared legacy options to other schools.
      await tx.courseTemplate.updateMany({
        where: { schoolId: school.id },
        data: { schoolId: null, isActive: false },
      });
      await tx.questionCourseCategory.updateMany({
        where: { schoolId: school.id },
        data: { schoolId: null, isActive: false },
      });
      // 共享基线外键会级联删除，解除前保留原分类的教学资源指针。
      await tx.courseCategorySharedBaseline.updateMany({
        where: { schoolId },
        data: { schoolId: null },
      });
      await tx.authSession.deleteMany({
        where: { user: { schoolId } },
      });
      await tx.initialCredential.deleteMany({
        where: { user: { schoolId, role: Role.ADMIN } },
      });
      await tx.user.updateMany({
        where: { schoolId: school.id },
        data: {
          schoolId: null,
          status: UserStatus.INACTIVE,
          handoverFromId: null,
        },
      });
      await tx.school.delete({ where: { id: school.id } });
      await writeSystemConfigAuditLog(tx, {
        actorId,
        action: AuditAction.SYSTEM_CONFIG_UPDATED,
        targetId: school.id,
        summary: `解除合作关系：${school.name}`,
        beforeData: {
          schoolId: school.id,
          schoolName: school.name,
          provinceCode: school.provinceCode,
        },
        afterData: { deleted: true, detachedCounts },
        context,
      });
      return school;
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    )
      throw new ProvisioningError(
        "学校关联数据已发生变化，无法解除关系，请刷新后重试",
      );
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    )
      throw new ResourceNotFoundError("学校不存在或已删除");
    throw error;
  }
  const cleanup = await Promise.allSettled([
    ...(deleted.logoStorageKey
      ? [deleteSchoolAssetIfUnused(deleted.logoStorageKey, "logoStorageKey")]
      : []),
    ...(deleted.nameImageStorageKey
      ? [
          deleteSchoolAssetIfUnused(
            deleted.nameImageStorageKey,
            "nameImageStorageKey",
          ),
        ]
      : []),
  ]);
  if (cleanup.some((result) => result.status === "rejected"))
    console.error("School deletion succeeded but unused asset cleanup failed");
  return { id: deleted.id };
}

export async function createPartnerSchool(
  actorId: string,
  input: CreatePartnerSchoolData,
  context: AuditRequestContext,
): Promise<CreatedPartnerSchool> {
  const data = createPartnerSchoolSchema.parse(input);
  try {
    return await prisma.$transaction(async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const existing = await tx.school.findFirst({
        where: { name: { equals: data.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing)
        throw new ProvisioningError("该学校已存在，请直接为其创建管理员");
      const key = schoolKey(data.name);
      const school = await tx.school.create({
        data: { key, name: data.name, provinceCode: data.provinceCode },
        select: { id: true, name: true, provinceCode: true },
      });
      await writeSystemConfigAuditLog(tx, {
        actorId,
        action: AuditAction.SYSTEM_CONFIG_UPDATED,
        targetId: school.id,
        summary: `添加合作学校：${school.name}`,
        beforeData: {},
        afterData: {
          schoolId: school.id,
          schoolName: school.name,
          provinceCode: school.provinceCode,
        },
        context,
      });
      return school;
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ProvisioningError("该学校已存在，请刷新学校目录");
    throw error;
  }
}

export async function createSchoolAdmin(
  actorId: string,
  input: CreateSchoolAdminData,
  context: AuditRequestContext,
): Promise<CreatedSchoolAdmin> {
  const data = createSchoolAdminSchema.parse(input);
  const { account } = await insertSchoolAdmin(
    actorId,
    data,
    data.password,
    context,
  );
  return account;
}

export async function provisionSchoolAdmin(
  actorId: string,
  input: ProvisionAdminData,
  context: AuditRequestContext,
) {
  const data = provisionAdminSchema.parse(input);
  const password = generateTempPassword();
  const { account, retained } = await insertSchoolAdmin(
    actorId,
    data,
    password,
    context,
  );
  return { ...account, password, retained };
}

async function insertSchoolAdmin(
  actorId: string,
  data: ProvisionAdminData,
  password: string,
  context: AuditRequestContext,
) {
  await requireSuperAdmin(prisma, actorId);
  const passwordHash = await hashPassword(password);
  const receipt = initialReceipt(password, passwordHash);
  try {
    return await prisma.$transaction(async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const school = await lockOpenSchool(tx, data.schoolId);
      if (data.handoverFromId) {
        const source = await tx.user.findFirst({
          where: {
            id: data.handoverFromId,
            schoolId: school.id,
            handoverFromId: null,
            role: Role.ADMIN,
            status: UserStatus.ACTIVE,
            deletedAt: null,
            OR: [
              { mustChangePassword: false },
              { passwordChangedAt: { not: null } },
            ],
          },
          select: { id: true },
        });
        if (!source)
          throw new ProvisioningError(
            "原管理员必须是本校已激活且启用的管理员。",
          );
        const pending = await tx.user.findUnique({
          where: { handoverFromId: source.id },
          select: { id: true },
        });
        if (pending)
          throw new ProvisioningError("该管理员已有接任人，请先处理现有交接。");
      }
      const existing = await tx.user.findFirst({
        where: { email: { equals: data.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing)
        throw new ProvisioningError("该邮箱已被使用，请使用其他邮箱");
      const user = await tx.user.create({
        data: {
          email: data.email,
          passwordHash,
          initialCredential: receipt,
          handoverFromId: data.handoverFromId,
          role: Role.ADMIN,
          status: UserStatus.ACTIVE,
          schoolId: school.id,
          mustChangePassword: true,
          profile: { create: { displayName: data.displayName } },
        },
        select: { id: true },
      });
      await writeUserAuditLog(tx, {
        actorId,
        action: AuditAction.USER_CREATED,
        targetId: user.id,
        summary: data.handoverFromId
          ? `邀请高校管理员接任人：${data.displayName}`
          : `为${school.name}创建高校管理员：${data.displayName}`,
        beforeData: null,
        afterData: {
          schoolId: school.id,
          displayName: data.displayName,
          email: data.email,
          role: Role.ADMIN,
          status: UserStatus.ACTIVE,
        },
        context,
      });
      await writeSystemConfigAuditLog(tx, {
        actorId,
        action: AuditAction.SYSTEM_CONFIG_UPDATED,
        targetId: school.id,
        summary: `绑定高校管理员：${data.displayName} → ${school.name}`,
        beforeData: {},
        afterData: {
          schoolId: school.id,
          schoolName: school.name,
          adminId: user.id,
          ...(data.handoverFromId
            ? { handoverFromId: data.handoverFromId }
            : {}),
        },
        context,
      });
      return {
        account: {
          id: user.id,
          email: data.email,
          displayName: data.displayName,
          school,
        },
        retained: Boolean(receipt),
      };
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ProvisioningError("该邮箱已被使用，请使用其他邮箱");
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    )
      throw new ProvisioningError("学校信息已发生变化，请刷新后重新选择");
    throw error;
  }
}

export async function updateSchoolAdmin(
  actorId: string,
  adminId: string,
  input: UpdateSchoolAdminData,
  context: AuditRequestContext,
): Promise<{ id: string; email: string; displayName: string }> {
  await requireSuperAdmin(prisma, actorId);
  const { displayName, email, password } = updateSchoolAdminSchema.parse(input);
  const passwordHash = password ? await hashPassword(password) : undefined;
  try {
    return await prisma.$transaction(async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const before = await lockSchoolAdmin(tx, adminId);
      if (passwordHash && before.status !== UserStatus.ACTIVE)
        throw new ProvisioningError("请先启用管理员账号。");
      const updated = await tx.user.update({
        where: { id: before.id },
        data: {
          email,
          ...(passwordHash
            ? {
                passwordHash,
                mustChangePassword: true,
                passwordChangedAt: firstLoginPending(before)
                  ? null
                  : new Date(),
              }
            : {}),
          profile: {
            upsert: {
              create: { displayName },
              update: { displayName },
            },
          },
        },
        select: {
          id: true,
          email: true,
          profile: { select: { displayName: true } },
        },
      });
      if (passwordHash && password)
        await replaceAdminCredential(tx, before.id, password, passwordHash);
      const beforeData = adminSnapshot(before);
      await writeUserAuditLog(tx, {
        actorId,
        action: AuditAction.USER_UPDATED,
        targetId: before.id,
        summary: passwordHash
          ? `更新高校管理员账号并重置密码：${displayName}`
          : `更新高校管理员账号：${displayName}`,
        beforeData,
        afterData: { ...beforeData, displayName, email },
        context,
      });
      return {
        id: updated.id,
        email: updated.email ?? email,
        displayName: updated.profile?.displayName ?? displayName,
      };
    });
  } catch (error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new ProvisioningError("该邮箱已被其他用户使用");
    throw error;
  }
}
