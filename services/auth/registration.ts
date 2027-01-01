import { directory } from "@/services/schools/registration-directory";
import { schoolKey } from "@/services/schools/key";
import { ensureSchoolCatalogDefaults } from "@/services/schools/catalog";
import {
  AuditAction,
  ClassroomStatus,
  CourseStatus,
  MembershipStatus,
  Prisma,
  Role,
  StudentIdentityStatus,
  UserStatus,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { writeUserAuditLog } from "@/services/audit/repository";
import type { AuditRequestContext } from "@/services/audit/types";
import { hashPasswordCore } from "@/services/auth/password-core";
import { lockActiveSchool } from "@/services/auth/school-access";
import type {
  RegisterData,
  TeacherRegisterData,
} from "@/services/auth/schemas";
import {
  MaintenanceModeError,
  SelfRegistrationDisabledError,
} from "@/services/system-config/errors";
import { assertRegistrationAvailable } from "@/services/system-config/policy";
import { normalizeStudentName } from "@/services/student-identities/normalization";

export class StudentClaimError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "StudentClaimError";
  }
}

export class TeacherRegistrationError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "TeacherRegistrationError";
  }
}

const INVALID_IDENTITY_MESSAGE = "学号或姓名信息不正确";
const BOUND_IDENTITY_MESSAGE = "该学生信息已绑定账号，请直接登录或联系教师";

function isUniqueConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

async function resolveSchool(
  tx: Prisma.TransactionClient,
  id: string,
  create: boolean,
) {
  if (!id.startsWith("moe:")) return lockActiveSchool(tx, id);
  const entry = directory.get(id);
  if (!entry) return null;
  const { name, provinceCode } = entry;
  const key = schoolKey(name);
  const existing = await tx.school.findFirst({
    where: { name },
    select: { id: true },
  });
  if (existing) return lockActiveSchool(tx, existing.id);
  if (!create) return null;
  // 与管理员建校共用唯一键，并发注册时只初始化一次。
  const inserted = await tx.school.createMany({
    data: [{ key, name, provinceCode }],
    skipDuplicates: true,
  });
  const school = await tx.school.findUniqueOrThrow({
    where: { key },
    select: { id: true },
  });
  if (!inserted.count) return lockActiveSchool(tx, school.id);
  await ensureSchoolCatalogDefaults(tx, school.id);
  return school;
}

export async function registerTeacherAccount(
  input: TeacherRegisterData,
  context: AuditRequestContext,
): Promise<{ id: string }> {
  const passwordHash = await hashPasswordCore(input.password);
  try {
    return await prisma.$transaction(async (transaction) => {
      const config = await transaction.systemConfig.findUnique({
        where: { singletonKey: "default" },
        select: {
          maintenanceMode: true,
          maintenanceMessage: true,
          allowSelfRegistration: true,
        },
      });
      assertRegistrationAvailable(
        config ?? {
          maintenanceMode: false,
          maintenanceMessage: "系统维护中，请稍后再试。",
          allowSelfRegistration: true,
        },
      );
      const school = await resolveSchool(transaction, input.schoolId, true);
      if (!school)
        throw new TeacherRegistrationError("请选择有效学校", 400, {
          schoolId: ["请选择有效学校"],
        });
      let boundCollege: { id: string; name: string; audit: unknown } | null =
        null;
      if (input.collegeId) {
        boundCollege = await transaction.accreditationCollege.findFirst({
          where: { id: input.collegeId, schoolId: school.id },
          select: { id: true, name: true, audit: true },
        });
        if (!boundCollege) {
          throw new TeacherRegistrationError("所选学院不属于该学校", 400, {
            collegeId: ["请选择该校下有效学院"],
          });
        }
      }
      const identifierOwner = await transaction.user.findFirst({
        where: {
          OR: [
            { username: input.username },
            { profile: { teacherNo: input.username } },
            { profile: { studentNo: input.username } },
          ],
        },
        select: { id: true },
      });
      if (identifierOwner)
        throw new TeacherRegistrationError("该账号已被使用", 409, {
          username: ["该账号已被使用"],
        });
      // 教师自主注册直接创建可用账号：不再经过管理员启用环节；若选择学院则同步写入院级教师库。
      const user = await transaction.user.create({
        data: {
          passwordHash,
          username: input.username,
          role: Role.TEACHER,
          status: UserStatus.ACTIVE,
          schoolId: school.id,
          collegeId: boundCollege?.id ?? null,
          profile: {
            create: {
              displayName: input.displayName,
            },
          },
        },
        select: { id: true },
      });
      if (boundCollege) {
        const auditArr = Array.isArray(boundCollege.audit)
          ? boundCollege.audit
          : [];
        const latestRoster = [...auditArr]
          .reverse()
          .find(
            (x) =>
              x &&
              typeof x === "object" &&
              !Array.isArray(x) &&
              (x as { action?: string }).action === "roster",
          ) as { userIds?: string[] } | undefined;
        const nextUserIds = Array.from(
          new Set([...(latestRoster?.userIds ?? []), user.id]),
        );
        await transaction.accreditationCollege.update({
          where: { id: boundCollege.id },
          data: {
            audit: [
              ...auditArr,
              {
                action: "roster",
                by: user.id,
                at: new Date().toISOString(),
                reason: `教师自主注册自动归属「${boundCollege.name}」`,
                userIds: nextUserIds,
              },
            ],
          },
        });
      }
      await writeUserAuditLog(transaction, {
        actorId: user.id,
        action: AuditAction.USER_CREATED,
        targetId: user.id,
        summary: boundCollege
          ? `教师完成自主注册并归属「${boundCollege.name}」`
          : "教师完成自主注册",
        beforeData: null,
        afterData: {
          schoolId: school.id,
          displayName: input.displayName,
          email: null,
          role: Role.TEACHER,
          status: UserStatus.ACTIVE,
        },
        context,
      });
      return user;
    });
  } catch (error: unknown) {
    if (isUniqueConflict(error))
      throw new TeacherRegistrationError("该账号已被使用", 409, {
        username: ["该账号已被使用"],
      });
    throw error;
  }
}

export async function claimStudentAccount(
  input: RegisterData,
  dependencies: {
    beforeCommit?: (transaction: Prisma.TransactionClient) => Promise<void>;
  } = {},
): Promise<{ id: string; role: Role }> {
  const passwordHash = await hashPasswordCore(input.password);

  try {
    return await prisma.$transaction(async (transaction) => {
      const config = await transaction.systemConfig.findUnique({
        where: { singletonKey: "default" },
        select: {
          maintenanceMode: true,
          maintenanceMessage: true,
          allowSelfRegistration: true,
        },
      });
      assertRegistrationAvailable(
        config ?? {
          maintenanceMode: false,
          maintenanceMessage: "系统维护中，请稍后再试。",
          allowSelfRegistration: true,
        },
      );

      const selectedSchool = await resolveSchool(
        transaction,
        input.schoolId,
        false,
      );
      if (!selectedSchool) {
        throw new StudentClaimError("请选择有效学校", 400, {
          schoolId: ["请选择有效学校"],
        });
      }

      await transaction.$queryRaw`SELECT "id" FROM "StudentIdentity" WHERE "studentNo" = ${input.studentNo} FOR UPDATE`;
      const existing = await transaction.studentIdentity.findUnique({
        where: { studentNo: input.studentNo },
        include: {
          assignments: {
            select: {
              classroomId: true,
              withdrawnAt: true,
              classroom: {
                select: {
                  status: true,
                  course: { select: { status: true } },
                  teacher: { select: { schoolId: true } },
                },
              },
            },
          },
        },
      });

      // 新学号只创建本人身份，不推断班级。并发冲突由唯一约束回滚。
      const identity = existing ?? {
        ...(await transaction.studentIdentity.create({
          data: {
            studentNo: input.studentNo,
            name: normalizeStudentName(input.displayName),
          },
        })),
        assignments: [],
      };
      if (
        identity.status === StudentIdentityStatus.DISABLED ||
        normalizeStudentName(identity.name) !==
          normalizeStudentName(input.displayName)
      ) {
        throw new StudentClaimError(INVALID_IDENTITY_MESSAGE, 400, {
          studentNo: [INVALID_IDENTITY_MESSAGE],
          displayName: [INVALID_IDENTITY_MESSAGE],
        });
      }

      if (
        identity.status === StudentIdentityStatus.ACTIVATED ||
        identity.userId
      ) {
        throw new StudentClaimError(BOUND_IDENTITY_MESSAGE, 409, {
          studentNo: [BOUND_IDENTITY_MESSAGE],
        });
      }

      const emailOwner = await transaction.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      });
      if (emailOwner) {
        throw new StudentClaimError("该邮箱已被注册", 409, {
          email: ["该邮箱已被注册"],
        });
      }
      const usernameOwner = await transaction.user.findFirst({
        where: {
          OR: [
            { username: input.studentNo },
            { profile: { studentNo: input.studentNo } },
            { profile: { teacherNo: input.studentNo } },
            { email: input.studentNo.toLowerCase() },
          ],
        },
        select: { id: true },
      });
      if (usernameOwner) {
        throw new StudentClaimError("该学号已被账号占用，请联系管理员", 409, {
          studentNo: ["该学号已被账号占用，请联系管理员"],
        });
      }

      const assignedSchoolIds = [
        ...new Set(
          identity.assignments
            .map((assignment) => assignment.classroom.teacher.schoolId)
            .filter((schoolId): schoolId is string => schoolId !== null),
        ),
      ];
      if (assignedSchoolIds.length > 1) {
        throw new StudentClaimError(
          "名册分配到多个学校，请联系管理员核实",
          409,
        );
      }
      if (assignedSchoolIds[0] && assignedSchoolIds[0] !== selectedSchool.id) {
        throw new StudentClaimError("所选学校与学生名册不一致", 409, {
          schoolId: ["所选学校与学生名册不一致"],
        });
      }
      const schoolId = selectedSchool.id;
      const user = await transaction.user.create({
        data: {
          email: input.email,
          passwordHash,
          role: Role.STUDENT,
          schoolId,
          profile: {
            create: {
              displayName: normalizeStudentName(input.displayName),
              studentNo: input.studentNo,
            },
          },
        },
        select: { id: true, role: true },
      });

      const claimed = await transaction.studentIdentity.updateMany({
        where: {
          id: identity.id,
          status: StudentIdentityStatus.PENDING,
          userId: null,
        },
        data: {
          status: StudentIdentityStatus.ACTIVATED,
          userId: user.id,
          email: input.email,
        },
      });
      if (claimed.count !== 1) {
        throw new StudentClaimError(BOUND_IDENTITY_MESSAGE, 409, {
          studentNo: [BOUND_IDENTITY_MESSAGE],
        });
      }

      for (const assignment of identity.assignments) {
        if (
          !assignment.withdrawnAt &&
          (assignment.classroom.status !== ClassroomStatus.ACTIVE ||
            assignment.classroom.course?.status === CourseStatus.ARCHIVED)
        ) {
          continue;
        }
        const membershipStatus = assignment.withdrawnAt
          ? MembershipStatus.REMOVED
          : MembershipStatus.ACTIVE;
        await transaction.classMembership.upsert({
          where: {
            classroomId_studentId: {
              classroomId: assignment.classroomId,
              studentId: user.id,
            },
          },
          create: {
            classroomId: assignment.classroomId,
            studentId: user.id,
            status: membershipStatus,
            endedAt: assignment.withdrawnAt,
          },
          update: {
            status: membershipStatus,
            joinedAt: new Date(),
            endedAt: assignment.withdrawnAt,
          },
        });
      }

      await writeUserAuditLog(transaction, {
        actorId: user.id,
        targetId: user.id,
        action: AuditAction.USER_CREATED,
        summary: existing ? "学生认领名单并注册" : "学生自主注册",
        beforeData: null,
        afterData: {
          schoolId,
          displayName: identity.name,
          email: input.email,
          role: Role.STUDENT,
          status: UserStatus.ACTIVE,
        },
        context: { ipAddress: null, userAgent: null },
      });
      await dependencies.beforeCommit?.(transaction);
      return user;
    });
  } catch (error: unknown) {
    if (
      error instanceof StudentClaimError ||
      error instanceof SelfRegistrationDisabledError ||
      error instanceof MaintenanceModeError
    ) {
      throw error;
    }
    if (isUniqueConflict(error)) {
      const identity = await prisma.studentIdentity.findUnique({
        where: { studentNo: input.studentNo },
        select: { userId: true, status: true },
      });
      if (
        identity?.userId ||
        identity?.status === StudentIdentityStatus.ACTIVATED
      ) {
        throw new StudentClaimError(BOUND_IDENTITY_MESSAGE, 409, {
          studentNo: [BOUND_IDENTITY_MESSAGE],
        });
      }
      throw new StudentClaimError("该邮箱已被注册", 409, {
        email: ["该邮箱已被注册"],
      });
    }
    throw error;
  }
}
