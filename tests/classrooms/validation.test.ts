import assert from "node:assert/strict";
import test from "node:test";

import { generateJoinCode } from "@/services/classrooms/join-code";
import {
  bindClassroomCourseSchema,
  createClassroomSchema,
  dissolveClassroomSchema,
  joinClassroomSchema,
  deleteClassroomSchema,
} from "@/services/classrooms/schemas";

test("删除班级必须携带明确确认与当前核对令牌，原因允许留空", () => {
  const input = {
    action: "DELETE_CLASSROOM",
    confirmed: true,
    confirmedName: "测试班级",
    token: "a".repeat(64),
  };
  assert.equal(deleteClassroomSchema.parse(input).reason, "");
  for (const change of [
    { confirmed: false },
    { token: "invalid" },
    { action: "DISSOLVE" },
    { confirmedName: "" },
  ])
    assert.equal(
      deleteClassroomSchema.safeParse({ ...input, ...change }).success,
      false,
    );
});

test("班级表单清理名称和空描述", () => {
  const parsed = createClassroomSchema.parse({
    name: "  初一数学一班  ",
    description: "   ",
    allowStudentLeave: true,
  });

  assert.deepEqual(parsed, {
    name: "初一数学一班",
    description: null,
    allowStudentLeave: true,
  });

  const serialized = JSON.parse(JSON.stringify(parsed));
  assert.deepEqual(createClassroomSchema.parse(serialized), parsed);
  assert.equal(
    createClassroomSchema.parse({ ...parsed, description: "" }).description,
    null,
  );
});

test("班级名称和描述长度受到限制", () => {
  assert.equal(
    createClassroomSchema.safeParse({
      name: "A",
      description: "",
      allowStudentLeave: false,
    }).success,
    false,
  );
  assert.equal(
    createClassroomSchema.safeParse({
      name: "有效班级",
      description: "x".repeat(501),
      allowStudentLeave: false,
    }).success,
    false,
  );
});

test("邀请码输入自动转为大写并拒绝非法字符", () => {
  assert.deepEqual(joinClassroomSchema.parse({ joinCode: " math-iso " }), {
    joinCode: "MATH-ISO",
  });
  assert.equal(
    joinClassroomSchema.safeParse({ joinCode: "错误 code" }).success,
    false,
  );
});

test("班级解散原因会清理空白并限制为 2—500 个字符", () => {
  assert.deepEqual(
    dissolveClassroomSchema.parse({ reason: "  本学期教学结束  " }),
    { reason: "本学期教学结束" },
  );
  assert.equal(
    dissolveClassroomSchema.safeParse({ reason: " " }).success,
    false,
  );
  assert.equal(
    dissolveClassroomSchema.safeParse({ reason: "原".repeat(501) }).success,
    false,
  );
});

test("系统邀请码使用固定长度且排除易混淆字符", () => {
  for (let index = 0; index < 100; index += 1) {
    assert.match(generateJoinCode(), /^[A-HJ-NP-Z2-9]{8}$/);
  }
});

test("班级创建与关联课程校验可选 CUID 与清空解绑", () => {
  const validCourseId = "cm00000000000000000000001";
  assert.equal(
    createClassroomSchema.parse({
      name: "新班级",
      description: "",
      allowStudentLeave: false,
      courseId: validCourseId,
    }).courseId,
    validCourseId,
  );
  assert.equal(
    createClassroomSchema.parse({
      name: "新班级",
      description: "",
      allowStudentLeave: false,
      courseId: "",
    }).courseId,
    null,
  );
  assert.equal(
    createClassroomSchema.safeParse({
      name: "新班级",
      description: "",
      allowStudentLeave: false,
      courseId: "not-a-cuid",
    }).success,
    false,
  );
  assert.deepEqual(bindClassroomCourseSchema.parse({ courseId: "" }), {
    courseId: null,
  });
  assert.deepEqual(
    bindClassroomCourseSchema.parse({ courseId: validCourseId }),
    { courseId: validCourseId },
  );
});
