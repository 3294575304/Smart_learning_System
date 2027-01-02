import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PrismaClient, Role } from "@prisma/client";
import { SESSION_COOKIE_NAME } from "@/services/auth/constants";
import { hashPasswordCore } from "@/services/auth/password-core";
import {
  beijingDay,
  getUsageRange,
  recentDays,
} from "@/services/super-admin/usage-range";
import type {
  WorkbenchData,
  WorkbenchPage,
} from "@/services/super-admin/workbench-types";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const port = Number(process.env.SUPER_ADMIN_HTTP_TEST_PORT ?? 13326);
assert.ok(
  Number.isInteger(port) && port > 1024 && port <= 65535 && port !== 3000,
);
const origin = `http://127.0.0.1:${port}`;
const prisma = new PrismaClient();
const suffix = randomBytes(6).toString("hex");
const path = "/api/super-admin";
const directory = `${path}/workbench`;
const schools = `${path}/schools`;
const administrators = `${path}/administrators`;
type Issued = { id: string; retained: boolean; password: string };

// The runner creates and drops the entire isolated schema. Never use an existing
// web process or a configured credential key when testing password delivery.
const server = spawn(
  process.execPath,
  [
    resolve("node_modules/next/dist/bin/next"),
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  {
    env: {
      ...process.env,
      INITIAL_CREDENTIAL_KEY: randomBytes(32).toString("hex"),
    },
    windowsHide: true,
    stdio: "ignore",
  },
);

async function ready() {
  for (let i = 0; i < 60; i++) {
    if (server.exitCode !== null)
      throw new Error("超级管理员测试服务已提前退出");
    try {
      if (
        (await fetch(origin + "/login", { signal: AbortSignal.timeout(2000) }))
          .ok
      )
        return;
    } catch {
      // The server might not be listening yet.
    }
    await wait(250);
  }
  throw new Error("超级管理员测试服务启动超时");
}

async function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await prisma.authSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 180_000),
    },
  });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function call<T = unknown>(
  url: string,
  cookie: string,
  expected: number,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(origin + url, {
    method,
    redirect: "manual",
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(
    response.status,
    expected,
    `${method} ${url} 返回 ${response.status}，预期 ${expected}`,
  );
  if (response.ok && url.startsWith(path)) {
    assert.ok(
      response.headers.get("cache-control")?.includes("no-store"),
      "工作台响应不可缓存",
    );
  }
  const result = (await response.json()) as { success: boolean; data: T };
  assert.equal(result.success, response.ok);
  return result.data;
}

async function activate(account: Issued) {
  const cookie = await session(account.id);
  const password = `It9-${randomBytes(20).toString("hex")}`;
  await call("/api/admin/users", cookie, 403);
  await call("/api/auth/initial-password", cookie, 200, "POST", {
    currentPassword: account.password,
    password,
    confirmPassword: password,
  });
  await call("/api/admin/users", cookie, 401);
  const active = await session(account.id);
  await call("/api/admin/users", active, 200);
  return active;
}

async function checkOverview(authorized: string, forbidden: string) {
  const getPage = (cookie: string) =>
    fetch(origin + "/super-admin", {
      headers: { cookie },
      redirect: "manual",
    });
  const guest = await getPage("");
  assert.equal(guest.status, 307);
  assert.ok(guest.headers.get("location")?.includes("/admin-login"));
  const denied = await getPage(forbidden);
  assert.ok(!(await denied.text()).includes("平台核心指标"));

  async function readMetrics() {
    const response = await getPage(authorized);
    assert.equal(response.status, 200);
    const html = await response.text();
    const section = html.match(
      /<section aria-label="平台核心指标"[^>]*>([\s\S]*?)<\/section>/,
    )?.[1];
    assert.ok(section, "超级管理员首页缺少平台核心指标");
    const text = section.replace(/<[^>]*>/g, "").replace(/[,\s]/g, "");
    function count(label: string) {
      const match = text.match(new RegExp(label + "(\\d+)"));
      assert.ok(match, "未显示" + label);
      return Number(match[1]);
    }
    return {
      schools: count("已登记高校"),
      teachers: count("近7天登录教师"),
      covered: count("覆盖"),
      accounts: count("全平台教师账号"),
      reports: count("累计生成教学质量报告"),
    };
  }

  const before = await readMetrics();
  const { id: schoolId } = await prisma.school.create({
    data: { name: "概览测试高校" + suffix, key: suffix },
  });
  const now = new Date();
  const { start } = getUsageRange(recentDays(beijingDay(now), 7));
  const passwordHash = await hashPasswordCore(randomBytes(24).toString("hex"));
  const teacher = {
    role: Role.TEACHER,
    schoolId,
    passwordHash,
    lastLoginAt: now,
  };
  const { id: requestedById } = await prisma.user.create({ data: teacher });
  await prisma.user.createMany({
    data: [
      { ...teacher, lastLoginAt: start },
      { ...teacher, lastLoginAt: new Date(start.getTime() - 1) },
      { ...teacher, lastLoginAt: null },
      { ...teacher, deletedAt: now },
      { ...teacher, role: Role.STUDENT },
    ],
  });
  const report = (versionNumber: number) => ({
    requestedById,
    sourceType: "UPLOAD" as const,
    versionNumber,
    standaloneVersion: versionNumber,
    standaloneKey: randomBytes(32).toString("hex"),
    inputFingerprint: randomBytes(32).toString("hex"),
    templateVersion: "v1",
    templateChecksumSha256: "b".repeat(64),
    calculationRuleVersion: "v1",
    promptVersion: "v1",
    sourceSnapshotJson: {},
  });
  const generated = await prisma.courseQualityReport.create({
    data: { ...report(1), status: "SUCCEEDED", aiStatus: "FALLBACK" },
  });
  await prisma.courseQualityReport.createMany({
    data: [
      { ...report(2), status: "SUCCEEDED" },
      { ...report(3), status: "QUEUED" },
      { ...report(4), status: "PROCESSING" },
      { ...report(5), status: "FAILED" },
    ],
  });
  const audit = {
    actorId: requestedById,
    targetId: generated.id,
    targetType: "QUALITY_REPORT" as const,
    summary: "概览测试",
  };
  await prisma.auditLog.createMany({
    data: [
      { ...audit, action: "QUALITY_REPORT_GENERATED" },
      { ...audit, action: "QUALITY_REPORT_DOWNLOADED" },
      {
        ...audit,
        targetId: suffix,
        action: "QUALITY_REPORT_DELETED",
        beforeData: { status: "FAILED" },
      },
    ],
  });
  const expected = {
    schools: before.schools + 1,
    teachers: before.teachers + 2,
    covered: before.covered + 1,
    accounts: before.accounts + 4,
    reports: before.reports + 2,
  };
  assert.deepEqual(await readMetrics(), expected);
  await prisma.courseQualityReport.delete({ where: { id: generated.id } });
  await prisma.auditLog.create({
    data: {
      ...audit,
      action: "QUALITY_REPORT_DELETED",
      beforeData: { status: "SUCCEEDED" },
    },
  });
  assert.deepEqual(
    await readMetrics(),
    expected,
    "删除报告后累计生成数应保持不变",
  );
}

async function exercise() {
  const [actor, other] = await Promise.all(
    [Role.SUPER_ADMIN, Role.ADMIN].map((role) =>
      prisma.user.findFirstOrThrow({
        where: {
          role,
          status: "ACTIVE",
          deletedAt: null,
          mustChangePassword: false,
        },
        select: { id: true },
      }),
    ),
  );
  const authorized = await session(actor.id),
    forbidden = await session(other.id);
  await checkOverview(authorized, forbidden);
  const reload = () => call<WorkbenchData>(directory, authorized, 200);
  await call(directory, "", 401);
  await call(directory, forbidden, 403);
  await call(directory + "?kind=teachers", authorized, 400);
  await call(directory + "?kind=history&page=1&page=2", authorized, 400);
  await call(directory + "?kind=students&schoolId=missing", authorized, 404);
  const school = { name: "工作台测试高校" + suffix, provinceCode: "320000" };
  await call(schools, forbidden, 403, "POST", school);
  const { id: schoolId } = await call<{ id: string }>(
    schools,
    authorized,
    201,
    "POST",
    school,
  );
  const schoolPath = schools + "/" + schoolId;
  const changeSchool = (action: "pause" | "resume", expected = 200) =>
    call(schoolPath, authorized, expected, "PATCH", { action });
  await call(schools, authorized, 409, "POST", school);
  const name = school.name + "新校区";
  await call(schoolPath, authorized, 200, "PATCH", {
    ...school,
    action: "edit",
    name,
  });
  assert.equal(
    (await reload()).schools.find((s) => s.id === schoolId)?.name,
    name,
  );
  const roster = await call<WorkbenchPage>(
    directory + "?kind=teachers&schoolId=" + schoolId,
    authorized,
    200,
  );
  assert.equal(roster.total, 0);
  const account = {
    schoolId,
    displayName: "原管理员",
    email: `from-${suffix}@example.invalid`,
  };
  const admin = await call<Issued>(
    administrators,
    authorized,
    201,
    "POST",
    account,
  );
  assert.ok(admin.password && admin.retained);
  const adminPath = `${path}/admins/${admin.id}`;
  const patch = (body: unknown, expected = 200) =>
    call<Issued>(adminPath, authorized, expected, "PATCH", body);
  const reveal = { action: "reveal" };
  await call(adminPath, "", 401, "PATCH", reveal);
  await call(adminPath, forbidden, 403, "PATCH", reveal);
  assert.ok((await patch(reveal)).password === admin.password);
  const data = await reload();
  const row = data.admins.find((a) => a.id === admin.id);
  assert.ok(
    row?.hasCredential && row.mustChangePassword && row.schoolId === schoolId,
  );
  assert.ok(!JSON.stringify(data).includes(admin.password));
  const page = await fetch(origin + "/super-admin/schools", {
    headers: { cookie: authorized },
    redirect: "manual",
  });
  assert.equal(page.status, 200);
  const markup = await page.text();
  assert.ok(
    markup.includes(name) && !markup.includes(admin.password),
    "学校页面须展示真实记录并隐藏凭据",
  );
  const oldSession = await activate(admin);
  await patch(reveal, 409);
  await patch({ action: "disable" }, 409);
  await call(adminPath, authorized, 409, "DELETE");
  const changed = (await reload()).admins.find((a) => a.id === admin.id);
  assert.ok(changed && !changed.hasCredential && !changed.mustChangePassword);
  const reset = { action: "reset", updatedAt: changed.updatedAt };
  const temporary = await patch(reset);
  assert.ok(temporary.password && temporary.password !== admin.password);
  await call("/api/admin/users", oldSession, 401);
  await patch(reset, 409);
  assert.ok((await patch(reveal)).password === temporary.password);
  const currentSession = await activate(temporary);
  await changeSchool("pause");
  await changeSchool("pause", 409);
  await call("/api/admin/users", currentSession, 401);
  await call("/api/admin/users", await session(admin.id), 401);
  await patch(reveal, 409);
  const invite = {
    schoolId,
    displayName: "接任管理员",
    email: `to-${suffix}@example.invalid`,
    handoverFromId: admin.id,
  };
  await call(administrators, authorized, 409, "POST", invite);
  assert.ok((await reload()).schools.find((s) => s.id === schoolId)?.pausedAt);
  await changeSchool("resume");
  await call("/api/admin/users", currentSession, 401);
  const original = await session(admin.id);
  await call("/api/admin/users", original, 200);
  const successor = await call<Issued>(
    administrators,
    authorized,
    201,
    "POST",
    invite,
  );
  const handover = { action: "handover", replacementId: successor.id };
  await patch(handover, 409);
  await patch({ action: "handover", replacementId: other.id }, 409);
  const incoming = await activate(successor);
  await patch(handover);
  await call("/api/admin/users", original, 401);
  await call("/api/admin/users", incoming, 200);
  const result = await reload();
  assert.equal(
    result.admins.find((a) => a.id === admin.id)?.status,
    "INACTIVE",
  );
  assert.equal(
    result.admins.find((a) => a.id === successor.id)?.handoverFromId,
    null,
  );
  const historyPath = directory + "?kind=history&schoolId=" + schoolId;
  await call(historyPath, forbidden, 403);
  const history = await call<WorkbenchPage>(historyPath, authorized, 200);
  assert.ok(
    history.total > 5 &&
      history.items.some((item) => item.title.includes("交接")),
  );
  const logs = JSON.stringify(
    await prisma.auditLog.findMany({
      where: { targetId: { in: [admin.id, successor.id, schoolId] } },
    }),
  );
  for (const value of [
    admin.password,
    temporary.password,
    successor.password,
  ]) {
    assert.ok(!logs.includes(value), "审计不得包含密码");
  }
  await patch({ action: "enable" });
  await patch({ action: "disable" });
  await call(adminPath, authorized, 200, "DELETE");
  await call(schoolPath, authorized, 400, "DELETE");
  await call(schoolPath, authorized, 400, "DELETE", {
    confirmName: school.name,
  });
  await call("/api/admin/users", incoming, 200);
  await call(schoolPath, authorized, 200, "DELETE", { confirmName: name });
  await call("/api/admin/users", incoming, 401);
  const final = await reload();
  assert.ok(!final.schools.some((s) => s.id === schoolId));
  assert.ok(!final.admins.some((a) => a.id === admin.id));
  const detached = final.admins.find((a) => a.id === successor.id);
  assert.ok(
    detached && detached.status === "INACTIVE" && detached.schoolId === null,
  );
  const globalHistory = await call<WorkbenchPage>(
    directory + "?kind=history",
    authorized,
    200,
  );
  assert.ok(
    globalHistory.items.some(
      (i) => i.title.includes("解除合作") && i.subtitle.includes(name),
    ),
  );
}

async function main() {
  try {
    await ready();
    await exercise();
    console.log("Super-admin workbench HTTP integration passed.");
  } finally {
    server.kill();
    if (server.exitCode === null)
      await Promise.race([once(server, "exit"), wait(2_000)]);
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  // Do not print HTTP payloads, session tokens, or database connection details.
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : "超级管理员 HTTP 集成测试未完成",
  );
  process.exitCode = 1;
});
