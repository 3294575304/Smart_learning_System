import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { AuditAction, AuditTargetType, Role, UserStatus } from "@prisma/client";
import { prisma } from "../../../lib/prisma";
import { hashPasswordCore } from "../../../services/auth/password-core";
import {
  AuthorizationError,
  ResourceNotFoundError,
} from "../../../services/auth/policy";
import {
  getWorkbench,
  getWorkbenchPage,
} from "../../../services/super-admin/workbench";
import { workbenchPageSchema } from "../../../services/super-admin/workbench-schemas";
import { assertIsolatedIntegrationEnvironment } from "../database";

assertIsolatedIntegrationEnvironment("SUPER_ADMIN_PROVISIONING_SCHEMA");

let actorId: string;
let schoolId: string;
let otherSchoolId: string;
let adminId: string;
let teacherId: string;
let hash: string;
const envelopeMarker = randomUUID();
const teacherNo = randomUUID();
const name = `工作台验证学校${randomUUID()}`;

before(async () => {
  hash = await hashPasswordCore(randomUUID());
  actorId = (
    await prisma.user.create({
      data: {
        role: Role.SUPER_ADMIN,
        passwordHash: hash,
        profile: { create: { displayName: "平台操作人" } },
      },
    })
  ).id;
  schoolId = (
    await prisma.school.create({
      data: { name, key: randomUUID(), provinceCode: "320000" },
    })
  ).id;
  otherSchoolId = (
    await prisma.school.create({
      data: { name: "已暂停高校", key: randomUUID(), pausedAt: new Date() },
    })
  ).id;
  adminId = (
    await prisma.user.create({
      data: {
        role: Role.ADMIN,
        schoolId,
        passwordHash: hash,
        mustChangePassword: true,
        initialCredential: { create: { envelope: envelopeMarker } },
        profile: { create: { displayName: "工作台管理员" } },
      },
    })
  ).id;
  teacherId = (
    await prisma.user.create({
      data: {
        role: Role.TEACHER,
        schoolId,
        passwordHash: hash,
        profile: { create: { displayName: "工作台教师", teacherNo } },
      },
    })
  ).id;
  await prisma.user.createMany({
    data: [
      { role: Role.ADMIN, schoolId, passwordHash: hash, deletedAt: new Date() },
      {
        role: Role.STUDENT,
        schoolId,
        passwordHash: hash,
        deletedAt: new Date(),
      },
      { role: Role.STUDENT, schoolId: otherSchoolId, passwordHash: hash },
    ],
  });
  for (let i = 1; i <= 6; i++) {
    await prisma.user.create({
      data: {
        role: Role.STUDENT,
        schoolId,
        passwordHash: hash,
        status: i === 1 ? UserStatus.INACTIVE : UserStatus.ACTIVE,
        profile: {
          create: { displayName: "工作台学生" + i, studentNo: randomUUID() },
        },
      },
    });
  }
});

after(async () => {
  await prisma.$disconnect();
});

test("工作台拒绝普通账号、已停用账号、不存在的学校与无效分页", async () => {
  const disabled = await prisma.user.create({
    data: {
      role: Role.SUPER_ADMIN,
      status: UserStatus.INACTIVE,
      passwordHash: hash,
    },
  });
  for (const id of [adminId, teacherId, disabled.id, randomUUID()]) {
    await assert.rejects(getWorkbench(id), AuthorizationError);
    await assert.rejects(
      getWorkbenchPage(id, { kind: "history", page: 1 }),
      AuthorizationError,
    );
    await assert.rejects(
      getWorkbenchPage(id, { kind: "teachers", schoolId, page: 1 }),
      AuthorizationError,
    );
  }
  await assert.rejects(
    getWorkbenchPage(actorId, {
      kind: "students",
      schoolId: randomUUID(),
      page: 1,
    }),
    ResourceNotFoundError,
  );
  for (const malformed of [
    { kind: "students" },
    { kind: "teachers", schoolId: " " },
    { kind: "history", page: "0" },
    { kind: "admins", schoolId },
    { kind: "history", page: 1.5 },
    { kind: "history", actorId },
  ]) {
    assert.equal(workbenchPageSchema.safeParse(malformed).success, false);
  }
});

test("学校统计按真实关联归集，工作台不返回密码密文或已删除账号", async () => {
  const template = await prisma.courseTemplate.create({
    data: { schoolId, code: randomUUID(), name: "工作台课程模板" },
  });
  const category = await prisma.questionCourseCategory.create({
    data: { schoolId, name: "工作台分类", normalizedName: "工作台分类" },
  });
  const course = await prisma.course.create({
    data: {
      teacherId,
      templateId: template.id,
      questionCategoryId: category.id,
      courseNo: randomUUID(),
      name: "工作台课程",
      term: "2026年秋",
    },
  });
  await prisma.classroom.createMany({
    data: [1, 2].map((i) => ({
      teacherId,
      courseId: course.id,
      name: "教学班" + i,
      joinCode: randomUUID(),
    })),
  });
  await prisma.accreditationCollege.create({
    data: {
      schoolId,
      name: "工程学院",
      createdById: adminId,
      workspaces: {
        create: [1, 2].map((i) => ({
          name: "专业" + i,
          createdById: adminId,
          data: {},
        })),
      },
    },
  });
  const data = await getWorkbench(actorId);
  const school = data.schools.find((s) => s.id === schoolId);
  assert.ok(school);
  assert.equal(school.adminCount, 1);
  assert.equal(school.teacherCount, 1);
  assert.equal(school.studentCount, 6);
  assert.equal(school.boundUsers, 8);
  assert.equal(school.courseCount, 1);
  assert.equal(school.classroomCount, 2);
  assert.equal(school.collegeCount, 1);
  assert.equal(school.majorCount, 2);
  const paused = data.schools.find((s) => s.id === otherSchoolId);
  assert.ok(paused?.pausedAt);
  assert.equal(paused.courseCount, 0);
  const admins = data.admins.filter((a) => a.schoolId === schoolId);
  assert.equal(admins.length, 1);
  assert.equal(admins[0].id, adminId);
  assert.equal(admins[0].hasCredential, true);
  assert.equal(admins[0].displayName, "工作台管理员");
  const serialized = JSON.stringify(data);
  for (const secret of [
    hash,
    envelopeMarker,
    teacherNo,
    "passwordHash",
    "initialCredential",
  ]) {
    assert.equal(serialized.includes(secret), false);
  }
});

test("名册仅返回选定学校和角色，保留停用状态，超页请求回落到末页", async () => {
  const first = await getWorkbenchPage(actorId, {
    kind: "students",
    schoolId,
    page: 1,
  });
  const end = await getWorkbenchPage(actorId, {
    kind: "students",
    schoolId,
    page: 99,
  });
  assert.equal(first.total, 6);
  assert.equal(first.totalPages, 2);
  assert.equal(first.items.length, 5);
  assert.equal(end.page, 2);
  assert.equal(end.items.length, 1);
  const students = [...first.items, ...end.items];
  assert.equal(new Set(students.map((s) => s.id)).size, 6);
  assert.ok(
    students.every(
      (s) =>
        s.title.startsWith("工作台学生") &&
        s.subtitle.includes("学号") &&
        s.at === null,
    ),
  );
  assert.equal(students.filter((s) => s.subtitle.includes("已停用")).length, 1);
  const teachers = await getWorkbenchPage(actorId, {
    kind: "teachers",
    schoolId,
    page: 1,
  });
  assert.equal(teachers.total, 1);
  assert.equal(teachers.items[0].id, teacherId);
  assert.ok(teachers.items[0].subtitle.includes(teacherNo));
  const empty = await getWorkbenchPage(actorId, {
    kind: "teachers",
    schoolId: otherSchoolId,
    page: 1,
  });
  assert.deepEqual(empty, { page: 1, totalPages: 1, total: 0, items: [] });
});

test("审计按学校归集，兼容旧管理员快照，排除无关业务及设备等隐私信息", async () => {
  const marker = randomUUID();
  const base = {
    actorId,
    targetId: schoolId,
    targetType: AuditTargetType.SYSTEM_CONFIG,
    action: AuditAction.SYSTEM_CONFIG_UPDATED,
    afterData: { schoolId, schoolName: name, private: marker },
    ipAddress: "127.0.0.1",
    userAgent: marker,
  };
  const account = {
    ...base,
    targetType: AuditTargetType.USER,
    action: AuditAction.USER_UPDATED,
    targetId: adminId,
  };
  await prisma.auditLog.createMany({
    data: [
      ...[1, 2, 3, 4].map((i) => ({ ...base, summary: "更新学校" + i })),
      {
        ...account,
        afterData: { role: Role.ADMIN },
        summary: "旧版更新管理员",
      },
      {
        ...account,
        actorId: adminId,
        afterData: { schoolId, role: Role.ADMIN },
        summary: "管理员激活",
      },
      {
        ...base,
        targetId: otherSchoolId,
        afterData: { schoolId: otherSchoolId },
        summary: "他校操作",
      },
      { ...base, targetId: "config", summary: "不相关系统配置" },
      { ...account, targetId: teacherId, summary: "不相关教师操作" },
    ],
  });
  const first = await getWorkbenchPage(actorId, {
    kind: "history",
    schoolId,
    page: 1,
  });
  const next = await getWorkbenchPage(actorId, {
    kind: "history",
    schoolId,
    page: 2,
  });
  assert.equal(first.total, 6);
  assert.equal(next.items.length, 1);
  const history = [...first.items, ...next.items];
  assert.ok(history.every((item) => item.subtitle.includes(name) && item.at));
  assert.ok(
    history.some(
      (item) =>
        item.title === "旧版更新管理员" && item.subtitle.includes("平台操作人"),
    ),
  );
  assert.ok(
    history.some(
      (item) =>
        item.title === "管理员激活" && item.subtitle.includes("工作台管理员"),
    ),
  );
  assert.doesNotMatch(JSON.stringify(history), /不相关|他校|127\.0\.0\.1/);
  assert.equal(JSON.stringify(history).includes(marker), false);
  const all = await getWorkbenchPage(actorId, { kind: "history", page: 1 });
  assert.ok(all.total >= 7);
});
