"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Download,
  Filter,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { AdminBackLink } from "@/components/dashboard/admin-back-link";
import {
  accreditationBack,
  schoolInspectionTabs,
} from "@/services/accreditation/navigation";
import type {
  SchoolAccreditationAuditItem,
  SchoolAccreditationAuditPayload,
} from "@/services/accreditation/school-audit";

const ACTION_LABELS: Record<string, string> = {
  emergencyIntervention: "校级应急干预",
  inspectStudent: "学生具名查阅",
  supervision: "督办跟进",
  nudge: "校级合规督办",
  decision: "历史方案审批",
  workflow: "报告流转",
  archive: "批次归档",
  archiveHistoricalCycle: "历史补录冻结",
  plan: "培养方案修订",
  finalizePlan: "历史方案送审/撤回",
  patchPoint: "指标点权重微调",
  reviewPoints: "评价数据核对",
  batchEqualizeZeroWeights: "0权重一键均分",
  mapping: "逐指标核定OBJ",
  syncCourseSyllabus: "教学大纲同步",
  patchCourseObj: "课程OBJ保存",
  patchCourseObjBatch: "课程OBJ批量入库",
  importScores: "批量导入成绩",
  review: "课程数据核对",
  verifyStudent: "特殊学籍核对",
  cooperate: "跨院协作申请",
  resolveCooperation: "跨院协作审批",
  managers: "专业授权",
  collegeManagers: "院级授权",
  cycle: "新建届次",
  export: "报告导出",
  remind: "教师催报",
  task: "改进分派",
  feedback: "改进反馈",
  accept: "改进验收",
  manual: "手工录入",
  binding: "正式台账绑定",
};

function exportAccreditationAuditCsv(items: SchoolAccreditationAuditItem[]) {
  const rows: string[][] = [
    [
      "时间",
      "风险等级",
      "操作类型",
      "所属学院",
      "专业",
      "批次",
      "送审版本",
      "办理环节",
      "操作人",
      "身份",
      "操作依据与说明",
    ],
    ...items.map((item) => [
      new Date(item.createdAt).toLocaleString("zh-CN"),
      item.isHighRisk ? "高敏操作" : "常规记录",
      ACTION_LABELS[item.action] ?? item.action,
      item.collegeName,
      item.majorName,
      item.cycleName ?? item.cycleId ?? "",
      item.reviewVersion ?? "",
      item.label ?? "",
      item.actorName,
      item.actorRole,
      item.reason,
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
  a.download = "全校专业评价追溯与审计清单.csv";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SchoolAccreditationAuditView({
  via,
  accreditationAudit,
  initialTab,
  initialFilters,
  systemAuditSlot,
  systemAuditTotal,
}: {
  via?: string;
  accreditationAudit: SchoolAccreditationAuditPayload;
  initialTab: "accreditation" | "system";
  initialFilters: {
    collegeId: string;
    cycleId: string;
    workspaceId: string;
    action: string;
    highRiskOnly: boolean;
    keyword: string;
  };
  systemAuditSlot: ReactNode;
  systemAuditTotal: number;
}) {
  const router = useRouter();
  const back = accreditationBack(
    "school",
    "audit",
    schoolInspectionTabs,
    new URLSearchParams(via ? { via } : {}),
  );
  const [tab, setTab] = useState<"accreditation" | "system">(initialTab);
  const [collegeId, setCollegeId] = useState(initialFilters.collegeId);
  const [workspaceId, setWorkspaceId] = useState(initialFilters.workspaceId);
  const [cycleId, setCycleId] = useState(initialFilters.cycleId);
  const [action, setAction] = useState(initialFilters.action);
  const [highRiskOnly, setHighRiskOnly] = useState(initialFilters.highRiskOnly);
  const [keyword, setKeyword] = useState(initialFilters.keyword);

  const scopedWorkspaces = useMemo(
    () =>
      collegeId
        ? accreditationAudit.workspaces.filter((w) => w.collegeId === collegeId)
        : accreditationAudit.workspaces,
    [accreditationAudit.workspaces, collegeId],
  );

  function auditQuery(next: {
    tab?: "accreditation" | "system";
    collegeId?: string;
    cycleId?: string;
    workspaceId?: string;
    action?: string;
    highRiskOnly?: boolean;
    keyword?: string;
    evalPage?: number;
  }) {
    const params = new URLSearchParams();
    if (via) params.set("via", via);
    const targetTab = next.tab ?? tab;
    if (targetTab === "system") params.set("tab", "system");
    const cId = next.collegeId !== undefined ? next.collegeId : collegeId;
    const wId = next.workspaceId !== undefined ? next.workspaceId : workspaceId;
    const act = next.action !== undefined ? next.action : action;
    const hr =
      next.highRiskOnly !== undefined ? next.highRiskOnly : highRiskOnly;
    const kw = next.keyword !== undefined ? next.keyword : keyword;
    if (cId) params.set("collegeId", cId);
    if (next.cycleId ?? cycleId) params.set("cycleId", next.cycleId ?? cycleId);
    if (wId) params.set("workspaceId", wId);
    if (act) params.set("evalAction", act);
    if (hr) params.set("highRisk", "1");
    if (kw.trim()) params.set("evalKeyword", kw.trim());
    if (next.evalPage && next.evalPage > 1) {
      params.set("evalPage", String(next.evalPage));
    }
    return params.toString();
  }

  function pushAuditQuery(next: Parameters<typeof auditQuery>[0]) {
    const qs = auditQuery(next);
    router.push(qs ? `/admin/audit-logs?${qs}` : "/admin/audit-logs");
  }

  return (
    <section className="space-y-6">
      <PageHeader
        eyebrow="School-Wide Accreditation & Platform Audit"
        title="评价追溯与审计"
        description="全校专业评价全生命周期不可篡改留痕（方案修订、权重调整、院级审批、应急干预、具名查阅与合规督办），兼顾平台账号配置审计。"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {tab === "accreditation" && (
              <button
                type="button"
                disabled={accreditationAudit.items.length === 0}
                onClick={() =>
                  exportAccreditationAuditCsv(accreditationAudit.items)
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
              >
                <Download aria-hidden="true" className="size-3.5" />
                导出当前取证 CSV
              </button>
            )}
            {back && <AdminBackLink {...back} />}
          </div>
        }
      />

      {/* 双视图切换：默认展示「全校专业评价追溯」，右侧承接「平台账号与系统配置审计」 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="审计视图切换"
          className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "accreditation"}
            onClick={() => {
              setTab("accreditation");
              pushAuditQuery({ tab: "accreditation" });
            }}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (tab === "accreditation"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <ScrollText className="size-3.5" />① 全校专业评价追溯
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-700 tabular-nums">
              {accreditationAudit.summary.totalAll}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "system"}
            onClick={() => {
              setTab("system");
              pushAuditQuery({ tab: "system" });
            }}
            className={
              "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition " +
              (tab === "system"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900")
            }
          >
            <ShieldCheck className="size-3.5" />② 平台账号与配置审计
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-600 tabular-nums">
              {systemAuditTotal}
            </span>
          </button>
        </div>
      </div>

      {tab === "accreditation" ? (
        <div className="space-y-5">
          {/* 顶部 4 项审计统计 KPI */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="text-xs font-semibold text-slate-500">
                全校评价审计总记录
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-slate-900 tabular-nums">
                {accreditationAudit.summary.totalAll}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                <EvaluationBadge status="只读" compact>
                  只读防篡改
                </EvaluationBadge>
                覆盖全校全部专业与届次
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="text-xs font-semibold text-slate-500">
                高敏审批与结构变更
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-amber-700 tabular-nums">
                {accreditationAudit.summary.highRiskTotal}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                含报告审核、发布、归档、授权变更及历史方案审批
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="text-xs font-semibold text-slate-500">
                应急干预与具名查阅
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-rose-700 tabular-nums">
                {accreditationAudit.summary.emergencyTotal}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                校级应急解锁与脱敏学生具名核验留痕
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <div className="text-xs font-semibold text-slate-500">
                今日新增留痕
              </div>
              <div className="mt-1.5 text-2xl font-extrabold text-sky-700 tabular-nums">
                {accreditationAudit.summary.todayTotal}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                实时记录每一次审核与数据变动
              </p>
            </div>
          </div>

          {/* 多维筛选条 */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              pushAuditQuery({ evalPage: 1 });
            }}
            className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs"
          >
            <Filter className="size-4 text-slate-400" />
            <select
              value={collegeId}
              onChange={(e) => {
                const nextCollege = e.target.value;
                setCollegeId(nextCollege);
                setCycleId("");
                setWorkspaceId("");
                pushAuditQuery({
                  collegeId: nextCollege,
                  workspaceId: "",
                  cycleId: "",
                  evalPage: 1,
                });
              }}
              aria-label="按学院筛选"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 focus:bg-white"
            >
              <option value="">全部学院</option>
              {accreditationAudit.colleges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={workspaceId}
              onChange={(e) => {
                const nextWs = e.target.value;
                setCycleId("");
                setWorkspaceId(nextWs);
                pushAuditQuery({
                  cycleId: "",
                  workspaceId: nextWs,
                  evalPage: 1,
                });
              }}
              aria-label="按专业筛选"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 focus:bg-white"
            >
              <option value="">全部专业</option>
              {scopedWorkspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>

            <select
              aria-label="按评价批次筛选"
              value={cycleId}
              disabled={!workspaceId}
              onChange={(e) => {
                setCycleId(e.target.value);
                pushAuditQuery({ cycleId: e.target.value, evalPage: 1 });
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-60"
            >
              <option value="">
                {workspaceId ? "全部批次" : "先选择专业"}
              </option>
              {accreditationAudit.cycles
                .filter((c) => c.workspaceId === workspaceId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>

            <select
              value={action}
              onChange={(e) => {
                const nextAct = e.target.value;
                setAction(nextAct);
                pushAuditQuery({ action: nextAct, evalPage: 1 });
              }}
              aria-label="按操作类型筛选"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-sky-500 focus:bg-white"
            >
              <option value="">全部操作类型</option>
              {Object.entries(ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-1.5 text-xs font-semibold text-rose-800">
              <input
                type="checkbox"
                checked={highRiskOnly}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setHighRiskOnly(checked);
                  pushAuditQuery({ highRiskOnly: checked, evalPage: 1 });
                }}
              />
              仅看高敏操作
            </label>

            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索操作依据、专业或学院…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>

            <button
              type="submit"
              className="rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
            >
              检索
            </button>
          </form>

          {/* 审计日志明细表 */}
          <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 text-xs text-slate-500">
              <span>
                共匹配{" "}
                <strong className="text-slate-900">
                  {accreditationAudit.total}
                </strong>{" "}
                条全校专业评价追溯记录
              </span>
              <span className="tabular-nums">
                第 {accreditationAudit.page} / {accreditationAudit.totalPages}{" "}
                页
              </span>
            </div>
            {accreditationAudit.items.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                当前筛选条件下暂无专业评价审计记录。
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">时间</th>
                      <th className="px-4 py-2.5 font-semibold">操作类型</th>
                      <th className="px-4 py-2.5 font-semibold">学院 / 专业</th>
                      <th className="px-4 py-2.5 font-semibold">操作人</th>
                      <th className="px-4 py-2.5 font-semibold">
                        修订依据与说明
                      </th>
                      <th className="px-4 py-2.5 text-right font-semibold">
                        穿透核查
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accreditationAudit.items.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap text-slate-500 tabular-nums">
                          {new Date(item.createdAt).toLocaleString("zh-CN")}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={
                              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                              (item.action === "emergencyIntervention" ||
                              item.action === "inspectStudent"
                                ? "bg-rose-100 text-rose-800"
                                : item.isHighRisk
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-sky-50 text-sky-800")
                            }
                          >
                            {item.isHighRisk && (
                              <ShieldAlert className="size-3" />
                            )}
                            {ACTION_LABELS[item.action] ?? item.action}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {item.majorName}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {item.collegeName} ·{" "}
                            {item.cycleName ?? item.cycleId ?? "未关联批次"}
                            {item.reviewVersion && " · V" + item.reviewVersion}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {item.actorName}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {item.actorRole}
                          </div>
                        </td>
                        <td className="max-w-md px-4 py-3 leading-5 text-slate-700">
                          {item.label && <b className="block">{item.label}</b>}
                          {item.reason}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {item.cycleId && item.cycleName ? (
                            <Link
                              href={{
                                pathname: "/admin/accreditation/approval",
                                query: {
                                  workspaceId: item.workspaceId,
                                  cycleId: item.cycleId,
                                  from: "audit",
                                  auditFilters: auditQuery({
                                    evalPage: accreditationAudit.page,
                                  }),
                                },
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                            >
                              穿透核查
                              <ArrowUpRight className="size-3" />
                            </Link>
                          ) : (
                            <span className="text-slate-500">仅审计记录</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {accreditationAudit.totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3 text-xs">
                <button
                  type="button"
                  disabled={accreditationAudit.page <= 1}
                  onClick={() =>
                    pushAuditQuery({ evalPage: accreditationAudit.page - 1 })
                  }
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  上一页
                </button>
                <button
                  type="button"
                  disabled={
                    accreditationAudit.page >= accreditationAudit.totalPages
                  }
                  onClick={() =>
                    pushAuditQuery({ evalPage: accreditationAudit.page + 1 })
                  }
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  下一页
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">{systemAuditSlot}</div>
      )}
    </section>
  );
}
