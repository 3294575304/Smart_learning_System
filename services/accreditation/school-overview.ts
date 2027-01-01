import "server-only";

import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { assertRole } from "@/services/auth/policy";
import type { AuthenticatedUser } from "@/services/auth/types";
import { requireUserSchoolId } from "@/services/schools/tenant";
import { planStatusLabel } from "./plan-status";
import { grantEnd } from "./access";
import { getFiveStepSummary } from "./five-step-summary";
import { inspectMappings } from "./goal-matching";
import { evaluate } from "./calculation.mjs";
import {
  resolveCyclePlan,
  summarizeDataSourceBreakdown,
} from "./helpers";
import { requiredCourses } from "./course-scope";
import { newestFirst, normalizedBatchName } from "./evaluation-cycles";
import { liveState, prepareCycleForRead } from "./service";
import type { Cycle, State } from "./schemas";
import {
  schoolScopeTotals,
  selectSchoolCycle,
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
  const steps = getFiveStepSummary(state, cycle);
  const effPlan =
    (steps.reportPublished && cycle.snapshot?.plan) ||
    resolveCyclePlan(state, cycle);
  const report = cycle.archivedReport ?? evaluate(state, cycle.id);
  const required = new Set(requiredCourses(effPlan));
  const reviewedCourses = steps.reportPublished ? steps.reportCount : 0;
  const official = steps.reportPublished;
  const breakdown = summarizeDataSourceBreakdown({
    ...effPlan, courses: effPlan.courses.filter(c=>required.has(c.name)),
  }, cycle);
  return {
    id: cycle.id,
    name: cycle.name,
    locked: cycle.locked,
    phase:
      cycle.phase === "历史补录"
        ? "历史补录"
        : cycle.locked
          ? "已归档"
          : (cycle.phase ?? "采集中"),
    totalCourses: steps.totalCourses,
    steps,
    reportVersion: cycle.attainment?.version,
    receivedCourses: steps.reportCount,
    reviewedCourses,
    boundCourses: [...required].filter(n=>cycle.bindings?.[n]).length,
    directCourses: breakdown.directCount,
    manualOrReportCourses:
      breakdown.manualOrReportCount + breakdown.collaborationCount,
    ready: official && report.ready,
    minimumAttainment: official ? report.minimum : null,
    reviewProgress:
      cycle.phase === "院级审核"
        ? !cycle.attainment?.acceptedAt
          ? "待学院受理"
          : cycle.attainment.confirmed.length === effPlan.requirements.length
            ? "复核完成 · 待发布"
            : "学院复核 " +
              cycle.attainment.confirmed.length +
              "/" +
              effPlan.requirements.length
        : undefined,
    issueCount: report.issues,
  };
}

export async function readSchoolGovernanceOverview(
  user: AuthenticatedUser,
  options?: { cycleName?: string; alignLatest?: boolean },
): Promise<SchoolGovernanceOverview> {
  assertRole(user, [Role.ADMIN]);
  const schoolId = await requireUserSchoolId(user.id);
  const nowMs = Date.now();

  const [school, collegesRaw, teacherRows, recentEventsRaw] = await Promise.all(
    [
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
    ],
  );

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
  const cycleNameSet = new Set<string>();
  for (const college of collegesRaw) for (const ws of college.workspaces) {
    for (const c of (ws.data as unknown as State).cycles) if (c.name) cycleNameSet.add(c.name);
  }
  const availableCycleNames = [...cycleNameSet].sort((a,b)=>newestFirst({name:a},{name:b}) || b.localeCompare(a,"zh-CN"));
  const requestedCycleName = options?.cycleName?.trim() || (options?.alignLatest ? availableCycleNames[0] : null) || null;
  const colleges: SchoolCollegeOverview[] = await Promise.all(
    collegesRaw.map(async (college) => {
      const collegeExpires = grantEnd(college.audit);
      const collegeGrant = classifyGrantStatus(
        college.managerIds.filter((id) => teacherMap.has(id)),
        collegeExpires,
        nowMs,
      );
      if (collegeGrant.status !== "ACTIVE") {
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

      const majors: SchoolMajorOverview[] = await Promise.all(
        college.workspaces.map(async (ws) => {
          const rawState = ws.data as unknown as State;
          const activeRawCandidate = selectSchoolCycle(
            rawState.cycles,
            requestedCycleName,
          );
          if (activeRawCandidate) prepareCycleForRead(rawState,activeRawCandidate);
          const state: State =
            activeRawCandidate &&
            !activeRawCandidate.locked &&
            activeRawCandidate.phase !== "已发布"
              ? (
                  await liveState(
                    prisma,
                    rawState,
                    activeRawCandidate.id,
                    schoolId,
                    { id: college.id, audit: college.audit },
                  )
                ).state
              : rawState;
          const wsExpires = grantEnd(college.audit, ws.id);
          const wsGrant = classifyGrantStatus(
            ws.managerIds.filter((id) => teacherMap.has(id)),
            wsExpires,
            nowMs,
          );
          if (wsGrant.status !== "ACTIVE") {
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

          const cycles = state.cycles
            .filter((c) => !requestedCycleName || c.id === activeRawCandidate?.id)
            .map((c) => summarizeCycle(state, c));
          const activeRawCycle = selectSchoolCycle(
            state.cycles,
            requestedCycleName,
          );
          const activeCycle = activeRawCycle
            ? (cycles.find((c) => c.id === activeRawCycle.id) ?? null)
            : null;
          // 按选定批次核对方案配置，已发布批次使用发布时的方案快照。
          const effPlan =
            (activeCycle?.steps.reportPublished &&
              activeRawCycle?.snapshot?.plan) ||
            resolveCyclePlan(state, activeRawCycle);

          const report = activeRawCycle
            ? (activeRawCycle.archivedReport ??
              evaluate(state, activeRawCycle.id))
            : null;

          const majorAnomalies = !activeCycle
            ? []
            : scanMajorComplianceAnomalies({
                steps: activeCycle.steps,
                collegeId: college.id,
                collegeName: college.name,
                workspaceId: ws.id,
                majorName: ws.name,
                state,
                plan: effPlan,
                cycleId: activeRawCycle?.id,
                minimumAttainment: activeCycle?.minimumAttainment ?? null,
              });
          anomalies.push(...majorAnomalies);

          const validMappings = new Set(
            inspectMappings(effPlan)
              .filter((r) => r.valid)
              .map((r) => r.support),
          );
          const supportCount = activeCycle ? activeCycle.steps.supportCount : 0;
          const reportPointMap = new Map(
            (report?.points ?? []).map((pt) => [pt.id, pt]),
          );
          const points: SchoolMajorPointDetail[] = !activeCycle
            ? []
            : effPlan.points.map((planPt) => {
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
                      validMapping: validMappings.has(sup),
                      course: sup.course,
                      weight: sup.weight,
                      originalWeight: sup.originalWeight,
                      level: sup.level,
                      page: sup.page,
                      value: evalSup?.value ?? null,
                      goals: sup.goals.map((g) => ({
                        id: g.id,
                        weight: g.weight,
                        score:
                          activeRawCycle?.scores?.[sup.course]?.[g.id] ?? null,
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
            version: activeCycle ? effPlan.version : "未建批次",
            source: activeCycle ? effPlan.source : "",
            threshold: activeCycle ? effPlan.threshold : 0,
            planStatus: activeCycle
              ? planStatusLabel(activeCycle.steps, activeRawCycle?.phase)
              : "未建批次",
            managerIds: ws.managerIds,
            managers: ws.managerIds
              .map((id) => teacherMap.get(id))
              .filter((t): t is TeacherRef => Boolean(t)),
            expires: wsExpires,
            grantStatus: wsGrant.status,
            daysUntilExpiry: wsGrant.daysUntilExpiry,
            requirementCount: activeCycle ? effPlan.requirements.length : 0,
            pointCount: points.length,
            supportCount,
            courseCount: activeCycle?.totalCourses ?? 0,
            blockingAnomalyCount: majorAnomalies.filter(
              (a) => a.severity === "BLOCKING",
            ).length,
            warningAnomalyCount: majorAnomalies.filter(
              (a) => a.severity === "WARNING",
            ).length,
            cycles,
            activeCycle,
            ambiguousBatch: Boolean(requestedCycleName && !activeCycle && state.cycles.some(c=>normalizedBatchName(c.name)===normalizedBatchName(requestedCycleName))),
            requirements: report?.requirements ?? [],
            points,
          };
        }),
      );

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
    }),
  );

  // 严重度排序：阻断级 > 核对级 > 授权治理预警
  const severityOrder = { BLOCKING: 0, WARNING: 1, GOVERNANCE: 2 } as const;
  anomalies.sort(
    (a, b) => severityOrder[a.severity] - severityOrder[b.severity],
  );


  return {
    generatedAt: new Date().toISOString(),
    schoolName: school?.name ?? "本校",
    userName: user.displayName ?? user.email ?? "校级管理员",
    availableCycleNames,
    selectedCycleName: requestedCycleName,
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
      ...schoolScopeTotals(colleges, anomalies),
      teacherCount: teachers.length,
    },
  };
}
