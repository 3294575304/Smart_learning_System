import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { aiAttemptKey } from "@/services/ai/governance";
import { aiCostPerMillion } from "@/services/ai/governance-metrics";
import { requireSuperAdmin } from "./access";
import {
  AuthenticationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { ProvisioningError } from "./provisioning-errors";
import { getUsageRange, validUsageRange } from "./usage-range";
import { usageReportSchema } from "./usage-reports-schema";
import { usageReportScope } from "./usage-reports-scope";
import type {
  UsageReportAttempt,
  UsageReportGroup,
  UsageReportOption,
  UsageReportOptions,
  UsageReportQuery,
  UsageReportRecord,
  UsageReports,
  UsageReportSummary,
} from "./usage-reports-types";

const pageSize = 10;

function scope(query: UsageReportQuery) {
  const { start, end } = getUsageRange(query);
  const { schoolId, source, senderId, courseId, options } = query;
  const guards = [
    Prisma.sql`r."createdAt" >= (${start}::timestamptz AT TIME ZONE 'UTC')`,
    Prisma.sql`r."createdAt" < (${end}::timestamptz AT TIME ZONE 'UTC')`,
  ];
  if (schoolId) guards.push(Prisma.sql`u."schoolId" = ${schoolId}`);
  if (senderId && options !== "sender")
    guards.push(Prisma.sql`u.id = ${senderId}`);
  if (source === "PLATFORM")
    guards.push(Prisma.sql`r."sourceType" = 'PLATFORM'`);
  if (source === "UPLOAD")
    guards.push(
      Prisma.sql`r."sourceType" = 'UPLOAD' AND r."courseId" IS NOT NULL`,
    );
  if (source === "STANDALONE")
    guards.push(Prisma.sql`r."sourceType" = 'UPLOAD' AND r."courseId" IS NULL`);
  if (courseId && options !== "course")
    guards.push(
      courseId === "standalone"
        ? Prisma.sql`r."courseId" IS NULL`
        : Prisma.sql`r."courseId" = ${courseId}`,
    );

  // 只读必要字段。按发起人所在学校归集，课程需同校；独立上传保留为空关联。
  return Prisma.sql`SELECT r.id, r."courseId", c.name AS "courseName", c."courseNo",
        u.id AS "senderId", COALESCE(NULLIF(p."displayName", ''),'未命名发起人') AS "senderName",
        p."teacherNo", u."schoolId", COALESCE(s.name,'未关联学校') AS "schoolName",
        r."createdAt", r.status, r."aiStatus",
        r.status = 'SUCCEEDED' AND r."reviewStatus" = 'APPROVED' AS approved,
        r.status = 'SUCCEEDED' AND EXISTS (
           SELECT 1 FROM "AuditLog" a WHERE a."targetId"=r.id
             AND a."targetType"='QUALITY_REPORT' AND a.action='QUALITY_REPORT_DOWNLOADED'
             AND a."afterData"->>'artifact'='docx'
        ) AS downloaded,
        CASE WHEN r.status='SUCCEEDED' THEN r."narrativeSnapshotJson"#>>'{qualityAudit,status}' END AS audit
      ${usageReportScope}
      LEFT JOIN "School" s ON s.id = u."schoolId"
      LEFT JOIN "UserProfile" p ON p."userId"=u.id
     WHERE ${Prisma.join(guards, " AND ")}`;
}

const statuses = {
  succeeded: Prisma.sql`status='SUCCEEDED'`,
  pending: Prisma.sql`status IN ('QUEUED','PROCESSING')`,
  failed: Prisma.sql`status='FAILED'`,
  fallback: Prisma.sql`status='SUCCEEDED' AND "aiStatus"='FALLBACK'`,
  approved: Prisma.sql`approved`,
  downloaded: Prisma.sql`downloaded`,
};
const metrics = Prisma.sql`
   COUNT(*)::int total,
   COUNT(*) FILTER (WHERE ${statuses.succeeded})::int succeeded,
   COUNT(*) FILTER (WHERE ${statuses.pending})::int pending,
   COUNT(*) FILTER (WHERE ${statuses.failed})::int failed,
   COUNT(*) FILTER (WHERE ${statuses.fallback})::int fallback,
   COUNT(*) FILTER (WHERE approved)::int approved,
   COUNT(*) FILTER (WHERE downloaded)::int downloaded,
   COUNT(*) FILTER (WHERE audit IN ('READY','NEEDS_REVIEW','INCOMPLETE'))::int audited,
   COUNT(*) FILTER (WHERE audit='READY')::int ready,
   COUNT(DISTINCT "senderId")::int senders,
   COUNT(DISTINCT "courseId")::int courses`;

// 课程与发起人按 ID 汇总，名称和编号只用于显示和搜索。
function grouped(mode: "course" | "sender", withMetrics: boolean) {
  const course = mode === "course";
  const id = course
    ? Prisma.sql`COALESCE("courseId",'standalone')`
    : Prisma.sql`"senderId"`;
  const name = course
    ? Prisma.sql`COALESCE("courseName",'独立上传')`
    : Prisma.sql`"senderName"`;
  const code = course ? Prisma.sql`"courseNo"` : Prisma.sql`"teacherNo"`;
  return Prisma.sql`
    SELECT ${id} id, ${name} name, ${code} code,
      CASE WHEN COUNT(DISTINCT COALESCE("schoolId",''))>1 THEN '多所学校' ELSE MIN("schoolName") END "schoolName",
      COUNT(*)::int count ${withMetrics ? Prisma.sql`, ${metrics}` : Prisma.empty}
    FROM matching
    GROUP BY ${id},${name},${code}`;
}

function pagination(total: number, requested: number) {
  const page = Math.min(requested, Math.max(1, Math.ceil(total / pageSize)));
  return { page, pageSize, total };
}

async function searchOptions(
  tx: Prisma.TransactionClient,
  query: UsageReportQuery,
  field: "course" | "sender",
): Promise<UsageReportOptions> {
  const q = query.q;
  const search = q
    ? Prisma.sql`WHERE strpos(lower(name),lower(${q}))>0 OR strpos(lower(code),lower(${q}))>0`
    : Prisma.empty;
  const [result] = await tx.$queryRaw<
    { total: number; items: UsageReportOption[] }[]
  >`
    WITH matching AS (${scope(query)}), choices AS (${grouped(field, false)}),
    found AS (SELECT * FROM choices ${search}), n AS (SELECT COUNT(*)::int total FROM found)
    SELECT total, ARRAY(
      SELECT row_to_json(f) FROM found f ORDER BY count DESC, name, id LIMIT ${pageSize}
        OFFSET LEAST(${(query.page - 1) * pageSize}::int,(SELECT GREATEST(0,total-1)/${pageSize}::int * ${pageSize}::int FROM n))
    ) AS items FROM n`;
  return { ...pagination(result.total, query.page), items: result.items };
}

type ReportRow = Omit<
  UsageReportRecord,
  "attempts" | "createdAt" | "startedAt" | "completedAt" | "reviewedAt"
> & {
  schoolId: string | null;
  backgroundJobId: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  reviewedAt: Date | null;
};

async function records(
  tx: Prisma.TransactionClient,
  query: UsageReportQuery,
  condition: Prisma.Sql,
  offset: number,
): Promise<UsageReportRecord[]> {
  // 班级版本在分页后按同课程同班的全历史编号，时间和状态筛选不能让旧版重新从 1 开始。
  const rows = await tx.$queryRaw<ReportRow[]>`
    WITH scoped AS (${scope(query)}), page AS (
      SELECT * FROM scoped WHERE ${condition} ORDER BY "createdAt" DESC,id DESC LIMIT ${pageSize} OFFSET ${offset}
    )
    SELECT f.id, f."courseId", f."courseName", f."courseNo", f."senderId", f."senderName", f."teacherNo",
        f."schoolId", f."schoolName", f."createdAt", f.status, f.approved, f.downloaded,
        CASE WHEN f."aiStatus" IN ('SUCCEEDED','FALLBACK') THEN f."aiStatus" END AS "aiStatus",
        CASE WHEN f.audit IN ('READY','NEEDS_REVIEW','INCOMPLETE') THEN f.audit END AS audit,
        r."startedAt", r."completedAt", r."reviewedAt", r."templateVersion", r."promptVersion",
        r."aiModel" AS model,r."backgroundJobId",
        CASE WHEN f."courseId" IS NULL THEN 'STANDALONE' ELSE r."sourceType"::text END AS source,
        CASE WHEN f."courseId" IS NULL THEN COALESCE(r."standaloneVersion", r."versionNumber")
           ELSE (SELECT COUNT(*)::int FROM "CourseQualityReport" prev
             WHERE prev."courseId"=f."courseId" AND prev."classroomId" IS NOT DISTINCT FROM r."classroomId"
               AND prev."versionNumber"<=r."versionNumber") END AS version,
        CASE WHEN teacher.id IS NOT NULL THEN cl.name END AS classroom, tp."displayName" AS "teacherName"
      FROM page f
      JOIN "CourseQualityReport" r ON r.id=f.id
      LEFT JOIN "Classroom" cl ON cl.id=r."classroomId" AND cl."courseId"=f."courseId"
      LEFT JOIN "User" teacher ON teacher.id=cl."teacherId" AND teacher.role='TEACHER'
        AND (teacher.id=f."senderId" OR teacher."schoolId"=f."schoolId")
      LEFT JOIN "UserProfile" tp ON tp."userId"=teacher.id
    ORDER BY f."createdAt" DESC,f.id DESC`;
  return withAttempts(tx, rows);
}

async function withAttempts(
  tx: Prisma.TransactionClient,
  rows: ReportRow[],
): Promise<UsageReportRecord[]> {
  // 正文调用以后台任务为粒度。未记录、已清理或学校不符的日志不按时间猜测归属。
  const keys = new Map<string, ReportRow>();
  for (const row of rows) {
    if (row.backgroundJobId)
      keys.set(
        aiAttemptKey({
          actorId: row.senderId,
          capability: "quality_report",
          requestId: row.backgroundJobId,
        }),
        row,
      );
  }
  const attempts = new Map<string, UsageReportAttempt[]>();
  if (keys.size) {
    const logs = await tx.aIProviderAttemptLog.findMany({
      where: {
        capability: "quality_report",
        requestKey: { in: [...keys.keys()] },
      },
      select: {
        schoolId: true,
        requestKey: true,
        model: true,
        outcome: true,
        latencyMs: true,
        totalTokens: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const price = aiCostPerMillion();
    for (const log of logs) {
      const row = keys.get(log.requestKey);
      const { outcome, model, latencyMs, totalTokens, createdAt } = log;
      if (
        !row ||
        row.schoolId !== log.schoolId ||
        (outcome !== "RETURNED" &&
          outcome !== "FAILED" &&
          outcome !== "REJECTED")
      )
        continue;
      const list = attempts.get(row.id) ?? [];
      list.push({
        outcome,
        model,
        latencyMs,
        totalTokens,
        createdAt: createdAt.toISOString(),
        estimatedCost:
          outcome === "REJECTED" || totalTokens === null
            ? null
            : (totalTokens / 1_000_000) * price,
      });
      attempts.set(row.id, list);
    }
  }
  return rows.map((row) => {
    const {
      schoolId,
      backgroundJobId,
      createdAt,
      startedAt,
      completedAt,
      reviewedAt,
      ...record
    } = row;
    void schoolId;
    void backgroundJobId;
    return {
      ...record,
      createdAt: createdAt.toISOString(),
      startedAt: startedAt?.toISOString() ?? null,
      completedAt: completedAt?.toISOString() ?? null,
      reviewedAt: reviewedAt?.toISOString() ?? null,
      attempts: attempts.get(row.id) ?? [],
    };
  });
}

export async function getUsageReports(
  actorId: string,
  input: UsageReportQuery,
): Promise<UsageReports | UsageReportOptions> {
  if (!actorId) throw new AuthenticationError();
  return prisma.$transaction(
    async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const parsed = usageReportSchema.safeParse(input);
      if (!parsed.success || !validUsageRange(parsed.data)) {
        throw new ProvisioningError("报告查询参数无效", 400);
      }
      const query = parsed.data;
      if (
        query.schoolId &&
        !(await tx.school.findUnique({
          where: { id: query.schoolId },
          select: { id: true },
        }))
      )
        throw new ResourceNotFoundError("未找到该学校");
      if (query.options) return searchOptions(tx, query, query.options);
      const condition = query.status
        ? statuses[query.status]
        : Prisma.sql`TRUE`;
      const count =
        query.mode === "course"
          ? Prisma.sql`COUNT(DISTINCT COALESCE("courseId",'standalone'))`
          : query.mode === "sender"
            ? Prisma.sql`COUNT(DISTINCT "senderId")`
            : Prisma.sql`COUNT(*)`;
      const [summaryRow] = await tx.$queryRaw<
        (UsageReportSummary & { matches: number })[]
      >`
        WITH scoped AS (${scope(query)}) SELECT ${metrics},
        ${count} FILTER (WHERE ${condition})::int AS matches FROM scoped`;
      const { matches, ...summary } = summaryRow;
      const pager = pagination(matches, query.page);
      const offset = (pager.page - 1) * pageSize;
      const result: UsageReports = {
        ...pager,
        summary,
        records: [],
        groups: [],
      };
      if (matches && query.mode === "records") {
        result.records = await records(tx, query, condition, offset);
      } else if (matches && query.mode !== "records") {
        result.groups = await tx.$queryRaw<UsageReportGroup[]>`
          WITH scoped AS (${scope(query)}), matching AS (SELECT * FROM scoped WHERE ${condition})
          ${grouped(query.mode, true)} ORDER BY count DESC, name, id LIMIT ${pageSize} OFFSET ${offset}`;
      }
      return result;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
