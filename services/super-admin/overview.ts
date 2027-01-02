import "server-only";

import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuthenticatedUser } from "@/services/auth/authorization";
import { summarizePlatformUsers } from "@/services/super-admin/metrics";
import { beijingDay, getUsageRange, recentDays } from "./usage-range";
import { usageReportScope } from "./usage-reports-scope";

export async function getSuperAdminOverview(now = new Date()) {
  await requireAuthenticatedUser([Role.SUPER_ADMIN]);
  const { start: since } = getUsageRange(recentDays(beijingDay(now), 7));
  const recentLogin = {
    deletedAt: null,
    lastLoginAt: { gte: since, lte: now },
  };
  const recentTeacher = { ...recentLogin, role: Role.TEACHER };
  const userGroupsQuery = prisma.user.groupBy({
    where: { deletedAt: null },
    by: ["role", "status"],
    orderBy: [{ role: "asc" }, { status: "asc" }],
    _count: { _all: true },
  });
  // 删除报告会清除原记录。用审计补齐历史，同时兼容没有生成日志的旧报告。
  const generatedReportsQuery = prisma.$queryRaw<Array<{ total: number }>>`
    SELECT COUNT(*)::int AS total FROM (
      SELECT r.id ${usageReportScope} WHERE r.status = 'SUCCEEDED'
      UNION
      SELECT a."targetId" FROM "AuditLog" a
      WHERE a."targetType" = 'QUALITY_REPORT'
        AND (a.action = 'QUALITY_REPORT_GENERATED'
          OR (a.action = 'QUALITY_REPORT_DELETED' AND a."beforeData"->>'status' = 'SUCCEEDED'))
        AND NOT EXISTS (SELECT 1 FROM "CourseQualityReport" r WHERE r.id = a."targetId")
    ) AS generated
  `;
  // Read related counts from one snapshot during concurrent account creation.
  const snapshot = await prisma.$transaction(
    [
      prisma.school.count(),
      prisma.school.count({ where: { pausedAt: { not: null } } }),
      prisma.school.count({
        where: { admins: { some: { role: Role.ADMIN, deletedAt: null } } },
      }),
      userGroupsQuery,
      prisma.user.count({
        where: { deletedAt: null, createdAt: { gte: since, lte: now } },
      }),
      prisma.user.count({ where: recentLogin }),
      prisma.user.count({ where: recentTeacher }),
      prisma.school.count({ where: { admins: { some: recentTeacher } } }),
      generatedReportsQuery,
      prisma.course.count(),
      prisma.classroom.count(),
      prisma.classroom.count({ where: { status: "ACTIVE" } }),
      prisma.question.count({ where: { deletedAt: null } }),
      prisma.assignment.count(),
    ],
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
  const [
    schoolTotal,
    paused,
    schoolsInUse,
    userGroups,
    newUsersLast7Days,
    loggedInLast7Days,
    teachersLoggedInLast7Days,
    schoolsWithTeacherLogins,
    [generatedReports],
    courses,
    classrooms,
    activeClassrooms,
    questions,
    assignments,
  ] = snapshot;
  return {
    generatedAt: now.toISOString(),
    schools: {
      total: schoolTotal,
      inUse: schoolsInUse,
      paused,
      withTeacherLoginsLast7Days: schoolsWithTeacherLogins,
    },
    users: {
      ...summarizePlatformUsers(userGroups),
      newLast7Days: newUsersLast7Days,
      loggedInLast7Days,
      teachersLoggedInLast7Days,
    },
    teaching: {
      courses,
      classrooms,
      activeClassrooms,
      questions,
      assignments,
      generatedQualityReports: generatedReports.total,
    },
  };
}

export type SuperAdminOverviewData = Awaited<
  ReturnType<typeof getSuperAdminOverview>
>;
