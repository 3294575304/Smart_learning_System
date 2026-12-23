import "server-only";

import { readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { BackgroundJobStatus } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getSystemHealth } from "@/services/system-health/service";

export type DeliveryCheckStatus = "PASS" | "WARN" | "BLOCK";

export interface DeliveryCheckItem {
  id: string;
  name: string;
  status: DeliveryCheckStatus;
  detail: string;
  remediation?: string;
}

export interface DeliveryReadinessReport {
  overallStatus: "READY" | "WARNING" | "BLOCKED";
  checkedAt: string;
  platformName: string;
  summary: {
    total: number;
    passed: number;
    warnings: number;
    blocked: number;
  };
  checks: DeliveryCheckItem[];
}

const STALE_BACKGROUND_JOB_MS = 30 * 60 * 1_000;
const RECENT_BACKUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1_000;

export function deriveDeliveryOverallStatus(
  checks: readonly DeliveryCheckItem[],
): DeliveryReadinessReport["overallStatus"] {
  if (checks.some((item) => item.status === "BLOCK")) return "BLOCKED";
  if (checks.some((item) => item.status === "WARN")) return "WARNING";
  return "READY";
}

async function inspectPrismaMigrations(): Promise<{
  appliedCount: number;
  failedCount: number;
  checked: boolean;
}> {
  try {
    const rows = await prisma.$queryRaw<
      Array<{ applied_count: bigint; failed_count: bigint }>
    >`
      SELECT
        COUNT(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS applied_count,
        COUNT(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS failed_count
      FROM "_prisma_migrations"
    `;
    const row = rows[0];
    return {
      appliedCount: Number(row?.applied_count ?? 0),
      failedCount: Number(row?.failed_count ?? 0),
      checked: true,
    };
  } catch {
    return { appliedCount: 0, failedCount: 0, checked: false };
  }
}

async function inspectRecentBackup(now: Date): Promise<{
  found: boolean;
  latestFile: string | null;
  ageHours: number | null;
}> {
  const backupDir = resolve(
    process.env.BACKUP_DIR?.trim() || ".data/backups",
  );
  try {
    const entries = await readdir(backupDir);
    let latestFile: string | null = null;
    let latestMtime = 0;
    for (const name of entries) {
      if (!/\.(sql|dump|backup|gz|zip)$/i.test(name)) continue;
      const info = await stat(resolve(backupDir, name));
      if (info.isFile() && info.size > 0 && info.mtimeMs > latestMtime) {
        latestMtime = info.mtimeMs;
        latestFile = name;
      }
    }
    if (!latestFile) return { found: false, latestFile: null, ageHours: null };
    const ageMs = Math.max(0, now.getTime() - latestMtime);
    return {
      found: ageMs <= RECENT_BACKUP_MAX_AGE_MS,
      latestFile,
      ageHours: Math.round(ageMs / (60 * 60 * 1_000)),
    };
  } catch {
    return { found: false, latestFile: null, ageHours: null };
  }
}

export async function getDeliveryReadinessReport(
  now = new Date(),
): Promise<DeliveryReadinessReport> {
  const [health, migrations, schoolCount, staleBackgroundJobs, backup] =
    await Promise.all([
      getSystemHealth(now),
      inspectPrismaMigrations(),
      prisma.school.count(),
      prisma.backgroundJob.count({
        where: {
          status: {
            in: [BackgroundJobStatus.PENDING, BackgroundJobStatus.RUNNING],
          },
          updatedAt: { lt: new Date(now.getTime() - STALE_BACKGROUND_JOB_MS) },
        },
      }),
      inspectRecentBackup(now),
    ]);

  const checks: DeliveryCheckItem[] = [];

  // 1. 数据库连通与迁移完整性
  if (health.database.status === "UNAVAILABLE") {
    checks.push({
      id: "database",
      name: "数据库连通与迁移完整性",
      status: "BLOCK",
      detail: "PostgreSQL 数据库当前不可连接",
      remediation: "检查 PostgreSQL 服务与 DATABASE_URL 配置后重试。",
    });
  } else if (migrations.checked && migrations.failedCount > 0) {
    checks.push({
      id: "database",
      name: "数据库连通与迁移完整性",
      status: "BLOCK",
      detail: `检测到 ${migrations.failedCount} 项未完成或失败的数据库迁移`,
      remediation: "执行 npx prisma migrate status 排查并修复异常迁移。",
    });
  } else {
    checks.push({
      id: "database",
      name: "数据库连通与迁移完整性",
      status: health.database.status === "DEGRADED" ? "WARN" : "PASS",
      detail: `PostgreSQL 响应 ${health.database.responseTimeMs ?? "-"}ms${
        migrations.checked
          ? ` · 已完成 ${migrations.appliedCount} 项迁移，无失败记录`
          : ""
      }`,
      remediation:
        health.database.status === "DEGRADED"
          ? "数据库响应偏慢，建议检查连接池与磁盘 I/O。"
          : undefined,
    });
  }

  // 2. AI 大模型服务可用性
  if (health.ai.status === "HEALTHY") {
    checks.push({
      id: "ai",
      name: "AI 大模型服务可用性",
      status: "PASS",
      detail: `AI 服务在线（近 7 天成功 ${health.ai.successfulExecutionsLast7Days} 次${
        health.ai.successRateLast7Days !== null
          ? `，成功率 ${health.ai.successRateLast7Days}%`
          : ""
      }）`,
    });
  } else {
    checks.push({
      id: "ai",
      name: "AI 大模型服务可用性",
      status: health.ai.status === "UNAVAILABLE" ? "WARN" : "WARN",
      detail: `当前状态：${health.ai.status}（${health.ai.probeMessage}）`,
      remediation:
        "检查 AI_PROVIDER / API Key 配置与外网连通性；教学基础功能仍可降级运行。",
    });
  }

  // 3. 编程题沙箱执行器
  if (health.sandbox.status === "HEALTHY") {
    checks.push({
      id: "sandbox",
      name: "编程题沙箱执行器",
      status: "PASS",
      detail: `沙箱执行器在线${
        health.sandbox.executorVersion
          ? `（v${health.sandbox.executorVersion}）`
          : ""
      } · 当前运行 ${health.sandbox.active ?? 0}/${health.sandbox.maxConcurrency ?? "-"}`,
    });
  } else {
    checks.push({
      id: "sandbox",
      name: "编程题沙箱执行器",
      status: "WARN",
      detail: `沙箱服务状态：${health.sandbox.status}，编程题自动判题当前不可用或处于降级模式`,
      remediation: "检查沙箱隧道/执行器服务与 SANDBOX_EXECUTOR_URL 配置。",
    });
  }

  // 4. 后台长任务队列健康
  const totalStale = health.data.stalePendingAITaskCount + staleBackgroundJobs;
  checks.push({
    id: "background-jobs",
    name: "后台长任务队列健康",
    status: totalStale > 0 ? "WARN" : "PASS",
    detail:
      totalStale > 0
        ? `检测到 ${totalStale} 项超时滞留任务（AI 滞留 ${health.data.stalePendingAITaskCount}，长任务滞留 ${staleBackgroundJobs}）`
        : "无超时滞留 AI 分析或后台长任务（滞留数 0）",
    remediation:
      totalStale > 0
        ? "确认 background-worker 进程正常运行并排查滞留任务日志。"
        : undefined,
  });

  // 5. 多校隔离与管理员治理
  if (!health.data.activeAdminAvailable) {
    checks.push({
      id: "governance",
      name: "多校隔离与管理员治理",
      status: "BLOCK",
      detail: "当前没有可用的活跃高校管理员账号",
      remediation: "请在超管工作台创建并启用至少一个高校管理员账号。",
    });
  } else if (health.config.maintenanceMode) {
    checks.push({
      id: "governance",
      name: "多校隔离与管理员治理",
      status: "WARN",
      detail: `已配置 ${schoolCount} 所高校，但系统当前处于维护模式`,
      remediation: "正式交付给师生使用前，请关闭系统维护模式。",
    });
  } else {
    checks.push({
      id: "governance",
      name: "多校隔离与管理员治理",
      status: "PASS",
      detail: `已配置 ${schoolCount} 所合作高校与活跃管理员账号，维护模式已关闭`,
    });
  }

  // 6. 安全与备份环境基线
  const backupIssues: string[] = [];
  if (!backup.found) {
    backupIssues.push(
      backup.latestFile
        ? `最近备份 ${backup.latestFile} 已超过 7 天（约 ${backup.ageHours} 小时前）`
        : "未检测到近期数据库备份文件",
    );
  }
  checks.push({
    id: "backup-baseline",
    name: "安全与备份环境基线",
    status: backupIssues.length > 0 ? "WARN" : "PASS",
    detail:
      backupIssues.length > 0
        ? backupIssues.join("；")
        : `已检测到 7 天内有效数据库备份（${backup.latestFile}，约 ${backup.ageHours} 小时前）`,
    remediation:
      backupIssues.length > 0
        ? "请执行数据库自动备份脚本并在上线前完成一次恢复演练。"
        : undefined,
  });

  const passed = checks.filter((item) => item.status === "PASS").length;
  const warnings = checks.filter((item) => item.status === "WARN").length;
  const blocked = checks.filter((item) => item.status === "BLOCK").length;

  return {
    overallStatus: deriveDeliveryOverallStatus(checks),
    checkedAt: now.toISOString(),
    platformName: health.config.platformName,
    summary: {
      total: checks.length,
      passed,
      warnings,
      blocked,
    },
    checks,
  };
}

export function formatDeliveryReportMarkdown(
  report: DeliveryReadinessReport,
): string {
  const statusLabel: Record<DeliveryReadinessReport["overallStatus"], string> =
    {
      READY: "READY（满足校级交付标准）",
      WARNING: "WARNING（基本就绪，存在建议上线前处理的告警）",
      BLOCKED: "BLOCKED（存在阻断项，请修复后再上线）",
    };
  const itemLabel: Record<DeliveryCheckStatus, string> = {
    PASS: "通过",
    WARN: "告警",
    BLOCK: "阻断",
  };

  const lines: string[] = [
    `# ${report.platformName} · 校级交付验收体检报告`,
    "",
    `- **体检时间**：${report.checkedAt}`,
    `- **交付结论**：${statusLabel[report.overallStatus]}`,
    `- **汇总统计**：共 ${report.summary.total} 项 · 通过 ${report.summary.passed} 项 · 告警 ${report.summary.warnings} 项 · 阻断 ${report.summary.blocked} 项`,
    "",
    "## 检查明细",
    "",
    "| 检查项 | 状态 | 实测详情 | 处理建议 |",
    "| :--- | :---: | :--- | :--- |",
    ...report.checks.map(
      (item) =>
        `| ${item.name} | ${itemLabel[item.status]} | ${item.detail.replaceAll("|", "\\|")} | ${(item.remediation ?? "—").replaceAll("|", "\\|")} |`,
    ),
    "",
  ];
  return lines.join("\n");
}
