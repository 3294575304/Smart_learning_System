import assert from "node:assert/strict";
import test from "node:test";
import { AuditAction, Role, UserStatus } from "@prisma/client";

import {
  adminUserListQuerySchema,
  createAdminUserSchema,
  resetAdminUserPasswordSchema,
  updateAdminUserSchema,
} from "@/services/admin/users/schemas";
import { auditLogListQuerySchema } from "@/services/audit/schemas";

test("管理员用户查询应用分页、排序默认值并规范空筛选", () => {
  const defaults = adminUserListQuerySchema.parse({ role: "", status: "" });
  assert.equal(defaults.page, 1);
  assert.equal(defaults.pageSize, 20);
  assert.equal(defaults.sortBy, "createdAt");
  assert.equal(defaults.sortOrder, "desc");
  assert.equal(defaults.role, undefined);
  assert.equal(defaults.status, undefined);
  assert.equal(
    adminUserListQuerySchema.safeParse({ page: 0, pageSize: 51 }).success,
    false,
  );
  assert.equal(
    adminUserListQuerySchema.parse({ role: Role.TEACHER }).role,
    Role.TEACHER,
  );
});

test("创建用户按角色校验学号/工号与登录邮箱，并拒绝额外字段", () => {
  const teacher = {
    displayName: "测试教师",
    teacherNo: " t2026001 ",
    password: "Teacher123!",
    role: Role.TEACHER,
  };
  assert.equal(createAdminUserSchema.parse(teacher).teacherNo, "T2026001");
  const student = {
    displayName: "测试学生",
    studentNo: "20260001",
    password: "Teacher123!",
    role: Role.STUDENT,
  };
  assert.equal(createAdminUserSchema.parse(student).studentNo, "20260001");
  const admin = {
    displayName: "测试管理员",
    email: " Admin.New@Example.com ",
    password: "Teacher123!",
    role: Role.ADMIN,
  };
  assert.equal(
    createAdminUserSchema.parse(admin).email,
    "admin.new@example.com",
  );

  assert.equal(
    createAdminUserSchema.safeParse({ ...teacher, role: "OWNER" }).success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...teacher, password: "weak" }).success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...teacher, status: UserStatus.INACTIVE })
      .success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...teacher, email: "t@example.com" })
      .success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...teacher, teacherNo: "" }).success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...student, studentNo: undefined })
      .success,
    false,
  );
  assert.equal(
    createAdminUserSchema.safeParse({ ...admin, email: undefined }).success,
    false,
  );
});

test("更新用户只接受白名单字段且至少包含一个字段", () => {
  assert.equal(updateAdminUserSchema.safeParse({}).success, false);
  assert.equal(
    updateAdminUserSchema.safeParse({ passwordHash: "secret" }).success,
    false,
  );
  assert.equal(
    updateAdminUserSchema.safeParse({ status: UserStatus.INACTIVE }).success,
    true,
  );
  assert.equal(
    updateAdminUserSchema.parse({ studentNo: " it-01 " }).studentNo,
    "IT-01",
  );
  const blankFields = updateAdminUserSchema.parse({
    displayName: "   ",
    email: "\t",
    status: UserStatus.ACTIVE,
  });
  assert.equal(blankFields.displayName, undefined);
  assert.equal(blankFields.email, undefined);
});

test("分级角色仅用于筛选，登录账号规范化且不允许直接提交密码", () => {
  for (const role of ["COLLEGE_ADMIN", "MAJOR_ADMIN"]) {
    assert.equal(adminUserListQuerySchema.parse({ role }).role, role);
    assert.equal(updateAdminUserSchema.safeParse({ role }).success, false);
  }
  assert.equal(
    updateAdminUserSchema.parse({ username: "  ａｂ-c " }).username,
    "AB-C",
  );
  for (const username of [" ", "foo＠bar", "x".repeat(51)]) {
    assert.equal(updateAdminUserSchema.safeParse({ username }).success, false);
  }
  const updatedAt = new Date().toISOString();
  assert.equal(
    resetAdminUserPasswordSchema.safeParse({ updatedAt }).success,
    true,
  );
  assert.equal(
    resetAdminUserPasswordSchema.safeParse({ updatedAt, password: "anything" })
      .success,
    false,
  );
});

test("审计查询校验操作类型、时间范围和分页", () => {
  assert.equal(
    auditLogListQuerySchema.parse({ action: AuditAction.USER_CREATED }).action,
    AuditAction.USER_CREATED,
  );
  assert.equal(
    auditLogListQuerySchema.safeParse({ action: "PASSWORD_RESET" }).success,
    false,
  );
  assert.equal(
    auditLogListQuerySchema.safeParse({ from: "2026-07-22", to: "2026-07-21" })
      .success,
    false,
  );
  const sameDay = auditLogListQuerySchema.parse({
    from: "2026-07-22",
    to: "2026-07-22",
  });
  assert.ok(sameDay.to && sameDay.from && sameDay.to > sameDay.from);
});
