import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";

import { Role, UserStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { authenticateLogin } from "@/services/auth/login";
import { hashPasswordCore } from "@/services/auth/password-core";

const suffix = randomBytes(5).toString("hex");
const PASSWORD = "Student123!";
const WRONG_PASSWORD = "Ossnbkm055?";

const createdUserIds: string[] = [];
const createdSchoolIds: string[] = [];

interface AccountFixture {
  role: Role;
  email?: string;
  studentNo?: string;
  teacherNo?: string;
  status?: UserStatus;
  deleted?: boolean;
  /** 传 null 显式表示"不绑定学校"。 */
  schoolId?: string | null;
  displayName?: string;
}

async function createAccount(fixture: AccountFixture): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: fixture.email ?? null,
      passwordHash: await hashPasswordCore(PASSWORD),
      role: fixture.role,
      status: fixture.status ?? UserStatus.ACTIVE,
      schoolId:
        fixture.schoolId === undefined ? createdSchoolIds[0] : fixture.schoolId,
      deletedAt: fixture.deleted ? new Date() : null,
      profile: {
        create: {
          displayName: fixture.displayName ?? `登录测试 ${suffix}`,
          studentNo: fixture.studentNo ?? null,
          teacherNo: fixture.teacherNo ?? null,
        },
      },
    },
    select: { id: true },
  });
  createdUserIds.push(user.id);
  return user.id;
}

const fixture: {
  teacherEmail: string;
  teacherNo: string;
  studentNo: string;
  inactiveEmail: string;
  deletedEmail: string;
  unboundStudentNo: string;
  adminEmail: string;
  ambiguousIdentifier: string;
} = {
  teacherEmail: `login-teacher-${suffix}@example.com`,
  teacherNo: `T${suffix.toUpperCase()}`,
  studentNo: `S${suffix.toUpperCase()}`,
  inactiveEmail: `login-inactive-${suffix}@example.com`,
  deletedEmail: `login-deleted-${suffix}@example.com`,
  unboundStudentNo: `U${suffix.toUpperCase()}`,
  adminEmail: `login-admin-${suffix}@example.com`,
  ambiguousIdentifier: `X${suffix.toUpperCase()}`,
};

let primarySchoolName = "";
let schoolId = "";

before(async () => {
  const primary = await prisma.school.create({
    data: { key: `login-test-${suffix}`, name: `登录测试学校 ${suffix}` },
    select: { id: true, name: true },
  });
  createdSchoolIds.push(primary.id);
  schoolId = primary.id;
  primarySchoolName = primary.name;

  const secondary = await prisma.school.create({
    data: { key: `login-test-alt-${suffix}`, name: `登录测试学校二 ${suffix}` },
    select: { id: true },
  });
  createdSchoolIds.push(secondary.id);

  await createAccount({
    role: Role.TEACHER,
    email: fixture.teacherEmail,
    teacherNo: fixture.teacherNo,
  });
  await createAccount({ role: Role.STUDENT, studentNo: fixture.studentNo });
  await createAccount({
    role: Role.STUDENT,
    email: fixture.inactiveEmail,
    status: UserStatus.INACTIVE,
  });
  await createAccount({
    role: Role.STUDENT,
    email: fixture.deletedEmail,
    deleted: true,
  });
  await createAccount({
    role: Role.STUDENT,
    studentNo: fixture.unboundStudentNo,
    schoolId: null,
  });
  await createAccount({ role: Role.ADMIN, email: fixture.adminEmail });

  // 学号与工号共用标识空间，但分属两个不同学校的账号时构成歧义。
  await createAccount({
    role: Role.STUDENT,
    studentNo: fixture.ambiguousIdentifier,
  });
  await createAccount({
    role: Role.TEACHER,
    teacherNo: fixture.ambiguousIdentifier,
    schoolId: secondary.id,
  });
});

after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.school.deleteMany({ where: { id: { in: createdSchoolIds } } });
  await prisma.$disconnect();
});

test("邮箱可以登录，并回传账号绑定的学校", async () => {
  const result = await authenticateLogin({
    identifier: fixture.teacherEmail,
    password: PASSWORD,
  });
  assert.equal(result.status, "authenticated");
  if (result.status !== "authenticated") return;
  assert.equal(result.user.role, Role.TEACHER);
  assert.equal(result.school.id, schoolId);
  assert.equal(result.school.name, primarySchoolName);
});

test("学号与工号同样可以定位账号，无需调用方指定学校", async () => {
  const byStudentNo = await authenticateLogin({
    identifier: fixture.studentNo,
    password: PASSWORD,
  });
  assert.equal(byStudentNo.status, "authenticated");
  if (byStudentNo.status === "authenticated") {
    assert.equal(byStudentNo.school.name, primarySchoolName);
  }

  const byTeacherNo = await authenticateLogin({
    identifier: fixture.teacherNo,
    password: PASSWORD,
  });
  assert.equal(byTeacherNo.status, "authenticated");
  if (byTeacherNo.status === "authenticated") {
    assert.equal(byTeacherNo.school.name, primarySchoolName);
  }
});

test("不存在的账号不返回任何学校", async () => {
  const result = await authenticateLogin({
    identifier: `nobody-${suffix}`,
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    status: "rejected",
    reason: "account_not_found",
    school: null,
  });
});

test("密码错误时仍回传已识别的学校，供登录页只读回填", async () => {
  const result = await authenticateLogin({
    identifier: fixture.teacherEmail,
    password: WRONG_PASSWORD,
  });
  assert.equal(result.status, "rejected");
  if (result.status !== "rejected") return;
  assert.equal(result.reason, "password_mismatch");
  assert.equal(result.school?.id, schoolId);
});

test("停用账号被拒绝，且学校信息与密码正确时一致，不产生差分信号", async () => {
  const result = await authenticateLogin({
    identifier: fixture.inactiveEmail,
    password: PASSWORD,
  });
  assert.equal(result.status, "rejected");
  if (result.status !== "rejected") return;
  assert.equal(result.reason, "account_inactive");
  assert.equal(result.school?.id, schoolId);
});

test("软删除账号视作不存在，不泄露其学校", async () => {
  const result = await authenticateLogin({
    identifier: fixture.deletedEmail,
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    status: "rejected",
    reason: "account_not_found",
    school: null,
  });
});

test("未绑定学校的师生账号给出可区分的拒绝原因", async () => {
  const result = await authenticateLogin({
    identifier: fixture.unboundStudentNo,
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    status: "rejected",
    reason: "school_unbound",
    school: null,
  });
});

test("学号与工号交叉命中两个学校时判定为歧义，不猜测学校", async () => {
  const result = await authenticateLogin({
    identifier: fixture.ambiguousIdentifier,
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    status: "rejected",
    reason: "account_ambiguous",
    school: null,
  });
});

test("管理员账号不能从师生登录入口进入", async () => {
  const result = await authenticateLogin({
    identifier: fixture.adminEmail,
    password: PASSWORD,
  });
  assert.deepEqual(result, {
    status: "rejected",
    reason: "account_not_found",
    school: null,
  });
});
