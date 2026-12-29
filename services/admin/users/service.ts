import "server-only";

import {
  AuditAction,
  MembershipStatus,
  Prisma,
  Role,
  StudentIdentityStatus,
  UserStatus,
} from "@prisma/client";

import {
  initialReceipt,
  openReceipt,
} from "@/services/auth/initial-credential";
import { loadManagerRoles } from "./manager-roles";
import { generateTempPassword } from "@/services/auth/temp-password";
import { prisma } from "@/lib/prisma";
import { AdminUserOperationError } from "@/services/admin/users/errors";
import { requireAdminSchoolId } from "@/services/admin/school-scope";
import {
  assertCanChangeUserRole,
  assertCanChangeUserStatus,
  assertRoleTransitionHasNoBoundData,
} from "@/services/admin/users/policy";
import { ADMIN_MANAGED_ROLES } from "@/services/admin/users/schemas";
import {
  countActiveAdmins,
  createAdminManagedUser,
  deleteUserSessions,
  findAdminUserById,
  findUserWithAccountIdentifier,
  findUserWithEmail,
  loadAdminUserPage,
  updateAdminManagedUser,
  type AdminUserRecord,
} from "@/services/admin/users/repository";
import { normalizeStudentName } from "@/services/student-identities/normalization";
import type {
  AdminManagedRole,
  AdminUserListQuery,
  CreateAdminUserData,
  UpdateAdminUserData,
} from "@/services/admin/users/schemas";
import type {
  ManagerRole,
  AdminUserListResult,
  AdminUserView,
  RoleBoundRecordCounts,
} from "@/services/admin/users/types";
import {
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { hashPassword } from "@/services/auth/password";
import { writeUserAuditLog } from "@/services/audit/repository";
import type {
  AuditRequestContext,
  AuditUserSnapshot,
} from "@/services/audit/types";

const SERIALIZABLE_RETRY_LIMIT = 3;

function isAdminManagedRole(role: Role): role is AdminManagedRole {
  return ADMIN_MANAGED_ROLES.some((managedRole) => managedRole === role);
}

function loginAccount(record: AdminUserRecord) {
  return (
    record.username ??
    record.profile?.studentNo ??
    record.profile?.teacherNo ??
    record.email
  );
}

function accountIdentifierLabel(record: AdminUserRecord): string {
  return loginAccount(record) ?? "未设置登录账号";
}

function toAdminUserView(
  record: AdminUserRecord,
  grants: ManagerRole[] = [],
): AdminUserView {
  if (!isAdminManagedRole(record.role)) {
    throw new ResourceNotFoundError("用户不存在");
  }

  const managerRoles =
    record.role === Role.TEACHER && record.status === UserStatus.ACTIVE
      ? grants
      : [];
  return {
    id: record.id,
    username: record.username,
    loginAccount: loginAccount(record),
    loginPath:
      record.role === Role.ADMIN || managerRoles.length > 0
        ? "/admin-login"
        : "/login",
    managerRoles,
    mustChangePassword: record.mustChangePassword,
    canViewInitial:
      !!record.initialCredential &&
      record.mustChangePassword &&
      record.role !== Role.ADMIN &&
      record.status === UserStatus.ACTIVE,
    displayName:
      record.profile?.displayName ??
      record.email ??
      accountIdentifierLabel(record),
    email: record.email,
    collegeId: record.collegeId,
    collegeName: record.college?.name ?? null,
    role: record.role,
    status: record.status,
    lastLoginAt: record.lastLoginAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    summary: {
      studentNo: record.profile?.studentNo ?? null,
      teacherNo: record.profile?.teacherNo ?? null,
      taughtClassroomCount: record._count.taughtClassrooms,
      classMembershipCount: record._count.classMemberships,
      submissionCount: record._count.submissions,
    },
  };
}

function auditSnapshot(record: AdminUserRecord): AuditUserSnapshot {
  return {
    username: record.username,
    displayName: record.profile?.displayName ?? record.email,
    email: record.email,
    studentNo: record.profile?.studentNo ?? null,
    teacherNo: record.profile?.teacherNo ?? null,
    role: record.role,
    status: record.status,
  };
}

function roleBoundCounts(record: AdminUserRecord): RoleBoundRecordCounts {
  return {
    taughtClassrooms: record._count.taughtClassrooms,
    assignments: record._count.assignments,
    createdQuestions: record._count.createdQuestions,
    classMemberships: record._count.classMemberships,
    submissions: record._count.submissions,
    wrongQuestions: record._count.wrongQuestions,
    knowledgeMasteries: record._count.knowledgeMasteries,
    personalizedRecommendations: record._count.personalizedRecommendations,
    aiTutoringRecords: record._count.aiTutoringRecords,
  };
}

async function serializableTransaction<T>(
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; attempt <= SERIALIZABLE_RETRY_LIMIT; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error: unknown) {
      const shouldRetry =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034" &&
        attempt < SERIALIZABLE_RETRY_LIMIT;
      if (!shouldRetry) throw error;
    }
  }
  throw new AdminUserOperationError("用户状态已发生变化，请重试");
}

function mapUniqueConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    const target = Array.isArray(error.meta?.target)
      ? error.meta.target.join(",")
      : String(error.meta?.target ?? "");
    if (target.includes("username")) {
      throw new AdminUserOperationError("该登录账号已被其他用户使用");
    }
    if (target.includes("teacherNo")) {
      throw new AdminUserOperationError("该工号已被其他用户使用");
    }
    if (target.includes("studentNo")) {
      throw new AdminUserOperationError("该学号已被其他用户使用");
    }
    throw new AdminUserOperationError("该邮箱已被其他用户使用");
  }
  throw error;
}

/**
 * 管理员直接建号时，如果该学号已在名单中，同事务内认领身份并补入班级，
 * 避免账号与待认领身份并存导致学生看不到班级。
 */
async function linkStudentIdentityToCreatedUser(
  transaction: Prisma.TransactionClient,
  input: {
    studentNo: string;
    displayName: string;
    userId: string;
    schoolId: string;
  },
): Promise<void> {
  const identity = await transaction.studentIdentity.findUnique({
    where: { studentNo: input.studentNo },
    include: {
      assignments: {
        select: {
          classroomId: true,
          withdrawnAt: true,
          classroom: {
            select: { teacher: { select: { schoolId: true } } },
          },
        },
      },
    },
  });
  if (!identity) return;

  if (identity.userId) {
    throw new AdminUserOperationError("该学号已绑定其他账号");
  }
  if (identity.status === StudentIdentityStatus.DISABLED) {
    throw new AdminUserOperationError("该学号的学生身份已停用");
  }
  if (
    normalizeStudentName(identity.name) !==
    normalizeStudentName(input.displayName)
  ) {
    throw new AdminUserOperationError("该学号在名单中的姓名与填写的姓名不一致");
  }
  if (
    identity.assignments.some(
      (assignment) =>
        assignment.classroom.teacher.schoolId !== null &&
        assignment.classroom.teacher.schoolId !== input.schoolId,
    )
  ) {
    throw new AdminUserOperationError(
      "该学号已分配到其他学校的班级，不能在本校创建账号",
    );
  }

  const claimed = await transaction.studentIdentity.updateMany({
    where: { id: identity.id, userId: null },
    data: { status: StudentIdentityStatus.ACTIVATED, userId: input.userId },
  });
  if (claimed.count !== 1) {
    throw new AdminUserOperationError("该学号已绑定其他账号");
  }

  for (const assignment of identity.assignments) {
    const status = assignment.withdrawnAt
      ? MembershipStatus.REMOVED
      : MembershipStatus.ACTIVE;
    await transaction.classMembership.upsert({
      where: {
        classroomId_studentId: {
          classroomId: assignment.classroomId,
          studentId: input.userId,
        },
      },
      create: {
        classroomId: assignment.classroomId,
        studentId: input.userId,
        status,
        endedAt: assignment.withdrawnAt,
      },
      update: {
        status,
        joinedAt: new Date(),
        endedAt: assignment.withdrawnAt,
      },
    });
  }
}

export async function listAdminUsers(
  actorId: string,
  query: AdminUserListQuery,
): Promise<AdminUserListResult> {
  const schoolId = await requireAdminSchoolId(actorId);
  const tier =
    query.role === "COLLEGE_ADMIN" || query.role === "MAJOR_ADMIN"
      ? query.role
      : null;
  const schoolRoles = tier ? await loadManagerRoles(schoolId) : null;
  const ids =
    tier && schoolRoles
      ? [...schoolRoles]
          .filter(([, roles]) => roles.includes(tier))
          .map(([id]) => id)
      : undefined;
  const { total, records } = await loadAdminUserPage(query, schoolId, ids);
  const roles =
    schoolRoles ??
    (await loadManagerRoles(
      schoolId,
      records
        .filter((user) => user.role === Role.TEACHER)
        .map((user) => user.id),
    ));
  return {
    items: records.map((record) =>
      toAdminUserView(record, roles.get(record.id)),
    ),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  };
}

export async function getAdminUser(
  actorId: string,
  userId: string,
): Promise<AdminUserView> {
  const schoolId = await requireAdminSchoolId(actorId);
  const user = await findAdminUserById(userId, schoolId);
  if (!user) throw new ResourceNotFoundError("用户不存在");
  const roles = await loadManagerRoles(schoolId, [userId]);
  return toAdminUserView(user, roles.get(userId));
}

export async function createAdminUser(
  actorId: string,
  input: CreateAdminUserData,
  context: AuditRequestContext,
): Promise<AdminUserView> {
  const passwordHash = await hashPassword(input.password);
  const studentNo = input.role === Role.STUDENT ? input.studentNo : undefined;
  const teacherNo = input.role === Role.TEACHER ? input.teacherNo : undefined;
  try {
    const created = await serializableTransaction(async (transaction) => {
      const schoolId = await requireAdminSchoolId(actorId, transaction);
      if (await findUserWithEmail(transaction, input.email ?? null)) {
        throw new AdminUserOperationError("该邮箱已被其他用户使用");
      }
      if (
        await findUserWithAccountIdentifier(
          transaction,
          studentNo ?? teacherNo ?? null,
        )
      ) {
        throw new AdminUserOperationError("该学号或工号已被其他用户使用");
      }
      const user = await createAdminManagedUser(transaction, {
        displayName: input.displayName,
        email: input.email ?? null,
        studentNo: studentNo ?? null,
        teacherNo: teacherNo ?? null,
        passwordHash,
        password: input.password,
        role: input.role,
        schoolId,
      });
      if (studentNo) {
        await linkStudentIdentityToCreatedUser(transaction, {
          studentNo,
          displayName: input.displayName,
          userId: user.id,
          schoolId,
        });
      }
      await writeUserAuditLog(transaction, {
        actorId,
        action: AuditAction.USER_CREATED,
        targetId: user.id,
        summary: `创建用户：${auditSnapshot(user).displayName}（${accountIdentifierLabel(user)}）`,
        beforeData: null,
        afterData: auditSnapshot(user),
        context,
      });
      return user;
    });
    return toAdminUserView(created);
  } catch (error: unknown) {
    return mapUniqueConflict(error);
  }
}

export async function updateAdminUser(
  actorId: string,
  userId: string,
  input: UpdateAdminUserData,
  context: AuditRequestContext,
): Promise<AdminUserView> {
  try {
    const updated = await serializableTransaction(async (transaction) => {
      const schoolId = await requireAdminSchoolId(actorId, transaction);
      const before = await findAdminUserById(userId, schoolId, transaction);
      if (!before) throw new ResourceNotFoundError("用户不存在");

      const nextRole = input.role ?? before.role;
      const nextStatus = input.status ?? before.status;
      const currentStudentNo = before.profile?.studentNo ?? null;
      const currentTeacherNo = before.profile?.teacherNo ?? null;
      let nextStudentNo =
        input.studentNo !== undefined ? input.studentNo : currentStudentNo;
      let nextTeacherNo =
        input.teacherNo !== undefined ? input.teacherNo : currentTeacherNo;
      const roleChanged = nextRole !== before.role;
      const nextEmail = input.email ?? before.email;
      const usernameChanged =
        input.username !== undefined && input.username !== before.username;
      if (usernameChanged) {
        if (
          before.role !== Role.TEACHER ||
          nextRole !== Role.TEACHER ||
          !before.username
        ) {
          throw new AdminUserOperationError(
            "只能修改已有的教师或分级管理员登录账号",
            400,
          );
        }
        if (
          await findUserWithAccountIdentifier(
            transaction,
            input.username ?? null,
            userId,
          )
        ) {
          throw new AdminUserOperationError(
            "该登录账号与已有账号、学号或工号重复，请换一个",
          );
        }
      }
      const nextDisplayName =
        input.displayName ?? before.profile?.displayName ?? before.email ?? "";
      const activeAdminCount =
        nextRole !== before.role || nextStatus !== before.status
          ? await countActiveAdmins(transaction, schoolId)
          : 0;

      assertCanChangeUserRole(actorId, before, nextRole, activeAdminCount);
      assertCanChangeUserStatus(actorId, before, nextStatus, activeAdminCount);
      assertRoleTransitionHasNoBoundData(
        before.role,
        nextRole,
        roleBoundCounts(before),
      );

      if (input.teacherNo !== undefined && nextRole !== Role.TEACHER) {
        throw new AdminUserOperationError("只有教师账号可以填写工号", 400);
      }
      if (input.studentNo !== undefined && nextRole !== Role.STUDENT) {
        throw new AdminUserOperationError("只有学生账号可以填写学号", 400);
      }
      if (nextRole === Role.STUDENT) {
        nextTeacherNo = null;
        if (!nextStudentNo && roleChanged) {
          throw new AdminUserOperationError("学生账号必须填写学号", 400);
        }
      } else if (nextRole === Role.TEACHER) {
        nextStudentNo = null;
        if (!nextTeacherNo && roleChanged) {
          throw new AdminUserOperationError("教师账号必须填写工号", 400);
        }
      } else {
        nextStudentNo = null;
        nextTeacherNo = null;
      }

      if (input.email !== undefined && nextRole !== Role.ADMIN) {
        throw new AdminUserOperationError(
          "师生账号的登录邮箱由本人绑定，管理员不能修改",
          400,
        );
      }
      if (nextRole === Role.ADMIN && !nextEmail) {
        throw new AdminUserOperationError("管理员账号必须填写登录邮箱", 400);
      }

      if (
        nextEmail !== before.email &&
        (await findUserWithEmail(transaction, nextEmail, userId))
      ) {
        throw new AdminUserOperationError("该邮箱已被其他用户使用");
      }
      if (
        (nextStudentNo !== currentStudentNo ||
          nextTeacherNo !== currentTeacherNo) &&
        (await findUserWithAccountIdentifier(
          transaction,
          nextStudentNo ?? nextTeacherNo,
          userId,
        ))
      ) {
        throw new AdminUserOperationError("该学号或工号已被其他用户使用");
      }

      let nextCollegeId = before.collegeId;
      if (input.collegeId !== undefined) {
        if (!input.collegeId) {
          nextCollegeId = null;
        } else {
          const targetCol = await transaction.accreditationCollege.findFirst({
            where: { id: input.collegeId, schoolId },
            select: { id: true },
          });
          if (!targetCol) {
            throw new AdminUserOperationError("所选学院不属于本校");
          }
          nextCollegeId = targetCol.id;
        }
      }
      const collegeChanged = nextCollegeId !== before.collegeId;

      const basicChanged =
        usernameChanged ||
        nextEmail !== before.email ||
        nextStudentNo !== currentStudentNo ||
        nextTeacherNo !== currentTeacherNo ||
        nextDisplayName !== (before.profile?.displayName ?? before.email) ||
        collegeChanged;
      const statusChanged = nextStatus !== before.status;
      if (!basicChanged && !roleChanged && !statusChanged) {
        return toAdminUserView(
          before,
          (await loadManagerRoles(schoolId, [userId], transaction)).get(userId),
        );
      }

      const after = await updateAdminManagedUser(transaction, userId, {
        ...(basicChanged
          ? {
              ...(usernameChanged ? { username: input.username } : {}),
              email: nextEmail,
              displayName: nextDisplayName,
              studentNo: nextStudentNo,
              teacherNo: nextTeacherNo,
            }
          : {}),
        ...(collegeChanged ? { collegeId: nextCollegeId } : {}),
        ...(roleChanged ? { role: nextRole } : {}),
        ...(roleChanged ? { schoolId } : {}),
        ...(statusChanged ? { status: nextStatus } : {}),
      });

      // P0-02: 教师转院或账号停用时，自动回收原学院/全校认证管理授权与旧院教师名册，防止残留越权
      const isDeactivating =
        statusChanged && nextStatus === UserStatus.INACTIVE;
      const oldCollegeIdToRevoke = isDeactivating
        ? null
        : collegeChanged && before.collegeId
          ? before.collegeId
          : undefined;
      if (isDeactivating || oldCollegeIdToRevoke) {
        const affectedColleges =
          await transaction.accreditationCollege.findMany({
            where: {
              schoolId,
              ...(oldCollegeIdToRevoke ? { id: oldCollegeIdToRevoke } : {}),
            },
            select: {
              id: true,
              name: true,
              managerIds: true,
              audit: true,
              workspaces: { select: { id: true, managerIds: true } },
            },
          });
        const nowIso = new Date().toISOString();
        const revokeReason = isDeactivating
          ? `账号已停用，自动回收认证管理权限与名册归属`
          : `教师已调离「原学院」，自动回收旧院管理权限与名册归属`;

        for (const col of affectedColleges) {
          const prevAudit = Array.isArray(col.audit) ? col.audit : [];
          const lastRoster = [...prevAudit]
            .reverse()
            .find(
              (x) =>
                x &&
                typeof x === "object" &&
                !Array.isArray(x) &&
                (x as { action?: string }).action === "roster",
            ) as { userIds?: string[] } | undefined;
          const prevRosterIds = lastRoster?.userIds ?? [];
          const inRoster = prevRosterIds.includes(userId);
          const inManagers = col.managerIds.includes(userId);
          if (inRoster || inManagers) {
            const nextAudit = [...prevAudit];
            if (inRoster) {
              nextAudit.push({
                action: "roster",
                by: actorId,
                at: nowIso,
                reason: revokeReason,
                userIds: prevRosterIds.filter((id) => id !== userId),
              });
            }
            if (inManagers) {
              nextAudit.push({
                action: "managers",
                by: actorId,
                at: nowIso,
                reason: revokeReason,
                managerIds: col.managerIds.filter((id) => id !== userId),
              });
            }
            await transaction.accreditationCollege.update({
              where: { id: col.id },
              data: {
                managerIds: col.managerIds.filter((id) => id !== userId),
                audit: nextAudit as Prisma.InputJsonValue,
              },
            });
          }
          for (const ws of col.workspaces) {
            if (ws.managerIds.includes(userId)) {
              await transaction.accreditationWorkspace.update({
                where: { id: ws.id },
                data: {
                  managerIds: ws.managerIds.filter((id) => id !== userId),
                },
              });
            }
          }
        }
      }

      if (
        collegeChanged &&
        nextRole === Role.TEACHER &&
        nextStatus === UserStatus.ACTIVE
      ) {
        if (nextCollegeId) {
          const targetCol = await transaction.accreditationCollege.findFirst({
            where: { id: nextCollegeId, schoolId },
            select: { id: true, name: true, audit: true },
          });
          if (targetCol) {
            const prevAudit = Array.isArray(targetCol.audit)
              ? targetCol.audit
              : [];
            const lastRoster = [...prevAudit]
              .reverse()
              .find(
                (x) =>
                  x &&
                  typeof x === "object" &&
                  !Array.isArray(x) &&
                  (x as { action?: string }).action === "roster",
              ) as { userIds?: string[] } | undefined;
            const nextIds = Array.from(
              new Set([...(lastRoster?.userIds ?? []), userId]),
            );
            await transaction.accreditationCollege.update({
              where: { id: targetCol.id },
              data: {
                audit: [
                  ...prevAudit,
                  {
                    action: "roster",
                    by: actorId,
                    at: new Date().toISOString(),
                    reason: `校级师生名录将教师归属至「${targetCol.name}」`,
                    userIds: nextIds,
                  },
                ] as Prisma.InputJsonValue,
              },
            });
          }
        }
      }
      if (roleChanged && nextRole === Role.ADMIN)
        await transaction.initialCredential.deleteMany({ where: { userId } });
      if (
        usernameChanged ||
        (statusChanged && nextStatus === UserStatus.INACTIVE)
      ) {
        await deleteUserSessions(transaction, userId);
      }

      const beforeData = auditSnapshot(before);
      const afterData = auditSnapshot(after);
      if (basicChanged) {
        await writeUserAuditLog(transaction, {
          actorId,
          action: AuditAction.USER_UPDATED,
          targetId: userId,
          summary: `更新用户资料：${afterData.displayName}（${accountIdentifierLabel(after)}）`,
          beforeData,
          afterData,
          context,
        });
      }
      if (roleChanged) {
        await writeUserAuditLog(transaction, {
          actorId,
          action: AuditAction.USER_ROLE_CHANGED,
          targetId: userId,
          summary: `修改用户角色：${before.role} → ${after.role}（${accountIdentifierLabel(after)}）`,
          beforeData,
          afterData,
          context,
        });
      }
      if (statusChanged) {
        await writeUserAuditLog(transaction, {
          actorId,
          action:
            nextStatus === UserStatus.ACTIVE
              ? AuditAction.USER_ENABLED
              : AuditAction.USER_DISABLED,
          targetId: userId,
          summary: `${nextStatus === UserStatus.ACTIVE ? "启用" : "禁用"}用户：${afterData.displayName}（${accountIdentifierLabel(after)}）`,
          beforeData,
          afterData,
          context,
        });
      }
      const roles = await loadManagerRoles(schoolId, [userId], transaction);
      return toAdminUserView(after, roles.get(userId));
    });
    return updated;
  } catch (error: unknown) {
    return mapUniqueConflict(error);
  }
}

export async function resetAdminUserPassword(
  actorId: string,
  userId: string,
  updatedAt: string,
  context: AuditRequestContext,
  newPassword?: string,
) {
  const tempPassword = newPassword ?? generateTempPassword();
  const passwordHash = await hashPassword(tempPassword);
  return serializableTransaction(async (transaction) => {
    const schoolId = await requireAdminSchoolId(actorId, transaction);
    const user = await findAdminUserById(userId, schoolId, transaction);
    if (!user) throw new ResourceNotFoundError("用户不存在");
    if (user.role === Role.ADMIN || actorId === userId) {
      throw new AuthorizationError("校级管理员请在个人设置中修改自己的密码");
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new AdminUserOperationError("请先启用该账号再重置密码");
    }
    const account = loginAccount(user);
    if (!account)
      throw new AdminUserOperationError("请先编辑用户，补充登录账号");
    const result = await transaction.user.updateMany({
      where: { id: userId, updatedAt: new Date(updatedAt) },
      data: {
        passwordHash,
        passwordChangedAt: new Date(),
        mustChangePassword: true,
      },
    });
    if (result.count !== 1)
      throw new AdminUserOperationError("用户信息已变化，请刷新名录后重试");
    const receipt = initialReceipt(tempPassword, passwordHash);
    if (!receipt)
      throw new AdminUserOperationError("未配置初始密码密钥，请联系运维人员");
    await transaction.initialCredential.upsert({
      where: { userId },
      create: { userId, ...receipt.create },
      update: receipt.create,
    });
    await deleteUserSessions(transaction, userId);
    await writeUserAuditLog(transaction, {
      actorId,
      action: AuditAction.USER_UPDATED,
      targetId: userId,
      summary: `重置登录密码：${user.profile?.displayName ?? account}（${account}）`,
      beforeData: null,
      afterData: null,
      context,
    });
    const roles = await loadManagerRoles(schoolId, [userId], transaction);
    return {
      account,
      tempPassword,
      loginPath: toAdminUserView(user, roles.get(userId)).loginPath,
    };
  });
}

export async function viewInitialPassword(
  actorId: string,
  userId: string,
  context: AuditRequestContext,
) {
  return serializableTransaction(async (transaction) => {
    const schoolId = await requireAdminSchoolId(actorId, transaction);
    const user = await findAdminUserById(userId, schoolId, transaction);
    if (!user) throw new ResourceNotFoundError("用户不存在");
    if (user.role === Role.ADMIN) throw new AuthorizationError();
    if (
      user.status !== UserStatus.ACTIVE ||
      !user.mustChangePassword ||
      !user.initialCredential
    )
      throw new AdminUserOperationError("初始密码已失效或未留存，请刷新名录。");
    const receipt = await transaction.initialCredential.findUnique({
      where: { userId },
      select: { envelope: true, user: { select: { passwordHash: true } } },
    });
    const tempPassword =
      receipt && openReceipt(receipt.envelope, receipt.user.passwordHash);
    if (!tempPassword)
      throw new AdminUserOperationError(
        "无法读取初始密码，请联系运维人员或重置密码。",
      );
    await writeUserAuditLog(transaction, {
      actorId,
      action: AuditAction.USER_UPDATED,
      targetId: userId,
      summary: "查看初始密码",
      beforeData: null,
      afterData: null,
      context,
    });
    const roles = await loadManagerRoles(schoolId, [userId], transaction);
    return {
      account: loginAccount(user),
      tempPassword,
      loginPath: toAdminUserView(user, roles.get(userId)).loginPath,
    };
  });
}
