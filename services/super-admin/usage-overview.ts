import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { aiQuotaMode } from "@/services/ai/governance";
import { aiCostPerMillion } from "@/services/ai/governance-metrics";
import {
  AuthenticationError,
  ResourceNotFoundError,
} from "@/services/auth/policy";
import { requireSuperAdmin } from "./access";
import { usageReportScope } from "./usage-reports-scope";
import { ProvisioningError } from "./provisioning-errors";
import {
  buildUsageOverview,
  type ActivityRow,
  type BucketRow,
  type MetricRow,
} from "./usage-overview-model";
import type { UsageOverview } from "./usage-overview-types";
import {
  getUsageRange,
  usageRangeSchema,
  validUsageRange,
  type UsageRange,
} from "./usage-range";

export async function getUsageOverview(
  actorId: string,
  input: UsageRange,
  options: { skipTrends?: boolean } = {},
): Promise<UsageOverview> {
  if (!actorId) throw new AuthenticationError();
  return prisma.$transaction(
    async (tx) => {
      await requireSuperAdmin(tx, actorId);
      const parsed = usageRangeSchema.safeParse(input);
      if (!parsed.success || !validUsageRange(parsed.data))
        throw new ProvisioningError("统计日期或学校参数无效", 400);
      const query = parsed.data;
      const { start, end } = getUsageRange(query);
      const schools = await tx.school.findMany({
        where: { id: query.schoolId },
        select: { id: true, name: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      if (query.schoolId && !schools.length)
        throw new ResourceNotFoundError("未找到该学校");

      // Prisma 日期存为 UTC timestamp without time zone，避免依赖数据库会话时区。
      const from = Prisma.sql`(${start}::timestamptz AT TIME ZONE 'UTC')`;
      const until = Prisma.sql`(${end}::timestamptz AT TIME ZONE 'UTC')`;
      const logs = Prisma.sql`
      FROM "AIProviderAttemptLog" l
      WHERE l."createdAt" >= ${from} AND l."createdAt" < ${until}
        ${query.schoolId ? Prisma.sql`AND l."schoolId" = ${query.schoolId}` : Prisma.empty}
    `;
      // 全局、学校、功能、学校×功能各自计算分位数。已删除学校的历史日志归入未关联。
      const metrics = await tx.$queryRaw<MetricRow[]>`
      WITH attempts AS (
        SELECT "schoolId", capability, outcome, "totalTokens", "wouldLimit", "latencyMs"
        ${logs}
      )
      SELECT s.id AS "schoolId", GROUPING(s.id) = 1 AS "allSchools", a.capability,
        (COUNT(*) FILTER (WHERE outcome = 'RETURNED'))::int AS returned,
        (COUNT(*) FILTER (WHERE outcome NOT IN ('RETURNED','REJECTED')))::int AS failed,
        (COUNT(*) FILTER (WHERE outcome = 'REJECTED'))::int AS rejected,
        (COUNT(*) FILTER (WHERE "wouldLimit" OR outcome = 'REJECTED'))::int AS "quotaHits",
        (COUNT(*) FILTER (WHERE outcome <> 'REJECTED' AND "totalTokens" IS NULL))::int AS unmetered,
        COALESCE(SUM("totalTokens") FILTER (WHERE outcome <> 'REJECTED'), 0)::float8 AS tokens,
        ROUND(AVG(GREATEST("latencyMs",0)) FILTER (WHERE outcome <> 'REJECTED'))::int AS "avgLatencyMs",
        percentile_disc(0.95) WITHIN GROUP (ORDER BY GREATEST("latencyMs",0))
          FILTER (WHERE outcome <> 'REJECTED') AS "p95Ms"
      FROM attempts a LEFT JOIN "School" s ON s.id = a."schoolId"
      GROUP BY CUBE (s.id, a.capability)
    `;

      // 按日、按小时和失败原因分别分组，避免传输逐次请求或生成日期 × 时段的稀疏矩阵。
      const buckets = options.skipTrends
        ? []
        : await tx.$queryRaw<BucketRow[]>`
      WITH sent AS (
        SELECT capability,
          (l."createdAt" + interval '8 hours')::date - (${from} + interval '8 hours')::date AS day_idx,
          extract(hour FROM l."createdAt" + interval '8 hours')::int AS hr,
          CASE WHEN outcome <> 'RETURNED' THEN COALESCE("errorCode",'OTHER') END AS failure
        ${logs} AND outcome <> 'REJECTED'
      )
      SELECT capability, day_idx AS "dayIndex", hr AS hour, failure AS code,
             count(*)::int AS calls, count(failure)::int AS failed
      FROM sent
      GROUP BY capability, GROUPING SETS ((day_idx),(hr),(failure))
      HAVING GROUPING(failure) = 1 OR failure IS NOT NULL
    `;
      // 统计口径同报告明细，按发起人当前学校归集。先分别汇总以避免关联放大。
      const scope = query.schoolId
        ? Prisma.sql`AND u."schoolId" = ${query.schoolId}`
        : Prisma.empty;
      const activity = await tx.$queryRaw<ActivityRow[]>`
      SELECT u."schoolId", COUNT(DISTINCT a."actorId")::int AS "activeUsers",
             0 AS reports, 0 AS drafted, 0 AS fallback
        FROM "AuditLog" a JOIN "User" u ON u.id = a."actorId"
       WHERE a."createdAt" >= ${from} AND a."createdAt" < ${until} ${scope}
       GROUP BY u."schoolId"
      UNION ALL
      SELECT u."schoolId", 0, COUNT(*)::int,
             (COUNT(*) FILTER (WHERE r.status = 'SUCCEEDED'))::int,
             (COUNT(*) FILTER (WHERE r.status = 'SUCCEEDED' AND r."aiStatus" = 'FALLBACK'))::int
        ${usageReportScope}
       WHERE r."createdAt" >= ${from} AND r."createdAt" < ${until} ${scope}
       GROUP BY u."schoolId"
    `;
      return buildUsageOverview({
        schools,
        metrics,
        buckets,
        activity,
        start,
        end,
        costPerMillion: aiCostPerMillion(),
        quotaMode: aiQuotaMode(),
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
