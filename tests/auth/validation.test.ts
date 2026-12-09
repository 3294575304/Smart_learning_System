import assert from "node:assert/strict";
import test from "node:test";

import {
  changeInitialPasswordSchema,
  loginSchema,
  registerSchema,
  teacherRegisterSchema,
} from "@/services/auth/schemas";

const testSchoolId = "school_nuist";

test("登录邮箱会去除空格并转为小写", () => {
  const result = loginSchema.parse({
    captchaId: "a".repeat(48),
    captchaAnswer: "ACD67",
    schoolId: testSchoolId,
    email: "  Student@Example.COM ",
    password: "Student123!",
  });
  assert.equal(result.email, "student@example.com");
});

test("登录账号支持学号文本", () => {
  const result = loginSchema.parse({
    captchaId: "a".repeat(48),
    captchaAnswer: "ACD67",
    schoolId: testSchoolId,
    email: "  202400000001 ",
    password: "Student123!",
  });
  assert.equal(result.email, "202400000001");
});

test("学生注册需要强密码和相同的确认密码", () => {
  assert.equal(
    registerSchema.safeParse({
      schoolId: testSchoolId,
      studentNo: "  py2026001 ",
      displayName: "测试学生",
      email: "new-student@example.com",
      password: "weak",
      confirmPassword: "different",
    }).success,
    false,
  );

  assert.equal(
    registerSchema.safeParse({
      schoolId: testSchoolId,
      studentNo: "  py2026001 ",
      displayName: "测试学生",
      email: "new-student@example.com",
      password: "Student123!",
      confirmPassword: "Student123!",
    }).success,
    true,
  );

  const normalized = registerSchema.parse({
    schoolId: testSchoolId,
    studentNo: "  py2026001 ",
    displayName: " 测试学生 ",
    email: "NEW-STUDENT@example.com",
    password: "Student123!",
    confirmPassword: "Student123!",
  });
  assert.equal(normalized.studentNo, "PY2026001");
  assert.equal(normalized.displayName, "测试学生");
  assert.equal(normalized.email, "new-student@example.com");
  assert.equal(
    registerSchema.safeParse({
      ...normalized,
      confirmPassword: normalized.password,
      role: "ADMIN",
    }).success,
    false,
  );
});

test("教师注册只接受学校、账号、姓名和强密码", () => {
  const input = {
    schoolId: testSchoolId,
    username: " t-001 ",
    displayName: "测试教师",
    password: "Teacher123!",
    confirmPassword: "Teacher123!",
  };
  assert.equal(teacherRegisterSchema.parse(input).username, "T-001");
  assert.equal(
    teacherRegisterSchema.safeParse({ ...input, role: "ADMIN" }).success,
    false,
  );
  assert.equal(
    teacherRegisterSchema.safeParse({ ...input, password: "weak" }).success,
    false,
  );
  assert.equal(
    teacherRegisterSchema.safeParse({ ...input, username: "a@b" }).success,
    false,
  );
  assert.equal(
    teacherRegisterSchema.safeParse({ ...input, teacherNo: "T-001" }).success,
    false,
  );
});

test("首次改密校验当前密码、新密码强度和确认密码", () => {
  assert.equal(
    changeInitialPasswordSchema.safeParse({
      currentPassword: "",
      password: "weak",
      confirmPassword: "different",
    }).success,
    false,
  );

  assert.equal(
    changeInitialPasswordSchema.safeParse({
      currentPassword: "ImportPass123A",
      password: "ChangedPass123",
      confirmPassword: "ChangedPass123",
    }).success,
    true,
  );
});
