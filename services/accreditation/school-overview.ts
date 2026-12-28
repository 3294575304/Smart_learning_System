import "server-only";

import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertRole } from "@/services/auth/policy";
import type { AuthenticatedUser } from "@/services/auth/types";
import { requireUserSchoolId } from "@/services/schools/tenant";
import { grantEnd } from "./access";
import { evaluate } from "./calculation.mjs";
import type { Cycle, State } from "./schemas";
import {
  classifyGrantStatus,
  scanMajorComplianceAnomalies,
  type SchoolCollegeOverview,
  type SchoolComplianceAnomaly,
  type SchoolGovernanceOverview,
  type SchoolMajorCycleSummary,
  type SchoolMajorOverview,
  type SchoolMajorPointDetail,
  type TeacherRef,
} from "./school-overview-types";

function readRoster(audit: Prisma.JsonValue): string[] {
  if (!Array.isArray(audit)) return [];
  const record = [...audit]
    .reverse()
    .find(
      (x) =>
        x &&
        typeof x === "object" &&
        !Array.isArray(x) &&
        (x as { action?: unknown }).action === "roster",
    ) as { userIds?: string[] } | undefined;
  return Array.isArray(record?.userIds) ? record.userIds : [];
}

function summarizeCycle(state: State, cycle: Cycle): SchoolMajorCycleSummary {
  const report = cycle.archivedReport ?? evaluate(state, cycle.id);
  const receivedCourses = state.courses.filter(
    (c) => Boolean(cycle.submitted[c.name] || cycle.bindings?.[c.name]),
  ).length;
  const reviewedCourses = state.courses.filter((c) => {
    if (!cycle.submitted[c.name]) return false;
    if (cycle.locked) return true;
    return cycle.reviews?.[c.name]?.status === "通过";
  }).length;
  return {
    id: cycle.id,
    name: cycle.name,
    locked: cycle.locked,
    phase: cycle.locked ? "已归档" : (cycle.phase ?? "采集中"),
    totalCourses: state.courses.length,
    receivedCourses,
    reviewedCourses,
    ready: report.ready,
    minimumAttainment: report.minimum,
    issueCount: report.issues,
  };
}

export async function readSchoolGovernanceOverview(
  user: AuthenticatedUser,
): Promise<SchoolGovernanceOverview> {
  assertRole(user, [Role.ADMIN]);
  const schoolId = await requireUserSchoolId(user.id);
  const nowMs = Date.now();

  const [school, collegesRaw, teacherRows, recentEventsRaw] = await Promise.all([
    prisma.school.findUnique({
      where: { id: schoolId },
      select: { name: true },
    }),
    prisma.accreditationCollege.findMany({
      where: { schoolId },
      orderBy: { createdAt: "asc" },
      include: {
        workspaces: {
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    prisma.user.findMany({
      where: {
        schoolId,
        role: Role.TEACHER,
        status: "ACTIVE",
        deletedAt: null,
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        username: true,
        profile: { select: { displayName: true } },
      },
    }),
    prisma.accreditationEvent.findMany({
      where: { workspace: { college: { schoolId } } },
      orderBy: { createdAt: "desc" },
      take: 20,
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
            college: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const teachers: TeacherRef[] = teacherRows.map((t) => ({
    id: t.id,
    name: t.profile?.displayName ?? t.username ?? t.id,
    username: t.username ?? t.id,
  }));
  const teacherMap = new Map(teachers.map((t) => [t.id, t]));

  const actorIds = [...new Set(recentEventsRaw.map((e) => e.actorId))];
  const actorRows = actorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: actorIds } },
        select: {
          id: true,
          username: true,
          profile: { select: { displayName: true } },
        },
      })
    : [];
  const actorMap = new Map(
    actorRows.map((a) => [a.id, a.profile?.displayName ?? a.username ?? a.id]),
  );

  const anomalies: SchoolComplianceAnomaly[] = [];
  let totalSupports = 0;
  let receivedCourses = 0;
  let totalCourses = 0;
  let grantSlotsTotal = 0;
  let grantSlotsFilled = 0;
  let expiringOrVacantGrantCount = 0;
  let belowThresholdMajorCount = 0;

  const colleges: SchoolCollegeOverview[] = collegesRaw.map((college) => {
    const collegeExpires = grantEnd(college.audit);
    const collegeGrant = classifyGrantStatus(
      college.managerIds,
      collegeExpires,
      nowMs,
    );
    grantSlotsTotal += 1;
    if (collegeGrant.status === "ACTIVE" || collegeGrant.status === "EXPIRING") {
      grantSlotsFilled += 1;
    }
    if (collegeGrant.status !== "ACTIVE") {
      expiringOrVacantGrantCount += 1;
      anomalies.push({
        id: `college-grant:${college.id}`,
        severity: "GOVERNANCE",
        kind:
          collegeGrant.status === "VACANT"
            ? "GRANT_VACANT"
            : collegeGrant.status === "EXPIRED"
              ? "GRANT_EXPIRED"
              : "GRANT_EXPIRING",
        collegeId: college.id,
        collegeName: college.name,
        title:
          collegeGrant.status === "VACANT"
            ? `${college.name} · 院级管理员空缺`
            : collegeGrant.status === "EXPIRED"
              ? `${college.name} · 院级管理员授权已过期`
              : `${college.name} · 院级管理员授权 ${collegeGrant.daysUntilExpiry} 天后到期`,
        detail:
          collegeGrant.status === "VACANT"
            ? "该学院尚未授权院级管理员，建议校级尽快指定兼任教师负责学院审核与专业管理。"
            : `当前授权截止日期 ${collegeExpires}，建议及时续期或变更授权名单。`,
        sourceLabel: "四级分级授权",
      });
    }

    const majors: SchoolMajorOverview[] = college.workspaces.map((ws) => {
      const state = ws.data as unknown as State;
      const wsExpires = grantEnd(college.audit, ws.id);
      const wsGrant = classifyGrantStatus(ws.managerIds, wsExpires, nowMs);
      grantSlotsTotal += 1;
      if (wsGrant.status === "ACTIVE" || wsGrant.status === "EXPIRING") {
        grantSlotsFilled += 1;
      }
      if (wsGrant.status !== "ACTIVE") {
        expiringOrVacantGrantCount += 1;
        anomalies.push({
          id: `major-grant:${ws.id}`,
          severity: "GOVERNANCE",
          kind:
            wsGrant.status === "VACANT"
              ? "GRANT_VACANT"
              : wsGrant.status === "EXPIRED"
                ? "GRANT_EXPIRED"
                : "GRANT_EXPIRING",
          collegeId: college.id,
          collegeName: college.name,
          workspaceId: ws.id,
          majorName: ws.name,
          title:
            wsGrant.status === "VACANT"
              ? `${ws.name} · 专业管理员空缺`
              : wsGrant.status === "EXPIRED"
                ? `${ws.name} · 专业管理员授权已过期`
                : `${ws.name} · 专业管理员授权 ${wsGrant.daysUntilExpiry} 天后到期`,
          detail:
            wsGrant.status === "VACANT"
              ? "该专业尚未分配专业管理员，可通知所属学院授权或由校级发起应急授权。"
              : `当前授权截止日期 ${wsExpires}，建议提醒学院续签或由校级应急延期。`,
          sourceLabel: "四级分级授权",
        });
      }

      const cycles = state.cycles.map((c) => summarizeCycle(state, c));
      const activeRawCycle =
        state.cycles.find((c) => !c.locked) ?? state.cycles[0] ?? null;
      const activeCycle = activeRawCycle
        ? (cycles.find((c) => c.id === activeRawCycle.id) ?? null)
        : null;

      const report = activeRawCycle
        ? (activeRawCycle.archivedReport ?? evaluate(state, activeRawCycle.id))
        : null;

      const majorAnomalies = scanMajorComplianceAnomalies({
        collegeId: college.id,
        collegeName: college.name,
        workspaceId: ws.id,
        majorName: ws.name,
        state,
        cycleId: activeRawCycle?.id,
        minimumAttainment: activeCycle?.minimumAttainment ?? null,
      });
      anomalies.push(...majorAnomalies);

      if (
        activeCycle?.minimumAttainment !== null &&
        activeCycle?.minimumAttainment !== undefined &&
        activeCycle.minimumAttainment < state.threshold
      ) {
        belowThresholdMajorCount += 1;
      }

      const supportCount = state.points.reduce(
        (acc, p) => acc + p.supports.length,
        0,
      );
      totalSupports += supportCount;
      if (activeCycle) {
        receivedCourses += activeCycle.receivedCourses;
        totalCourses += activeCycle.totalCourses;
      }

      const reportPointMap = new Map(
        (report?.points ?? []).map((pt) => [pt.id, pt]),
      );
      const points: SchoolMajorPointDetail[] = state.points.map((planPt) => {
        const evalPt = reportPointMap.get(planPt.id);
        const evalDetailMap = new Map(
          (evalPt?.details ?? []).map((d) => [d.course, d]),
        );
        const sum =
          evalPt?.sum ??
          planPt.supports.reduce((acc, s) => acc + s.weight, 0);
        return {
          id: planPt.id,
          description: planPt.description,
          page: planPt.page,
          sum,
          value: evalPt?.value ?? null,
          issues: evalPt?.issues ?? [],
          supports: planPt.supports.map((sup) => {
            const evalSup = evalDetailMap.get(sup.course);
            return {
              course: sup.course,
              weight: sup.weight,
              originalWeight: sup.originalWeight,
              level: sup.level,
              page: sup.page,
              value: evalSup?.value ?? null,
              goals: sup.goals.map((g) => ({
                id: g.id,
                weight: g.weight,
                score: activeRawCycle?.scores?.[sup.course]?.[g.id] ?? null,
              })),
            };
          }),
        };
      });

      return {
        id: ws.id,
        revision: ws.revision,
        collegeId: college.id,
        collegeName: college.name,
        name: ws.name,
        version: state.version,
        source: state.source,
        threshold: state.threshold,
        confirmed: state.confirmed,
        approvalStatus: state.approval?.status ?? "草稿",
        managerIds: ws.managerIds,
        managers: ws.managerIds
          .map((id) => teacherMap.get(id))
          .filter((t): t is TeacherRef => Boolean(t)),
        expires: wsExpires,
        grantStatus: wsGrant.status,
        daysUntilExpiry: wsGrant.daysUntilExpiry,
        requirementCount: state.requirements.length,
        pointCount: state.points.length,
        supportCount,
        courseCount: state.courses.length,
        blockingAnomalyCount: majorAnomalies.filter(
          (a) => a.severity === "BLOCKING",
        ).length,
        warningAnomalyCount: majorAnomalies.filter(
          (a) => a.severity === "WARNING",
        ).length,
        cycles,
        activeCycle,
        requirements: report?.requirements ?? [],
        points,
      };
    });

    return {
      id: college.id,
      name: college.name,
      managerIds: college.managerIds,
      managers: college.managerIds
        .map((id) => teacherMap.get(id))
        .filter((t): t is TeacherRef => Boolean(t)),
      staffIds: readRoster(college.audit),
      expires: collegeExpires,
      grantStatus: collegeGrant.status,
      daysUntilExpiry: collegeGrant.daysUntilExpiry,
      majors,
    };
  });

  // 严重度排序：阻断级 > 核对级 > 授权治理预警
  const severityOrder = { BLOCKING: 0, WARNING: 1, GOVERNANCE: 2 } as const;
  anomalies.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  const majorCount = colleges.reduce((sum, c) => sum + c.majors.length, 0);

  return {
    generatedAt: new Date().toISOString(),
    schoolName: school?.name ?? "本校",
    userName: user.displayName ?? user.email ?? "校级管理员",
    colleges,
    anomalies,
    teachers,
    recentEvents: recentEventsRaw.map((e) => ({
      id: e.id,
      workspaceId: e.workspaceId,
      majorName: e.workspace.name,
      collegeName: e.workspace.college.name,
      actorName: actorMap.get(e.actorId) ?? e.actorId,
      action: e.action,
      reason: e.reason,
      createdAt: e.createdAt.toISOString(),
    })),
    totals: {
      collegeCount: colleges.length,
      majorCount,
      teacherCount: teachers.length,
      grantSlotsTotal,
      grantSlotsFilled,
      grantCoveragePercent:
        grantSlotsTotal > 0
          ? Math.round((grantSlotsFilled / grantSlotsTotal) * 100)
          : 100,
      expiringOrVacantGrantCount,
      totalSupports,
      receivedCourses,
      totalCourses,
      courseReportPercent:
        totalCourses > 0
          ? Math.round((receivedCourses / totalCourses) * 100)
          : 0,
      blockingAnomalyCount: anomalies.filter((a) => a.severity === "BLOCKING")
        .length,
      warningAnomalyCount: anomalies.filter((a) => a.severity === "WARNING")
        .length,
      belowThresholdMajorCount,
    },
  };
}
