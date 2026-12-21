import {
  directory,
  registrationOptions,
} from "@/services/schools/registration-directory";
import { schoolProvinceSchema } from "@/services/schools/provinces";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { AuditAction, PrismaClient, Role, UserStatus } from "@prisma/client";

import { resolveLoginSchoolAction } from "@/app/actions/auth";
import { authenticateLogin } from "@/services/auth/login";
import {
  claimStudentAccount,
  registerTeacherAccount,
} from "@/services/auth/registration";
import { registerSchema, teacherRegisterSchema } from "@/services/auth/schemas";

const prisma = new PrismaClient();
const context = { ipAddress: null, userAgent: null };

test("教师可以直接注册并立即用账号登录，重复账号不会再次创建", async () => {
  const school = await prisma.school.findFirstOrThrow({
    select: { id: true, name: true },
  });
  const username = `T-${randomBytes(6).toString("hex").toUpperCase()}`;
  const input = teacherRegisterSchema.parse({
    schoolId: school.id,
    username,
    displayName: "注册测试教师",
    password: "Teacher123!",
    confirmPassword: "Teacher123!",
  });
  let userId = "";
  try {
    const created = await registerTeacherAccount(input, context);
    userId = created.id;
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { profile: true },
    });
    assert.equal(user.schoolId, school.id);
    assert.equal(user.role, Role.TEACHER);
    assert.equal(user.status, UserStatus.ACTIVE);
    assert.equal(user.mustChangePassword, false);
    assert.equal(user.username, username);
    assert.equal(user.profile?.teacherNo, null);
    assert.equal(user.email, null);
    assert.notEqual(user.passwordHash, input.password);
    assert.deepEqual(await resolveLoginSchoolAction(username), {
      name: school.name,
    });

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { targetId: userId, action: AuditAction.USER_CREATED },
      select: { summary: true, afterData: true },
    });
    assert.equal((audit.afterData as { schoolId: string }).schoolId, school.id);
    assert.equal(audit.summary, "教师完成自主注册");

    // 注册后无需管理员启用即可用账号与设置的密码登录。
    const login = await authenticateLogin({
      identifier: username,
      password: input.password,
    });
    assert.equal(login.status, "authenticated");
    if (login.status === "authenticated") {
      assert.equal(login.user.id, userId);
      assert.equal(login.user.role, Role.TEACHER);
      assert.equal(login.school.id, school.id);
    }

    await assert.rejects(
      () => registerTeacherAccount(input, context),
      /账号已被使用/u,
    );
    assert.equal(await prisma.user.count({ where: { username } }), 1);
    const studentProfile = await prisma.userProfile.findFirst({
      where: { studentNo: { not: null } },
      select: { studentNo: true },
    });
    const studentNo = studentProfile?.studentNo;
    if (studentNo) {
      await assert.rejects(
        () =>
          registerTeacherAccount({ ...input, username: studentNo }, context),
        /账号已被使用/u,
      );
    }
    await assert.rejects(
      () =>
        registerTeacherAccount(
          {
            ...input,
            schoolId: "missing-school",
            username: `${username}-OTHER`,
          },
          context,
        ),
      /请选择有效学校/u,
    );
  } finally {
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { targetId: userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
  }
});

test("全国高校名录完整，学校去重并支持拼音及简称", () => {
  const rows = [...directory.values()];
  assert.equal(rows.length, 3196);
  assert.equal(new Set(rows.map((s) => s.name)).size, 3196);
  assert.equal(rows.filter((s) => s.level === "成人").length, 244);
  for (const row of rows) {
    assert.match(row.code, /^\d{10}$/);
    schoolProvinceSchema.parse(row.provinceCode);
  }
  const options = registrationOptions([
    { id: "old", name: "南京信息工程大学" },
  ]);
  assert.equal(options.length, 3196);
  assert.equal(options[0].id, "old");
  assert.match(options[0].search, /南信大/);
  assert.match(options[0].search, /njxxgcdx/);
  assert.ok(
    options.some((o) => o.name === "清华大学" && o.provinceCode === "110000"),
  );
});
test("名录学校首次并发注册只建校一次，重复账号回滚新校", async () => {
  const options = registrationOptions([]);
  const first = options.find((o) => o.name === "北京大学");
  const second = options.find((o) => o.name === "清华大学");
  assert.ok(first && second);
  const username = "T-" + randomBytes(6).toString("hex");
  const input = teacherRegisterSchema.parse({
    schoolId: first.id,
    username,
    displayName: "名录测试教师",
    password: "Teacher123!",
    confirmPassword: "Teacher123!",
  });
  assert.equal(
    await prisma.school.count({
      where: { name: { in: [first.name, second.name] } },
    }),
    0,
  );
  const usernames = [input.username, input.username + "B"];
  try {
    await assert.rejects(
      claimStudentAccount(
        registerSchema.parse({
          schoolId: second.id,
          studentNo: "202612160001",
          email: "schoolclaim@example.com",
          displayName: "测试学生",
          password: "ClaimPass123",
          confirmPassword: "ClaimPass123",
        }),
      ),
      /有效学校/,
    );
    const created = await Promise.all(
      usernames.map((username) =>
        registerTeacherAccount({ ...input, username }, context),
      ),
    );
    const schools = await prisma.school.findMany({
      where: { name: first.name },
      include: { courseTemplates: true, questionCourseCategories: true },
    });
    assert.equal(schools.length, 1);
    assert.equal(schools[0].courseTemplates.length, 1);
    assert.equal(schools[0].questionCourseCategories.length, 1);
    assert.equal(
      await prisma.user.count({
        where: {
          id: { in: created.map((u) => u.id) },
          schoolId: schools[0].id,
          role: Role.TEACHER,
        },
      }),
      2,
    );
    await assert.rejects(
      registerTeacherAccount({ ...input, schoolId: second.id }, context),
      /已被使用/,
    );
    assert.equal(
      await prisma.school.count({ where: { name: second.name } }),
      0,
    );
    await assert.rejects(
      registerTeacherAccount({ ...input, schoolId: "moe:0000000000" }, context),
      /有效学校/,
    );
  } finally {
    const users = await prisma.user.findMany({
      where: { username: { in: usernames } },
      select: { id: true },
    });
    await prisma.auditLog.deleteMany({
      where: { targetId: { in: users.map((u) => u.id) } },
    });
    await prisma.user.deleteMany({ where: { username: { in: usernames } } });
    await prisma.school.deleteMany({
      where: { name: { in: [first.name, second.name] } },
    });
  }
});

test("无名单学生可直接注册登录，重复学号不能再次注册", async () => {
  const school = await prisma.school.findFirstOrThrow();
  const input = registerSchema.parse({
    schoolId: school.id,
    studentNo: "00" + randomBytes(6).toString("hex"),
    displayName: "自主学生",
    email: randomBytes(8).toString("hex") + "@example.test",
    password: "ClaimPass123",
    confirmPassword: "ClaimPass123",
  });
  const user = await claimStudentAccount(input);
  try {
    assert.equal(user.role, Role.STUDENT);
    const login = await authenticateLogin({
      identifier: input.studentNo,
      password: input.password,
    });
    assert.equal(login.status, "authenticated");
    if (login.status === "authenticated") {
      assert.equal(login.school.id, school.id);
      assert.equal(login.user.id, user.id);
    }
    assert.equal(
      await prisma.classMembership.count({ where: { studentId: user.id } }),
      0,
    );
    await assert.rejects(
      claimStudentAccount({ ...input, email: "other@example.test" }),
      /已绑定/,
    );
  } finally {
    await prisma.auditLog.deleteMany({ where: { targetId: user.id } });
    await prisma.studentIdentity.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
