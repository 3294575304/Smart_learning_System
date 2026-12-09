import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { AuditAction, PrismaClient, Role, UserStatus } from "@prisma/client";

import { resolveLoginSchoolAction } from "@/app/actions/auth";
import { authenticateLogin } from "@/services/auth/login";
import { registerTeacherAccount } from "@/services/auth/registration";
import { teacherRegisterSchema } from "@/services/auth/schemas";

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
      select: { summary: true },
    });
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
