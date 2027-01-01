import "server-only";

import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertRole } from "@/services/auth/policy";
import type { AuthenticatedUser } from "@/services/auth/types";
import { requireUserSchoolId } from "@/services/schools/tenant";

export const HIGH_RISK_ACCREDITATION_ACTIONS = new Set([
  "emergencyIntervention",
  "inspectStudent",
  "decision",
  "workflow",
  "archive",
  "archiveHistoricalCycle",
  "managers",
  "collegeManagers",
  "plan",
  "batchEqualizeZeroWeights",
]);

export interface SchoolAccreditationAuditFilters {
  collegeId?: string;
  workspaceId?: string;
  cycleId?: string;
  action?: string;
  highRiskOnly?: boolean;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface SchoolAccreditationAuditItem {
  id: string;
  workspaceId: string;
  cycleId: string | null;
  cycleName: string | null;
  reviewVersion: string | null;
  label: string | null;
  majorName: string;
  collegeId: string;
  collegeName: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  reason: string;
  isHighRisk: boolean;
  createdAt: string;
}

export interface SchoolAccreditationAuditPayload {
  items: SchoolAccreditationAuditItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: {
    totalAll: number;
    highRiskTotal: number;
    todayTotal: number;
    emergencyTotal: number;
  };
  cycles: Array<{ workspaceId: string; id: string; name: string }>;
  colleges: Array<{ id: string; name: string }>;
  workspaces: Array<{ id: string; name: string; collegeId: string }>;
}

export async function readSchoolAccreditationAudit(
  user: AuthenticatedUser,
  filters: SchoolAccreditationAuditFilters = {},
): Promise<SchoolAccreditationAuditPayload> {
  assertRole(user, [Role.ADMIN]);
  const schoolId = await requireUserSchoolId(user.id);

  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(10, filters.pageSize ?? 25));
  const keyword = filters.keyword?.trim() || "";
  const highRiskList = [...HIGH_RISK_ACCREDITATION_ACTIONS];

  const baseSchoolWhere = {
    workspace: {
      college: { schoolId },
    },
  };

  const where = {
    workspace: {
      college: {
        schoolId,
        ...(filters.collegeId ? { id: filters.collegeId } : {}),
      },
      ...(filters.workspaceId ? { id: filters.workspaceId } : {}),
    },
    ...(filters.cycleId
      ? { snapshot: { path: ["cycleId"], equals: filters.cycleId } }
      : {}),
    ...(filters.action
      ? { action: filters.action }
      : filters.highRiskOnly
        ? { action: { in: highRiskList } }
        : {}),
    ...(keyword
      ? {
          OR: [
            { reason: { contains: keyword, mode: "insensitive" as const } },
            { action: { contains: keyword, mode: "insensitive" as const } },
            {
              workspace: {
                name: { contains: keyword, mode: "insensitive" as const },
              },
            },
            {
              workspace: {
                college: {
                  name: { contains: keyword, mode: "insensitive" as const },
                },
              },
            },
          ],
        }
      : {}),
  };

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [
    total,
    rows,
    totalAll,
    highRiskTotal,
    todayTotal,
    emergencyTotal,
    collegesRaw,
  ] = await Promise.all([
    prisma.accreditationEvent.count({ where }),
    prisma.accreditationEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        workspaceId: true,
        actorId: true,
        action: true,
        reason: true,
        createdAt: true,
        workspace: {
          select: {
            name: true,
            collegeId: true,
            college: { select: { name: true } },
          },
        },
      },
    }),
    prisma.accreditationEvent.count({ where: baseSchoolWhere }),
    prisma.accreditationEvent.count({
      where: { ...baseSchoolWhere, action: { in: highRiskList } },
    }),
    prisma.accreditationEvent.count({
      where: { ...baseSchoolWhere, createdAt: { gte: startOfToday } },
    }),
    prisma.accreditationEvent.count({
      where: {
        ...baseSchoolWhere,
        action: { in: ["emergencyIntervention", "inspectStudent"] },
      },
    }),
    prisma.accreditationCollege.findMany({
      where: { schoolId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        workspaces: {
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true },
        },
      },
    }),
  ]);

  // 只读取当前学校的批次标识和本页审计元数据，不传输完整的成绩快照。
  const cycles = await prisma.$queryRaw<
    SchoolAccreditationAuditPayload["cycles"]
  >`
    SELECT w.id AS "workspaceId", c->>'id' AS id, c->>'name' AS name
    FROM "AccreditationWorkspace" w JOIN "AccreditationCollege" a ON w."collegeId" = a.id
    CROSS JOIN LATERAL jsonb_array_elements(w.data->'cycles') AS c
    WHERE a."schoolId" = ${schoolId} ORDER BY name DESC
  `;
  const metadata = rows.length
    ? await prisma.$queryRaw<
        Array<{
          id: string;
          cycleId: string | null;
          reviewVersion: string | null;
          label: string | null;
        }>
      >`
    SELECT e.id, e.snapshot->>'cycleId' AS "cycleId",
           e.snapshot->>'reviewVersion' AS "reviewVersion",
           e.snapshot->>'approvalLabel' AS label
    FROM "AccreditationEvent" e JOIN "AccreditationWorkspace" w ON e."workspaceId"=w.id
    JOIN "AccreditationCollege" a ON w."collegeId"=a.id
    WHERE a."schoolId" = ${schoolId} AND e.id IN (${Prisma.join(rows.map((r) => r.id))})
  `
    : [];
  const metaById = new Map(metadata.map((m) => [m.id, m]));
  const actorIds = [...new Set(rows.map((r) => r.actorId))];
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { schoolId, id: { in: actorIds } },
        select: {
          id: true,
          username: true,
          role: true,
          profile: { select: { displayName: true } },
        },
      })
    : [];
  const actorMap = new Map(
    actors.map((a) => [
      a.id,
      {
        name: a.profile?.displayName || a.username || a.id,
        role:
          a.role === Role.ADMIN
            ? "校级管理员"
            : a.role === Role.TEACHER
              ? "教师 / 院专业管理员"
              : String(a.role),
      },
    ]),
  );

  return {
    cycles,
    items: rows.map((r) => {
      const actor = actorMap.get(r.actorId);
      const meta = metaById.get(r.id);
      return {
        id: r.id,
        workspaceId: r.workspaceId,
        cycleId: meta?.cycleId ?? null,
        cycleName:
          cycles.find(
            (c) => c.workspaceId === r.workspaceId && c.id === meta?.cycleId,
          )?.name ?? null,
        reviewVersion: meta?.reviewVersion ?? null,
        label: meta?.label ?? null,
        majorName: r.workspace.name,
        collegeId: r.workspace.collegeId,
        collegeName: r.workspace.college.name,
        actorId: r.actorId,
        actorName: actor?.name ?? r.actorId,
        actorRole: actor?.role ?? "管理员",
        action: r.action,
        reason: r.reason,
        isHighRisk: HIGH_RISK_ACCREDITATION_ACTIONS.has(r.action),
        createdAt: r.createdAt.toISOString(),
      };
    }),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      totalAll,
      highRiskTotal,
      todayTotal,
      emergencyTotal,
    },
    colleges: collegesRaw.map((c) => ({ id: c.id, name: c.name })),
    workspaces: collegesRaw.flatMap((c) =>
      c.workspaces.map((w) => ({ id: w.id, name: w.name, collegeId: c.id })),
    ),
  };
}
