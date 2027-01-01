"use client";

import { planStatusLabel } from "@/services/accreditation/plan-status";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Building2,
  CheckCircle2,
  Download,
  FileCheck2,
  GraduationCap,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import React, { useCallback, useMemo, useState } from "react";
import {
  chinaDate,
  statusText,
  type BoardData,
  type SupervisionStatus,
} from "@/services/accreditation/supervision";
import { AdminModal } from "@/components/ui/admin-modal";
import { schoolScopeTotals } from "@/services/accreditation/school-overview-types";
import { TieredAccountProvisioning } from "@/components/accreditation/tiered-account-provisioning";
import { AdminDashboard } from "@/components/admin/dashboard/admin-dashboard";
import {
  CreateCollegeModal,
  CreateMajorModal,
  GovernanceGrantModal,
  type GrantTarget,
} from "@/components/admin/governance/governance-action-modals";
import { SchoolProgressTable } from "./school-progress-table";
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
  const latestRequest = React.useRef(0);
  const [selectedCycleName, setSelectedCycleName] = useState<string>(
    initial.selectedCycleName ?? "",
  );
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(
    async (successMessage?: string, overrideCycleName?: string) => {
      const requestId = ++latestRequest.current;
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
        if (requestId !== latestRequest.current) return;
        setData(payload.data);
        if (overrideCycleName !== undefined) {
          setSelectedCycleName(overrideCycleName);
        }
        if (successMessage) setNotice(successMessage);
      } catch (err) {
        if (requestId === latestRequest.current)
          setError(err instanceof Error ? err.message : "无法刷新数据");
      } finally {
        if (requestId === latestRequest.current) setRefreshing(false);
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
    [
      "严重级别",
      "异常类型",
      "所属学院",
      "专业",
      "评价批次",
      "步骤",
      "指标点",
      "课程",
      "来源",
      "标题",
      "说明",
    ],
    ...anomalies.map((a) => [
      a.severity === "BLOCKING"
        ? "阻断级"
        : a.severity === "WARNING"
          ? "核对级"
          : "授权预警",
      a.kind,
      a.collegeName,
      a.majorName ?? "",
      a.cycleName ?? "",
      a.step ? String(a.step) : "",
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
  const totals = schoolScopeTotals(visibleColleges, visibleAnomalies);
  const complianceHref =
    "/admin/governance/compliance?" +
    new URLSearchParams({
      cycleName: selectedCycleName,
      collegeId: collegeFilter,
    });
  const collegeCompareRows = useMemo(
    () =>
      visibleColleges.map((col) => {
        const totalCourses = col.majors.reduce(
          (acc, m) => acc + (m.activeCycle?.totalCourses ?? 0),
          0,
        );
        const receivedCourses = col.majors.reduce(
          (acc, m) => acc + (m.activeCycle?.receivedCourses ?? 0),
          0,
        );
        const reportPct = totalCourses
          ? Math.round((receivedCourses / totalCourses) * 100)
          : 0;
        const publishedCount = col.majors.filter(
          (m) =>
            m.activeCycle?.phase === "已发布" ||
            m.activeCycle?.phase === "已归档",
        ).length;
        const count = col.majors.filter((m) => m.activeCycle).length;
        const publicationPct = count
          ? Math.round((publishedCount / count) * 100)
          : 0;
        return {
          id: col.id,
          name: col.name,
          majorCount: count,
          receivedCourses,
          totalCourses,
          reportPct,
          publishedCount,
          publicationPct,
        };
      }),
    [visibleColleges],
  );

  const openMajorDrill = (major: SchoolMajorOverview, pointId?: string) => {
    setDrillPointId(pointId);
    setDrillMajor(major);
  };

  const focused = collegeFilter !== "ALL" ? visibleColleges[0] : undefined;
  const progressTable = (
    <SchoolProgressTable
      key={collegeFilter + ":" + selectedCycleName}
      college={focused?.name}
      majors={visibleMajors}
      batch={selectedCycleName}
      onOpen={openMajorDrill}
    />
  );
  const uniqueThresholds = useMemo(
    () => [
      ...new Set(
        visibleMajors
          .filter((m) => m.activeCycle?.steps.reportPublished)
          .map((m) => Number(m.threshold.toFixed(4))),
      ),
    ],
    [visibleMajors],
  );
  const sharedThreshold =
    uniqueThresholds.length === 1 ? uniqueThresholds[0]! : null;

  return (
    <section className="space-y-6">
      <PageHeader
        title={
          perspective === "obe" && focused
            ? focused.name + " · " + (selectedCycleName || "各专业活跃批次")
            : "校级驾驶舱"
        }
        description="按学院和批次跟进五步评价进度。仅已发布和已归档批次纳入正式达成度统计。"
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
          <div
            id="governance-scope"
            className="flex scroll-mt-20 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs"
          >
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
                  返回全校
                </button>
              )}
            </div>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-800">
              {selectedCycleName || "各专业活跃批次"} · 已发布或归档{" "}
              {totals.publishedCount} /{" "}
              {totals.majorCount - totals.missingCount} · 未建批次{" "}
              {totals.missingCount}
            </span>
          </div>

          {focused ? (
            progressTable
          ) : (
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Link
                href="/admin/governance/organization"
                className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-sky-300"
              >
                <span className="text-xs font-semibold text-slate-500">
                  所选学院 / 专业
                </span>
                <div className="my-2 text-2xl font-extrabold text-slate-900 tabular-nums">
                  {totals.collegeCount} 院 · {totals.majorCount} 专业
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
                  {totals.grantCoveragePercent}%
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold ${
                    totals.expiringOrVacantGrantCount > 0
                      ? "text-amber-700"
                      : "text-slate-500"
                  }`}
                >
                  {totals.expiringOrVacantGrantCount > 0
                    ? `${totals.expiringOrVacantGrantCount} 处空缺或临期 →`
                    : `已覆盖 ${totals.grantSlotsFilled} / ${totals.grantSlotsTotal} 岗位`}
                </span>
              </Link>

              <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                <span className="text-xs font-semibold text-slate-500">
                  有效课程报告提交率
                </span>
                <div className="my-2 text-2xl font-extrabold text-sky-700 tabular-nums">
                  {totals.courseReportPercent}%
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  已收课程报告 {totals.receivedCourses} / {totals.totalCourses}{" "}
                  门（直连 {totals.directCourses} · 报告/手工{" "}
                  {totals.manualOrReportCourses}）
                </span>
              </div>

              <Link
                href={complianceHref}
                className={`group flex flex-col justify-between rounded-2xl border p-5 shadow-xs transition hover:-translate-y-0.5 ${
                  totals.blockingAnomalyCount > 0
                    ? "border-rose-200 bg-gradient-to-br from-white to-rose-50/70 hover:border-rose-300"
                    : "border-slate-200/90 bg-white hover:border-sky-300"
                }`}
              >
                <span
                  className={`text-xs font-semibold ${
                    totals.blockingAnomalyCount > 0
                      ? "text-rose-700"
                      : "text-slate-500"
                  }`}
                >
                  方案校验与未达标预警
                </span>
                <div
                  className={`my-2 text-2xl font-extrabold tabular-nums ${
                    totals.blockingAnomalyCount > 0
                      ? "text-rose-700"
                      : "text-emerald-700"
                  }`}
                >
                  {totals.blockingAnomalyCount > 0
                    ? `${totals.blockingAnomalyCount} 项阻断`
                    : "无阻断项"}
                </div>
                <span className="text-xs font-semibold text-slate-600">
                  另含 {totals.warningAnomalyCount} 项核对或改进 →
                </span>
              </Link>
            </div>
          )}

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
                        对应的课程目标
                      </p>
                    </div>
                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                      {sharedThreshold !== null
                        ? `统一达标线 ${sharedThreshold.toFixed(2)}`
                        : "各专业独立达标线"}
                    </span>
                  </div>

                  <div className="relative mt-5 flex h-52 items-end gap-5 overflow-x-auto border-b border-slate-200 px-3 pt-7 pb-2">
                    {!totals.publishedCount && (
                      <p className="m-auto text-sm text-slate-500">
                        所选范围暂无已发布或已归档结果
                      </p>
                    )}
                    {sharedThreshold !== null && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 left-0 border-t-[1.5px] border-dashed border-rose-400"
                        style={{
                          bottom: `${Math.round(sharedThreshold * 100)}%`,
                        }}
                      />
                    )}

                    {visibleMajors
                      .filter((m) => m.activeCycle?.steps.reportPublished)
                      .map((major) => {
                        const val =
                          major.activeCycle?.minimumAttainment ?? null;
                        const below = val !== null && val < major.threshold;
                        const barPct = val !== null ? Math.round(val * 100) : 0;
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
                        按评价步骤核查缺项、阻断、持续改进及授权预警
                      </p>
                    </div>
                    <Link
                      href={complianceHref}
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
                                ? "border-l-4 border-rose-200/90 border-l-rose-600 bg-rose-50/40"
                                : "border-l-4 border-amber-200/90 border-l-amber-500 bg-amber-50/40"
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
                        按学院维度直观对比课程有效归集率（蓝）与达成度发布率（绿），点击学院可快速聚焦筛选。
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1.5">
                        <i className="inline-block size-2.5 rounded-xs bg-sky-600" />
                        课程有效归集率
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <i className="inline-block size-2.5 rounded-xs bg-emerald-500" />
                        达成度发布率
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
                          onClick={() => {
                            setCollegeFilter(active ? "ALL" : col.id);
                            document
                              .getElementById("governance-scope")
                              ?.scrollIntoView({ block: "start" });
                          }}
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
                                <span>达成度已发布</span>
                                <strong>
                                  {col.publishedCount}/{col.majorCount}（
                                  {col.publicationPct}%）
                                </strong>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className="h-full rounded-full bg-emerald-500"
                                  style={{ width: `${col.publicationPct}%` }}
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

              {!focused && progressTable}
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
  const [keyword, setKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "block" | "vacant">(
    "all",
  );
  const [selectedCollegeId, setSelectedCollegeId] = useState(
    initial.colleges[0]?.id ?? "",
  );
  const [selectedMajorId, setSelectedMajorId] = useState(
    allMajors[0]?.id ?? "",
  );
  const [createCollegeOpen, setCreateCollegeOpen] = useState(false);
  const [createMajorOpen, setCreateMajorOpen] = useState(false);
  const [defaultCollegeId, setDefaultCollegeId] = useState<
    string | undefined
  >();
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);
  const [drillMajor, setDrillMajor] = useState<SchoolMajorOverview | null>(
    null,
  );

  const q = keyword.trim().toLowerCase();
  const filteredColleges = data.colleges.filter((college) => {
    const matchKeyword =
      !q ||
      college.name.toLowerCase().includes(q) ||
      college.managers.some((m) => m.name.toLowerCase().includes(q)) ||
      college.majors.some(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.managers.some((mgr) => mgr.name.toLowerCase().includes(q)),
      );
    if (!matchKeyword) return false;
    if (statusFilter === "block") {
      return college.majors.some((m) => m.blockingAnomalyCount > 0);
    }
    if (statusFilter === "vacant") {
      return (
        college.managers.length === 0 ||
        college.majors.some((m) => m.managers.length === 0)
      );
    }
    return true;
  });

  const activeCollege =
    filteredColleges.find((c) => c.id === selectedCollegeId) ??
    filteredColleges[0] ??
    null;

  const visibleMajors = (activeCollege?.majors ?? []).filter((major) => {
    if (statusFilter === "block" && major.blockingAnomalyCount === 0) {
      return false;
    }
    if (statusFilter === "vacant" && major.managers.length > 0) {
      return false;
    }
    if (!q) return true;
    return (
      major.name.toLowerCase().includes(q) ||
      (activeCollege?.name.toLowerCase().includes(q) ?? false) ||
      major.managers.some((m) => m.name.toLowerCase().includes(q))
    );
  });

  const selectedMajor =
    visibleMajors.find((m) => m.id === selectedMajorId) ??
    visibleMajors[0] ??
    activeCollege?.majors[0] ??
    null;

  return (
    <section className="space-y-5">
      <PageHeader
        title="学院与专业架构"
        description="按「学院目录 → 下属专业 → 专业穿透详情」三栏级联管理，支持多学院多专业快速检索与授权定位。"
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
                setDefaultCollegeId(activeCollege?.id ?? data.colleges[0]?.id);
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

      {/* 顶部检索与状态筛查栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            aria-label="搜索学院、专业或管理员"
            className="h-9 w-64 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-800 transition outline-none focus:border-sky-500 focus:bg-white"
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索学院、专业或管理员姓名…"
            value={keyword}
          />
          <div
            aria-label="按异常与授权状态筛选"
            className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs"
            role="group"
          >
            {(
              [
                [
                  "all",
                  `全部（${data.colleges.length} 院 · ${allMajors.length} 专业）`,
                ],
                ["block", "存在阻断异常"],
                ["vacant", "管理员空缺"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={statusFilter === key}
                onClick={() => setStatusFilter(key)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  statusFilter === key
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {(keyword || statusFilter !== "all") && (
          <button
            type="button"
            onClick={() => {
              setKeyword("");
              setStatusFilter("all");
            }}
            className="text-xs font-semibold text-sky-700 hover:underline"
          >
            重置筛选
          </button>
        )}
      </div>

      {data.colleges.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          尚未建立学院，请点击右上角「新建学院」开始配置四级组织树。
        </div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[260px_300px_minmax(0,1fr)]">
          {/* ① 左栏：全校学院目录 */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:h-[560px]">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <strong className="text-xs font-bold text-slate-900">
                ① 学院目录（{filteredColleges.length}）
              </strong>
              <span className="text-[11px] text-slate-400">点击切换</span>
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filteredColleges.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  无匹配学院
                </p>
              ) : (
                filteredColleges.map((college: SchoolCollegeOverview) => {
                  const isActive = activeCollege?.id === college.id;
                  const blockSum = college.majors.reduce(
                    (sum, m) => sum + m.blockingAnomalyCount,
                    0,
                  );
                  return (
                    <button
                      key={college.id}
                      type="button"
                      onClick={() => {
                        setSelectedCollegeId(college.id);
                        if (college.majors[0]) {
                          setSelectedMajorId(college.majors[0].id);
                        }
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        isActive
                          ? "border-sky-400 bg-sky-50/75"
                          : "border-transparent bg-white hover:border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-bold text-slate-900">
                          {college.name}
                        </span>
                        {blockSum > 0 ? (
                          <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">
                            {blockSum} 阻断
                          </span>
                        ) : college.managers.length === 0 ? (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
                            缺院管
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 tabular-nums">
                            {college.majors.length} 专业
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[11px] text-slate-500">
                        院管：
                        {college.managers.length > 0
                          ? college.managers.map((m) => m.name).join("、")
                          : "未授权"}{" "}
                        · 师资 {college.staffIds.length} 人
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ② 中栏：当前学院下属专业 */}
          <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:h-[560px]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <strong className="truncate text-xs font-bold text-slate-900">
                ② {activeCollege?.name ?? "下属专业"}（{visibleMajors.length}）
              </strong>
              {activeCollege ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setGrantTarget({
                        kind: "college",
                        college: activeCollege,
                      })
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-sky-50 hover:text-sky-800"
                  >
                    院级授权
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultCollegeId(activeCollege.id);
                      setCreateMajorOpen(true);
                    }}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                  >
                    + 专业
                  </button>
                </div>
              ) : null}
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {visibleMajors.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  当前筛选下暂无专业
                </p>
              ) : (
                visibleMajors.map((major) => {
                  const active = selectedMajor?.id === major.id;
                  return (
                    <button
                      key={major.id}
                      type="button"
                      onClick={() => setSelectedMajorId(major.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-sky-400 bg-sky-50/75"
                          : "border-transparent bg-white hover:border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-bold text-slate-900">
                          {major.name}
                        </span>
                        {major.blockingAnomalyCount > 0 ? (
                          <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">
                            {major.blockingAnomalyCount} 阻断
                          </span>
                        ) : major.managers.length === 0 ? (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">
                            缺专管
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                            {major.pointCount} 指标
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[11px] text-slate-500">
                        {major.cycles.map((c) => c.name).join(" · ")} · 管理员：
                        {major.managers.length > 0
                          ? major.managers.map((m) => m.name).join("、")
                          : "空缺"}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ③ 右栏：选中专业详情舱 */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:min-h-[560px]">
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
                          setGrantTarget({
                            kind: "major",
                            major: selectedMajor,
                          })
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
                      : `无阻断级权重异常，当前方案审批状态为「${planStatusLabel(selectedMajor.approvalStatus)}」。`}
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
      )}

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
  const [provisioningOpen, setProvisioningOpen] = useState(false);
  const [grantsTab, setGrantsTab] = useState<"colleges" | "majors">("colleges");
  const [majorCollegeFilter, setMajorCollegeFilter] = useState<string>("ALL");
  const [onlyVacant, setOnlyVacant] = useState(false);

  const filteredMajors = allMajors.filter((major) => {
    if (
      majorCollegeFilter !== "ALL" &&
      major.collegeId !== majorCollegeFilter
    ) {
      return false;
    }
    if (
      onlyVacant &&
      major.managers.length > 0 &&
      major.grantStatus !== "EXPIRING"
    ) {
      return false;
    }
    return true;
  });

  const vacantMajorCount = allMajors.filter(
    (m) => m.managers.length === 0 || m.grantStatus === "EXPIRING",
  ).length;

  return (
    <section className="space-y-5">
      <PageHeader
        title="学院建制与分级授权"
        description="参考院级卡片直管模式：一屏总览各院与专业管理员配置，按需弹窗新建学院、配置授权或批量建号导入。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateCollegeOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              新建学院
            </button>
            <button
              type="button"
              onClick={() => setProvisioningOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-700 px-3.5 text-xs font-semibold text-white hover:bg-sky-800"
            >
              <Plus aria-hidden="true" className="size-3.5" />
              弹窗建号 / 批量导入
            </button>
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

      {/* 与院级对称的清爽 2 标签切换 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="校级建制与授权功能切换"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          {(
            [
              [
                "colleges",
                `① 学院建制与院级授权（${data.colleges.length} 院）`,
              ],
              ["majors", `② 专业应急授权（${allMajors.length} 专业）`],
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
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">
            授权覆盖率{" "}
            <strong className="text-slate-900">
              {data.totals.grantCoveragePercent}%
            </strong>
          </span>
          <Link
            href="/admin/system-config"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
          >
            校级建号治理策略配置 →
          </Link>
        </div>
      </div>

      {/* Tab 1：学院建制与院级授权卡片看板 */}
      {grantsTab === "colleges" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.colleges.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              尚未建立学院，请点击右上角「新建学院」。
            </div>
          ) : (
            data.colleges.map((college) => {
              const vacant = college.managers.length === 0;
              return (
                <div
                  key={college.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-sky-300"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {college.name}
                      </h3>
                      <GrantStatusBadge
                        status={college.grantStatus}
                        expires={college.expires}
                        daysUntilExpiry={college.daysUntilExpiry}
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {college.majors.length} 个专业 · 院内教师{" "}
                      {college.staffIds.length} 人
                    </p>

                    <div
                      className={
                        "mt-3.5 rounded-xl px-3.5 py-2.5 text-xs " +
                        (vacant
                          ? "border border-amber-200 bg-amber-50/70 text-amber-800"
                          : "border border-slate-100 bg-slate-50/80 text-slate-700")
                      }
                    >
                      <div className="text-[11px] text-slate-500">
                        当前院级管理员
                      </div>
                      <div className="mt-0.5 font-bold">
                        {vacant
                          ? "尚未指派院级管理员"
                          : college.managers.map((m) => m.name).join("、")}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setGrantTarget({ kind: "college", college })
                      }
                      className="inline-flex h-8 flex-1 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                    >
                      配置院级授权
                    </button>
                    <Link
                      href="/admin/governance/organization"
                      className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      看下属专业 →
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Tab 2：全校专业应急授权卡片看板 + 审计记录 */}
      {grantsTab === "majors" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <select
                aria-label="按学院筛选专业授权"
                value={majorCollegeFilter}
                onChange={(e) => setMajorCollegeFilter(e.target.value)}
                className="h-8 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 outline-none focus:border-sky-500"
              >
                <option value="ALL">全部学院（{allMajors.length} 专业）</option>
                {data.colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}（{c.majors.length} 专业）
                  </option>
                ))}
              </select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={onlyVacant}
                  onChange={(e) => setOnlyVacant(e.target.checked)}
                  className="size-3.5 rounded accent-sky-700"
                />
                仅看空缺或临期（{vacantMajorCount}）
              </label>
            </div>
            <span className="text-xs text-slate-500">
              允许任课教师兼任专业管理员，变更将自动写入追溯日志。
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredMajors.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-400">
                当前筛选条件下暂无专业记录。
              </div>
            ) : (
              filteredMajors.map((major) => {
                const vacant = major.managers.length === 0;
                return (
                  <div
                    key={major.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-xs transition ${
                      vacant
                        ? "border-amber-200 bg-amber-50/35"
                        : "border-slate-200/90 bg-white hover:border-sky-300"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <strong className="truncate text-sm font-bold text-slate-900">
                          {major.name}
                        </strong>
                        <GrantStatusBadge
                          status={major.grantStatus}
                          expires={major.expires}
                          daysUntilExpiry={major.daysUntilExpiry}
                        />
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {major.collegeName} · {major.courseCount} 门课程
                      </p>
                      <p className="mt-2 text-xs text-slate-700">
                        专业管理员：
                        <strong
                          className={
                            vacant ? "text-amber-800" : "text-slate-900"
                          }
                        >
                          {vacant
                            ? "尚未指派"
                            : major.managers.map((m) => m.name).join("、")}
                        </strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGrantTarget({ kind: "major", major })}
                      className={`inline-flex h-8 w-full items-center justify-center rounded-lg text-xs font-semibold transition ${
                        vacant
                          ? "bg-sky-700 text-white hover:bg-sky-800"
                          : "border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                      }`}
                    >
                      {vacant ? "立即指派专业管理员" : "应急调整授权"}
                    </button>
                  </div>
                );
              })
            )}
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

      {/* 按需弹窗：分级建号与批量导入中心 */}
      {provisioningOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProvisioningOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <strong className="text-base font-bold text-slate-900">
                校级分级建号与批量导入
              </strong>
              <button
                type="button"
                onClick={() => setProvisioningOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                关闭
              </button>
            </div>
            <TieredAccountProvisioning
              mode="school"
              colleges={data.colleges.map((c) => ({ id: c.id, name: c.name }))}
              workspaces={allMajors.map((m) => ({
                id: m.id,
                name: m.name,
                collegeId: m.collegeId,
              }))}
              onProvisioned={() => {
                void reload();
              }}
            />
          </div>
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
  initialCollegeId,
}: {
  initial: SchoolGovernanceOverview;
  initialCollegeId?: string;
}) {
  const {
    data,
    allMajors,
    notice,
    setNotice,
    error,
    reload,
    selectedCycleName,
    refreshing,
  } = useSchoolGovernance(initial);
  const [filter, setFilter] = useState<"ALL" | ComplianceSeverity>("ALL");
  const [collegeFilter, setCollegeFilter] = useState(
    initial.colleges.find((c) => c.id === initialCollegeId)?.id ?? "ALL",
  );
  const [searchKeyword, setSearchKeyword] = useState("");
  const [nudgingId, setNudgingId] = useState<string | null>(null);
  const [target, setTarget] = useState<SchoolComplianceAnomaly | null>(null);
  const [tasks, setTasks] = useState<
    Record<string, { taskId: string; status: SupervisionStatus }>
  >({});
  const [taskError, setTaskError] = useState("");
  React.useEffect(() => {
    const controller = new AbortController();
    async function readTasks() {
      try {
        const res = await fetch("/api/accreditation/supervision?role=school", {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await res.json()) as {
          success: boolean;
          data?: BoardData;
          error?: string;
        };
        if (!res.ok || !payload.success || !payload.data)
          throw new Error(payload.error || "督办进度读取失败，请刷新重试");
        const next: typeof tasks = {};
        for (const task of payload.data.tasks) {
          if (task.anomalyId && !next[task.anomalyId])
            next[task.anomalyId] = { taskId: task.taskId, status: task.status };
        }
        if (!controller.signal.aborted) {
          setTasks(next);
          setTaskError("");
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setTaskError(e instanceof Error ? e.message : "无法获取督办进度");
      }
    }
    void readTasks();
    return () => controller.abort();
  }, [data.generatedAt]);
  const [nudgeError, setNudgeError] = useState("");
  const [drillMajor, setDrillMajor] = useState<SchoolMajorOverview | null>(
    null,
  );
  const [drillPointId, setDrillPointId] = useState<string | undefined>();
  const [grantTarget, setGrantTarget] = useState<GrantTarget | null>(null);

  const scopedAnomalies = useMemo(() => {
    const q = searchKeyword.trim().toLowerCase();
    return data.anomalies.filter((a) => {
      if (collegeFilter !== "ALL" && a.collegeId !== collegeFilter)
        return false;
      if (q) {
        const hay = [
          a.collegeName,
          a.majorName ?? "",
          a.pointId ?? "",
          a.courseName ?? "",
          a.title,
          a.detail,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.anomalies, collegeFilter, searchKeyword]);
  const visibleAnomalies = scopedAnomalies.filter(
    (a) => filter === "ALL" || filter === a.severity,
  );

  async function handleNudgeCollege(
    anom: SchoolComplianceAnomaly,
    form: FormData,
  ) {
    if (nudgingId) return;
    const reason = String(form.get("message") ?? "").trim();
    setNudgeError("");
    setNudgingId(anom.id);
    try {
      const res = await fetch("/api/admin/governance/nudge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collegeId: anom.collegeId,
          workspaceId: anom.workspaceId,
          cycleId: anom.cycleId,
          anomalyId: anom.id,
          dueDate: form.get("dueDate"),
          title: anom.title.slice(0, 200),
          message: reason,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        data?: { sentCount: number; taskId: string; status: SupervisionStatus };
      };
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "发送督办失败");
      }
      const task = json.data;
      setTasks((prev) => ({ ...prev, [anom.id]: task }));
      setTarget(null);
      setNotice(
        `已向「${anom.collegeName}${anom.majorName ? ` / ${anom.majorName}` : ""}」的 ${json.data?.sentCount ?? 1} 位院级管理员发送校级整改督办并写入全校评价审计。`,
      );
    } catch (e) {
      setNudgeError(e instanceof Error ? e.message : "下发督办失败");
    } finally {
      setNudgingId(null);
    }
  }

  const counts = {
    ALL: scopedAnomalies.length,
    BLOCKING: scopedAnomalies.filter((a) => a.severity === "BLOCKING").length,
    WARNING: scopedAnomalies.filter((a) => a.severity === "WARNING").length,
    GOVERNANCE: scopedAnomalies.filter((a) => a.severity === "GOVERNANCE")
      .length,
  };
  const missing = allMajors.filter(
    (m) =>
      !m.activeCycle &&
      (collegeFilter === "ALL" || m.collegeId === collegeFilter),
  );
  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="Training Plan Quality Gate"
        title="评价合规检查"
        description="按批次核查五步资料、映射与授权。已发布结果低于阈值时跟进改进，不改变发布状态。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={visibleAnomalies.length === 0}
              onClick={() => exportAnomaliesCsv(visibleAnomalies)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
            >
              <Download aria-hidden="true" className="size-3.5" />
              导出当前异常 CSV
            </button>
            <Link
              href="/admin/supervision"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              跟进督办
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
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
        error={taskError || error}
        onClearNotice={() => setNotice("")}
      />

      {target && (
        <AdminModal
          title="下发学院督办"
          open
          busy={!!nudgingId}
          onClose={() => setTarget(null)}
          description={[
            target.collegeName,
            target.majorName,
            target.cycleName,
          ].join(" · ")}
        >
          <form
            className="space-y-4 text-sm text-slate-700"
            onSubmit={(e) => {
              e.preventDefault();
              void handleNudgeCollege(target, new FormData(e.currentTarget));
            }}
          >
            <p className="font-semibold">{target.title}</p>
            <label className="block">
              整改期限
              <input
                required
                className="mt-1 block rounded-lg border p-2"
                type="date"
                min={chinaDate()}
                name="dueDate"
              />
            </label>
            <label className="block">
              整改要求
              <textarea
                className="mt-1 block w-full rounded-lg border p-2"
                required
                minLength={2}
                maxLength={1000}
                rows={4}
                name="message"
                defaultValue={target.detail.slice(0, 1000)}
              />
            </label>
            <p className="text-xs text-slate-500">
              通知在授权期内的院级管理员，由学院分派给专业。办理进度可在督办记录中查询。
            </p>
            {nudgeError && (
              <p role="alert" className="text-rose-700">
                {nudgeError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={!!nudgingId}
                onClick={() => setTarget(null)}
              >
                取消
              </button>
              <button
                className="rounded-lg bg-sky-700 px-4 py-2 text-white"
                disabled={!!nudgingId}
              >
                {nudgingId ? "发送中…" : "确认下发"}
              </button>
            </div>
          </form>
        </AdminModal>
      )}
      {missing.length > 0 && (
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
          {selectedCycleName} 未建批次（{missing.length}） ·{" "}
          {missing.map((m) => m.name).join("、")}，未纳入本次评价扫描。
        </div>
      )}
      {/* 多维筛选条：严重度胶囊 + 学院下拉 + 关键词搜索 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-xs">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
          {(
            [
              ["ALL", `全部 (${counts.ALL})`],
              ["BLOCKING", `阻断级 (${counts.BLOCKING})`],
              ["WARNING", `待核对与改进 (${counts.WARNING})`],
              ["GOVERNANCE", `授权预警 (${counts.GOVERNANCE})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                filter === key
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="按评价批次筛选"
            disabled={refreshing}
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs"
            value={selectedCycleName}
            onChange={(e) => {
              setFilter("ALL");
              void reload("已更新合规审查批次", e.target.value);
            }}
          >
            <option value="">各专业活跃批次</option>
            {data.availableCycleNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <select
            value={collegeFilter}
            onChange={(e) => setCollegeFilter(e.target.value)}
            aria-label="按学院筛选异常"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 focus:bg-white"
          >
            <option value="ALL">全部学院（{data.colleges.length}）</option>
            {data.colleges.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="搜索专业、指标点或课程…"
              className="w-52 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
            />
          </div>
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
                      ? "border-l-4 border-rose-200 border-l-rose-600 bg-rose-50/35"
                      : anom.severity === "WARNING"
                        ? "border-l-4 border-amber-200 border-l-amber-500 bg-amber-50/35"
                        : "border-l-4 border-sky-200 border-l-sky-600 bg-sky-50/35"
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
                          {anom.kind === "ATTAINMENT_BELOW_THRESHOLD"
                            ? "需改进"
                            : "待核对"}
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
                        {anom.cycleName}{" "}
                        {anom.step && "第 " + anom.step + " 步 · "}
                        {anom.sourceLabel}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-600">
                      {anom.detail}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {anom.severity === "GOVERNANCE" ? (
                      <>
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
                        <Link
                          href="/admin/governance/grants"
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          前往授权中心
                          <ArrowUpRight aria-hidden="true" className="size-3" />
                        </Link>
                      </>
                    ) : matchedMajor ? (
                      <>
                        {tasks[anom.id] ? (
                          <Link
                            className="rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800"
                            href={
                              "/admin/supervision?taskId=" +
                              encodeURIComponent(tasks[anom.id].taskId)
                            }
                          >
                            {statusText[tasks[anom.id].status]} · 查看督办
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={refreshing || !anom.cycleId}
                            onClick={() => {
                              setNudgeError("");
                              setTarget(anom);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
                          >
                            <Bell className="size-3" />
                            下发学院督办
                          </button>
                        )}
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
                          href={
                            "/admin/accreditation/approval?" +
                            new URLSearchParams({
                              workspaceId: matchedMajor.id,
                              cycleId: anom.cycleId ?? "",
                              step: String(anom.step ?? 4),
                              from: "compliance",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          查看对应步骤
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
