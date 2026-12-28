import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { Building2 } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";

import { AuthReadonlyField } from "../../components/auth/auth-readonly-field";
import { adminLoginSchema, loginSchema } from "@/services/auth/schemas";

const captcha = { captchaId: "a".repeat(48), captchaAnswer: "ACD67" };

function renderSchoolField(resolution: {
  state: "pending" | "resolved" | "unresolved";
  name?: string;
}) {
  Object.assign(globalThis, { React });
  return renderToStaticMarkup(
    React.createElement(AuthReadonlyField, {
      id: "school",
      label: "学校",
      icon: Building2,
      resolution: resolution as never,
    }),
  );
}

test("登录 Schema 不再要求学校，只靠账号与密码即可通过校验", () => {
  const parsed = loginSchema.safeParse({
    ...captcha,
    email: "teacher@example.com",
    password: "Teacher123!",
  });
  assert.equal(parsed.success, true);
});

test("旧客户端携带的 schoolId 被丢弃而不是被拒绝", () => {
  // 升级期间仍在运行的旧 bundle 会提交 schoolId；非 strict 保证它们仍能登录。
  const parsed = loginSchema.parse({
    ...captcha,
    email: "202400000001",
    password: "Teacher123!",
    schoolId: "school_legacy",
  });
  assert.equal("schoolId" in parsed, false);
});

test("登录标识仍按既有规则归一化：邮箱转小写，学号工号去空格并转大写", () => {
  const byEmail = loginSchema.parse({
    ...captcha,
    email: "  Teacher@Example.COM ",
    password: "Teacher123!",
  });
  assert.equal(byEmail.email, "teacher@example.com");

  const byStudentNo = loginSchema.parse({
    ...captcha,
    email: " 2024ab000001 ",
    password: "Teacher123!",
  });
  assert.equal(byStudentNo.email, "2024AB000001");
});

test("学校待识别时显示占位文案，且不是可交互控件", () => {
  const html = renderSchoolField({ state: "pending" });
  assert.match(html, /登录时自动识别/);
  assert.doesNotMatch(html, /<input/);
  assert.doesNotMatch(html, /<select/);
  assert.doesNotMatch(html, /tabindex/i);
  // 不是表单控件，所以用 span 承载标签而不是 label+htmlFor。
  assert.doesNotMatch(html, /<label/);
  assert.match(html, /aria-labelledby="school-label"/);
});

test("学校识别成功后回显校名并给出只读提示", () => {
  const html = renderSchoolField({
    state: "resolved",
    name: "南京信息工程大学",
  });
  assert.match(html, /南京信息工程大学/);
  assert.match(html, /data-state="resolved"/);
  assert.match(html, /role="status"/);
  assert.doesNotMatch(html, /登录时自动识别/);
});

test("管理员登录 Schema 同时支持管理员邮箱与院级/专业管理员账号或工号", () => {
  const byEmail = adminLoginSchema.parse({
    ...captcha,
    email: " Admin@Nuist.edu.cn ",
    password: "Admin123!",
  });
  assert.equal(byEmail.email, "admin@nuist.edu.cn");

  const byUsername = adminLoginSchema.parse({
    ...captcha,
    email: " se_college_admin ",
    password: "SoftAdmin@2026",
  });
  assert.equal(byUsername.email, "SE_COLLEGE_ADMIN");
});

test("未识别到学校时进入显式失败态，而不是停留占位", () => {
  const html = renderSchoolField({ state: "unresolved" });
  assert.match(html, /未识别到学校/);
  assert.match(html, /data-state="unresolved"/);
  assert.doesNotMatch(html, /登录时自动识别/);
});
