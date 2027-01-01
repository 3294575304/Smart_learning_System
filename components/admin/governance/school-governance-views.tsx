"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";

import {
  ArrowUpRight,
  Bell,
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
import {useSearchParams} from "next/navigation";
import React, { useCallback, useMemo, useState } from "react";
import {
  chinaDate,
  statusText,
  type BoardData,
  type SupervisionStatus,
} from "@/services/accreditation/supervision";
import { AdminModal } from "@/components/ui/admin-modal";
import { TieredAccountProvisioning } from "@/components/accreditation/tiered-account-provisioning";
import { AdminDashboard } from "@/components/admin/dashboard/admin-dashboard";
import {
  CreateCollegeModal,
  CreateMajorModal,
  GovernanceGrantModal,
  type GrantTarget,
} from "@/components/admin/governance/governance-action-modals";
import { SchoolScopeBoard } from "./school-scope-board";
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
  review: "课程数据核对",
  decision: "历史方案审批",
  workflow: "报告流转",
  importScores: "批量导入",
  task: "改进分派",
  feedback: "改进反馈",
  accept: "验收",
  manual: "手工录入",
  managers: "专业授权",
  archive: "批次归档",
  export: "报告导出",
  plan: "方案修订",
  binding: "正式结果绑定",
  cycle: "新建批次",
};

function useSchoolGovernance(initial: SchoolGovernanceOverview, live = false) {
  const [data, setData] = useState<SchoolGovernanceOverview>(initial);
  const latestRequest = React.useRef(0);
  const [selectedCycleName, setSelectedCycleName] = useState<string>(
    initial.selectedCycleName ?? "",
  );
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(
    async (successMessage?: string, overrideCycleName?: string, background=false) => {
      const requestId = ++latestRequest.current;
      const targetCycle =
        overrideCycleName !== undefined ? overrideCycleName : selectedCycleName;
      if(!background){setRefreshing(true); setError("");}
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
        if(background)setError("");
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

  // Only a wake-up is streamed. Read the latest authorised projection for the selected scope.
  React.useEffect(()=>{
    if(!live || refreshing)return;
    let disposed=false, pending=false, queued=false;
    let timer:number | undefined;
    async function sync(){
      if(disposed||document.hidden)return;
      if(pending){queued=true;return}
      pending=true;
      await reload(undefined,undefined,true);
      pending=false;
      if(queued){queued=false;schedule()}
    }
    function schedule(){
      window.clearTimeout(timer);
      timer=window.setTimeout(()=>void sync(),180);
    }
    const channel=typeof EventSource==="function"?new EventSource("/api/accreditation/progress?scope=school"):null;
    if(channel)channel.onmessage=schedule;
    const poll=window.setInterval(()=>void sync(),15000);
    window.addEventListener("focus",schedule);
    document.addEventListener("visibilitychange",schedule);
    return ()=>{
      disposed=true;
      channel?.close();
      window.clearTimeout(timer);
      window.clearInterval(poll);
      window.removeEventListener("focus",schedule);
      document.removeEventListener("visibilitychange",schedule);
    };
  },[live,refreshing,reload]);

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
  initialCollege = "ALL",
}: {
  initial: SchoolGovernanceOverview;
  initialCollege?: string;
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
  } = useSchoolGovernance(initial,true);
  const [perspective, setPerspective] = useState<"obe" | "ops">("obe");
  const [collegeFilter, setCollegeFilter] = useState<string>(
    initial.colleges.some((c) => c.id === initialCollege)
      ? initialCollege
      : "ALL",
  );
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
  const visibleAnomalies = useMemo(
    () =>
      collegeFilter === "ALL"
        ? data.anomalies
        : data.anomalies.filter((a) => a.collegeId === collegeFilter),
    [collegeFilter, data.anomalies],
  );
  const openMajorDrill = (major: SchoolMajorOverview, pointId?: string) => {
    setDrillPointId(pointId);
    setDrillMajor(major);
  };

  const focused = collegeFilter !== "ALL" ? visibleColleges[0] : undefined;
  return (
    <section className="space-y-6">
      <PageHeader
        title="校级驾驶舱"
        description={
          perspective === "obe"
            ? [
                selectedCycleName || "各专业最新活跃批次（跨批次）",
                focused?.name || "全校 " + visibleColleges.length + " 个学院",
                visibleColleges.reduce((n, c) => n + c.majors.length, 0) +
                  " 个专业",
              ].join(" · ")
            : "查看平台教学运行情况。"
        }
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
                <select
                  aria-label="按学院筛选全校驾驶舱"
                  value={collegeFilter}
                  onChange={(e) => setCollegeFilter(e.target.value)}
                  className="h-9 max-w-48 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-sky-500"
                >
                  <option value="ALL">全部学院</option>
                  {data.colleges.map((c) => (
                    <option value={c.id} key={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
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
                    className="h-9 max-w-48 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 disabled:opacity-50"
                  >
                    <option value="">各专业最新活跃批次</option>
                    {data.availableCycleNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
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
        <SchoolScopeBoard
          colleges={visibleColleges}
          anomalies={visibleAnomalies}
          batch={selectedCycleName}
          collegeId={collegeFilter}
          onCollege={setCollegeFilter}
          onOpen={openMajorDrill}
          onGrant={setGrantTarget}
        />
      )}

      <MajorDrilldownDrawer
        origin={{
          from: "cockpit",
          scopeBatch: selectedCycleName,
          scopeCollege: collegeFilter,
        }}
        major={allMajors.find(m=>m.id===drillMajor?.id)??null}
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
  back,
}: {
  initial: SchoolGovernanceOverview;
  back?: { href: string; label: string };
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
            {back && <AdminBackLink {...back} />}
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
                      href={`/admin/accreditation/home?workspaceId=${encodeURIComponent(selectedMajor.id)}&from=organization`}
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
                          {c.name} · {c.version}
                        </span>
                        <span className="inline-flex flex-wrap items-center gap-2 text-slate-600 tabular-nums">
                          {c.phase === "历史补录"
                            ? "仅保留历史汇总"
                            : c.totalCourses
                          ? `课程数据已收集 ${c.receivedCourses} / ${c.totalCourses} 门`
                              : "暂无支撑课程"}
                          {c.totalCourses > c.receivedCourses && ` · 待补齐 ${c.totalCourses - c.receivedCourses} 门`}
                          {c.returnedCourses > 0 && ` · 需补正 ${c.returnedCourses} 门`}
                          <EvaluationBadge
                            status={c.reviewProgress ?? c.steps.reviewStage}
                            compact
                          />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

            {!!(selectedMajor.blockingAnomalyCount||selectedMajor.warningAnomalyCount)&&<div
              className={`rounded-xl border p-4 text-xs ${
                selectedMajor.blockingAnomalyCount > 0
                      ? "border-rose-200 bg-rose-50/60 text-rose-900"
                  : "border-sky-200 bg-sky-50/60 text-sky-900"
                  }`}
                >
                  <p className="flex flex-wrap items-center gap-2 font-bold">
                    培养方案合规摘要
                    <EvaluationBadge
                      status={selectedMajor.planStatus}
                      compact
                    />
                  </p>
                  <p className="mt-1 leading-5">
                    {selectedMajor.blockingAnomalyCount > 0
                      ? `有 ${selectedMajor.blockingAnomalyCount} 项需在发布前处理，另有 ${selectedMajor.warningAnomalyCount} 项提醒。`
                      : `材料与改进提醒 ${selectedMajor.warningAnomalyCount} 项`}
                  </p>
                </div>}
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
        origin={{ from: "organization" }}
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
  back,
}: {
  initial: SchoolGovernanceOverview;
  back?: { href: string; label: string };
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
              href="/admin/governance/organization?from=grants"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              学院与专业架构
            </Link>
            {back && <AdminBackLink {...back} />}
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
            href="/admin/system-config?from=grants"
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
                      href="/admin/governance/organization?from=grants"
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
  back,
}: {
  initial: SchoolGovernanceOverview;
  initialCollegeId?: string;
  back?: { href: string; label: string };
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
  } = useSchoolGovernance(initial,true);
  const query=useSearchParams();
  const savedFilter=query?.get("scopeFilter");
  const [filter, setFilter] = useState<"ALL" | ComplianceSeverity>(
    savedFilter==="BLOCKING"||savedFilter==="WARNING"||savedFilter==="GOVERNANCE"?savedFilter:"ALL");
  const [collegeFilter, setCollegeFilter] = useState(
    initial.colleges.find((c) => c.id === initialCollegeId)?.id ?? "ALL",
  );
  const [searchKeyword, setSearchKeyword] = useState(query?.get("scopeQuery")??"");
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
  const excluded = allMajors.filter(
    (m) =>
      !m.activeCycle &&
      (collegeFilter === "ALL" || m.collegeId === collegeFilter),
  );
  const missing = excluded.filter(m => !m.ambiguousBatch);
  const ambiguous = excluded.filter(m => m.ambiguousBatch);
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
              href={{
                pathname: "/admin/supervision",
                query: {
                  from: "compliance",
                  cycleName: selectedCycleName,
                  collegeId: collegeFilter,
                },
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              跟进督办
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
            {back && <AdminBackLink {...back} />}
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
      {excluded.length > 0 && (
        <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
          <p>{selectedCycleName} 以下专业未纳入本次评价检查</p>
          {missing.length > 0 && <p>未建批次（{missing.length}） · {missing.map(m => m.name).join("、")}</p>}
          {ambiguous.length > 0 && <p>同名待匹配（{ambiguous.length}） · {ambiguous.map(m => m.name).join("、")}</p>}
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
                        <EvaluationBadge
                          status={
                            anom.kind === "OPTIONAL_MATERIALS" || anom.kind==="SYLLABUS_MISSING"
                              ? "仅提示"
                              : anom.kind === "ATTAINMENT_BELOW_THRESHOLD"
                                ? "需改进"
                                : "待核对"
                          }
                          compact
                        />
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
                          href={{
                            pathname: "/admin/governance/grants",
                            query: {
                              from: "compliance",
                              cycleName: selectedCycleName,
                              collegeId: collegeFilter,
                            },
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          前往授权中心
                          <ArrowUpRight aria-hidden="true" className="size-3" />
                        </Link>
                      </>
                    ) : matchedMajor ? (
                      <>
                        {anom.kind === "OPTIONAL_MATERIALS" ? null : tasks[
                            anom.id
                          ] ? (
                          <Link
                            className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-50"
                            href={{
                              pathname: "/admin/supervision",
                              query: {
                                taskId: tasks[anom.id].taskId,
                                from: "compliance",
                                cycleName: selectedCycleName,
                                collegeId: collegeFilter,
                              },
                            }}
                          >
                            <EvaluationBadge
                              status={statusText[tasks[anom.id].status]}
                              compact
                            />{" "}
                            查看督办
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
                          {anom.pointId?"定位指标点":"查看专业明细"}
                        </button>
                        <Link
                          href={
                            "/admin/accreditation/approval?" +
                            new URLSearchParams({
                              workspaceId: matchedMajor.id,
                              cycleId: anom.cycleId ?? "",
                              step: String(anom.step ?? 4),
                              ...(anom.courseName?{course:anom.courseName}:{}),
                              ...(anom.pointId?{pointId:anom.pointId}:{}),
                              scopeFilter:filter,scopeQuery:searchKeyword,
                              from: "compliance",
                              scopeBatch: selectedCycleName,
                              scopeCollege: collegeFilter,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {anom.courseName?"查看对应课程":anom.pointId?"核查对应指标":"查看对应步骤"}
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
        origin={{
          from: "compliance",
          scopeBatch: selectedCycleName,
          scopeCollege: collegeFilter,
        }}
        major={allMajors.find(m=>m.id===drillMajor?.id)??null}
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
