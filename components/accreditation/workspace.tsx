"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AiEvaluationWizard } from "./ai-evaluation-wizard";
import { AttainmentVisualizations } from "./attainment-visualizations";
import { CourseObjectivesTable } from "./course-objectives-table";
import { EvaluationReportBoard } from "./evaluation-report-board";
import { InstancesBoard } from "./instances-board";
import { PlanVersionHub } from "./plan-version-hub";
import { PointsGroupedView } from "./points-grouped-view";
import { TieredAccountProvisioning } from "./tiered-account-provisioning";
import { Workflow } from "./workflow";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpenCheck,
  Building2,
  GraduationCap,
  Network,
  ShieldCheck,
  Download,
  Plus,
  X,
  RefreshCw,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { readAccreditation } from "@/services/accreditation/service";
import {
  courseSourceChanged,
  planSchema,
  type Plan,
} from "@/services/accreditation/schemas";

type Payload = Awaited<ReturnType<typeof readAccreditation>>;
const actionLabels: Record<string, string> = {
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
  archive: "归档",
  export: "导出",
  plan: "培养方案修订",
  finalizePlan: "培养方案定版",
  syncCourseSyllabus: "教学大纲关联与教师端同步",
  patchPoint: "观测点权重局部修订",
  patchCourseObj: "单课 OBJ 增量保存",
  patchCourseObjBatch: "批量合并保存课程 OBJ",
  binding: "正式结果绑定",
  cycle: "新建批次",
};
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  button + " !border-sky-700 !bg-sky-700 !text-white hover:!bg-sky-800";
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const value = (n: number | null | undefined) =>
  n == null ? "待完成" : n.toFixed(4);
function saveFile(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AccreditationWorkspace({
  preview,
  initialTab = "instances",
}: {
  preview?: (
    cycleId: string,
    input?: Record<string, unknown>,
  ) => Promise<Response>;
  initialTab?: string;
}) {
  const apiBase = "/api/accreditation";
  const [data, setData] = useState<Payload | null>(null);
  const [selected, setSelected] = useState("");
  const [cycleId, setCycleId] = useState("");
  const [tab, setTab] = useState(initialTab);
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawStepParam = Number(searchParams.get("step"));
  const wizardStepFromUrl: 1 | 2 | 3 | 4 =
    rawStepParam === 2 || rawStepParam === 3 || rawStepParam === 4
      ? rawStepParam
      : 1;
  const fromWizardStep: 1 | 2 | 3 | 4 | null =
    searchParams.get("from") === "wizard" ? wizardStepFromUrl : null;
  const planSubTabFromUrl: "versions" | "syllabus" =
    searchParams.get("subTab") === "syllabus" ? "syllabus" : "versions";
  const WIZARD_STEP_TITLES: Record<1 | 2 | 3 | 4, string> = {
    1: "上传培养方案",
    2: "核对权重并定版",
    3: "导入课程 OBJ",
    4: "达成预览与报告",
  };
  function navigateTab(
    section: string,
    id = selected,
    batch = cycleId,
    extraParams?: Record<string, string | undefined>,
  ) {
    if (preview) {
      setTab(section);
      if (batch !== cycleId) void load(id, batch);
      return;
    }
    const url = new URL(window.location.href);
    url.pathname = url.pathname.replace(
      /\/accreditation(?:\/[^/]*)?$/,
      "/accreditation/" + section,
    );
    if (id) url.searchParams.set("workspaceId", id);
    if (batch) url.searchParams.set("cycleId", batch);
    else url.searchParams.delete("cycleId");
    url.searchParams.delete("from");
    url.searchParams.delete("step");
    url.searchParams.delete("subTab");
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        if (v) url.searchParams.set(k, v);
      }
    }
    router.push(url.pathname + url.search);
  }
  const [resultCourse, setResultCourse] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Plan | null>(null);
  const [courseEdit, setCourseEdit] = useState("");
  const [reason, setReason] = useState("");
  const [template, setTemplate] = useState("");
  const [majorName, setMajorName] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [until, setUntil] = useState("");
  const [grantIds, setGrantIds] = useState<string[]>([]);
  const latest = useRef(0);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    async (id: string, cycle: string) => {
      const requestId = ++latest.current;
      setLoading(true);
      try {
        const query = new URLSearchParams();
        if (id) query.set("workspaceId", id);
        if (cycle) query.set("cycleId", cycle);
        const response = preview
          ? await preview(cycle)
          : await fetch(apiBase + "?" + query, {
              cache: "no-store",
            });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw Error(result.error || "读取失败");
        if (requestId !== latest.current) return;
        const next = result.data as Payload;
        setData(next);
        setError("");
        if (next.workspace) {
          setSelected(next.workspace.id);
          if (!preview) {
            const url = new URL(window.location.href);
            url.searchParams.set("workspaceId", next.workspace.id);
            url.searchParams.set("cycleId", next.workspace.cycleId);
            window.history.replaceState(null, "", url);
          }
          setCycleId(next.workspace.cycleId);
          setGrantIds(next.workspace.managerIds);
          setUntil(next.workspace.expires ?? "");
        }
        setCollegeId((prev) => prev || next.colleges[0]?.id || "");
      } catch (e) {
        if (requestId === latest.current)
          setError(e instanceof Error ? e.message : "无法连接系统");
      } finally {
        if (requestId === latest.current) setLoading(false);
      }
    },
    [preview],
  );
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    void load(query.get("workspaceId") ?? "", query.get("cycleId") ?? "");
  }, [load]);
  const workspace = data?.workspace,
    state = workspace?.state;
  const cycle = state?.cycles.find((c) => c.id === workspace?.cycleId),
    report = workspace?.report;
  const manager = workspace?.manager ?? false;
  async function mutate(
    input: Record<string, unknown>,
    onExport?: (
      report: Report & {
        scores?: Record<string, Record<string, number | null>>;
        statuses?: Record<string, string>;
      },
    ) => void,
  ) {
    if (busy || loading) return false;
    if (
      (input.action === "collegeManagers" || input.action === "managers") &&
      !(await adminConfirm({
        title: "替换管理员授权名单",
        message: "确认替换当前管理员授权名单？移除的账号将失去对应管理权限。",
        confirmLabel: "确认替换",
        tone: "warning",
      }))
    )
      return false;
    if (
      input.action === "plan" &&
      state &&
      draft &&
      state.cycles.some((c) =>
        state.courses.some((old) => {
          if (!c.submitted[old.name] && !c.bindings[old.name]) return false;
          const next = draft.courses.find((x) => x.name === old.name);
          return courseSourceChanged(old, next);
        }),
      ) &&
      !(await adminConfirm({
        title: "变更方案源课程提示",
        message:
          "变更任课教师、关联课程或课程目标会清除受影响课程在所有未归档批次中的报送和绑定，确认保存？",
        confirmLabel: "确认保存",
        tone: "warning",
      }))
    )
      return false;
    setBusy(true);
    setNotice("");
    try {
      const body = {
        workspaceId: workspace?.id,
        revision: workspace?.revision,
        ...input,
      };
      const response = preview
        ? await preview(cycleId, body)
        : await fetch(apiBase, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw Error(result.error || "保存失败");
      if (input.action === "export" && onExport) onExport(result.data.report);
      if (input.action === "college") {
        setCollegeId(result.data.id);
      }
      if (input.action === "workspace") {
        setMajorName("");
        setTemplate("");
      }
      if (!preview && input.action === "workspace" && tab !== "permissions") {
        navigateTab("permissions", result.data.id, "");
        return true;
      }
      const id = input.action === "workspace" ? result.data.id : selected;
      await load(id, input.action === "workspace" ? "" : cycleId);
      setDraft(null);
      setNotice(
        input.action === "export" ? "文件已导出，操作已记录。" : "已保存。",
      );
      return true;
    } catch (e) {
      setNotice("操作失败：" + (e instanceof Error ? e.message : "请重试"));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function edit(course = "") {
    if (!state) return;
    setDraft(planSchema.parse(structuredClone(state)));
    setCourseEdit(course);
    setNotice("");
    setReason("");
  }
  function updateDraft(fn: (plan: Plan) => void) {
    setDraft((old) => {
      if (!old) return old;
      const next = structuredClone(old);
      fn(next);
      return next;
    });
  }
  async function exportReport() {
    if (!report || !state || !cycle) return;
    await mutate(
      {
        action: "export",
        cycleId: cycle.id,
        reason: "导出毕业要求评价报告",
        format: "report",
      },
      (report) => {
        const rows: (string | number | null)[][] = [
          ["专业", state.name, "批次", cycle.name],
          [
            "状态",
            cycle.locked
              ? "已归档"
              : cycle.phase === "已发布"
                ? "已发布"
                : report.ready
                  ? "试算，未经发布"
                  : "未完成，不可作为正式结果",
          ],
          ["版本", state.version, "阈值", state.threshold],
          ["毕业要求", "名称", "达成度", "最低观测点"],
        ];
        report.requirements.forEach((r) =>
          rows.push([r.id, r.name, r.value, r.minimum.join("、")]),
        );
        rows.push([], ["观测点", "达成度", "未完成原因"]);
        report.points.forEach((p) =>
          rows.push([p.id, p.value, p.issues.join("；")]),
        );
        rows.push(
          [],
          [
            "指标点",
            "课程",
            "强度",
            "课程权重",
            "目标",
            "目标分配",
            "占指标比重",
            "目标达成度",
            "贡献值",
            "复核状态",
          ],
        );
        for (const p of state.points)
          for (const t of p.supports)
            for (const g of t.goals) {
              const a = (report.scores ?? cycle.scores)[t.course]?.[g.id];
              rows.push([
                p.id,
                t.course,
                t.level ?? "",
                t.weight,
                g.id,
                g.weight,
                t.weight * g.weight,
                a ?? null,
                a == null ? null : a * t.weight * g.weight,
                (report.statuses ?? workspace?.statuses)?.[t.course] ?? "",
              ]);
            }
        saveFile(
          state.name + "-" + cycle.name + ".csv",
          rows
            .map((r) =>
              r
                .map((x) => {
                  const text = String(x ?? "");
                  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
                  return '"' + safe.replaceAll('"', '""') + '"';
                })
                .join(","),
            )
            .join("\r\n"),
          "text/csv;charset=utf-8",
        );
      },
    );
  }
  if (!data)
    return (
      <div className={card}>
        <p className="text-sm text-slate-500">
          {error || "正在读取工程教育认证工作区…"}
        </p>
        {error && (
          <button className={button} onClick={() => void load("", "")}>
            重新加载
          </button>
        )}
      </div>
    );
  const isSchoolAdmin = data.user.role === "ADMIN";
  const isCollegeAdmin =
    !isSchoolAdmin &&
    Boolean(
      workspace?.collegeManager || (!workspace && data.colleges.length > 0),
    );
  const isMajorAdmin = !isSchoolAdmin && !isCollegeAdmin && manager;

  const tabs: [string, string][] = manager
    ? isCollegeAdmin
      ? [
          ...(preview ? [] : ([["home", "院级评价驾驶舱"]] as [string, string][])),
          ["permissions", "本院专业与授权"],
          ["plan", "培养方案审核"],
          ["overview", "达成度审核发布"],
          ["improvement", "本院持续改进督办"],
          ["audit", "本院审计与追溯"],
        ]
      : [
          ...(preview
            ? []
            : [
                [
                  "home",
                  isSchoolAdmin ? "单专业概览" : "专业总览",
                ] as [string, string],
              ]),
          ...(isSchoolAdmin
            ? ([
                ["plan", "培养方案与大纲"],
                ["points", "指标点管理"],
                ["instances", "专业实例"],
                ["courses", "课程目标达成数据"],
                ["overview", "毕业要求达成度"],
                ["improvement", "毕业要求评价报告"],
                ["audit", "评价记录与追溯"],
              ] as [string, string][])
            : ([
                ["wizard", "AI 评价向导"],
                ["plan", "培养方案与大纲"],
                ["points", "指标点管理"],
                ["instances", "专业实例"],
                ["courses", "课程目标达成数据"],
                ["overview", "毕业要求达成度"],
                ["improvement", "毕业要求评价报告"],
                ["audit", "评价记录与追溯"],
              ] as [string, string][])),
        ]
    : [
        ["courses", "课程目标达成数据"],
        ...(isCollegeAdmin
          ? ([["permissions", "本院专业与授权"]] as [string, string][])
          : []),
      ];
  const currentTab =
    !workspace && isCollegeAdmin
      ? "permissions"
      : !workspace && isSchoolAdmin
        ? "permissions"
        : tabs.some((t) => t[0] === tab)
          ? tab
          : isSchoolAdmin && tab === "permissions"
            ? "permissions"
            : tabs[0][0];
  const currentTabTitle =
    tabs.find((t) => t[0] === currentTab)?.[1] ??
    (currentTab === "permissions" ? "组织与授权引导" : "工程教育认证");
  // 院级/专业管理员左侧边栏已展示完整功能菜单，正文不再重复堆叠第二排横向 Tab。
  const showInlineTabs = preview || isSchoolAdmin;
  const roleBadgeText = isSchoolAdmin
    ? "校级监管穿透"
    : isCollegeAdmin
      ? "院级管理员"
      : isMajorAdmin
        ? "专业管理员"
        : "任课教师";
  return (
    <div className="accreditation-workspace w-full min-w-0 space-y-5">
      <PageHeader
        eyebrow={
          isSchoolAdmin
            ? "校级监管 · 单专业穿透工作区"
            : isCollegeAdmin
              ? "院级评价管理端"
              : "专业评价管理端"
        }
        title={currentTabTitle}
        description={
          isSchoolAdmin
            ? "以校级只读/监管穿透视角查看单专业评价进度、培养方案与达成度明细；全校建制与分级授权请在校级治理模块操作。"
            : isCollegeAdmin
              ? "统管本院专业建设、专业管理员授权、培养方案审核与达成度报告发布归档。"
              : "按专业和年级组织评价，维护培养方案与课程目标映射，汇总课程达成度结果。"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={button}
              disabled={busy || loading}
              onClick={() => void load(selected, cycleId)}
            >
              <RefreshCw size={16} />
              {loading ? "正在读取…" : "刷新正式结果"}
            </button>
            {manager && (
              <button
                className={button}
                disabled={busy || loading}
                onClick={exportReport}
              >
                <Download size={16} />
                导出报告
              </button>
            )}
            {isSchoolAdmin && !preview && (
              <Link href="/admin" className={button}>
                <ArrowLeft size={16} />
                返回校级驾驶舱
              </Link>
            )}
          </div>
        }
      />
      {isSchoolAdmin && !preview && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200/80 bg-sky-50/70 px-4 py-3 text-xs text-sky-900">
          <div className="flex items-center gap-2">
            <Building2 aria-hidden="true" className="size-4 shrink-0 text-sky-700" />
            <span>
              当前处于<strong>校级单专业穿透视角</strong>
              。学院新建、院级授权与全校合规拦截已统一归口至校级治理中心，避免重复配置。
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/governance/organization"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100"
            >
              学院与专业架构
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </Link>
            <Link
              href="/admin/governance/grants"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100"
            >
              角色与分级授权
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </Link>
            <Link
              href="/admin/governance/compliance"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-semibold text-sky-800 hover:bg-sky-100"
            >
              合规审查
              <ArrowUpRight aria-hidden="true" className="size-3" />
            </Link>
          </div>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          {error}
          <button
            className="ml-4 underline"
            onClick={() => void load(selected, cycleId)}
          >
            重试
          </button>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-start justify-between rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-800"
        >
          {notice}
          <button aria-label="关闭提示" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className={card + " flex flex-wrap items-center gap-4 !p-4"}>
        <label className="flex items-center gap-3 text-sm text-slate-500">
          当前专业
          <select
            className={field}
            disabled={busy || loading}
            value={selected}
            onChange={(e) => {
              setResultCourse("");
              void load(e.target.value, "");
            }}
          >
            <option value="">选择专业</option>
            {data.workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.collegeName} / {w.name}
              </option>
            ))}
          </select>
        </label>
        {state && (
          <label className="flex items-center gap-3 text-sm text-slate-500">
            评价批次
            <select
              className={field}
              disabled={busy || loading}
              value={cycleId}
              onChange={(e) => {
                void load(selected, e.target.value);
              }}
            >
              {state.cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.locked ? " · 已归档" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <span
          className={
            "ml-auto inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold " +
            (isSchoolAdmin
              ? "border-slate-200 bg-slate-100 text-slate-800"
              : isCollegeAdmin
                ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                : "border-sky-200 bg-sky-50 text-sky-800")
          }
        >
          {roleBadgeText} · {data.user.name}
        </span>
      </div>
      {showInlineTabs && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          {tabs.map(([id, name]) => (
            <button
              key={id}
              onClick={() => navigateTab(id)}
              className={
                "rounded-lg px-4 py-2 text-sm transition " +
                (currentTab === id
                  ? "bg-white font-semibold text-sky-700 shadow-sm"
                  : "text-slate-600 hover:bg-white/60 hover:text-slate-900")
              }
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {!preview && currentTab !== "wizard" && fromWizardStep && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-sky-50/80 to-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-indigo-950">
            <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
              来自 AI 评价向导
            </span>
            <span>
              你正在处理向导{" "}
              <strong>
                步骤 0{fromWizardStep}（{WIZARD_STEP_TITLES[fromWizardStep]}）
              </strong>{" "}
              的关联事项；完成后可一键原路返回，不会丢失当前步骤进度。
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                navigateTab("wizard", selected, cycleId, {
                  step: String(fromWizardStep),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-105"
            >
              <ArrowLeft className="size-3.5" />
              返回 AI 评价向导（继续步骤 {fromWizardStep}）
            </button>
            {fromWizardStep < 4 && (
              <button
                type="button"
                onClick={() =>
                  navigateTab("wizard", selected, cycleId, {
                    step: String(fromWizardStep + 1),
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-50"
              >
                直接进入向导步骤 {fromWizardStep + 1} →
              </button>
            )}
          </div>
        </div>
      )}
      {!preview &&
        workspace &&
        !["instances", "courses", "improvement", "plan"].includes(currentTab) && (
          <Workflow
            key={selected + cycleId + workspace.revision + currentTab}
            data={data}
            save={mutate}
            tab={currentTab}
            busy={busy || loading}
            open={(section, id, batch) => {
              setResultCourse("");
              navigateTab(section, id, batch);
            }}
          />
        )}
      {!workspace && (
        <div className={card + " py-8 text-center text-sm text-slate-500"}>
          尚无已分配的专业。
          {data.user.role === "ADMIN"
            ? "请先建立学院，添加学院教师并授权院级管理员，再建立专业、指定专业管理员。"
            : "请先建立专业并指定专业管理员。教师库由校级管理员维护。"}
        </div>
      )}
      {manager && state && cycle && report && currentTab === "wizard" && (
        <AiEvaluationWizard
          state={state}
          cycle={cycle}
          report={report}
          initialStep={wizardStepFromUrl}
          busy={busy || loading}
          onApplyParsedPlan={async (parsed) => {
            const nextPlan = planSchema.parse({
              threshold: state.threshold,
              source: parsed.source,
              requirements: parsed.requirements,
              points: parsed.points,
              courses: parsed.courses,
              name: state.name,
              version: parsed.version || state.version,
              confirmed: false,
            });
            const ok = await mutate({
              action: "plan",
              plan: nextPlan,
              reason: "AI 评价向导解析培养方案：" + parsed.source,
            });
            if (ok) {
              setNotice(
                `已将《${parsed.source}》解析结果保存为当前版本草稿（${parsed.requirements.length} 项要求 · ${parsed.points.length} 观测点），请在步骤 2 核对权重并定版。`,
              );
            }
            return ok;
          }}
          onFinalizePlan={async (mode, saveReason) => {
            const ok = await mutate({
              action: "finalizePlan",
              mode,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                mode === "lock"
                  ? `已定版「${state.name} · ${state.version}」为当前学期生效培养方案。`
                  : "已解除方案定版，当前方案恢复为可修订草稿。",
              );
            }
            return ok;
          }}
          onSaveCourseObjBatch={async (items, saveReason) => {
            const ok = await mutate({
              action: "patchCourseObjBatch",
              cycleId: cycle.id,
              items,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                `已一次性合并保存 ${items.length} 门课程 OBJ 达成度，全部受影响观测点与毕业要求已实时重算。`,
              );
            }
            return ok;
          }}
          onSavePoint={async (pointId, supports, saveReason) => {
            const ok = await mutate({
              action: "patchPoint",
              pointId,
              supports,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                `已单独保存观测点 ${pointId} 支撑权重，无需重传整份培养方案，达成度图表已增量重算。`,
              );
            }
            return ok;
          }}
          onSaveCourseObj={async (courseName, objectives, saveReason) => {
            const ok = await mutate({
              action: "patchCourseObj",
              cycleId: cycle.id,
              targetCourse: courseName,
              objectives,
              reason: saveReason,
            });
            if (ok) {
              const affected = state.points
                .filter((p) => p.supports.some((s) => s.course === courseName))
                .map((p) => p.id);
              setNotice(
                `已单独保存《${courseName}》OBJ 分值，增量重算观测点：${affected.join("、") || "无"}。`,
              );
            }
            return ok;
          }}
          onNavigate={(section, options) =>
            navigateTab(section, selected, cycleId, {
              from: options?.fromStep ? "wizard" : undefined,
              step: options?.fromStep ? String(options.fromStep) : undefined,
              subTab: options?.subTab,
            })
          }
        />
      )}
      {manager && state && currentTab === "instances" && (
        <InstancesBoard
          state={state}
          activeCycleId={cycleId}
          busy={busy || loading}
          onSelectCycle={(id) => void load(selected, id)}
          onNavigateCourses={(id) => navigateTab("courses", selected, id)}
          onNavigateOverview={(id) => navigateTab("overview", selected, id)}
          onCreateCycle={(name, saveReason) =>
            mutate({ action: "cycle", name, reason: saveReason })
          }
        />
      )}
      {manager && state && currentTab === "points" && (
        <PointsGroupedView
          state={state}
          busy={busy || loading}
          disabled={state.cycles.some(
            (c) =>
              c.locked || c.phase === "已发布" || c.phase === "院级审核",
          )}
          onEditFullPlan={() => edit()}
          onSavePoint={async (pointId, supports, saveReason) => {
            const ok = await mutate({
              action: "patchPoint",
              pointId,
              supports,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                `已单独保存观测点 ${pointId} 支撑权重，无需重传整份培养方案，达成度图表已增量重算。`,
              );
            }
            return ok;
          }}
        />
      )}
      {manager && state && report && currentTab === "overview" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="毕业要求"
              value={state.requirements.length}
              icon={GraduationCap}
              hint="取所属观测点最低值"
            />
            <StatCard
              label="评价观测点"
              value={state.points.length}
              icon={Network}
              hint="培养方案附表1支撑关系"
            />
            <StatCard
              label="课程目标结果"
              value={
                Object.values(cycle?.submitted ?? {}).filter(Boolean).length +
                " / " +
                state.courses.length
              }
              icon={BookOpenCheck}
              hint="直连正式结果或教师有据填报"
            />
            <StatCard
              label="评价状态"
              value={report.ready ? "数据齐备" : "待完善"}
              icon={ShieldCheck}
              hint={state.confirmed ? "方案已确认" : "方案待确认"}
            />
          </div>
          {workspace.sourceProblems.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-800">
              {workspace.sourceProblems.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          )}
          <AttainmentVisualizations
            state={state}
            cycle={cycle}
            report={report}
            busy={busy || loading}
            canArchive={Boolean(
              report.ready &&
                !cycle?.locked &&
                (preview ||
                  (workspace?.collegeManager && cycle?.phase === "已发布")),
            )}
            onArchive={async () => {
              const confirmed = await adminConfirm({
                title: "归档评价批次",
                message:
                  "归档将冻结本批次结果、来源和共享培养方案。后续修订需新建专业版本，确认归档？",
                confirmLabel: "确认归档",
                tone: "danger",
              });
              if (confirmed)
                void mutate({
                  action: "archive",
                  cycleId,
                  reason: "核对正式成绩来源和毕业要求结果后归档",
                });
            }}
          />
        </>
      )}
      {manager && state && currentTab === "plan" && (
        <PlanVersionHub
          key={planSubTabFromUrl}
          state={state}
          cycles={state.cycles}
          teachers={data.teachers}
          initialSubTab={planSubTabFromUrl}
          busy={busy || loading}
          locked={state.cycles.some(
            (c) =>
              c.locked || c.phase === "已发布" || c.phase === "院级审核",
          )}
          onExportPlan={() =>
            void mutate(
              {
                action: "export",
                format: "plan",
                cycleId,
                reason: "导出培养方案",
              },
              () =>
                saveFile(
                  state.name + "-培养方案.json",
                  JSON.stringify(planSchema.parse(state), null, 2),
                ),
            )
          }
          onFinalizePlan={async (mode, saveReason) => {
            const ok = await mutate({
              action: "finalizePlan",
              mode,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                mode === "lock"
                  ? `已定版「${state.name} · ${state.version}」为当前学期生效培养方案。`
                  : "已解除方案定版，当前方案恢复为可修订草稿。",
              );
            }
            return ok;
          }}
          onSyncCourseSyllabus={async (payload) => {
            const ok = await mutate({
              action: "syncCourseSyllabus",
              ...payload,
            });
            if (ok) {
              setNotice(
                payload.syncToTeacherCourse && payload.teacherId
                  ? `已保存《${payload.targetCourse}》教学大纲并同步至教师端「课程管理」（专业下发）。`
                  : `已更新《${payload.targetCourse}》大纲与课程配置。`,
              );
            }
            return ok;
          }}
          onGoWizard={() => navigateTab("wizard")}
          onGoPoints={() => navigateTab("points")}
          onGoInstances={() => navigateTab("instances")}
        />
      )}
      {manager && state && cycle && currentTab === "courses" && (
        <>
          <CourseObjectivesTable
            state={state}
            cycle={cycle}
            statuses={workspace?.statuses ?? {}}
            sourceProblems={workspace?.sourceProblems ?? []}
            locked={state.cycles.some(
              (cy) =>
                cy.locked ||
                cy.phase === "已发布" ||
                cy.phase === "院级审核",
            )}
            busy={busy || loading}
            onGoWizardBatch={() => navigateTab("wizard")}
            onOpenLegacyBinding={(name) =>
              setResultCourse(resultCourse === name ? "" : name)
            }
            onSaveCourseObj={async (courseName, objectives, saveReason) => {
              const ok = await mutate({
                action: "patchCourseObj",
                cycleId: cycle.id,
                targetCourse: courseName,
                objectives,
                reason: saveReason,
              });
              if (ok) {
                const affected = state.points
                  .filter((p) =>
                    p.supports.some((s) => s.course === courseName),
                  )
                  .map((p) => p.id);
                setNotice(
                  `已单独保存《${courseName}》OBJ 达成度，仅增量重算观测点：${affected.join("、") || "无"}。`,
                );
              }
              return ok;
            }}
          />
          {state.courses
            .filter((c) => c.name === resultCourse)
            .map((c) => (
              <CourseResult
                key={selected + cycle.id + c.name + workspace?.revision}
                course={c}
                cycle={cycle}
                books={data.gradebooks.filter(
                  (b) =>
                    b.course.teacherId === c.teacherId &&
                    (!c.sourceCourseId || b.course.id === c.sourceCourseId),
                )}
                busy={busy}
                onSave={mutate}
              />
            ))}
        </>
      )}
      {currentTab === "permissions" && (
        <div className="space-y-5">
          {isSchoolAdmin ? (
            <section className={card + " space-y-4"}>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  校级组织建制与分级授权已集中至校级治理中心
                </h2>
                <p className="mt-1.5 text-sm text-slate-500">
                  为避免校级管理员在多处重复维护学院、专业与授权名单，学院建制、院级教师库与四级授权请统一前往以下专属模块处理：
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link href="/admin/governance/organization" className={primary}>
                  前往学院与专业架构
                  <ArrowUpRight size={16} />
                </Link>
                <Link href="/admin/governance/grants" className={button}>
                  前往角色与分级授权
                  <ArrowUpRight size={16} />
                </Link>
                <Link href="/admin" className={button}>
                  <ArrowLeft size={16} />
                  返回校级驾驶舱
                </Link>
              </div>
            </section>
          ) : (
            <div className="space-y-5">
              {data.colleges.length > 0 && (
                <TieredAccountProvisioning
                  mode="college"
                  colleges={data.colleges.map((c) => ({
                    id: c.id,
                    name: c.name,
                  }))}
                  workspaces={data.workspaces.map((w) => ({
                    id: w.id,
                    name: w.name,
                    collegeId: w.collegeId,
                  }))}
                  onProvisioned={() => void load(selected, cycleId)}
                />
              )}
              <div className="grid items-start gap-5 lg:grid-cols-2">
              {data.colleges.length > 0 && (
                <section className={card + " space-y-4"}>
                  <div>
                    <h2 className="font-semibold text-slate-900">
                      本院专业建制
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      选择所属学院后，可新建本院专业并套用 2026 版工程教育培养方案模板。
                    </p>
                  </div>
                  <label className="block text-xs font-medium text-slate-600">
                    所属学院
                    <select
                      className={field + " mt-1.5 w-full"}
                      value={collegeId}
                      onChange={(e) => setCollegeId(e.target.value)}
                    >
                      {data.colleges.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="space-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                    <p className="text-xs font-semibold text-slate-700">
                      新增本院专业
                    </p>
                    <input
                      className={field + " w-full"}
                      placeholder="专业名称（例如：软件工程、人工智能）"
                      value={majorName}
                      onChange={(e) => setMajorName(e.target.value)}
                    />
                    <select
                      className={field + " w-full"}
                      value={
                        template ||
                        (majorName.includes("信息安全")
                          ? "security"
                          : majorName.includes("计算机科学与技术")
                            ? "computer"
                            : "")
                      }
                      onChange={(e) => setTemplate(e.target.value)}
                      aria-label="初始培养方案"
                    >
                      <option value="">选择初始培养方案模板</option>
                      <option value="computer">
                        计算机科学与技术 · 2026 版
                      </option>
                      <option value="security">信息安全 · 2026 版</option>
                    </select>
                    <button
                      className={primary + " w-full"}
                      disabled={
                        busy ||
                        !majorName.trim() ||
                        (!template &&
                          !/信息安全|计算机科学与技术/.test(majorName))
                      }
                      onClick={() =>
                        void mutate({
                          action: "workspace",
                          collegeId,
                          name: majorName,
                          template: template || undefined,
                        })
                      }
                    >
                      <Plus size={16} />
                      建立专业
                    </button>
                  </div>
                </section>
              )}
              {workspace?.collegeManager && (
                <section className={card + " space-y-4"}>
                  <div>
                    <h2 className="font-semibold text-slate-900">
                      专业管理员授权 · {state?.name}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      从本院教师库中选择专业管理员，支持教师兼任并按授权截止日期自动管控。
                    </p>
                  </div>
                  {(() => {
                    const currentWsCollegeId = data.workspaces.find(
                      (w) => w.id === workspace.id,
                    )?.collegeId;
                    const collegeAdminIds = new Set(
                      data.colleges.find((c) => c.id === currentWsCollegeId)
                        ?.managerIds ?? [],
                    );
                    const candidateTeachers = data.teachers.filter(
                      (t) =>
                        (workspace.staffIds?.includes(t.id) ||
                          workspace.managerIds.includes(t.id)) &&
                        (!collegeAdminIds.has(t.id) ||
                          workspace.managerIds.includes(t.id)),
                    );
                    return candidateTeachers.length > 0 ? (
                      <TeacherChecks
                        teachers={candidateTeachers}
                        ids={grantIds}
                        onChange={setGrantIds}
                      />
                    ) : (
                      <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                        本院暂无可授权的任课教师，请联系校级管理员在「学院与专业架构」中添加院内教师。
                      </p>
                    );
                  })()}
                  <p className="text-[11px] text-slate-400">
                    已自动排除院级管理员账号，确保专业提交与院级审核职责分离。
                  </p>
                  <label className="block text-xs font-medium text-slate-600">
                    授权有效期至（留空长期有效）
                    <input
                      type="date"
                      className={field + " mt-1.5 block w-full sm:w-56"}
                      value={until}
                      onChange={(e) => setUntil(e.target.value)}
                    />
                  </label>
                  <button
                    className={primary}
                    disabled={busy}
                    onClick={() =>
                      void mutate({
                        action: "managers",
                        userIds: grantIds,
                        expires: until || undefined,
                        reason: "学院管理员配置本专业管理权限",
                      })
                    }
                  >
                    保存专业授权
                  </button>
                </section>
              )}
            </div>
            </div>
          )}
        </div>
      )}
      {manager && state && cycle && report && currentTab === "improvement" && (
        <EvaluationReportBoard
          state={state}
          cycle={cycle}
          report={report}
          isCollegeAdmin={isCollegeAdmin}
          busy={busy || loading}
          onExportReport={exportReport}
          onAssignTask={async (courseName) => {
            const due = await adminPrompt({
              title: `分派改进任务 · ${courseName}`,
              label: "改进截止日期",
              inputType: "date",
              confirmLabel: "下一步",
            });
            if (!due) return;
            const taskReason = await adminPrompt({
              title: `分派改进任务 · ${courseName}`,
              label: "待改进指标、原因和措施",
              inputType: "textarea",
              placeholder: "请填写具体薄弱指标、原因分析与改进措施…",
              confirmLabel: "确认分派",
            });
            if (!taskReason) return;
            void mutate({
              action: "task",
              cycleId: cycle.id,
              targetCourse: courseName,
              due,
              reason: taskReason,
            });
          }}
          onAcceptTask={async (courseName, taskId) => {
            const acceptReason = await adminPrompt({
              title: `验收改进任务 · ${courseName}`,
              label: "验收意见",
              inputType: "textarea",
              placeholder: "请填写验收结论与佐证情况…",
              confirmLabel: "确认验收",
            });
            if (!acceptReason) return;
            void mutate({
              action: "accept",
              cycleId: cycle.id,
              targetCourse: courseName,
              taskId,
              reason: acceptReason,
            });
          }}
        />
      )}
      {manager && currentTab === "audit" && (
        <section className={card}>
          <h2 className="mb-4 font-semibold">认证变更记录</h2>
          {workspace?.events.length ? (
            workspace.events.map((e) => (
              <div
                key={e.id}
                className="border-t border-slate-100 py-3 text-sm"
              >
                <b className="text-slate-700">
                  {actionLabels[e.action] ?? e.action}
                </b>
                <span className="ml-3 text-xs text-slate-500">
                  {data.teachers.find((t) => t.id === e.actorId)?.name ??
                    (e.actorId === data.user.id ? data.user.name : e.actorId)}
                </span>
                <span className="ml-3 text-xs text-slate-400">
                  {new Date(e.createdAt).toLocaleString("zh-CN")}
                </span>
                <p className="mt-1 text-slate-500">{e.reason}</p>
              </div>
            ))
          ) : (
            <p className="text-sm text-slate-500">暂无变更记录</p>
          )}
        </section>
      )}
      {draft && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b p-5">
              <h2 className="font-semibold">
                {courseEdit || "培养方案权重与确认"}
              </h2>
              <button
                disabled={busy}
                aria-label="关闭配置"
                onClick={() => setDraft(null)}
              >
                <X size={20} />
              </button>
            </div>
            {notice && (
              <p
                role="status"
                className="mx-5 mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
              >
                {notice}
              </p>
            )}
            <div className="space-y-5 overflow-auto p-5">
              {!courseEdit ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">
                      方案版本
                      <input
                        className={field + " mt-2 w-full"}
                        value={draft.version}
                        onChange={(e) =>
                          updateDraft((p) => {
                            p.version = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label className="text-sm">
                      达标阈值
                      <input
                        className={field + " mt-2 w-full"}
                        type="number"
                        min="0"
                        max="1"
                        step="0.01"
                        value={draft.threshold}
                        onChange={(e) =>
                          updateDraft((p) => {
                            p.threshold = Number(e.target.value);
                          })
                        }
                      />
                    </label>
                  </div>
                  {draft.points.map((p, pi) => (
                    <div
                      className="rounded-lg border border-slate-200 p-4"
                      key={p.id}
                    >
                      <h3 className="mb-2 font-medium">
                        观测点 {p.id} · 权重合计{" "}
                        {p.supports
                          .reduce((s, c) => s + c.weight, 0)
                          .toFixed(2)}
                      </h3>
                      <p className="mb-2 text-sm text-slate-600">
                        {p.description}
                        {p.page ? " · 原文第 " + p.page + " 页" : ""}
                      </p>
                      {Math.abs(
                        p.supports.reduce((sum, s) => sum + s.weight, 0) - 1,
                      ) > 1e-6 && (
                        <p className="text-sm text-amber-800">
                          课程权重合计应为 1，请核对培养方案并填写修改依据。
                        </p>
                      )}
                      {p.supports.map((s, si) => (
                        <label
                          className="mt-2 flex items-center justify-between gap-4 text-sm"
                          key={s.course}
                        >
                          <span>
                            {s.course}
                            {s.originalWeight !== undefined &&
                              s.originalWeight !== s.weight && (
                                <span className="ml-2 text-xs text-amber-800">
                                  原始权重 {s.originalWeight}
                                </span>
                              )}
                          </span>
                          <input
                            className={field + " w-24"}
                            type="number"
                            min="0"
                            max="1"
                            step="0.01"
                            value={s.weight}
                            onChange={(e) =>
                              updateDraft((next) => {
                                next.points[pi].supports[si].weight = Number(
                                  e.target.value,
                                );
                                next.confirmed = false;
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  ))}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={draft.confirmed}
                      onChange={(e) =>
                        updateDraft((p) => {
                          p.confirmed = e.target.checked;
                        })
                      }
                    />
                    确认培养方案及全部课程目标映射，保存后提交院级审核
                  </label>
                </>
              ) : (
                <CourseConfig
                  plan={draft}
                  name={courseEdit}
                  teachers={data.teachers.filter(
                    (t) =>
                      preview ||
                      workspace?.staffIds?.includes(t.id) ||
                      state?.courses.some((c) => c.teacherId === t.id) ||
                      data.user.role === "ADMIN",
                  )}
                  workspaceId={preview ? "" : selected}
                  sourceCourses={data.sourceCourses}
                  update={updateDraft}
                />
              )}
              <label className="block text-sm text-slate-600">
                修改依据
                <textarea
                  className={field + " mt-2 min-h-20 w-full"}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="课程教学大纲版本、权重调整依据或教师分配说明"
                />
              </label>
            </div>
            <div className="flex justify-end gap-3 border-t p-4">
              <button
                disabled={busy}
                className={button}
                onClick={() => setDraft(null)}
              >
                取消
              </button>
              <button
                className={primary}
                disabled={busy || !reason.trim()}
                onClick={() =>
                  void mutate({
                    action: "plan",
                    plan: {
                      ...draft,
                      confirmed: courseEdit ? false : draft.confirmed,
                    },
                    reason,
                  })
                }
              >
                核对后保存
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TeacherChecks({
  teachers,
  ids,
  onChange,
}: {
  teachers: { id: string; name: string }[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {teachers.map((t) => (
        <label
          className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"
          key={t.id}
        >
          <input
            type="checkbox"
            checked={ids.includes(t.id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...ids, t.id]
                  : ids.filter((id) => id !== t.id),
              )
            }
          />
          {t.name}
        </label>
      ))}
    </div>
  );
}
function CourseConfig({
  plan,
  name,
  teachers,
  sourceCourses,
  workspaceId,
  update,
}: {
  plan: Plan;
  name: string;
  teachers: { id: string; name: string }[];
  sourceCourses: Payload["sourceCourses"];
  workspaceId: string;
  update: (fn: (plan: Plan) => void) => void;
}) {
  const index = plan.courses.findIndex((course) => course.name === name);
  const c = plan.courses[index];
  const [options, setOptions] = useState(sourceCourses);
  const [lookup, setLookup] = useState("");
  const [retry, setRetry] = useState(0);
  const teacherId = c?.teacherId;
  useEffect(() => {
    setLookup("");
    if (
      !workspaceId ||
      !teacherId ||
      sourceCourses.some((course) => course.teacherId === teacherId)
    ) {
      setOptions(sourceCourses);
      return;
    }
    const controller = new AbortController();
    setLookup("正在读取教师课程…");
    const params = new URLSearchParams({ workspaceId, teacherId });
    void fetch("/api/accreditation?" + params, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success)
          throw new Error(result.error || "课程列表读取失败");
        if (controller.signal.aborted) return;
        setOptions(result.data);
        setLookup(result.data.length ? "" : "该教师尚无课程，可先保存分配。");
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setLookup(e instanceof Error ? e.message : "读取失败");
      });
    return () => controller.abort();
  }, [sourceCourses, workspaceId, teacherId, retry]);
  if (!c) return <p role="alert">未找到该课程，请重新选择。</p>;
  return (
    <>
      <label className="block text-sm text-slate-600">
        原系统任课教师
        <select
          className={field + " mt-2 w-full"}
          value={c.teacherId}
          onChange={(e) =>
            update((p) => {
              const target = p.courses[index];
              target.teacherId = e.target.value;
              target.sourceCourseId = "";
            })
          }
        >
          <option value="">待分配</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-slate-600">
        关联智学课堂课程
        <select
          className={field + " mt-2 w-full"}
          value={c.sourceCourseId ?? ""}
          onChange={(e) =>
            update((p) => {
              p.courses[index].sourceCourseId = e.target.value;
              p.confirmed = false;
            })
          }
        >
          <option value="">待关联（关联后教师可在课程内填报）</option>
          {options
            .filter((sc) => sc.teacherId === c.teacherId)
            .map((sc) => (
              <option value={sc.id} key={sc.id}>
                {sc.name} · {sc.term}
              </option>
            ))}
        </select>
      </label>
      {lookup && (
        <p role="status" className="text-sm text-slate-600">
          {lookup}{" "}
          <button className="underline" onClick={() => setRetry((v) => v + 1)}>
            重新读取
          </button>
        </p>
      )}
      <div className="flex items-center justify-between">
        <h3 className="font-medium">课程目标</h3>
        <button
          className={button}
          onClick={() =>
            update((p) => {
              const target = p.courses[index];
              let i = 1;
              while (target.goals.some((g) => g.id === "CO" + i)) i++;
              target.goals.push({ id: "CO" + i, name: "课程目标" + i });
            })
          }
        >
          添加目标
        </button>
      </div>
      {c.goals.map((g, i) => (
        <div className="flex gap-3" key={i}>
          <input
            className={field + " w-24"}
            aria-label="目标编号"
            value={g.id}
            onChange={(e) =>
              update((p) => {
                const target = p.courses[index];
                const old = target.goals[i].id;
                target.goals[i].id = e.target.value;
                p.points.forEach((pt) =>
                  pt.supports
                    .filter((s) => s.course === name)
                    .forEach((s) =>
                      s.goals.forEach((m) => {
                        if (m.id === old) m.id = e.target.value;
                      }),
                    ),
                );
              })
            }
          />
          <input
            className={field + " flex-1"}
            aria-label="目标名称"
            value={g.name}
            onChange={(e) =>
              update((p) => {
                p.courses[index].goals[i].name = e.target.value;
              })
            }
          />
          <button
            className={button}
            onClick={async () => {
              const confirmed = await adminConfirm({
                title: "删除课程目标",
                message: "删除此目标及其观测点映射？保存后生效。",
                confirmLabel: "确认删除",
                tone: "danger",
              });
              if (confirmed)
                update((p) => {
                  p.courses[index].goals.splice(i, 1);
                  p.points.forEach((pt) =>
                    pt.supports
                      .filter((s) => s.course === name)
                      .forEach((s) => {
                        s.goals = s.goals.filter((m) => m.id !== g.id);
                      }),
                  );
                });
            }}
          >
            删除
          </button>
        </div>
      ))}
      <h3 className="font-medium">目标到观测点映射（每行合计1）</h3>
      {plan.points
        .filter((p) => p.supports.some((s) => s.course === name))
        .map((pt) => {
          const support = pt.supports.find((s) => s.course === name);
          if (!support) return null;
          return (
            <div
              key={pt.id}
              className="flex flex-wrap items-center gap-4 rounded-lg border bg-slate-50 p-3"
            >
              <b className="text-sm text-sky-700">{pt.id}</b>
              {c.goals.map((g) => (
                <label className="flex items-center gap-2 text-sm" key={g.id}>
                  {g.id}
                  <input
                    className={field + " w-20"}
                    type="number"
                    min="0"
                    max="1"
                    step="0.01"
                    value={
                      support.goals.find((m) => m.id === g.id)?.weight ?? ""
                    }
                    onChange={(e) =>
                      update((p) => {
                        const s = p.points
                          .find((p) => p.id === pt.id)
                          ?.supports.find((s) => s.course === name);
                        if (!s) return;
                        s.goals = s.goals.filter((m) => m.id !== g.id);
                        if (e.target.value !== "" && Number(e.target.value) > 0)
                          s.goals.push({
                            id: g.id,
                            weight: Number(e.target.value),
                          });
                      })
                    }
                  />
                </label>
              ))}
            </div>
          );
        })}
    </>
  );
}
type Cycle = NonNullable<Payload["workspace"]>["state"]["cycles"][number];
function CourseResult({
  course,
  cycle,
  books,
  busy,
  onSave,
}: {
  course: Plan["courses"][number];
  cycle: Cycle;
  books: Payload["gradebooks"];
  busy: boolean;
  onSave: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const binding = cycle.bindings?.[course.name];
  const [ids, setIds] = useState(binding?.gradebookIds ?? []),
    [mapping, setMapping] = useState<Record<string, string>>(
      binding?.goalMap ?? {},
    );
  const [manual, setManual] = useState(false),
    [scores, setScores] = useState<Record<string, number | null>>(
      cycle.scores[course.name] ?? {},
    ),
    [why, setWhy] = useState("");
  return (
    <section className={card}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">{course.name}</h2>
        <button
          disabled={cycle.locked}
          className={button}
          onClick={() => setManual(!manual)}
        >
          {manual ? "使用原系统正式结果" : "有据手工填报"}
        </button>
      </div>
      {!course.goals.length ? (
        <p className="text-sm text-amber-700">请专业管理员先配置课程目标。</p>
      ) : manual ? (
        <div className="space-y-3">
          {course.goals.map((g) => (
            <label
              className="flex items-center justify-between gap-3 text-sm"
              key={g.id}
            >
              {g.id} · {g.name}
              <input
                className={field + " w-32"}
                type="number"
                min="0"
                max="1"
                step="0.001"
                value={scores[g.id] ?? ""}
                onChange={(e) =>
                  setScores({
                    ...scores,
                    [g.id]:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-500">
            仅显示所分配教师的课程和班级。选择本评价实例需要汇总的教学班。
          </p>
          <div className="max-h-56 space-y-2 overflow-auto rounded-lg border p-3">
            {books.length ? (
              books.map((b) => (
                <label
                  key={b.id}
                  className="flex items-start gap-2 text-sm text-slate-600"
                >
                  <input
                    type="checkbox"
                    disabled={cycle.locked}
                    checked={ids.includes(b.id)}
                    onChange={(e) =>
                      setIds(
                        e.target.checked
                          ? [...ids, b.id]
                          : ids.filter((id) => id !== b.id),
                      )
                    }
                  />
                  {b.course.name} · {b.course.term} · {b.classroom.name}
                  {!b.currentPublicationId && "（未发布正式成绩）"}
                  <span className="text-xs text-slate-500">
                    {b.scheme.outcomes
                      .map((o) => o.code + " " + o.title)
                      .join("、")}
                  </span>
                </label>
              ))
            ) : (
              <p className="text-sm text-slate-400">
                尚无形成性评价台账，请先在原课程中建立和发布。
              </p>
            )}
          </div>
          <div className="mt-4 space-y-3">
            {course.goals.map((g) => (
              <label
                className="flex items-center justify-between gap-3 text-sm"
                key={g.id}
              >
                {g.id} · {g.name}
                <input
                  className={field + " w-40"}
                  disabled={cycle.locked}
                  placeholder="原目标编号，如CO1"
                  value={mapping[g.id] ?? ""}
                  onChange={(e) =>
                    setMapping({ ...mapping, [g.id]: e.target.value })
                  }
                />
              </label>
            ))}
          </div>
        </>
      )}
      <div className="mt-4 rounded-lg bg-sky-50 p-3 text-sm text-sky-800">
        当前结果：
        {course.goals
          .map((g) => g.id + " " + value(cycle.scores[course.name]?.[g.id]))
          .join("；") || "待配置"}
        {binding && " · 已直连原系统"}
      </div>
      <textarea
        className={field + " mt-4 w-full"}
        disabled={cycle.locked}
        placeholder="绑定说明或填报依据"
        value={why}
        onChange={(e) => setWhy(e.target.value)}
      />
      <button
        className={primary + " mt-3"}
        disabled={
          busy ||
          cycle.locked ||
          !course.goals.length ||
          !why.trim() ||
          (manual
            ? !course.goals.every((g) => typeof scores[g.id] === "number")
            : !ids.length || !course.goals.every((g) => mapping[g.id]?.trim()))
        }
        onClick={async () => {
          if (
            ((manual && binding) ||
              (!manual && !binding && cycle.submitted[course.name])) &&
            !(await adminConfirm({
              title: "更换成绩来源",
              message: "更换来源将替换当前报送结果或自动绑定，确认继续？",
              confirmLabel: "确认更换",
              tone: "warning",
            }))
          )
            return;
          void onSave(
            manual
              ? {
                  action: "manual",
                  cycleId: cycle.id,
                  targetCourse: course.name,
                  scores,
                  reason: why,
                }
              : {
                  action: "binding",
                  cycleId: cycle.id,
                  targetCourse: course.name,
                  gradebookIds: ids,
                  goalMap: mapping,
                  reason: why,
                },
          );
        }}
      >
        {cycle.locked
          ? "批次已归档"
          : manual
            ? "提交目标达成度"
            : "保存绑定并读取正式结果"}
      </button>
    </section>
  );
}
