import { Role } from "@prisma/client";
import { AuditLogFilters } from "@/components/admin/audit-log-filters";
import { AuditLogList } from "@/components/admin/audit-log-list";
import { SchoolAccreditationAuditView } from "@/components/admin/governance/school-accreditation-audit-view";
import { PageIndex } from "@/components/dashboard/page-index";
import { readSchoolAccreditationAudit } from "@/services/accreditation/school-audit";
import { requirePageRole } from "@/services/auth/page-authorization";
import {
  auditLogListQuerySchema,
  type AuditLogListQuery,
} from "@/services/audit/schemas";
import { listAuditLogs } from "@/services/audit/service";

interface AuditLogsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValues(values: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === "string" ? [[key, value]] : [],
    ),
  );
}

function pageHref(query: AuditLogListQuery, page: number): string {
  const params = new URLSearchParams({
    tab: "system",
    page: String(page),
    pageSize: String(query.pageSize),
  });
  if (query.keyword) params.set("keyword", query.keyword);
  if (query.action) params.set("action", query.action);
  if (query.actorId) params.set("actorId", query.actorId);
  if (query.targetId) params.set("targetId", query.targetId);
  if (query.from) params.set("from", query.from.toISOString());
  if (query.to) params.set("to", query.to.toISOString());
  return `/admin/audit-logs?${params.toString()}`;
}

export default async function AuditLogsPage({
  searchParams,
}: AuditLogsPageProps) {
  const admin = await requirePageRole(Role.ADMIN);
  const rawParams = firstValues(await searchParams);

  const parsed = auditLogListQuerySchema.safeParse(rawParams);
  const query = parsed.success
    ? parsed.data
    : auditLogListQuerySchema.parse({});

  const initialTab =
    rawParams.tab === "system" ||
    Boolean(
      rawParams.keyword ||
      rawParams.action ||
      rawParams.actorId ||
      rawParams.page,
    )
      ? "system"
      : "accreditation";

  const evalFilters = {
    collegeId: rawParams.collegeId ?? "",
    cycleId: rawParams.cycleId ?? "",
    workspaceId: rawParams.workspaceId ?? "",
    action: rawParams.evalAction ?? "",
    highRiskOnly: rawParams.highRisk === "1",
    keyword: rawParams.evalKeyword ?? "",
    page: Math.max(1, Number(rawParams.evalPage) || 1),
    pageSize: 25,
  };

  const [accreditationAudit, logs] = await Promise.all([
    readSchoolAccreditationAudit(admin, evalFilters),
    listAuditLogs(admin.id, query),
  ]);

  const systemAuditSlot = (
    <>
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600">
        查看管理员对用户账号、角色与系统配置执行的重要操作。日志仅提供查询，不提供修改或删除。
      </div>
      <AuditLogFilters query={query} />
      <div className="flex items-center justify-between text-sm text-gray-500">
        <span>共 {logs.pagination.total} 条记录</span>
        <span>
          第 {logs.pagination.page} / {Math.max(logs.pagination.totalPages, 1)}{" "}
          页
        </span>
      </div>
      <AuditLogList logs={logs.items} />
      {logs.pagination.totalPages > 1 ? (
        <PageIndex
          ariaLabel="审计日志分页"
          hrefForPage={(page) => pageHref(query, page)}
          page={logs.pagination.page}
          totalPages={logs.pagination.totalPages}
        />
      ) : null}
    </>
  );

  return (
    <SchoolAccreditationAuditView
      via={rawParams.via}
      accreditationAudit={accreditationAudit}
      initialTab={initialTab}
      initialFilters={{
        collegeId: evalFilters.collegeId,
        cycleId: evalFilters.cycleId,
        workspaceId: evalFilters.workspaceId,
        action: evalFilters.action,
        highRiskOnly: evalFilters.highRiskOnly,
        keyword: evalFilters.keyword,
      }}
      systemAuditSlot={systemAuditSlot}
      systemAuditTotal={logs.pagination.total}
    />
  );
}
