import "server-only";

import { Role } from "@prisma/client";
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
  action?: string;
  highRiskOnly?: boolean;
  keyword?: string;
  page?: number;
  pageSize?: number;
}

export interface SchoolAccreditationAuditItem {
  id: string;
  workspaceId: string;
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

  const actorIds = [...new Set(rows.map((r) => r.actorId))];
  const actors = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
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
    items: rows.map((r) => {
      const actor = actorMap.get(r.actorId);
      return {
        id: r.id,
        workspaceId: r.workspaceId,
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
