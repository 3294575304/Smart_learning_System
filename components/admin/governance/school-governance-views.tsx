"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  FileCheck2,
  GraduationCap,
  Laptop,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import React, { useCallback, useMemo, useState } from "react";
import { TieredAccountProvisioning } from "@/components/accreditation/tiered-account-provisioning";
import { AdminDashboard } from "@/components/admin/dashboard/admin-dashboard";
import {
  CreateCollegeModal,
  CreateMajorModal,
  GovernanceGrantModal,
  type GrantTarget,
} from "@/components/admin/governance/governance-action-modals";
import { MajorDrilldownDrawer } from "@/components/admin/governance/major-drilldown-drawer";
import { PageHeader } from "@/components/dashboard/page-header";
import type {
  ComplianceSeverity,
  GrantStatus,
  SchoolCollegeOverview,
  SchoolComplianceAnomaly,
  SchoolGovernanceOverview,
  SchoolMajorOverview,
} from "@/services/accreditation/school-overview-types";

const ACTION_LABELS: Record<string, string> = {
  remind: "教师催报",
  review: "课程复核",
  decision: "方案审批",
  workflow: "报告流转",
  importScores: "批量导入",
  task: "改进分派",
  feedback: "改进反馈",
  accept: "验收",
  manual: "手工报送",
  managers: "专业授权",
  archive: "批次归档",
  export: "报告导出",
  plan: "方案修订",
  binding: "正式结果绑定",
  cycle: "新建批次",
};

function useSchoolGovernance(initial: SchoolGovernanceOverview) {
  const [data, setData] = useState<SchoolGovernanceOverview>(initial);
  const [selectedCycleName, setSelectedCycleName] = useState<string>(
    initial.selectedCycleName ?? "",
  );
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(
    async (successMessage?: string, overrideCycleName?: string) => {
      const targetCycle =
        overrideCycleName !== undefined ? overrideCycleName : selectedCycleName;
      setRefreshing(true);
      setError("");
      try {
        const qs = targetCycle
          ? `?cycleName=${encodeURIComponent(targetCycle)}`
          : "";
        const response = await fetch(`/api/admin/governance/overview${qs}`, {
          cache: "no-store",
        });
        const payload = (await response.json()) as {
          success?: boolean;
          data?: SchoolGovernanceOverview;
          error?: string;
        };
        if (!response.ok || !payload.success || !payload.data) {
          throw new Error(payload.error || "刷新校级治理数据失败");
        }
        setData(payload.data);
        if (overrideCycleName !== undefined) {
          setSelectedCycleName(overrideCycleName);
        }
        if (successMessage) setNotice(successMessage);
      } catch (err) {
        setError(err instanceof Error ? err.message : "无法刷新数据");
      } finally {
        setRefreshing(false);
      }
    },
    [selectedCycleName],
  );

  const allMajors = useMemo(
    () => data.colleges.flatMap((c) => c.majors),
    [data.colleges],
  );

  return {
    data,
    allMajors,
    selectedCycleName,
    refreshing,
    notice,
    setNotice,
    error,
    reload,
  };
}

function GrantStatusBadge({
  status,
  expires,
  daysUntilExpiry,
}: {
  status: GrantStatus;
  expires: string;
  daysUntilExpiry: number | null;
}) {
  if (status === "VACANT") {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
        管理员空缺
      </span>
    );
  }
  if (status === "EXPIRED") {
    return (
      <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
        已过期（{expires}）
      </span>
    );
  }
  if (status === "EXPIRING") {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
        {daysUntilExpiry} 天后到期
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
      {expires ? `${expires} 到期` : "长期有效"}
    </span>
  );
}

function NoticeStrip({
  notice,
  error,
  onClearNotice,
}: {
  notice: string;
  error: string;
  onClearNotice: () => void;
}) {
  return (
    <>
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs font-medium text-sky-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={onClearNotice}
            className="text-sky-700 hover:underline"
          >
            关闭
          </button>
        </div>
      )}
    </>
  );
}

function exportAnomaliesCsv(anomalies: SchoolComplianceAnomaly[]) {
  const rows: string[][] = [
    ["严重级别", "异常类型", "所属学院", "专业", "指标点", "课程", "来源", "标题", "说明"],
    ...anomalies.map((a) => [
      a.severity === "BLOCKING"
        ? "阻断级"
        : a.severity === "WARNING"
          ? "核对级"
          : "授权预警",
      a.kind,
      a.collegeName,
      a.majorName ?? "",
      a.pointId ?? "",
      a.courseName ?? "",
      a.sourceLabel,
      a.title,
      a.detail,
    ]),
  ];
  const csv = rows
    .map((r) =>
      r
        .map((cell) => {
          const safe = /^\s*[=+@-]/.test(cell) ? `'${cell}` : cell;
          return `"${safe.replaceAll('"', '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "全校培养方案与四级治理合规清单.csv";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============================================================================
   1. 校级管理驾驶舱（专业认证监管 | 平台教学运行 双视角融合）
   ============================================================================ */
export function SchoolCockpitView({
  initial,
}: {
  initial: SchoolGovernanceOverview;
}) {
  const {
    data,
    allMajors,
    selectedCycleName,
    refreshing,
    notice,
    setNotice,
    error,
    reload,
  } = useSchoolGovernance(initial);
  const [perspective, setPerspective] = useState<"obe" | "ops">("obe");
  const [collegeFilter, setCollegeFilter] = useState<string>("ALL");
  const [drillMajor, setDrillMajor] = useState<SchoolMajorOverview | null>(
    null,
  );
  const [drillPointId, setDrillPointId] = useState<string | undefined>();
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);
  const [createCollegeOpen, setCreateCollegeOpen] = useState(false);

  const visibleColleges = useMemo(
    () =>
      collegeFilter === "ALL"
        ? data.colleges
        : data.colleges.filter((c) => c.id === collegeFilter),
    [collegeFilter, data.colleges],
  );
  const visibleMajors = useMemo(
    () => visibleColleges.flatMap((c) => c.majors),
    [visibleColleges],
  );
  const visibleAnomalies = useMemo(
    () =>
      collegeFilter === "ALL"
        ? data.anomalies
        : data.anomalies.filter((a) => a.collegeId === collegeFilter),
    [collegeFilter, data.anomalies],
  );
  const collegeCompareRows = useMemo(
    () =>
      data.colleges.map((col) => {
        const totalCourses = col.majors.reduce(
          (acc, m) => acc + m.courseCount,
          0,
        );
        const receivedCourses = col.majors.reduce(
          (acc, m) => acc + (m.activeCycle?.receivedCourses ?? 0),
          0,
        );
        const reportPct = totalCourses
          ? Math.round((receivedCourses / totalCourses) * 100)
          : 0;
        const approvedPlans = col.majors.filter(
          (m) => m.approvalStatus === "已通过",
        ).length;
        const planPct = col.majors.length
          ? Math.round((approvedPlans / col.majors.length) * 100)
          : 0;
        return {
          id: col.id,
          name: col.name,
          majorCount: col.majors.length,
          receivedCourses,
          totalCourses,
          reportPct,
          approvedPlans,
          planPct,
        };
      }),
    [data.colleges],
  );

  const openMajorDrill = (major: SchoolMajorOverview, pointId?: string) => {
    setDrillPointId(pointId);
    setDrillMajor(major);
  };

  const uniqueThresholds = useMemo(
    () => [...new Set(allMajors.map((m) => Number(m.threshold.toFixed(4))))],
    [allMajors],
  );
  const sharedThreshold =
    uniqueThresholds.length === 1 ? uniqueThresholds[0]! : null;

  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="School Governance Cockpit"
        title="校级驾驶舱"
        description="全校俯瞰学院与专业评价进度、达标预警与培养方案合规状态；支持一键切回平台教学运行统计。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="校级驾驶舱视角切换"
              className="inline-flex rounded-xl bg-slate-100 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={perspective === "obe"}
                onClick={() => setPerspective("obe")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  perspective === "obe"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <GraduationCap aria-hidden="true" className="size-3.5" />
                专业认证监管
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={perspective === "ops"}
                onClick={() => setPerspective("ops")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                  perspective === "ops"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Laptop aria-hidden="true" className="size-3.5" />
                平台教学运行
              </button>
            </div>
            {perspective === "obe" && (
              <>
                {data.availableCycleNames.length > 0 && (
                  <select
                    aria-label="按评价年级批次筛选"
                    disabled={refreshing}
                    value={selectedCycleName}
                    onChange={(e) =>
                      void reload(
                        e.target.value
                          ? `已切换至「${e.target.value}」横向对标视图。`
                          : "已切换至各专业最新活跃批次视图。",
                        e.target.value,
                      )
                    }
                    className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 disabled:opacity-50"
                  >
                    <option value="">各专业最新活跃批次</option>
                    {data.availableCycleNames.map((name) => (
                      <option key={name} value={name}>
                        统一按 {name} 对齐
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void reload("已刷新全校最新评价与授权数据。")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
                  />
                  刷新
                </button>
                <button
                  type="button"
                  onClick={() => setCreateCollegeOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 text-xs font-semibold text-white transition hover:bg-sky-800"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  新建学院
                </button>
              </>
            )}
          </div>
        }
      />

      <NoticeStrip
        notice={notice}
        error={error}
        onClearNotice={() => setNotice("")}
      />

      {perspective === "ops" ? (
        <AdminDashboard />
      ) : (
        <div className="space-y-6">
          {/* 统一筛选视角条（与院级驾驶舱保持同构风格） */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="font-semibold text-slate-600">学院视角</span>
              <select
                aria-label="按学院筛选全校驾驶舱"
                value={collegeFilter}
                onChange={(e) => setCollegeFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500"
              >
                <option value="ALL">
                  全校全部学院（{data.colleges.length} 院 · {allMajors.length}{" "}
                  专业）
                </option>
                {data.colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.majors.length} 专业）
                  </option>
                ))}
              </select>
              {collegeFilter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setCollegeFilter("ALL")}
                  className="font-semibold text-sky-700 hover:underline"
                >
                  重置全校视角
                </button>
              )}
            </div>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-800">
              校级管理员 · 全校统筹视角
            </span>
          </div>

          {/* 4 张校级核心 KPI 卡 */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Link
              href="/admin/governance/organization"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-sky-300"
            >
              <span className="text-xs font-semibold text-slate-500">
                在评学院 / 专业
              </span>
              <div className="my-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                {data.totals.collegeCount} 院 · {data.totals.majorCount} 专业
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
                查看四级组织树
                <ArrowRight
                  aria-hidden="true"
                  className="size-3 transition group-hover:translate-x-0.5"
                />
              </span>
            </Link>

            <Link
              href="/admin/governance/grants"
              className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-sky-300"
            >
              <span className="text-xs font-semibold text-slate-500">
                分级授权覆盖率
              </span>
              <div className="my-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {data.totals.grantCoveragePercent}%
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  data.totals.expiringOrVacantGrantCount > 0
                    ? "text-amber-700"
                    : "text-slate-500"
                }`}
              >
                {data.totals.expiringOrVacantGrantCount > 0
                  ? `${data.totals.expiringOrVacantGrantCount} 处空缺或临期 →`
                  : `已覆盖 ${data.totals.grantSlotsFilled} / ${data.totals.grantSlotsTotal} 岗位`}
              </span>
            </Link>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
              <span className="text-xs font-semibold text-slate-500">
                全校有效课程归集进度
              </span>
              <div className="my-2 text-2xl font-extrabold text-sky-700 tabular-nums">
                {data.totals.courseReportPercent}%
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                已归集 {data.totals.receivedCourses} / {data.totals.totalCourses}{" "}
                门（直连 {data.totals.directCourses} · 报告/手工{" "}
                {data.totals.manualOrReportCourses}）
              </span>
            </div>

            <Link
              href="/admin/governance/compliance"
              className={`group flex flex-col justify-between rounded-2xl border p-5 shadow-xs transition hover:-translate-y-0.5 ${
                data.totals.blockingAnomalyCount > 0
                  ? "border-rose-200 bg-gradient-to-br from-white to-rose-50/70 hover:border-rose-300"
                  : "border-slate-200/90 bg-white hover:border-sky-300"
              }`}
            >
              <span
                className={`text-xs font-semibold ${
                  data.totals.blockingAnomalyCount > 0
                    ? "text-rose-700"
                    : "text-slate-500"
                }`}
              >
                方案校验与未达标预警
              </span>
              <div
                className={`my-2 text-2xl font-extrabold tabular-nums ${
                  data.totals.blockingAnomalyCount > 0
                    ? "text-rose-700"
                    : "text-emerald-700"
                }`}
              >
                {data.totals.blockingAnomalyCount > 0
                  ? `${data.totals.blockingAnomalyCount} 项阻断`
                  : "无阻断项"}
              </div>
              <span className="text-xs font-semibold text-slate-600">
                另含 {data.totals.warningAnomalyCount} 项待核对 →
              </span>
            </Link>
          </div>

          {allMajors.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Building2
                aria-hidden="true"
                className="mx-auto size-10 text-slate-300"
              />
              <h2 className="mt-3 text-base font-bold text-slate-900">
                尚未建立学院与专业评价实例
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-6 text-slate-500">
                请先在「学院与专业架构」建立学院并授权院级管理员，再基于 2026
                版计算机科学与技术 / 信息安全培养方案模板建立专业实例。
              </p>
              <div className="mt-5 flex justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCreateCollegeOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  新建第一个学院
                </button>
                <Link
                  href="/admin/governance/organization"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  进入组织架构管理
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* 中部双栏：跨专业达成度柱状对比 + 校级预警队列 */}
              <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[15px] font-bold text-slate-900">
                        各专业毕业要求最低达成度对比
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        按木桶原理取所属毕业要求最小值；点击任意专业柱体直接穿透查看指标点与
                        OBJ 权重
                      </p>
                    </div>
                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                      {sharedThreshold !== null
                        ? `统一达标线 ${sharedThreshold.toFixed(2)}`
                        : "各专业独立达标线"}
                    </span>
                  </div>

                  <div className="relative mt-5 flex h-52 items-end gap-5 overflow-x-auto border-b border-slate-200 px-3 pt-7 pb-2">
                    {sharedThreshold !== null && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 left-0 border-t-[1.5px] border-dashed border-rose-400"
                        style={{
                          bottom: `${Math.round(sharedThreshold * 100)}%`,
                        }}
                      />
                    )}

                    {visibleMajors.map((major) => {
                      const val = major.activeCycle?.minimumAttainment ?? null;
                      const below = val !== null && val < major.threshold;
                      const barPct =
                        val !== null ? Math.max(12, Math.round(val * 100)) : 22;
                      return (
                        <button
                          key={major.id}
                          type="button"
                          onClick={() => openMajorDrill(major)}
                          title={`${major.name}（${major.activeCycle?.name ?? ""}）：最低达成度 ${val !== null ? val.toFixed(4) : "采集中"}，达标线 ${major.threshold.toFixed(2)}`}
                          className="group relative flex h-full min-w-[84px] flex-1 flex-col items-center justify-end gap-1.5 focus-visible:outline-2 focus-visible:outline-sky-600"
                        >
                          {sharedThreshold === null && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute right-2 left-2 z-10 border-t-[1.5px] border-dashed border-rose-500"
                              style={{
                                bottom: `${Math.round(major.threshold * 100)}%`,
                              }}
                            >
                              <span className="absolute -top-4 right-0 rounded bg-rose-50 px-1 text-[9.5px] font-bold text-rose-700">
                                {major.threshold.toFixed(2)}
                              </span>
                            </div>
                          )}
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              val === null
                                ? "text-slate-400"
                                : below
                                  ? "text-rose-700"
                                  : "text-emerald-700"
                            }`}
                          >
                            {val !== null ? val.toFixed(3) : "采集中"}
                          </span>
                          <div
                            className={`w-11 rounded-t-lg transition-transform duration-150 group-hover:scale-y-105 ${
                              val === null
                                ? "bg-slate-200"
                                : below
                                  ? "bg-gradient-to-t from-rose-500 to-rose-400"
                                  : "bg-gradient-to-t from-sky-600 to-sky-400"
                            }`}
                            style={{ height: `${barPct}%` }}
                          />
                          <span className="max-w-[92px] truncate text-xs font-semibold text-slate-700 group-hover:text-sky-700">
                            {major.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                  <div className="mb-3.5 flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[15px] font-bold text-slate-900">
                        校级监管预警队列
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        自动汇总方案权重异常、附表待核对与授权空缺/临期
                      </p>
                    </div>
                    <Link
                      href="/admin/governance/compliance"
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      全部 ({visibleAnomalies.length})
                    </Link>
                  </div>

                  {visibleAnomalies.length === 0 ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-6 text-center">
                      <CheckCircle2
                        aria-hidden="true"
                        className="size-8 text-emerald-600"
                      />
                      <p className="mt-2 text-sm font-bold text-emerald-900">
                        当前范围内无阻断异常或授权预警
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {visibleAnomalies.slice(0, 4).map((anom) => {
                        const matchedMajor = anom.workspaceId
                          ? allMajors.find((m) => m.id === anom.workspaceId)
                          : undefined;
                        const matchedCollege = data.colleges.find(
                          (c) => c.id === anom.collegeId,
                        );
                        return (
                          <div
                            key={anom.id}
                            className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                              anom.severity === "BLOCKING"
                                ? "border-rose-200/90 border-l-4 border-l-rose-600 bg-rose-50/40"
                                : "border-amber-200/90 border-l-4 border-l-amber-500 bg-amber-50/40"
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-slate-900">
                                {anom.title}
                              </p>
                              <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-4 text-slate-600">
                                {anom.detail}
                              </p>
                            </div>
                            {anom.severity === "GOVERNANCE" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (matchedMajor) {
                                    setGrantTarget({
                                      kind: "major",
                                      major: matchedMajor,
                                    });
                                  } else if (matchedCollege) {
                                    setGrantTarget({
                                      kind: "college",
                                      college: matchedCollege,
                                    });
                                  }
                                }}
                                className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11.5px] font-semibold text-sky-800 hover:bg-sky-100"
                              >
                                授权
                              </button>
                            ) : matchedMajor ? (
                              <button
                                type="button"
                                onClick={() =>
                                  openMajorDrill(matchedMajor, anom.pointId)
                                }
                                className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                核查
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              {/* 院际评价推进横向对比 */}
              {collegeCompareRows.length > 0 && (
                <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[15px] font-bold text-slate-900">
                        院际评价推进横向对比
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        按学院维度直观对比课程有效归集率（蓝）与培养方案审核通过率（绿），点击学院可快速聚焦筛选。
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <i className="inline-block size-2.5 rounded-xs bg-sky-600" />
                        课程有效归集率
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <i className="inline-block size-2.5 rounded-xs bg-emerald-500" />
                        方案审核通过率
                      </span>
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {collegeCompareRows.map((col) => {
                      const active = collegeFilter === col.id;
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() =>
                            setCollegeFilter(active ? "ALL" : col.id)
                          }
                          className={`rounded-xl border p-3.5 text-left transition ${
                            active
                              ? "border-sky-500 bg-sky-50/50 ring-1 ring-sky-200"
                              : "border-slate-200/80 bg-slate-50/40 hover:border-sky-300 hover:bg-white"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {col.name}
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {col.majorCount} 专业
                            </span>
                          </div>
                          <div className="mt-2.5 space-y-2">
                            <div>
                              <div className="mb-1 flex justify-between text-[11px] text-slate-600 tabular-nums">
                                <span>课程归集</span>
                                <strong>
                                  {col.receivedCourses}/{col.totalCourses}（
                                  {col.reportPct}%）
                                </strong>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-sky-600"
                                  style={{ width: `${col.reportPct}%` }}
                                />
                              </div>
                            </div>
                            <div>
                              <div className="mb-1 flex justify-between text-[11px] text-slate-600 tabular-nums">
                                <span>方案审核通过</span>
                                <strong>
                                  {col.approvedPlans}/{col.majorCount}（
                                  {col.planPct}%）
                                </strong>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${col.planPct}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* 全校专业评价进度台账 */}
              <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-bold text-slate-900">
                      全校专业评价进度台账
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      校级只读监管与穿透钻取；如需编辑培养方案或审核报告可一键进入专业认证工作区
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">
                          所属学院 / 专业
                        </th>
                        <th className="px-3 py-2.5 font-semibold">
                          专业管理员
                        </th>
                        <th className="px-3 py-2.5 font-semibold">
                          培养方案规模
                        </th>
                        <th className="px-3 py-2.5 font-semibold">方案校验</th>
                        <th className="px-3 py-2.5 font-semibold">
                          课程归集进度
                        </th>
                        <th className="px-3 py-2.5 font-semibold">评价阶段</th>
                        <th className="px-3 py-2.5 text-right font-semibold">
                          操作
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allMajors.map((major) => {
                        const c = major.activeCycle;
                        const pct =
                          c && c.totalCourses > 0
                            ? Math.round(
                                (c.receivedCourses / c.totalCourses) * 100,
                              )
                            : 0;
                        return (
                          <tr
                            key={major.id}
                            className="transition hover:bg-slate-50/70"
                          >
                            <td className="px-3 py-3">
                              <p className="font-bold text-slate-900">
                                {major.collegeName} · {major.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {c?.name ?? "暂无批次"} · {major.version}
                              </p>
                            </td>
                            <td className="px-3 py-3">
                              {major.managers.length > 0 ? (
                                <span className="font-medium text-slate-700">
                                  {major.managers.map((m) => m.name).join("、")}
                                </span>
                              ) : (
                                <span className="font-semibold text-rose-600">
                                  管理员空缺
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-slate-600 tabular-nums">
                              {major.requirementCount} GR · {major.pointCount}{" "}
                              指标 · {major.supportCount} 支撑
                            </td>
                            <td className="px-3 py-3">
                              {major.blockingAnomalyCount > 0 ? (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                  {major.blockingAnomalyCount} 项阻断
                                </span>
                              ) : major.warningAnomalyCount > 0 ? (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  {major.warningAnomalyCount} 项待核对
                                </span>
                              ) : (
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                  校验通过
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 tabular-nums">
                              <span className="font-bold text-sky-700">
                                {c ? `${c.receivedCourses}/${c.totalCourses}` : "—"}
                              </span>{" "}
                              <span className="text-slate-400">({pct}%)</span>
                            </td>
                            <td className="px-3 py-3">
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                {c?.phase ?? "未启动"}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openMajorDrill(major)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 transition hover:bg-sky-100"
                              >
                                穿透查看
                                <ArrowRight
                                  aria-hidden="true"
                                  className="size-3"
                                />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      <MajorDrilldownDrawer
        major={drillMajor}
        anomalies={data.anomalies}
        focusPointId={drillPointId}
        onClose={() => setDrillMajor(null)}
      />
      <GovernanceGrantModal
        target={grantTarget}
        teachers={data.teachers}
        onClose={() => setGrantTarget(null)}
        onSuccess={(msg) => void reload(msg)}
      />
      <CreateCollegeModal
        open={createCollegeOpen}
        teachers={data.teachers}
        onClose={() => setCreateCollegeOpen(false)}
        onSuccess={(msg) => void reload(msg)}
      />
    </section>
  );
}

/* ============================================================================
   2. 学院与专业架构（四级组织树）
   ============================================================================ */
export function SchoolOrganizationView({
  initial,
}: {
  initial: SchoolGovernanceOverview;
}) {
  const { data, allMajors, notice, setNotice, error, reload } =
    useSchoolGovernance(initial);
  const [selectedMajorId, setSelectedMajorId] = useState(
    allMajors[0]?.id ?? "",
  );
  const [createCollegeOpen, setCreateCollegeOpen] = useState(false);
  const [createMajorOpen, setCreateMajorOpen] = useState(false);
  const [defaultCollegeId, setDefaultCollegeId] = useState<string | undefined>();
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);
  const [drillMajor, setDrillMajor] = useState<SchoolMajorOverview | null>(
    null,
  );

  const selectedMajor =
    allMajors.find((m) => m.id === selectedMajorId) ?? allMajors[0] ?? null;

  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="Four-Tier Organization Tree"
        title="学院与专业架构"
        description="按「学校 → 学院 → 专业 → 年级实例」维护全校教学组织层级，直观查看院级与专业管理员配置。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateCollegeOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              新建学院
            </button>
            <button
              type="button"
              disabled={data.colleges.length === 0}
              onClick={() => {
                setDefaultCollegeId(data.colleges[0]?.id);
                setCreateMajorOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-40"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              新建专业
            </button>
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              返回校级驾驶舱
            </Link>
          </div>
        }
      />

      <NoticeStrip
        notice={notice}
        error={error}
        onClearNotice={() => setNotice("")}
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.25fr)]">
        {/* 左侧四级组织树 */}
        <div className="space-y-3">
          {data.colleges.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              尚未建立学院，请点击右上角「新建学院」开始配置四级组织树。
            </div>
          ) : (
            data.colleges.map((college: SchoolCollegeOverview) => (
              <div
                key={college.id}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/90 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Building2
                        aria-hidden="true"
                        className="size-4 text-sky-700"
                      />
                      <strong className="text-sm font-bold text-slate-900">
                        {college.name}
                      </strong>
                      <GrantStatusBadge
                        status={college.grantStatus}
                        expires={college.expires}
                        daysUntilExpiry={college.daysUntilExpiry}
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      院级管理员：
                      {college.managers.length > 0
                        ? college.managers.map((m) => m.name).join("、")
                        : "未授权"}{" "}
                      · {college.majors.length} 个专业 · 院内教师{" "}
                      {college.staffIds.length} 人
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setGrantTarget({ kind: "college", college })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-800"
                    >
                      院级授权
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDefaultCollegeId(college.id);
                        setCreateMajorOpen(true);
                      }}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                    >
                      ＋ 专业
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t border-slate-100 p-3 pl-6">
                  {college.majors.length === 0 ? (
                    <p className="py-2 text-xs text-slate-400">
                      该学院下暂未添加专业
                    </p>
                  ) : (
                    college.majors.map((major) => {
                      const active = selectedMajor?.id === major.id;
                      return (
                        <button
                          key={major.id}
                          type="button"
                          onClick={() => setSelectedMajorId(major.id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl border-[1.5px] px-3.5 py-2.5 text-left transition ${
                            active
                              ? "border-sky-500 bg-sky-50/70"
                              : "border-slate-200/80 bg-white hover:border-sky-300 hover:bg-sky-50/40"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-bold text-slate-900">
                              {major.name}
                            </p>
                            <p className="mt-0.5 truncate text-[11.5px] text-slate-500">
                              {major.cycles.map((c) => c.name).join(" · ")} ·
                              管理员：
                              {major.managers.length > 0
                                ? major.managers.map((m) => m.name).join("、")
                                : "空缺"}
                            </p>
                          </div>
                          {major.blockingAnomalyCount > 0 ? (
                            <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                              {major.blockingAnomalyCount} 阻断
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              {major.pointCount} 指标
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* 右侧选中专业详情舱 */}
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          {selectedMajor ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                    {selectedMajor.collegeName}
                  </span>
                  <h2 className="mt-2 text-xl font-bold text-slate-900">
                    {selectedMajor.name}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedMajor.requirementCount} 条毕业要求 ·{" "}
                    {selectedMajor.pointCount} 个指标点 ·{" "}
                    {selectedMajor.supportCount} 条课程支撑 ·{" "}
                    {selectedMajor.courseCount} 门课程
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDrillMajor(selectedMajor)}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                  >
                    穿透看达成度 →
                  </button>
                  <Link
                    href={`/admin/accreditation/home?workspaceId=${encodeURIComponent(selectedMajor.id)}`}
                    className="inline-flex h-8 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    认证工作区
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </Link>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      专业管理员授权（校级可应急调整）
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {selectedMajor.managers.length > 0
                        ? selectedMajor.managers.map((m) => m.name).join("、")
                        : "当前尚未指定专业管理员"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <GrantStatusBadge
                      status={selectedMajor.grantStatus}
                      expires={selectedMajor.expires}
                      daysUntilExpiry={selectedMajor.daysUntilExpiry}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setGrantTarget({ kind: "major", major: selectedMajor })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-800"
                    >
                      应急授权
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
                <p className="mb-2 text-xs font-bold text-slate-800">
                  年级专业实例（{selectedMajor.cycles.length}）
                </p>
                <div className="divide-y divide-slate-200/70">
                  {selectedMajor.cycles.map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span className="font-semibold text-slate-800">
                        {c.name} · {selectedMajor.version}
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        课程归集 {c.receivedCourses}/{c.totalCourses} ·{" "}
                        {c.phase}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={`rounded-xl border p-4 text-xs ${
                  selectedMajor.blockingAnomalyCount > 0
                    ? "border-rose-200 bg-rose-50/60 text-rose-900"
                    : "border-emerald-200 bg-emerald-50/60 text-emerald-900"
                }`}
              >
                <p className="font-bold">培养方案合规摘要</p>
                <p className="mt-1 leading-5">
                  {selectedMajor.blockingAnomalyCount > 0
                    ? `检测到 ${selectedMajor.blockingAnomalyCount} 项阻断级异常、${selectedMajor.warningAnomalyCount} 项待核对项（来源：${selectedMajor.source}），已拦截正式发布。`
                    : `无阻断级权重异常，当前方案审批状态为「${selectedMajor.approvalStatus}」。`}
                </p>
              </div>
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-slate-400">
              请在左侧选择一个专业查看详细架构与实例信息
            </p>
          )}
        </div>
      </div>

      <MajorDrilldownDrawer
        major={drillMajor}
        anomalies={data.anomalies}
        onClose={() => setDrillMajor(null)}
      />
      <GovernanceGrantModal
        target={grantTarget}
        teachers={data.teachers}
        onClose={() => setGrantTarget(null)}
        onSuccess={(msg) => void reload(msg)}
      />
      <CreateCollegeModal
        open={createCollegeOpen}
        teachers={data.teachers}
        onClose={() => setCreateCollegeOpen(false)}
        onSuccess={(msg) => void reload(msg)}
      />
      <CreateMajorModal
        open={createMajorOpen}
        colleges={data.colleges}
        defaultCollegeId={defaultCollegeId}
        onClose={() => setCreateMajorOpen(false)}
        onSuccess={(msg) => void reload(msg)}
      />
    </section>
  );
}

/* ============================================================================
   3. 角色与分级授权（含教师兼任、有效期预警与审计追溯）
   ============================================================================ */
export function SchoolGrantsView({
  initial,
}: {
  initial: SchoolGovernanceOverview;
}) {
  const { data, allMajors, notice, setNotice, error, reload } =
    useSchoolGovernance(initial);
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);
  const [createCollegeOpen, setCreateCollegeOpen] = useState(false);
  const [grantsTab, setGrantsTab] = useState<"colleges" | "auth" | "accounts">(
    "auth",
  );

  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="Scoped Four-Tier Authorization"
        title="学院建制与分级授权"
        description="按「学院建制 → 角色授权 → 分级建号」三栏独立管理，支持教师兼任管理员并按有效期自动管控。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/governance/organization"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              学院与专业架构
            </Link>
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              返回校级驾驶舱
            </Link>
          </div>
        }
      />

      <NoticeStrip
        notice={notice}
        error={error}
        onClearNotice={() => setNotice("")}
      />

      {/* 与院级对称的直观三段式标签页 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="校级建制与授权功能切换"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          {(
            [
              ["colleges", "① 学院建制"],
              ["auth", "② 院级与专业授权"],
              ["accounts", "③ 分级建号中心"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={grantsTab === key}
              onClick={() => setGrantsTab(key)}
              className={
                "rounded-lg px-4 py-2 text-xs font-bold transition " +
                (grantsTab === key
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              {label}
            </button>
          ))}
        </div>
        <Link
          href="/admin/system-config"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
        >
          校级建号治理策略配置 →
        </Link>
      </div>

      {grantsTab === "colleges" && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-slate-900">
                全校学院建制清单（{data.colleges.length} 个）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                新建学院后可切至「② 院级与专业授权」或「③ 分级建号中心」直接配置院级管理员。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateCollegeOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 text-xs font-semibold text-white hover:bg-sky-800"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              新建学院
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">学院名称</th>
                  <th className="px-3 py-2.5 font-semibold">下属专业</th>
                  <th className="px-3 py-2.5 font-semibold">院级管理员</th>
                  <th className="px-3 py-2.5 font-semibold">授权状态</th>
                  <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.colleges.map((college) => (
                  <tr key={college.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-3 font-bold text-slate-900">
                      {college.name}
                    </td>
                    <td className="px-3 py-3 text-slate-600 tabular-nums">
                      {college.majors.length} 个
                    </td>
                    <td className="px-3 py-3 text-slate-700">
                      {college.managers.length > 0
                        ? college.managers.map((m) => m.name).join("、")
                        : "尚未授权"}
                    </td>
                    <td className="px-3 py-3">
                      <GrantStatusBadge
                        status={college.grantStatus}
                        expires={college.expires}
                        daysUntilExpiry={college.daysUntilExpiry}
                      />
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setGrantTarget({ kind: "college", college })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-sky-700 hover:border-sky-300 hover:bg-sky-50"
                      >
                        配置授权
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {grantsTab === "accounts" && (
        <TieredAccountProvisioning
          mode="school"
          colleges={data.colleges.map((c) => ({ id: c.id, name: c.name }))}
          workspaces={allMajors.map((m) => ({
            id: m.id,
            name: m.name,
            collegeId: m.collegeId,
          }))}
          onProvisioned={() => void reload()}
        />
      )}

      {/* 授权台账 */}
      {grantsTab === "auth" && (
        <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
            <UserCheck aria-hidden="true" className="size-4 text-sky-700" />
            全校分级授权台账（{data.colleges.length} 学院 · {allMajors.length}{" "}
            专业）
          </h2>
          <span className="text-xs text-slate-500">
            授权覆盖率 <strong>{data.totals.grantCoveragePercent}%</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-[11.5px] text-slate-500">
              <tr>
                <th className="px-3 py-2.5 font-semibold">授权层级</th>
                <th className="px-3 py-2.5 font-semibold">管辖范围</th>
                <th className="px-3 py-2.5 font-semibold">兼任教师名单</th>
                <th className="px-3 py-2.5 font-semibold">有效期状态</th>
                <th className="px-3 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.colleges.map((college) => (
                <React.Fragment key={college.id}>
                  <tr className="bg-slate-50/40">
                    <td className="px-3 py-3">
                      <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                        院级管理员
                      </span>
                    </td>
                    <td className="px-3 py-3 font-bold text-slate-900">
                      {college.name}（全院）
                    </td>
                    <td className="px-3 py-3 text-slate-700">
                      {college.managers.length > 0
                        ? college.managers
                            .map((m) => `${m.name} (${m.username})`)
                            .join("、")
                        : "尚未授权"}
                    </td>
                    <td className="px-3 py-3">
                      <GrantStatusBadge
                        status={college.grantStatus}
                        expires={college.expires}
                        daysUntilExpiry={college.daysUntilExpiry}
                      />
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setGrantTarget({ kind: "college", college })
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                      >
                        授权 / 续期
                      </button>
                    </td>
                  </tr>
                  {college.majors.map((major) => (
                    <tr key={major.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3 pl-7">
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                          专业管理员
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        {college.name} / <strong>{major.name}</strong>
                      </td>
                      <td className="px-3 py-3 text-slate-700">
                        {major.managers.length > 0
                          ? major.managers
                              .map((m) => `${m.name} (${m.username})`)
                              .join("、")
                          : "尚未授权"}
                      </td>
                      <td className="px-3 py-3">
                        <GrantStatusBadge
                          status={major.grantStatus}
                          expires={major.expires}
                          daysUntilExpiry={major.daysUntilExpiry}
                        />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setGrantTarget({ kind: "major", major })
                          }
                          className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100"
                        >
                          应急授权
                        </button>
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 合规约束提示 + 近期授权与评价审计流 */}
      <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs leading-6 text-slate-600">
        <strong className="text-slate-900">兼任与合规规则：</strong>
        允许任课教师兼任院级或专业管理员，无须重复建号；每次授权变更或应急接管均强制记录操作原因并写入{" "}
        <code className="rounded bg-white px-1.5 py-0.5 text-slate-800">
          AccreditationEvent
        </code>{" "}
        不可篡改追溯日志；授权到期后自动回收管理入口，不影响该教师正常授课。
      </div>

      {data.recentEvents.length > 0 && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-[15px] font-bold text-slate-900">
            近期全校授权与评价追溯记录
          </h2>
          <div className="divide-y divide-slate-100">
            {data.recentEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700">
                    {ACTION_LABELS[ev.action] ?? ev.action}
                  </span>
                  <span className="ml-2 font-semibold text-slate-900">
                    {ev.collegeName} · {ev.majorName}
                  </span>
                  <span className="ml-2 text-slate-600">{ev.reason}</span>
                </div>
                <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                  {ev.actorName} ·{" "}
                  {new Date(ev.createdAt).toLocaleString("zh-CN")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

        </div>
      )}

      <GovernanceGrantModal
        target={grantTarget}
        teachers={data.teachers}
        onClose={() => setGrantTarget(null)}
        onSuccess={(msg) => void reload(msg)}
      />
      <CreateCollegeModal
        open={createCollegeOpen}
        teachers={data.teachers}
        onClose={() => setCreateCollegeOpen(false)}
        onSuccess={(msg) => void reload(msg)}
      />
    </section>
  );
}

/* ============================================================================
   4. 培养方案合规审查（异常拦截台）
   ============================================================================ */
export function SchoolComplianceView({
  initial,
}: {
  initial: SchoolGovernanceOverview;
}) {
  const { data, allMajors, notice, setNotice, error, reload } =
    useSchoolGovernance(initial);
  const [filter, setFilter] = useState<"ALL" | ComplianceSeverity>("ALL");
  const [drillMajor, setDrillMajor] = useState<SchoolMajorOverview | null>(
    null,
  );
  const [drillPointId, setDrillPointId] = useState<string | undefined>();
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);

  const visibleAnomalies = useMemo(
    () =>
      filter === "ALL"
        ? data.anomalies
        : data.anomalies.filter((a) => a.severity === filter),
    [data.anomalies, filter],
  );

  const counts = {
    ALL: data.anomalies.length,
    BLOCKING: data.anomalies.filter((a) => a.severity === "BLOCKING").length,
    WARNING: data.anomalies.filter((a) => a.severity === "WARNING").length,
    GOVERNANCE: data.anomalies.filter((a) => a.severity === "GOVERNANCE")
      .length,
  };

  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="Training Plan Quality Gate"
        title="培养方案合规审查"
        description="基于 2026 版培养方案自动扫描权重和（≠100%）、附表支撑等级待核对及未达标预警；严格保留原始数据，阻断异常方案直接发布。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={data.anomalies.length === 0}
              onClick={() => exportAnomaliesCsv(visibleAnomalies)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
            >
              <Download aria-hidden="true" className="size-3.5" />
              导出异常清单 CSV
            </button>
            <Link
              href="/admin"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              返回校级驾驶舱
            </Link>
          </div>
        }
      />

      <NoticeStrip
        notice={notice}
        error={error}
        onClearNotice={() => setNotice("")}
      />

      {/* 筛选胶囊 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
          {(
            [
              ["ALL", `全部 (${counts.ALL})`],
              ["BLOCKING", `阻断级 (${counts.BLOCKING})`],
              ["WARNING", `核对级 (${counts.WARNING})`],
              ["GOVERNANCE", `授权预警 (${counts.GOVERNANCE})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === key
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 异常列表 */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        {visibleAnomalies.length === 0 ? (
          <div className="py-10 text-center">
            <FileCheck2
              aria-hidden="true"
              className="mx-auto size-10 text-emerald-500"
            />
            <p className="mt-2.5 text-sm font-bold text-slate-900">
              当前筛选条件下无合规异常
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleAnomalies.map((anom) => {
              const matchedMajor = anom.workspaceId
                ? allMajors.find((m) => m.id === anom.workspaceId)
                : undefined;
              const matchedCollege = data.colleges.find(
                (c) => c.id === anom.collegeId,
              );
              return (
                <div
                  key={anom.id}
                  className={`flex flex-wrap items-start justify-between gap-4 rounded-xl border p-4 ${
                    anom.severity === "BLOCKING"
                      ? "border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/35"
                      : anom.severity === "WARNING"
                        ? "border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/35"
                        : "border-sky-200 border-l-4 border-l-sky-600 bg-sky-50/35"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {anom.severity === "BLOCKING" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                          <ShieldAlert aria-hidden="true" className="size-3" />
                          阻断级
                        </span>
                      ) : anom.severity === "WARNING" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          <AlertTriangle
                            aria-hidden="true"
                            className="size-3"
                          />
                          核对级
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                          <ShieldCheck aria-hidden="true" className="size-3" />
                          授权预警
                        </span>
                      )}
                      <strong className="text-sm font-bold text-slate-900">
                        {anom.title}
                      </strong>
                      <span className="text-xs text-slate-400">
                        {anom.sourceLabel}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-600">
                      {anom.detail}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {anom.severity === "GOVERNANCE" ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (matchedMajor) {
                            setGrantTarget({
                              kind: "major",
                              major: matchedMajor,
                            });
                          } else if (matchedCollege) {
                            setGrantTarget({
                              kind: "college",
                              college: matchedCollege,
                            });
                          }
                        }}
                        className="rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                      >
                        立即授权 / 续期
                      </button>
                    ) : matchedMajor ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setDrillPointId(anom.pointId);
                            setDrillMajor(matchedMajor);
                          }}
                          className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                        >
                          穿透定位指标
                        </button>
                        <Link
                          href={`/admin/accreditation/plan?workspaceId=${encodeURIComponent(matchedMajor.id)}`}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          核对培养方案
                          <ArrowUpRight aria-hidden="true" className="size-3" />
                        </Link>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <MajorDrilldownDrawer
        major={drillMajor}
        anomalies={data.anomalies}
        focusPointId={drillPointId}
        onClose={() => setDrillMajor(null)}
      />

      <GovernanceGrantModal
        target={grantTarget}
        teachers={data.teachers}
        onClose={() => setGrantTarget(null)}
        onSuccess={(msg) => void reload(msg)}
      />
    </section>
  );
}
