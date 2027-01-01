import "server-only";

import { Prisma, Role, UserStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { requireSuperAdmin } from "./access";
import { withSchoolCounts } from "./school-counts";
import {
  workbenchPageSchema,
  type WorkbenchPageQuery,
} from "./workbench-schemas";
import type { WorkbenchData, WorkbenchPage } from "./workbench-types";

const PAGE_SIZE = 5;
const snapshot = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
};

// 与校级看板一致，课程与教学班均按授课教师所属学校归集。
// 两种资源先分别汇总，避免关联后因一门课有多个教学班而重复计数。
async function teachingCounts(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<
    { schoolId: string; courseCount: number; classroomCount: number }[]
  >`
    SELECT u."schoolId", SUM(t.courses)::int AS "courseCount",
           SUM(t.classrooms)::int AS "classroomCount"
      FROM (
        SELECT "teacherId", COUNT(*) AS courses, 0 AS classrooms FROM "Course" GROUP BY "teacherId"
        UNION ALL
        SELECT "teacherId", 0, COUNT(*) FROM "Classroom" GROUP BY "teacherId"
      ) t
      JOIN "User" u ON u.id = t."teacherId"
     WHERE u."schoolId" IS NOT NULL
     GROUP BY u."schoolId"
  `;
  return new Map(rows.map((row) => [row.schoolId, row]));
}

export async function getWorkbench(actorId: string): Promise<WorkbenchData> {
  return prisma.$transaction(async (tx) => {
    await requireSuperAdmin(tx, actorId);
    const schools = await withSchoolCounts(
      tx,
      await tx.school.findMany({
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          provinceCode: true,
          createdAt: true,
          pausedAt: true,
          accreditationColleges: {
            select: { _count: { select: { workspaces: true } } },
          },
        },
      }),
    );
    const counts = await teachingCounts(tx);
    const admins = await tx.user.findMany({
      where: { role: Role.ADMIN, deletedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        email: true,
        status: true,
        schoolId: true,
        mustChangePassword: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
        updatedAt: true,
        handoverFromId: true,
        profile: { select: { displayName: true } },
        initialCredential: { select: { userId: true } },
      },
    });
    return {
      updatedAt: new Date().toISOString(),
      schools: schools.map(({ accreditationColleges, ...school }) => {
        const teaching = counts.get(school.id);
        return {
          ...school,
          createdAt: school.createdAt.toISOString(),
          pausedAt: school.pausedAt?.toISOString() ?? null,
          courseCount: teaching?.courseCount ?? 0,
          classroomCount: teaching?.classroomCount ?? 0,
          collegeCount: accreditationColleges.length,
          majorCount: accreditationColleges.reduce(
            (n, c) => n + c._count.workspaces,
            0,
          ),
        };
      }),
      admins: admins.map(({ profile, initialCredential, ...admin }) => ({
        ...admin,
        displayName: profile?.displayName ?? admin.email ?? "未命名管理员",
        hasCredential: admin.mustChangePassword && initialCredential !== null,
        lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
        passwordChangedAt: admin.passwordChangedAt?.toISOString() ?? null,
        createdAt: admin.createdAt.toISOString(),
        updatedAt: admin.updatedAt.toISOString(),
      })),
    };
  }, snapshot);
}

function paginate(total: number, requested: number) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(totalPages, requested);
  return { page, total, totalPages };
}

async function members(
  tx: Prisma.TransactionClient,
  query: Extract<WorkbenchPageQuery, { kind: "students" | "teachers" }>,
): Promise<WorkbenchPage> {
  const teacher = query.kind === "teachers";
  const where = {
    schoolId: query.schoolId,
    role: teacher ? Role.TEACHER : Role.STUDENT,
    deletedAt: null,
  };
  const pagination = paginate(await tx.user.count({ where }), query.page);
  const rows = await tx.user.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: (pagination.page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      status: true,
      profile: {
        select: { displayName: true, teacherNo: true, studentNo: true },
      },
    },
  });
  return {
    ...pagination,
    items: rows.map(({ id, status, profile }) => {
      const number = teacher ? profile?.teacherNo : profile?.studentNo;
      const identifier = teacher ? "工号" : "学号";
      return {
        id,
        title: profile?.displayName ?? "未设置姓名",
        subtitle: [
          number ? `${identifier} ${number}` : `未设置${identifier}`,
          status === UserStatus.ACTIVE ? "已启用" : "已停用",
        ].join(" · "),
        at: null,
      };
    }),
  };
}

async function history(
  tx: Prisma.TransactionClient,
  query: Extract<WorkbenchPageQuery, { kind: "history" }>,
): Promise<WorkbenchPage> {
  // 历史管理员快照未保存 schoolId，仅这类记录回退到管理员所属学校。
  // 只返回摘要、校名和操作者，不读取快照正文、IP、设备信息。
  const schoolId = Prisma.sql`COALESCE(a."afterData"->>'schoolId', a."beforeData"->>'schoolId', subject."schoolId")`;
  const scope = Prisma.sql`
    FROM "AuditLog" a
    JOIN "User" actor ON actor.id = a."actorId"
    LEFT JOIN "User" subject ON a."targetType" = 'USER' AND subject.id = a."targetId"
    WHERE (
      (a."targetType" = 'SYSTEM_CONFIG' AND a.action = 'SYSTEM_CONFIG_UPDATED'
        AND actor.role = 'SUPER_ADMIN' AND a."targetId" = ${schoolId})
      OR
      (a."targetType" = 'USER' AND subject.role = 'ADMIN'
        AND a.action IN ('USER_CREATED', 'USER_DISABLED', 'USER_ENABLED', 'USER_UPDATED')
        AND (actor.role = 'SUPER_ADMIN' OR (actor.id = subject.id AND a."afterData"->>'role' = 'ADMIN')))
    )
    ${query.schoolId ? Prisma.sql`AND ${schoolId} = ${query.schoolId}` : Prisma.empty}
  `;
  const [count] = await tx.$queryRaw<
    { total: number }[]
  >`SELECT COUNT(*)::int AS total ${scope}`;
  const pagination = paginate(count.total, query.page);
  const rows = await tx.$queryRaw<
    { id: string; title: string; subtitle: string; at: Date }[]
  >`
    SELECT events.id, events.summary AS title, events."createdAt" AS "at",
           CONCAT(COALESCE(events."schoolName", school.name, '已解绑学校'), ' · ',
                  COALESCE(profile."displayName", events."actorLabel")) AS subtitle
    FROM (
      SELECT a.id, a.summary, a."createdAt", a."actorId", ${schoolId} AS "schoolId",
             COALESCE(a."afterData"->>'schoolName', a."beforeData"->>'schoolName') AS "schoolName",
             CASE WHEN actor.role = 'SUPER_ADMIN' THEN '超级管理员' ELSE '高校管理员' END AS "actorLabel"
      ${scope}
      ORDER BY a."createdAt" DESC, a.id DESC
      LIMIT ${PAGE_SIZE} OFFSET ${(pagination.page - 1) * PAGE_SIZE}
    ) events
    LEFT JOIN "School" school ON school.id = events."schoolId"
    LEFT JOIN "UserProfile" profile ON profile."userId" = events."actorId"
    ORDER BY events."createdAt" DESC, events.id DESC
  `;
  return {
    ...pagination,
    items: rows.map((entry) => ({ ...entry, at: entry.at.toISOString() })),
  };
}

export async function getWorkbenchPage(
  actorId: string,
  input: WorkbenchPageQuery,
): Promise<WorkbenchPage> {
  return prisma.$transaction(async (tx) => {
    await requireSuperAdmin(tx, actorId);
    const query = workbenchPageSchema.parse(input);
    if (query.schoolId) {
      const school = await tx.school.findUnique({
        where: { id: query.schoolId },
        select: { id: true },
      });
      if (!school) throw new ResourceNotFoundError("学校不存在或已删除");
    }
    return query.kind === "history" ? history(tx, query) : members(tx, query);
  }, snapshot);
}
