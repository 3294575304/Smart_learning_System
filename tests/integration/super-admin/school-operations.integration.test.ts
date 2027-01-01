import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { AuditTargetType, Role, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { authenticateAdminLogin } from "@/services/auth/admin-login";
import { authenticateLogin } from "@/services/auth/login";
import { hashPasswordCore } from "@/services/auth/password-core";
import {
  AuthenticationError,
  AuthorizationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import {
  claimStudentAccount,
  registerTeacherAccount,
  StudentClaimError,
  TeacherRegistrationError,
} from "@/services/auth/registration";
import { createSession } from "@/services/auth/session";
import { findSSOUser } from "@/services/auth/sso";
import { schoolKey } from "@/services/schools/key";
import {
  createPartnerSchool,
  deletePartnerSchool,
} from "@/services/super-admin/provisioning";
import { ProvisioningError } from "@/services/super-admin/provisioning-errors";
import { updatePartnerSchool } from "@/services/super-admin/school-operations";
import {
  terminatePartnerSchoolSchema,
  updatePartnerSchoolSchema,
} from "@/services/super-admin/school-operations-schemas";
import { assertIsolatedIntegrationEnvironment } from "../database";

assertIsolatedIntegrationEnvironment("SUPER_ADMIN_PROVISIONING_SCHEMA");
const context = { ipAddress: null, userAgent: "school-operations-tests" };
const password = `Aa1!${randomBytes(16).toString("hex")}`;
const email = () => `${randomUUID()}@example.invalid`;
let passwordHash: string;
let actorId: string;

before(async () => {
  passwordHash = await hashPasswordCore(password);
  const actor = await prisma.user.create({
    data: { role: Role.SUPER_ADMIN, email: email(), passwordHash },
  });
  actorId = actor.id;
});
after(async () => {
  await prisma.$disconnect();
});

const school = () =>
  createPartnerSchool(
    actorId,
    { name: `学校${randomUUID()}`, provinceCode: "320000" },
    context,
  );

function account(
  schoolId: string,
  role: Role,
  status: UserStatus = UserStatus.ACTIVE,
) {
  return prisma.user.create({
    data: {
      schoolId,
      role,
      email: email(),
      passwordHash,
      status,
      authSessions: {
        create: {
          tokenHash: randomBytes(32).toString("hex"),
          expiresAt: new Date(Date.now() + 60000),
        },
      },
    },
  });
}

test("学校变更仅限超级管理员，校名与地区须校验，重名或失效目标不写入", async () => {
  const first = await school();
  const other = await school();
  const admin = await account(first.id, Role.ADMIN);
  assert.equal(
    updatePartnerSchoolSchema.safeParse({ action: "pause", name: "x" }).success,
    false,
  );
  assert.equal(
    updatePartnerSchoolSchema.safeParse({
      action: "edit",
      name: first.name,
      provinceCode: "000000",
    }).success,
    false,
  );
  assert.equal(
    terminatePartnerSchoolSchema.safeParse({ confirmName: "   " }).success,
    false,
  );
  for (const operator of [admin.id, "unknown"]) {
    await assert.rejects(
      updatePartnerSchool(operator, first.id, { action: "pause" }, context),
      AuthorizationError,
    );
  }
  await assert.rejects(
    updatePartnerSchool(actorId, "missing", { action: "pause" }, context),
    ResourceNotFoundError,
  );
  const edit = {
    action: "edit",
    name: other.name,
    provinceCode: "110000",
  } as const;
  await assert.rejects(
    updatePartnerSchool(actorId, first.id, edit, context),
    ProvisioningError,
  );
  const name = `新校名${randomUUID()}`;
  const updated = await updatePartnerSchool(
    actorId,
    first.id,
    { ...edit, name: ` ${name} ` },
    context,
  );
  assert.equal(updated.name, name);
  assert.equal(updated.provinceCode, edit.provinceCode);
  assert.equal(
    (await prisma.school.findUniqueOrThrow({ where: { key: schoolKey(name) } }))
      .id,
    first.id,
  );
  const audit = await prisma.auditLog.findFirstOrThrow({
    where: {
      targetId: first.id,
      targetType: AuditTargetType.SYSTEM_CONFIG,
      summary: { startsWith: "学校更名" },
    },
  });
  assert.equal(
    (audit.beforeData as { schoolName: string }).schoolName,
    first.name,
  );
  assert.equal((audit.afterData as { schoolName: string }).schoolName, name);
  await assert.rejects(
    deletePartnerSchool(actorId, first.id, context, first.name),
    ProvisioningError,
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).schoolId,
    first.id,
  );
});

test("并发暂停仅执行一次，撤销本校会话，阻止登录、统一认证与注册，恢复不启用原停用账号", async () => {
  const first = await school(),
    other = await school();
  const admin = await account(first.id, Role.ADMIN);
  const teacher = await account(first.id, Role.TEACHER);
  const student = await account(first.id, Role.STUDENT);
  const inactive = await account(first.id, Role.TEACHER, UserStatus.INACTIVE);
  const outsider = await account(other.id, Role.TEACHER);
  const credentials = (user: { email: string | null }) => ({
    identifier: user.email ?? "",
    password,
  });
  const schoolSessions = () =>
    prisma.authSession.count({ where: { user: { schoolId: first.id } } });
  assert.equal(await schoolSessions(), 4);
  assert.equal(
    (await findSSOUser({ email: teacher.email ?? "" }))?.id,
    teacher.id,
  );
  const pause = () =>
    updatePartnerSchool(actorId, first.id, { action: "pause" }, context);
  const attempts = await Promise.allSettled([pause(), pause()]);
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    attempts.some(
      (r) => r.status === "rejected" && r.reason instanceof ProvisioningError,
    ),
  );
  assert.ok(
    (await prisma.school.findUniqueOrThrow({ where: { id: first.id } }))
      .pausedAt,
  );
  assert.equal(await schoolSessions(), 0);
  assert.equal(
    await prisma.authSession.count({ where: { userId: outsider.id } }),
    1,
  );
  assert.equal(
    (await authenticateAdminLogin(credentials(admin))).status,
    "rejected",
  );
  assert.equal(
    (await authenticateLogin(credentials(teacher))).status,
    "rejected",
  );
  assert.equal(
    (await authenticateLogin(credentials(student))).status,
    "rejected",
  );
  assert.equal(await findSSOUser({ email: teacher.email ?? "" }), null);
  await assert.rejects(createSession(teacher.id), AuthenticationError);
  const registration = {
    schoolId: first.id,
    password,
    confirmPassword: password,
    displayName: "注册用户",
  };
  await assert.rejects(
    registerTeacherAccount(
      { ...registration, username: randomUUID(), collegeId: "" },
      context,
    ),
    TeacherRegistrationError,
  );
  await assert.rejects(
    claimStudentAccount({
      ...registration,
      studentNo: randomUUID(),
      email: email(),
    }),
    StudentClaimError,
  );
  assert.equal(await prisma.user.count({ where: { schoolId: first.id } }), 4);
  const resume = () =>
    updatePartnerSchool(actorId, first.id, { action: "resume" }, context);
  assert.equal((await resume()).pausedAt, null);
  await assert.rejects(resume(), ProvisioningError);
  assert.equal(await schoolSessions(), 0);
  assert.equal(
    (await authenticateAdminLogin(credentials(admin))).status,
    "authenticated",
  );
  assert.equal(
    (await authenticateLogin(credentials(teacher))).status,
    "authenticated",
  );
  assert.equal(
    (await authenticateLogin(credentials(inactive))).status,
    "rejected",
  );
  assert.equal(
    (await findSSOUser({ email: teacher.email ?? "" }))?.id,
    teacher.id,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: {
        targetId: first.id,
        OR: [
          { summary: { startsWith: "暂停合作" } },
          { summary: { startsWith: "恢复合作" } },
        ],
      },
    }),
    2,
  );
});

test("关联认证学院阻止解除合作，解除后清理管理员凭据和交接状态，保留历史资源基线", async () => {
  const first = await school();
  const admin = await account(first.id, Role.ADMIN);
  const successor = await account(first.id, Role.ADMIN);
  await prisma.user.update({
    where: { id: successor.id },
    data: {
      handoverFromId: admin.id,
      initialCredential: { create: { envelope: "test-envelope" } },
    },
  });
  const college = await prisma.accreditationCollege.create({
    data: { name: "测试学院", schoolId: first.id, createdById: actorId },
  });
  const category = await prisma.questionCourseCategory.create({
    data: {
      name: "测试分类",
      normalizedName: randomUUID(),
      schoolId: first.id,
      sharedBaseline: { create: { schoolId: first.id } },
    },
  });
  const terminate = () =>
    deletePartnerSchool(actorId, first.id, context, first.name);
  await assert.rejects(terminate(), /认证学院/);
  assert.equal(
    await prisma.authSession.count({ where: { user: { schoolId: first.id } } }),
    2,
  );
  assert.equal(
    await prisma.initialCredential.count({ where: { userId: successor.id } }),
    1,
  );
  await prisma.accreditationCollege.delete({ where: { id: college.id } });
  await terminate();
  const detached = await prisma.user.findUniqueOrThrow({
    where: { id: successor.id },
  });
  assert.equal(detached.status, UserStatus.INACTIVE);
  assert.equal(detached.schoolId, null);
  assert.equal(detached.handoverFromId, null);
  assert.equal(
    await prisma.initialCredential.count({ where: { userId: successor.id } }),
    0,
  );
  assert.equal(
    (
      await prisma.courseCategorySharedBaseline.findUniqueOrThrow({
        where: { questionCategoryId: category.id },
      })
    ).schoolId,
    null,
  );
});
