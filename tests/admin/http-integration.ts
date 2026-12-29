import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import {
  AuditAction,
  AuditTargetType,
  ClassroomStatus,
  PrismaClient,
  QuestionStatus,
  Role,
  type SystemConfig,
  UserStatus,
} from "@prisma/client";

import { authenticateAdminLogin } from "@/services/auth/admin-login";
import { SESSION_COOKIE_NAME } from "@/services/auth/constants";
import { assertIsolatedIntegrationEnvironment } from "../integration/database";

interface ApiSuccess<T> {
  success: true;
  data: T;
}

interface UserView {
  loginAccount: string | null;
  loginPath: string;
  managerRoles: string[];
  updatedAt: string;
  id: string;
  displayName: string;
  email: string | null;
  role: Role;
  status: UserStatus;
  summary: {
    studentNo: string | null;
    teacherNo: string | null;
    taughtClassroomCount: number;
    classMembershipCount: number;
    submissionCount: number;
  };
}

interface UserListResult {
  items: UserView[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

interface AuditListResult {
  items: Array<{
    id: string;
    action: AuditAction;
    targetType: AuditTargetType;
    targetId: string;
    summary: string;
    beforeData: unknown;
    afterData: unknown;
    createdAt: string;
  }>;
  pagination: { total: number };
}

interface SystemConfigView {
  values: {
    platformName: string;
    platformAnnouncement: string;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    allowSelfRegistration: boolean;
    assignmentDefaultDueDays: number;
    assignmentAutosaveDelayMs: number;
    aiAnalysisEnabled: boolean;
  };
  changedKeys?: string[];
}

interface DashboardOverviewView {
  users: {
    total: number;
    byRole: Record<Role, number>;
    byStatus: Record<UserStatus, number>;
  };
  teaching: { classroomTotal: number; questionTotal: number };
  ai: { successRate: number | null };
}

interface DashboardTrendsView {
  range: "7d" | "30d" | "90d";
  points: Array<{ date: string; users: number; submissions: number }>;
}

interface DashboardDistributionsView {
  roles: Array<{ key: Role; count: number }>;
}

assertIsolatedIntegrationEnvironment("HTTP_INTEGRATION_SCHEMA");
const prisma = new PrismaClient();
const port = Number(process.env.ADMIN_HTTP_TEST_PORT ?? 13307);
const baseUrl = `http://127.0.0.1:${port}`;
const serverOutput: string[] = [];
const sessionIds: string[] = [];
const createdUserIds: string[] = [];
const testSuffix = randomBytes(5).toString("hex");
const createdStudentNo = `IT-${testSuffix}`.toUpperCase();
const createdTeacherNo = `T-${testSuffix}`.toUpperCase();
const secondTeacherNo = `T2-${testSuffix}`.toUpperCase();
const integrationStartedAt = new Date();
let originalSystemConfig: SystemConfig | null | undefined;
let systemConfigTargetId: string | null = null;
let governanceQuestionOriginal: {
  id: string;
  status: QuestionStatus;
  questionCategoryId: string | null;
} | null = null;
let governanceClassroomOriginal: {
  id: string;
  status: ClassroomStatus;
  closedAt: Date | null;
} | null = null;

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
    cwd: process.cwd(),
    env: process.env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
server.stdout.on("data", (chunk: Buffer) =>
  serverOutput.push(chunk.toString()),
);
server.stderr.on("data", (chunk: Buffer) =>
  serverOutput.push(chunk.toString()),
);

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/login`)).ok) return;
    } catch {
      // Production server is still starting.
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
  }
  throw new Error(`Test server did not start:\n${serverOutput.join("")}`);
}

async function sessionCookie(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const session = await prisma.authSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 180_000),
    },
  });
  sessionIds.push(session.id);
  return `${SESSION_COOKIE_NAME}=${token}`;
}

async function requestJson(
  path: string,
  cookie?: string,
  method = "GET",
  body?: unknown,
  headers?: Record<string, string>,
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function main(): Promise<void> {
  try {
    await waitForServer();
    const [admin, teacher, student] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { email: "admin@example.com" } }),
      prisma.user.findUniqueOrThrow({
        where: { email: "teacher@example.com" },
      }),
      prisma.user.findUniqueOrThrow({
        where: { email: "student@example.com" },
      }),
    ]);
    const [adminCookie, teacherCookie, studentCookie] = await Promise.all([
      sessionCookie(admin.id),
      sessionCookie(teacher.id),
      sessionCookie(student.id),
    ]);

    originalSystemConfig = await prisma.systemConfig.findUnique({
      where: { singletonKey: "default" },
    });

    const categoryPath = "/api/admin/question-course-categories";
    assert.equal((await requestJson(categoryPath)).status, 401);
    assert.equal((await requestJson(categoryPath, teacherCookie)).status, 403);
    assert.equal((await requestJson(categoryPath, studentCookie)).status, 403);
    const invalidCategory = await requestJson(
      categoryPath,
      adminCookie,
      "POST",
      { name: " ", courseNo: " " },
    );
    assert.equal(invalidCategory.status, 400);
    assert.equal(
      (
        await requestJson(categoryPath, teacherCookie, "POST", {
          name: `管理员课程分类 ${testSuffix}`,
          courseNo: `CAT-${testSuffix}`,
        })
      ).status,
      403,
    );
    const categoryName = `管理员课程分类 ${testSuffix}`;
    const categoryNo = `CAT-${testSuffix}`.toUpperCase();
    const createCategoryResponse = await requestJson(
      categoryPath,
      adminCookie,
      "POST",
      { name: categoryName, courseNo: categoryNo },
    );
    assert.equal(createCategoryResponse.status, 201);
    const createdCategory =
      (await createCategoryResponse.json()) as ApiSuccess<{
        id: string;
        name: string;
        courseNo: string | null;
        isActive: boolean;
      }>;
    assert.equal(createdCategory.data.name, categoryName);
    assert.equal(createdCategory.data.courseNo, categoryNo);
    assert.equal(createdCategory.data.isActive, true);
    assert.equal(
      (
        await requestJson(categoryPath, adminCookie, "POST", {
          name: categoryName,
          courseNo: `OTHER-${testSuffix}`,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await requestJson(categoryPath, adminCookie, "POST", {
          name: `另一个课程分类 ${testSuffix}`,
          courseNo: categoryNo,
        })
      ).status,
      409,
    );
    const updateCategoryResponse = await requestJson(
      `${categoryPath}/${createdCategory.data.id}`,
      adminCookie,
      "PATCH",
      { name: `${categoryName} 已更新` },
    );
    assert.equal(updateCategoryResponse.status, 200);
    const disabledCategoryResponse = await requestJson(
      `${categoryPath}/${createdCategory.data.id}`,
      adminCookie,
      "PATCH",
      { name: `${categoryName} 已更新`, isActive: false },
    );
    assert.equal(disabledCategoryResponse.status, 200);
    const reenabledCategoryResponse = await requestJson(
      `${categoryPath}/${createdCategory.data.id}`,
      adminCookie,
      "PATCH",
      { name: `${categoryName} 已更新`, isActive: true },
    );
    assert.equal(reenabledCategoryResponse.status, 200);

    assert.equal((await requestJson("/api/admin/users")).status, 401);
    assert.equal((await requestJson("/api/admin/system-config")).status, 401);
    assert.equal(
      (await requestJson("/api/admin/users", teacherCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/admin/users", studentCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/admin/system-config", teacherCookie)).status,
      403,
    );
    assert.equal(
      (
        await requestJson("/api/admin/system-config", studentCookie, "PATCH", {
          updates: { platformName: "越权修改" },
        })
      ).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/admin/audit-logs", teacherCookie)).status,
      403,
    );
    const dashboardPaths = [
      "/api/admin/dashboard/overview",
      "/api/admin/dashboard/trends?range=7d",
      "/api/admin/dashboard/distributions",
      "/api/admin/dashboard/activities?limit=5&type=ALL",
      "/api/admin/system-health",
    ];
    for (const path of dashboardPaths) {
      assert.equal((await requestJson(path)).status, 401);
      assert.equal((await requestJson(path, teacherCookie)).status, 403);
      assert.equal((await requestJson(path, studentCookie)).status, 403);
    }
    assert.equal(
      (await requestJson("/api/admin/users?page=0", adminCookie)).status,
      400,
    );
    assert.equal(
      (await requestJson("/api/admin/dashboard/trends?range=365d", adminCookie))
        .status,
      400,
    );
    assert.equal(
      (
        await requestJson(
          "/api/admin/dashboard/activities?limit=21",
          adminCookie,
        )
      ).status,
      400,
    );

    const inactiveAdmin = await prisma.user.create({
      data: {
        email: `inactive-dashboard-admin-${testSuffix}@example.com`,
        passwordHash: admin.passwordHash,
        role: Role.ADMIN,
        status: UserStatus.INACTIVE,
        profile: { create: { displayName: "禁用仪表盘管理员" } },
      },
      select: { id: true },
    });
    createdUserIds.push(inactiveAdmin.id);
    const inactiveAdminCookie = await sessionCookie(inactiveAdmin.id);
    assert.equal(
      (await requestJson("/api/admin/dashboard/overview", inactiveAdminCookie))
        .status,
      401,
    );

    const overviewResponse = await requestJson(
      "/api/admin/dashboard/overview",
      adminCookie,
    );
    assert.equal(overviewResponse.status, 200);
    const overview =
      (await overviewResponse.json()) as ApiSuccess<DashboardOverviewView>;
    const [databaseUserCount, databaseClassroomCount, databaseQuestionCount] =
      await Promise.all([
        prisma.user.count({
          where: { schoolId: admin.schoolId, deletedAt: null },
        }),
        prisma.classroom.count({
          where: { teacher: { schoolId: admin.schoolId } },
        }),
        prisma.question.count({
          where: { deletedAt: null, creator: { schoolId: admin.schoolId } },
        }),
      ]);
    assert.equal(overview.data.users.total, databaseUserCount);
    assert.equal(overview.data.teaching.classroomTotal, databaseClassroomCount);
    assert.equal(overview.data.teaching.questionTotal, databaseQuestionCount);
    assert.equal(
      Object.values(overview.data.users.byRole).reduce(
        (sum, count) => sum + count,
        0,
      ),
      databaseUserCount,
    );
    const overviewJson = JSON.stringify(overview);
    assert.equal(overviewJson.includes("passwordHash"), false);
    assert.equal(overviewJson.includes("DATABASE_URL"), false);
    assert.equal(overviewJson.includes("AI_API_KEY"), false);

    const trendsResponse = await requestJson(
      "/api/admin/dashboard/trends?range=7d",
      adminCookie,
    );
    assert.equal(trendsResponse.status, 200);
    const trends =
      (await trendsResponse.json()) as ApiSuccess<DashboardTrendsView>;
    assert.equal(trends.data.range, "7d");
    assert.equal(trends.data.points.length, 7);
    assert.deepEqual(
      trends.data.points.map((point) => point.date),
      [...trends.data.points.map((point) => point.date)].sort(),
    );
    assert.equal(
      trends.data.points.every(
        (point) => point.users >= 0 && point.submissions >= 0,
      ),
      true,
    );

    const distributionsResponse = await requestJson(
      "/api/admin/dashboard/distributions",
      adminCookie,
    );
    assert.equal(distributionsResponse.status, 200);
    const distributions =
      (await distributionsResponse.json()) as ApiSuccess<DashboardDistributionsView>;
    assert.equal(
      distributions.data.roles.reduce((sum, item) => sum + item.count, 0),
      databaseUserCount,
    );
    assert.equal(
      (
        (await requestJson(
          "/api/admin/dashboard/activities?limit=3&type=ALL",
          adminCookie,
        ).then((response) => response.json())) as ApiSuccess<{
          items: unknown[];
        }>
      ).data.items.length <= 3,
      true,
    );
    const healthResponse = await requestJson(
      "/api/admin/system-health",
      adminCookie,
    );
    assert.equal(healthResponse.status, 200);
    const healthJson = JSON.stringify(await healthResponse.json());
    assert.equal(healthJson.includes("localhost"), false);
    assert.equal(healthJson.includes("DATABASE_URL"), false);
    assert.equal(healthJson.includes("AI_API_KEY"), false);

    const configResponse = await requestJson(
      "/api/admin/system-config",
      adminCookie,
    );
    assert.equal(configResponse.status, 200);
    const initialConfig =
      (await configResponse.json()) as ApiSuccess<SystemConfigView>;
    assert.equal(typeof initialConfig.data.values.platformName, "string");
    const initialConfigJson = JSON.stringify(initialConfig);
    assert.equal(initialConfigJson.includes("AI_API_KEY"), false);
    assert.equal(initialConfigJson.includes("DATABASE_URL"), false);
    assert.equal(initialConfigJson.includes("apiKey"), false);
    if (initialConfig.data.values.maintenanceMode) {
      assert.equal(
        (
          await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
            updates: { maintenanceMode: false },
          })
        ).status,
        200,
      );
    }
    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { apiKey: "forbidden" },
        })
      ).status,
      422,
    );
    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { assignmentAutosaveDelayMs: 100 },
        })
      ).status,
      422,
    );

    const updatedPlatformName = `智学集成测试-${testSuffix}`;
    const updateConfigResponse = await requestJson(
      "/api/admin/system-config",
      adminCookie,
      "PATCH",
      {
        updates: {
          platformName: updatedPlatformName,
          assignmentDefaultDueDays: 14,
        },
      },
      { "user-agent": "SystemConfigIntegration/1.0" },
    );
    assert.equal(updateConfigResponse.status, 200);
    const updatedConfig =
      (await updateConfigResponse.json()) as ApiSuccess<SystemConfigView>;
    assert.equal(updatedConfig.data.values.platformName, updatedPlatformName);
    assert.equal(updatedConfig.data.values.assignmentDefaultDueDays, 14);
    systemConfigTargetId = (
      await prisma.systemConfig.findUniqueOrThrow({
        where: { singletonKey: "default" },
        select: { id: true },
      })
    ).id;

    const configAuditCount = await prisma.auditLog.count({
      where: { targetId: systemConfigTargetId },
    });
    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { platformName: updatedPlatformName },
        })
      ).status,
      200,
    );
    assert.equal(
      await prisma.auditLog.count({
        where: { targetId: systemConfigTargetId },
      }),
      configAuditCount,
    );

    const invalidBatch = await requestJson(
      "/api/admin/system-config",
      adminCookie,
      "PATCH",
      {
        updates: {
          platformName: "不应部分保存",
          assignmentAutosaveDelayMs: 1,
        },
      },
    );
    assert.equal(invalidBatch.status, 422);
    const afterInvalid = (await (
      await requestJson("/api/admin/system-config", adminCookie)
    ).json()) as ApiSuccess<SystemConfigView>;
    assert.equal(afterInvalid.data.values.platformName, updatedPlatformName);

    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: {
            maintenanceMode: true,
            maintenanceMessage: "系统配置集成测试维护中",
          },
        })
      ).status,
      200,
    );
    const maintenanceResponse = await requestJson(
      "/api/teacher/classrooms",
      teacherCookie,
    );
    assert.equal(maintenanceResponse.status, 503);
    assert.equal(
      ((await maintenanceResponse.json()) as { error: string }).error,
      "系统配置集成测试维护中",
    );
    const maintenanceBody = (await requestJson(
      "/api/teacher/classrooms",
      teacherCookie,
    ).then((response) => response.json())) as { code: string };
    assert.equal(maintenanceBody.code, "SYSTEM_MAINTENANCE");
    assert.equal(
      (await requestJson("/api/admin/system-config", adminCookie)).status,
      200,
    );
    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { maintenanceMode: false },
        })
      ).status,
      200,
    );
    assert.equal(
      (await prisma.auditLog.count({
        where: {
          targetId: systemConfigTargetId,
          action: AuditAction.MAINTENANCE_MODE_ENABLED,
        },
      })) > 0,
      true,
    );
    const configAuditResponse = await requestJson(
      `/api/admin/audit-logs?action=MAINTENANCE_MODE_ENABLED&targetId=${systemConfigTargetId}`,
      adminCookie,
    );
    assert.equal(configAuditResponse.status, 200);
    const configAudits =
      (await configAuditResponse.json()) as ApiSuccess<AuditListResult>;
    assert.equal(configAudits.data.items.length > 0, true);
    assert.equal(
      configAudits.data.items.every(
        (item) =>
          item.action === AuditAction.MAINTENANCE_MODE_ENABLED &&
          item.targetType === AuditTargetType.SYSTEM_CONFIG,
      ),
      true,
    );
    const configAuditJson = JSON.stringify(configAudits);
    assert.equal(configAuditJson.includes("AI_API_KEY"), false);
    assert.equal(configAuditJson.includes("DATABASE_URL"), false);

    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { allowSelfRegistration: false },
        })
      ).status,
      200,
    );
    const closedRegistrationPage = await requestJson("/register");
    assert.equal(closedRegistrationPage.status, 200);
    assert.match(await closedRegistrationPage.text(), /未开放自主注册/);
    assert.equal(
      (
        await requestJson("/api/admin/system-config", adminCookie, "PATCH", {
          updates: { allowSelfRegistration: true },
        })
      ).status,
      200,
    );

    const initialListResponse = await requestJson(
      "/api/admin/users?page=1&pageSize=1",
      adminCookie,
    );
    assert.equal(initialListResponse.status, 200);
    const initialList =
      (await initialListResponse.json()) as ApiSuccess<UserListResult>;
    assert.equal(initialList.data.items.length, 1);
    assert.equal(initialList.data.pagination.pageSize, 1);
    assert.equal(JSON.stringify(initialList).includes("passwordHash"), false);

    assert.equal(
      (
        await requestJson("/api/admin/users", adminCookie, "POST", {
          displayName: "非法角色",
          studentNo: `invalid-role-${testSuffix}`,
          password: "Student123!",
          role: "OWNER",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson("/api/admin/users", adminCookie, "POST", {
          displayName: "额外字段",
          studentNo: `extra-field-${testSuffix}`,
          password: "Student123!",
          role: Role.STUDENT,
          status: UserStatus.INACTIVE,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson("/api/admin/users", adminCookie, "POST", {
          displayName: "学生不能代填邮箱",
          studentNo: `email-student-${testSuffix}`,
          email: `email-student-${testSuffix}@example.com`,
          password: "Student123!",
          role: Role.STUDENT,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson("/api/admin/users", adminCookie, "POST", {
          displayName: "缺少学号",
          password: "Student123!",
          role: Role.STUDENT,
        })
      ).status,
      400,
    );

    const createResponse = await requestJson(
      "/api/admin/users",
      adminCookie,
      "POST",
      {
        displayName: "管理员集成测试用户",
        studentNo: createdStudentNo.toLowerCase(),
        password: "Student123!",
        role: Role.STUDENT,
      },
      {
        "x-forwarded-for": "203.0.113.10, 10.0.0.1",
        "user-agent": "AdminIntegration/1.0",
      },
    );
    assert.equal(createResponse.status, 201);
    const created = (await createResponse.json()) as ApiSuccess<UserView>;
    createdUserIds.push(created.data.id);
    assert.equal(created.data.email, null);
    assert.equal(created.data.summary.studentNo, createdStudentNo);
    assert.equal(created.data.status, UserStatus.ACTIVE);
    assert.equal(JSON.stringify(created).includes("password"), false);

    const duplicateResponse = await requestJson(
      "/api/admin/users",
      adminCookie,
      "POST",
      {
        displayName: "重复学号",
        studentNo: createdStudentNo,
        password: "Student123!",
        role: Role.STUDENT,
      },
    );
    assert.equal(duplicateResponse.status, 409);

    const keywordListResponse = await requestJson(
      `/api/admin/users?keyword=${encodeURIComponent(createdStudentNo)}&role=STUDENT&status=ACTIVE`,
      adminCookie,
    );
    const keywordList =
      (await keywordListResponse.json()) as ApiSuccess<UserListResult>;
    assert.equal(
      keywordList.data.items.some((item) => item.id === created.data.id),
      true,
    );

    const detailResponse = await requestJson(
      `/api/admin/users/${created.data.id}`,
      adminCookie,
    );
    assert.equal(detailResponse.status, 200);
    assert.equal(
      JSON.stringify(await detailResponse.json()).includes("passwordHash"),
      false,
    );

    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}`,
          adminCookie,
          "PATCH",
          { role: Role.TEACHER },
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}`,
          adminCookie,
          "PATCH",
          { email: `bound-by-self-${testSuffix}@example.com` },
        )
      ).status,
      400,
    );

    const updateResponse = await requestJson(
      `/api/admin/users/${created.data.id}`,
      adminCookie,
      "PATCH",
      {
        displayName: "已更新测试用户",
        role: Role.TEACHER,
        teacherNo: createdTeacherNo,
      },
    );
    assert.equal(updateResponse.status, 200);
    const updated = (await updateResponse.json()) as ApiSuccess<UserView>;
    assert.equal(updated.data.role, Role.TEACHER);
    assert.equal(updated.data.displayName, "已更新测试用户");
    assert.equal(updated.data.summary.teacherNo, createdTeacherNo);
    assert.equal(updated.data.summary.studentNo, null);

    const secondTeacherResponse = await requestJson(
      "/api/admin/users",
      adminCookie,
      "POST",
      {
        displayName: "另一位教师",
        teacherNo: secondTeacherNo,
        password: "Student123!",
        role: Role.TEACHER,
      },
    );
    assert.equal(secondTeacherResponse.status, 201);
    const secondTeacher =
      (await secondTeacherResponse.json()) as ApiSuccess<UserView>;
    createdUserIds.push(secondTeacher.data.id);
    assert.equal(secondTeacher.data.email, null);

    assert.equal((await requestJson("/api/auth/initial-password",await sessionCookie(secondTeacher.data.id),"POST",{
      currentPassword:"Student123!", password:"Teacher123!",confirmPassword:"Teacher123!"
    })).status,200);
    const bindEmailAddress = `bound-teacher-${testSuffix}@example.com`;
    const secondTeacherCookie = await sessionCookie(secondTeacher.data.id);
    assert.equal(
      (
        await requestJson("/api/account/email", secondTeacherCookie, "PATCH", {
          email: bindEmailAddress,
          currentPassword: "wrong-password",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await requestJson("/api/account/email", secondTeacherCookie, "PATCH", {
          email: teacher.email,
          currentPassword: "Teacher123!",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await requestJson("/api/account/email", adminCookie, "PATCH", {
          email: bindEmailAddress,
          currentPassword: "Student123!",
        })
      ).status,
      403,
    );
    const bindResponse = await requestJson(
      "/api/account/email",
      secondTeacherCookie,
      "PATCH",
      {
        email: bindEmailAddress.toUpperCase(),
        currentPassword: "Teacher123!",
      },
    );
    assert.equal(bindResponse.status, 200);
    const bound = (await bindResponse.json()) as ApiSuccess<{
      email: string;
      changed: boolean;
    }>;
    assert.equal(bound.data.email, bindEmailAddress);
    assert.equal(bound.data.changed, true);
    const boundUser = await prisma.user.findUniqueOrThrow({
      where: { id: secondTeacher.data.id },
    });
    assert.equal(boundUser.email, bindEmailAddress);

    const auditCountBeforeConflict = await prisma.auditLog.count({
      where: { targetId: created.data.id },
    });
    const conflictResponse = await requestJson(
      `/api/admin/users/${created.data.id}`,
      adminCookie,
      "PATCH",
      { displayName: "不应保存", teacherNo: secondTeacherNo },
    );
    assert.equal(conflictResponse.status, 409);
    const afterConflict = await prisma.user.findUniqueOrThrow({
      where: { id: created.data.id },
      include: { profile: true },
    });
    assert.equal(afterConflict.profile?.displayName, "已更新测试用户");
    assert.equal(
      await prisma.auditLog.count({ where: { targetId: created.data.id } }),
      auditCountBeforeConflict,
    );

    const targetCookie = await sessionCookie(created.data.id);
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}`,
          adminCookie,
          "PATCH",
          {
            status: UserStatus.INACTIVE,
          },
        )
      ).status,
      200,
    );
    assert.equal(
      (await requestJson("/api/auth/session", targetCookie)).status,
      401,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}/reset-password`,
          adminCookie,
          "POST",
          {
            updatedAt: new Date().toISOString(),
          },
        )
      ).status,
      409,
    );
    const inactiveList = await requestJson(
      `/api/admin/users?keyword=${encodeURIComponent(createdTeacherNo)}&status=INACTIVE`,
      adminCookie,
    );
    assert.equal(
      ((await inactiveList.json()) as ApiSuccess<UserListResult>).data.items[0]
        ?.id,
      created.data.id,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}`,
          adminCookie,
          "PATCH",
          {
            status: UserStatus.ACTIVE,
          },
        )
      ).status,
      200,
    );

    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${admin.id}`,
          adminCookie,
          "PATCH",
          {
            status: UserStatus.INACTIVE,
          },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${admin.id}`,
          adminCookie,
          "PATCH",
          {
            role: Role.TEACHER,
          },
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await requestJson(
          "/api/admin/users/cm12345678901234567890123",
          adminCookie,
          "PATCH",
          { displayName: "不存在" },
        )
      ).status,
      404,
    );

    const noOpCount = await prisma.auditLog.count({
      where: { targetId: created.data.id },
    });
    assert.equal(
      (
        await requestJson(
          `/api/admin/users/${created.data.id}`,
          adminCookie,
          "PATCH",
          {
            displayName: "已更新测试用户",
            teacherNo: createdTeacherNo,
            role: Role.TEACHER,
            status: UserStatus.ACTIVE,
          },
        )
      ).status,
      200,
    );
    assert.equal(
      await prisma.auditLog.count({ where: { targetId: created.data.id } }),
      noOpCount,
    );

    const auditResponse = await requestJson(
      `/api/admin/audit-logs?page=1&pageSize=20&targetId=${created.data.id}`,
      adminCookie,
    );
    assert.equal(auditResponse.status, 200);
    const audits = (await auditResponse.json()) as ApiSuccess<AuditListResult>;
    assert.equal(
      audits.data.items.some(
        (item) => item.action === AuditAction.USER_CREATED,
      ),
      true,
    );
    assert.equal(
      audits.data.items.some(
        (item) => item.action === AuditAction.USER_ROLE_CHANGED,
      ),
      true,
    );
    assert.equal(
      audits.data.items.some(
        (item) => item.action === AuditAction.USER_DISABLED,
      ),
      true,
    );
    assert.equal(
      audits.data.items.some(
        (item) => item.action === AuditAction.USER_ENABLED,
      ),
      true,
    );
    for (let index = 1; index < audits.data.items.length; index += 1) {
      assert.ok(
        new Date(audits.data.items[index - 1].createdAt) >=
          new Date(audits.data.items[index].createdAt),
      );
    }
    const auditJson = JSON.stringify(audits);
    assert.equal(auditJson.includes("Student123!"), false);
    assert.equal(auditJson.includes("passwordHash"), false);

    const actionAuditResponse = await requestJson(
      `/api/admin/audit-logs?action=USER_DISABLED&targetId=${created.data.id}`,
      adminCookie,
    );
    const actionAudits =
      (await actionAuditResponse.json()) as ApiSuccess<AuditListResult>;
    assert.equal(
      actionAudits.data.items.every(
        (item) => item.action === AuditAction.USER_DISABLED,
      ),
      true,
    );

    // 分级建号没有邮箱、工号时也能按账号找到、改名、重置并登录。
    assert.ok(admin.schoolId);
    const college = await prisma.accreditationCollege.create({
      data: {
        name: `名录测试学院-${testSuffix}`,
        schoolId: admin.schoolId,
        createdById: admin.id,
        workspaces: {
          create: { name: "测试专业", data: {}, createdById: admin.id },
        },
      },
      include: { workspaces: true },
    });
    for (const kind of ["COLLEGE_ADMIN", "MAJOR_ADMIN"]) {
      const username = `${kind}-${testSuffix}`.toUpperCase();
      const provisioned = await requestJson(
        "/api/accreditation/accounts",
        adminCookie,
        "POST",
        {
          kind,
          username,
          displayName: "名录管理员",
          collegeId: college.id,
          workspaceId: college.workspaces[0].id,
        },
      );
      assert.equal(provisioned.status, 201);
      const {
        data: { userId, tempPassword: initial },
      } = (await provisioned.json()) as ApiSuccess<{
        userId: string;
        tempPassword: string;
      }>;
      createdUserIds.push(userId);
      const path = `/api/admin/users/${userId}`;
      const reset = path + "/reset-password";
      const search = `/api/admin/users?keyword=${username.toLowerCase()}&role=${kind}`;
      const list = (await (
        await requestJson(search, adminCookie)
      ).json()) as ApiSuccess<UserListResult>;
      assert.equal(list.data.pagination.total, 1);
      const item = list.data.items[0];
      assert.equal(item.loginAccount, username);
      assert.equal(item.loginPath, "/admin-login");
      assert.deepEqual(item.managerRoles, [kind]);
      assert.equal(JSON.stringify(item).includes(initial), false);
      assert.equal("passwordHash" in item, false);
      assert.equal(
        (
          await requestJson(path, adminCookie, "PATCH", {
            username: secondTeacherNo,
          })
        ).status,
        409,
      );
      const renamed = username + "-NEW";
      const patch = await requestJson(path, adminCookie, "PATCH", {
        username: renamed.toLowerCase(),
      });
      assert.equal(patch.status, 200);
      const { data: changed } = (await patch.json()) as ApiSuccess<UserView>;
      assert.equal(changed.loginAccount, renamed);
      assert.deepEqual(changed.managerRoles, [kind]);
      const reveal = () => requestJson(path+"/initial-password",adminCookie,"POST",{});
      assert.equal((await requestJson(path+"/initial-password",teacherCookie,"POST",{})).status,403);
      const first = await reveal();
      assert.match(first.headers.get("cache-control") ?? "", /no-store/);
      assert.ok((await first.json()).data.tempPassword===initial);
      const body = { updatedAt: changed.updatedAt, ...(kind==="COLLEGE_ADMIN"?{newPassword:"Manual-12345!"}:{}) };
      assert.equal(
        (await requestJson(reset, undefined, "POST", body)).status,
        401,
      );
      assert.equal(
        (await requestJson(reset, teacherCookie, "POST", body)).status,
        403,
      );
      assert.equal(
        (await requestJson(reset, adminCookie, "POST", {})).status,
        400,
      );
      await sessionCookie(userId);
      const response = await requestJson(reset, adminCookie, "POST", body);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      const { data: receipt } = (await response.json()) as ApiSuccess<{
        account: string;
        tempPassword: string;
        loginPath: string;
      }>;
      assert.equal(receipt.account, renamed);
      if(body.newPassword) assert.ok(receipt.tempPassword===body.newPassword);
      assert.ok((await (await reveal()).json()).data.tempPassword===receipt.tempPassword);
      assert.equal(receipt.loginPath, "/admin-login");
      assert.equal(
        (await requestJson(reset, adminCookie, "POST", body)).status,
        409,
      );
      assert.equal(await prisma.authSession.count({ where: { userId } }), 0);
      const login = (password: string) =>
        authenticateAdminLogin({ identifier: renamed, password });
      assert.equal((await login(initial)).status, "rejected");
      const firstLogin = await login(receipt.tempPassword);
      assert.equal(firstLogin.status, "authenticated");
      assert.ok(firstLogin.user.mustChangePassword);
      const logs = await prisma.auditLog.findMany({
        where: { targetId: userId },
      });
      assert.ok(logs.some((log) => log.summary.includes("重置登录密码")));
      assert.equal(JSON.stringify(logs).includes(receipt.tempPassword), false);
      const password = "Changed-Login-2026!";
      assert.equal(
        (
          await requestJson(
            "/api/auth/initial-password",
            await sessionCookie(userId),
            "POST",
            {
              currentPassword: receipt.tempPassword,
              password,
              confirmPassword: password,
            },
          )
        ).status,
        200,
      );
      assert.equal((await login(receipt.tempPassword)).status, "rejected");
      assert.equal((await reveal()).status,409);
      assert.equal(await prisma.initialCredential.count({where:{userId}}),0);
      const nextLogin = await login(password);
      assert.equal(nextLogin.status, "authenticated");
      assert.equal(nextLogin.user.mustChangePassword, false);
    }
    // 过期授权不再显示管理员入口，也不能通过角色筛选命中。
    await prisma.accreditationCollege.update({
      where: { id: college.id },
      data: {
        audit: [
          { action: "managers", expires: "2000-01-01" },
          {
            action: "professionalGrant",
            workspaceId: college.workspaces[0].id,
            expires: "2000-01-01",
          },
        ],
      },
    });
    for (const role of ["COLLEGE_ADMIN", "MAJOR_ADMIN"]) {
      const keyword = role + "-" + testSuffix;
      const path = "/api/admin/users?keyword=" + keyword;
      const result = (await (
        await requestJson(path, adminCookie)
      ).json()) as ApiSuccess<UserListResult>;
      assert.equal(result.data.items[0].loginPath, "/login");
      assert.deepEqual(result.data.items[0].managerRoles, []);
      const filtered = (await (
        await requestJson(path + "&role=" + role, adminCookie)
      ).json()) as ApiSuccess<UserListResult>;
      assert.equal(filtered.data.pagination.total, 0);
    }
    const version = { updatedAt: admin.updatedAt.toISOString() };
    const resetAsAdmin = (id: string) =>
      requestJson(
        `/api/admin/users/${id}/reset-password`,
        adminCookie,
        "POST",
        version,
      );
    assert.equal((await resetAsAdmin(admin.id)).status, 403);
    const outside = await prisma.user.create({
      data: {
        role: Role.TEACHER,
        passwordHash: teacher.passwordHash,
        school: {
          create: { key: "outside-" + testSuffix, name: "名录测试外校" },
        },
      },
    });
    createdUserIds.push(outside.id);
    assert.equal((await resetAsAdmin(outside.id)).status, 404);
    assert.equal((await resetAsAdmin("cm12345678901234567890123")).status, 404);

    const governanceQuestion = await prisma.question.findFirstOrThrow({
      where: {
        creatorId: teacher.id,
        status: QuestionStatus.ACTIVE,
        deletedAt: null,
      },
      select: { id: true, status: true, questionCategoryId: true },
    });
    governanceQuestionOriginal = {
      id: governanceQuestion.id,
      status: governanceQuestion.status,
      questionCategoryId: governanceQuestion.questionCategoryId,
    };
    await prisma.question.update({
      where: { id: governanceQuestion.id },
      data: { questionCategoryId: createdCategory.data.id },
    });
    const categoryQuestionList = await requestJson(
      `/api/admin/questions?categoryId=${createdCategory.data.id}`,
      adminCookie,
    );
    assert.equal(
      categoryQuestionList.status,
      200,
      await categoryQuestionList.clone().text(),
    );
    const categoryQuestionData =
      (await categoryQuestionList.json()) as ApiSuccess<{
        items: Array<{ id: string }>;
      }>;
    assert.equal(
      categoryQuestionData.data.items.some(
        (item) => item.id === governanceQuestion.id,
      ),
      true,
    );
    assert.equal(
      (await requestJson("/api/admin/questions", teacherCookie)).status,
      403,
    );
    assert.equal(
      (await requestJson("/api/admin/questions", studentCookie)).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/questions/${governanceQuestion.id}/status`,
          teacherCookie,
          "PATCH",
          { status: QuestionStatus.INACTIVE },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/questions/${governanceQuestion.id}/status`,
          adminCookie,
          "PATCH",
          { status: QuestionStatus.INACTIVE },
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await prisma.question.findUniqueOrThrow({
          where: { id: governanceQuestion.id },
          select: { status: true },
        })
      ).status,
      QuestionStatus.INACTIVE,
    );
    assert.equal(
      await prisma.auditLog.count({
        where: {
          targetId: governanceQuestion.id,
          action: AuditAction.QUESTION_DISABLED,
        },
      }),
      1,
    );

    const governanceClassroom = await prisma.classroom.findFirstOrThrow({
      where: { teacherId: teacher.id, status: ClassroomStatus.ACTIVE },
      select: { id: true, status: true, closedAt: true },
    });
    governanceClassroomOriginal = governanceClassroom;
    const historyBefore = {
      assignments: await prisma.assignment.count({
        where: { classroomId: governanceClassroom.id },
      }),
      submissions: await prisma.submission.count({
        where: { assignment: { classroomId: governanceClassroom.id } },
      }),
    };
    assert.equal(
      (
        await requestJson(
          `/api/admin/classrooms/${governanceClassroom.id}/close`,
          teacherCookie,
          "POST",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/classrooms/${governanceClassroom.id}/close`,
          studentCookie,
          "POST",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await requestJson(
          `/api/admin/classrooms/${governanceClassroom.id}/close`,
          adminCookie,
          "POST",
          { reason: "集成测试行政关闭" },
        )
      ).status,
      200,
    );
    assert.deepEqual(
      {
        assignments: await prisma.assignment.count({
          where: { classroomId: governanceClassroom.id },
        }),
        submissions: await prisma.submission.count({
          where: { assignment: { classroomId: governanceClassroom.id } },
        }),
      },
      historyBefore,
    );
    assert.equal(
      await prisma.auditLog.count({
        where: {
          targetId: governanceClassroom.id,
          action: AuditAction.CLASSROOM_CLOSED_BY_ADMIN,
        },
      }),
      1,
    );

    console.info(
      "Admin HTTP integration checks passed: dashboard, users, system configuration, question governance, class governance, authorization, history preservation, and audit behavior.",
    );
  } finally {
    if (governanceQuestionOriginal) {
      await prisma.question.update({
        where: { id: governanceQuestionOriginal.id },
        data: {
          status: governanceQuestionOriginal.status,
          questionCategoryId: governanceQuestionOriginal.questionCategoryId,
        },
      });
      await prisma.auditLog.deleteMany({
        where: {
          targetId: governanceQuestionOriginal.id,
          createdAt: { gte: integrationStartedAt },
        },
      });
    }
    if (governanceClassroomOriginal) {
      await prisma.classroom.update({
        where: { id: governanceClassroomOriginal.id },
        data: {
          status: governanceClassroomOriginal.status,
          closedAt: governanceClassroomOriginal.closedAt,
        },
      });
      await prisma.auditLog.deleteMany({
        where: {
          targetId: governanceClassroomOriginal.id,
          createdAt: { gte: integrationStartedAt },
        },
      });
    }
    if (systemConfigTargetId) {
      await prisma.auditLog.deleteMany({
        where: {
          targetType: AuditTargetType.SYSTEM_CONFIG,
          targetId: systemConfigTargetId,
          createdAt: { gte: integrationStartedAt },
        },
      });
    }
    if (originalSystemConfig === null) {
      await prisma.systemConfig.deleteMany({
        where: { singletonKey: "default" },
      });
    } else if (originalSystemConfig) {
      await prisma.systemConfig.update({
        where: { singletonKey: "default" },
        data: {
          platformName: originalSystemConfig.platformName,
          platformAnnouncement: originalSystemConfig.platformAnnouncement,
          maintenanceMode: originalSystemConfig.maintenanceMode,
          maintenanceMessage: originalSystemConfig.maintenanceMessage,
          allowSelfRegistration: originalSystemConfig.allowSelfRegistration,
          assignmentDefaultDueDays:
            originalSystemConfig.assignmentDefaultDueDays,
          assignmentAutosaveDelayMs:
            originalSystemConfig.assignmentAutosaveDelayMs,
          aiAnalysisEnabled: originalSystemConfig.aiAnalysisEnabled,
          updatedById: originalSystemConfig.updatedById,
        },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { targetId: { in: createdUserIds } },
      });
      await prisma.authSession.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    } else {
      const fallback = await prisma.user.findMany({
        where: {
          OR: [
            { profile: { is: { studentNo: createdStudentNo } } },
            { profile: { is: { teacherNo: createdTeacherNo } } },
            { profile: { is: { teacherNo: secondTeacherNo } } },
          ],
        },
        select: { id: true },
      });
      const fallbackIds = fallback.map((user) => user.id);
      if (fallbackIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { targetId: { in: fallbackIds } },
        });
        await prisma.user.deleteMany({ where: { id: { in: fallbackIds } } });
      }
    }
    if (sessionIds.length > 0)
      await prisma.authSession.deleteMany({
        where: { id: { in: sessionIds } },
      });
    await prisma.$disconnect();
    server.kill();
    if (server.exitCode === null)
      await Promise.race([
        once(server, "exit"),
        new Promise((resolveDelay) => setTimeout(resolveDelay, 2_000)),
      ]);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
