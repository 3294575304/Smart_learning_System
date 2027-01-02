import { Role } from "@prisma/client";
import {
  Activity,
  type LucideIcon,
  BookOpen,
  Building2,
  ClipboardList,
  FileChartColumn,
  FileQuestion,
  GraduationCap,
  Presentation,
  ShieldCheck,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/page-header";
import { RefreshOverview } from "@/components/super-admin/refresh-overview";
import { AIGovernancePanel } from "./ai-governance-panel";
import { SuperAdminSystemHealth } from "@/components/super-admin/system-health";
import type { SuperAdminOverviewData } from "@/services/super-admin/overview";

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  unit,
  compact = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  unit?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={
        compact
          ? "grid grid-cols-[1fr_auto] gap-1 py-3 sm:grid-cols-[7rem_1fr_auto] sm:items-center"
          : "flex min-w-0 flex-col gap-1 bg-white px-4 py-4 xl:px-5"
      }
    >
      <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600">
        <Icon size={15} className="shrink-0 text-sky-700" aria-hidden />
        {label}
      </div>
      <strong
        className={
          compact
            ? "text-base font-bold text-slate-900 tabular-nums sm:col-start-3 sm:row-start-1"
            : unit
              ? "text-3xl font-bold text-slate-900 tabular-nums"
              : "text-xl font-semibold text-slate-800 tabular-nums"
        }
      >
        {value}
        {unit && (
          <span className="ml-1.5 text-sm font-medium text-slate-500">
            {unit}
          </span>
        )}
      </strong>
      <div
        className={
          compact
            ? "col-span-2 text-xs text-slate-500 sm:col-span-1 sm:col-start-2 sm:row-start-1"
            : "text-xs leading-5 text-slate-500"
        }
      >
        {hint}
      </div>
    </div>
  );
}

const number = (value: number) => value.toLocaleString("zh-CN");
const roleColors: Record<Role, string> = {
  SUPER_ADMIN: "bg-indigo-500",
  ADMIN: "bg-sky-500",
  TEACHER: "bg-teal-500",
  STUDENT: "bg-emerald-500",
};

export function SuperAdminOverview({ data }: { data: SuperAdminOverviewData }) {
  const admins = data.users.roles.find((item) => item.role === Role.ADMIN);
  const teachers = data.users.roles.find((item) => item.role === Role.TEACHER);
  const updatedAt = new Date(data.generatedAt).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  return (
    <div className="space-y-4">
      <div>
        <PageHeader
          title="平台运行概览"
          description="查看全平台高校接入、教师使用和教学质量报告生成情况。"
          actions={<RefreshOverview />}
        />
        <p className="text-muted-foreground mt-3 text-xs">
          更新于 {updatedAt}（北京时间）
        </p>
      </div>

      <section
        aria-label="平台核心指标"
        className="grid gap-px overflow-hidden rounded-xl border bg-slate-200 md:grid-cols-3"
      >
        <Stat
          icon={Building2}
          label="已登记高校"
          value={number(data.schools.total)}
          unit="所"
          hint={`已绑定管理员 ${number(data.schools.inUse)} 所 · 已暂停 ${number(data.schools.paused)} 所`}
        />
        <Stat
          icon={Presentation}
          label="近 7 天登录教师"
          value={number(data.users.teachersLoggedInLast7Days)}
          unit="人"
          hint={`覆盖 ${number(data.schools.withTeacherLoginsLast7Days)} 所高校 · 全平台教师账号 ${number(teachers?.total ?? 0)} 个`}
        />
        <Stat
          icon={FileChartColumn}
          label="累计生成教学质量报告"
          value={number(data.teaching.generatedQualityReports)}
          unit="份"
          hint="按报告编号去重，含成功生成后删除的报告"
        />
        <Stat
          icon={ShieldCheck}
          label="高校管理员数量"
          value={number(admins?.total ?? 0)}
          hint={`已启用 ${number(admins?.enabled ?? 0)} 人 · 不含超级管理员`}
        />
        <Stat
          icon={Users}
          label="全平台账号"
          value={number(data.users.total)}
          hint={`包含全部角色 · 近 7 天新增 ${number(data.users.newLast7Days)} 人`}
        />
        <Stat
          icon={Activity}
          label="近 7 天登录账号"
          value={number(data.users.loggedInLast7Days)}
          hint="北京时间含今天 · 按账号去重"
        />
      </section>

      <AIGovernancePanel refreshKey={data.generatedAt} />
      <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="min-w-0 space-y-5">
          <section
            aria-labelledby="user-distribution-title"
            className="bg-card rounded-xl border border-sky-100 p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 id="user-distribution-title" className="font-semibold">
                  账号构成
                </h2>
                <p className="text-muted-foreground mt-1 text-xs">
                  全平台已创建账号，包含启用和禁用状态。
                </p>
              </div>
              <span className="text-xs text-slate-500">
                已启用 {number(data.users.enabled)} · 已停用{" "}
                {number(data.users.disabled)}
              </span>
            </div>
            {data.users.total === 0 ? (
              <p className="text-muted-foreground mt-6 text-sm">
                暂无用户数据。
              </p>
            ) : null}
            <div className="mt-6 space-y-5">
              {data.users.roles.map((item) => {
                const percentage =
                  data.users.total === 0
                    ? 0
                    : (item.total / data.users.total) * 100;
                return (
                  <div key={item.role}>
                    <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                      <span>{item.label}</span>
                      <span>
                        <strong className="font-semibold">
                          {number(item.total)}
                        </strong>
                        <span className="text-muted-foreground ml-3 text-xs">
                          {percentage.toFixed(1)}%
                        </span>
                      </span>
                    </div>
                    <div
                      role="img"
                      aria-label={`${item.label} ${number(item.total)} 人，占 ${percentage.toFixed(1)}%`}
                      className="h-2 overflow-hidden rounded-full bg-slate-100"
                    >
                      <div
                        className={`h-full rounded-full ${roleColors[item.role]}`}
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-muted-foreground mt-4 text-xs">
              待认领的学生身份尚未创建账号，不计入用户总数。
            </p>
          </section>
          <section
            aria-labelledby="teaching-resources-title"
            className="bg-card rounded-xl border border-sky-100 p-6 shadow-sm"
          >
            <h2 id="teaching-resources-title" className="font-semibold">
              教学资源概况
            </h2>
            <p className="text-muted-foreground mt-1 mb-4 text-xs">
              全平台累计资源，课程、班级及作业包含历史记录。
            </p>
            <div className="divide-y divide-slate-100">
              <Stat
                compact
                icon={BookOpen}
                label="课程总数"
                value={number(data.teaching.courses)}
                hint="包含草稿、授课中及归档课程"
              />
              <Stat
                compact
                icon={GraduationCap}
                label="班级总数"
                value={number(data.teaching.classrooms)}
                hint={`其中授课中 ${number(data.teaching.activeClassrooms)} 个`}
              />
              <Stat
                compact
                icon={FileQuestion}
                label="题目总数"
                value={number(data.teaching.questions)}
                hint="不含已删除题目"
              />
              <Stat
                compact
                icon={ClipboardList}
                label="作业总数"
                value={number(data.teaching.assignments)}
                hint="包含草稿、已发布、已结束及归档作业"
              />
            </div>
          </section>
        </div>
        <SuperAdminSystemHealth refreshKey={data.generatedAt} />
      </div>
    </div>
  );
}
