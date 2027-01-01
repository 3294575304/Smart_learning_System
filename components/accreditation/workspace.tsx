"use client";
import { ObjectiveProvider } from "./objective-detail";
import { MajorHomeProgress } from "./review-progress";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { approvalFlow } from "@/services/accreditation/approval-flow";
import { ApprovalTracker } from "./approval-tracker";
import { AiEvaluationWizard } from "./ai-evaluation-wizard";
import { BatchReviewDialog } from "./batch-review-dialog";
import { batchReview } from "@/services/accreditation/batch-review";
import { SchoolDrilldownBar } from "./school-drilldown-bar";
import { ReviewBatchSelect, type ReviewTarget } from "./review-batch-select";
import { CollegeApprovalWizard } from "./college-approval-wizard";
import { CollegeAttainmentReviewBoard } from "./college-attainment-review-board";
import { CollegeMajorsBoard } from "./college-majors-board";
import { CollegeOrgAuthHub } from "./college-org-auth-hub";
import { CollegePlanReviewBoard } from "./college-plan-review-board";
import { AttainmentVisualizations } from "./attainment-visualizations";
import { CourseObjectivesTable } from "./course-objectives-table";
import { MappingPanel } from "./alpha-matrix";
import { EvaluationReportBoard } from "./evaluation-report-board";
import { comparisonExportRows, resultSide, type ComparisonExport } from "@/services/accreditation/cohort-results";
import { NewEvaluation } from "./new-evaluation";
import { sameBatchCandidates, newestFirst, resumeEvaluationStep, isEvaluationReadOnly } from "@/services/accreditation/evaluation-cycles";
import { InstancesBoard } from "./instances-board";
import { PlanVersionHub } from "./plan-version-hub";
import { PointsGroupedView } from "./points-grouped-view";
import { Coordination } from "./coordination";
import { Workflow } from "./workflow";
import type { Report } from "@/services/accreditation/calculation.mjs";
import {
  ArrowLeft,
  History,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
  Download,
  X,
  RefreshCw,
} from "lucide-react";
import { PageHeader } from "@/components/dashboard/page-header";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { readAccreditation } from "@/services/accreditation/service";
import {
  courseSourceChanged,
  planSchema,
  type Cycle,
  type Plan,
} from "@/services/accreditation/schemas";

type Payload = Awaited<ReturnType<typeof readAccreditation>>;
const actionLabels: Record<string, string> = {
  saveComparisonMapping: "跨届毕业要求核对",
  cooperate: "跨院协作申请",
  resolveCooperation: "跨院协作处理",
  verifyStudent: "特殊学籍核对",
  remind: "教师催报",
  review: "课程复核",
  decision: "历史方案审批",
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
  mapping: "逐指标核定 OBJ",
  batchEqualizeZeroWeights: "0 权重观测点一键均分初值",
  emergencyIntervention: "校级应急干预开关",
  nudge: "校级合规督办",
  finalizePlan: "历史方案送审或撤回",
  importSyllabi:"批量关联大纲目标与指标点",
  syncCourseSyllabus: "教学大纲与课程来源维护",
  patchPoint: "观测点权重局部修订",
  reviewPoints: "评价数据核对",
  reviewCourseName: "课程名称核对",
  patchCourseObj: "单课 OBJ 增量保存",
  patchCourseObjBatch: "批量合并保存课程 OBJ",
  binding: "正式结果绑定",
  cycle: "新建评价",
  archiveHistoricalCycle: "补录历史归档届次",
};
const button =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  button + " !border-sky-700 !bg-sky-700 !text-white hover:!bg-sky-800";
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
function saveFile(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveCsv(name: string, rows: (string | number | null)[][]) {
  const csv = rows.map(row => row.map(value => {
    const text = String(value ?? "");
    const safe = typeof value === "string" && /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  saveFile(name + ".csv", csv, "text/csv;charset=utf-8");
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
  const [reviewTarget, setReviewTarget] = useState<{workspace: string; id: string} | null>(null);
  const [missingReview, setMissingReview] = useState<ReviewTarget | null>(null);
  const [tab, setTab] = useState(initialTab);
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawStepParam = Number(searchParams.get("step"));
  const wizardStepFromUrl: 1 | 2 | 3 | 4 | 5 =
    rawStepParam === 2 || rawStepParam === 3 || rawStepParam === 4 || rawStepParam === 5
      ? rawStepParam
      : 1;
  const fromSource = searchParams.get("from");
  const fromWizardStep: 1 | 2 | 3 | 4 | 5 | null =
    fromSource === "wizard" ? wizardStepFromUrl : null;
  const planSubTabFromUrl: "versions" | "syllabus" =
    searchParams.get("subTab") === "syllabus" ? "syllabus" : "versions";
  const overviewSubTabFromUrl: "summary" | "courses" | "coordination" =
    searchParams.get("subTab") === "courses"
      ? "courses"
      : searchParams.get("subTab") === "coordination"
        ? "coordination"
        : "summary";
  const [collegeOverviewSubTab, setCollegeOverviewSubTab] = useState<
    "summary" | "courses" | "coordination"
  >(overviewSubTabFromUrl);
  const [pointsSubTab, setPointsSubTab] = useState<"weights" | "alpha">(
    searchParams.get("subTab")==="alpha" ? "alpha" : "weights",
  );
  function selectPointsTab(next: "alpha" | "weights") {
    setPointsSubTab(next);
    if (preview) return;
    const url=new URL(window.location.href);
    url.searchParams.set("subTab",next);
    window.history.replaceState(null,"",url.pathname+url.search);
  }
  const [auditSubTab, setAuditSubTab] = useState<"events" | "compare">(
    "events",
  );
  // 院级端「培养方案与大纲 / 各专业达成度」默认先展示全院多专业总览卡片看板，点击专业后进入详细看板
  const viewDetailFromUrl =
    searchParams.get("view") === "detail" || Boolean(searchParams.get("subTab"));
  const [collegeDetailView, setCollegeDetailView] = useState(viewDetailFromUrl);

  useEffect(() => {
    setCollegeDetailView(viewDetailFromUrl);
  }, [viewDetailFromUrl, initialTab]);

  useEffect(() => {
    setCollegeOverviewSubTab(overviewSubTabFromUrl);
  }, [overviewSubTabFromUrl]);
  const WIZARD_STEP_TITLES: Record<1 | 2 | 3 | 4 | 5, string> = {
    1: "上传培养方案",
    2: "上传教学大纲",
    3: "上传课程质量报告",
    4: "评价数据核对",
    5: "达成预览与送审",
  };
  function navigateTab(
    section: string,
    id = selected,
    batch = cycleId,
    extraParams?: Record<string, string | undefined>,
  ) {
    setReviewTarget(null);
    if (preview) {
      if (section === "points") setPointsSubTab(extraParams?.subTab==="alpha" ? "alpha" : "weights");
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
    for (const key of ["taskId","pointId","course","unavailable"]) url.searchParams.delete(key);
    url.searchParams.delete("subTab");
    url.searchParams.delete("view");
    url.searchParams.delete("review");
    if (extraParams) {
      for (const [k, v] of Object.entries(extraParams)) {
        if (v) url.searchParams.set(k, v);
      }
    }
    router.push(url.pathname + url.search);
    if (id !== selected || batch !== cycleId) {
      void load(id, batch);
    }
  }
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewDirty, setReviewDirty] = useState(false);
  const [draft, setDraft] = useState<Plan | null>(null);
  const [courseEdit, setCourseEdit] = useState("");
  const [reason, setReason] = useState("");
  const latest = useRef(0);
  const [loading, setLoading] = useState(false);
  const [connected,setConnected]=useState(false);
  const load = useCallback(
    async (id: string, cycle: string, background?: AbortSignal, evaluationStep?: number) => {
      const requestId = ++latest.current;
      if (!background) setLoading(true);
      try {
        const query = new URLSearchParams();
        if (id) query.set("workspaceId", id);
        if (cycle) query.set("cycleId", cycle);
        const response = preview
          ? await preview(cycle)
          : await fetch(apiBase + "?" + query, {
              cache: "no-store",
              signal: background,
            });
        const result = await response.json();
        if (!response.ok || !result.success)
          throw Error(result.error || "读取失败");
        if (requestId !== latest.current || background?.aborted) return;
        const next = result.data as Payload;
        // A polling response with no changes must not reset an open editor.
        setData(previous => background && JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
        setError("");
        if (background) return;
        if (next.workspace) {
          setSelected(next.workspace.id);
          setMissingReview(null);
          if (!preview) {
            const url = new URL(window.location.href);
            const unavailable = url.searchParams.get("unavailable");
            if (unavailable && !cycle && url.pathname.endsWith("/approval") && id === next.workspace.id) {
              setMissingReview({id,name:unavailable});
              setCycleId(next.workspace.cycleId);
              return;
            }
            if ((url.searchParams.get("view") === "review" || url.searchParams.get("review") === "history") &&
              url.searchParams.get("workspaceId") === next.workspace.id &&
              url.searchParams.get("cycleId") === next.workspace.cycleId) {
              setReviewTarget({workspace: next.workspace.id, id: next.workspace.cycleId});
              if (url.searchParams.get("view") === "review") url.searchParams.delete("view");
              if (url.searchParams.get("review") === "history") url.searchParams.delete("review");
            }
            if (url.searchParams.get("workspaceId")!==next.workspace.id || url.searchParams.get("cycleId")!==next.workspace.cycleId) {
              for (const key of ["taskId","review","pointId","course"]) url.searchParams.delete(key);
            }
            url.searchParams.delete("unavailable");
            url.searchParams.set("workspaceId", next.workspace.id);
            url.searchParams.set("cycleId", next.workspace.cycleId);
            if(evaluationStep) {
              url.searchParams.set("step",String(evaluationStep));
              url.searchParams.delete("review");
              url.searchParams.delete("from");
            }
            window.history.replaceState(null, "", url);
          }
          setCycleId(next.workspace.cycleId);
        }
      } catch (e) {
        if (requestId === latest.current && !background?.aborted)
          setError(e instanceof Error ? e.message : "无法连接系统");
      } finally {
        if (!background && requestId === latest.current) setLoading(false);
      }
    },
    [preview],
  );
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const id=query.get("workspaceId") ?? "";
    void load(id, query.get("cycleId") ?? "");
  }, [load]);
  const workspace = data?.workspace,
    state = workspace?.state;
  const cycle = state?.cycles.find((c) => c.id === workspace?.cycleId),
    report = workspace?.report;
  const manager = workspace?.manager ?? false;
  const refreshResults = useCallback(
    (signal: AbortSignal) => load(selected, cycleId, signal),
    [load, selected, cycleId],
  );
  useEffect(() => {
    if (preview || !selected || !cycleId || busy || loading || reviewDirty || draft || courseEdit ||
        !["wizard","home","approval","overview","improvement","plan","courses","points","instances"].includes(tab)) return;
    const controller = new AbortController();
    let pending = false;
    let queued = false;
    async function sync(force=false) {
      if(document.hidden||controller.signal.aborted)return;
      if(pending){queued ||= force;return}
      if(!force&&(document.querySelector('[role="dialog"]') || document.activeElement?.matches("textarea,input,select,[contenteditable=true]")))return;
      pending=true;
      try{ await refreshResults(controller.signal); } finally {
        pending=false;
        if(queued){queued=false;void sync(true)}
      }
    }
    const poll=()=>void sync();
    const resume=()=>void sync(true);
    const timer=window.setInterval(poll,15000);
    const progressQuery = new URLSearchParams({workspaceId:selected,cycleId});
    if (workspace?.collegeManager && ["home","plan","overview"].includes(tab)) progressQuery.set("scope","college");
    const channel=typeof EventSource==="function"
      ? new EventSource(apiBase+"/progress?"+progressQuery):null;
    if(channel){
      channel.onopen=()=>setConnected(true);
      channel.onerror=()=>setConnected(false);
      channel.onmessage=event=>{
        if(event.data==="changed"||Number(event.data)!==workspace?.revision)resume();
      };
    }
    window.addEventListener("focus",poll);
    document.addEventListener("visibilitychange",resume);
    return ()=>{
      controller.abort();channel?.close();setConnected(false);
      window.clearInterval(timer);
      window.removeEventListener("focus",poll);
      document.removeEventListener("visibilitychange",resume);
    };
  }, [tab,selected,cycleId,preview,busy,loading,reviewDirty,draft,courseEdit,refreshResults,workspace?.revision,workspace?.collegeManager]);
  async function mutate(
    input: Record<string, unknown>,
    onExport?: (
      report: Report & {
        scores?: Record<string, Record<string, number | null>>;
        statuses?: Record<string, string>;
      },
      comparisonReport?: Report,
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
      !input.importDocument &&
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
      const planScopedActions = new Set([
        "plan",
        "syncCourseSyllabus",
        "mapping",
        "patchPoint",
      ]);
      const body = {
        workspaceId: workspace?.id,
        revision: workspace?.revision,
        ...(cycleId &&
        typeof input.action === "string" &&
        planScopedActions.has(input.action) &&
        !("cycleId" in input)
          ? { cycleId }
          : {}),
        ...input,
      };
      const response = preview
        ? await preview(typeof input.cycleId === "string" ? input.cycleId : cycleId, body)
        : await fetch(apiBase, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw Error(result.error || "保存失败");
      if (input.action==="cycle") {
        if(!result.data.createdCycleId) throw Error("请刷新后查看已创建的评价");
        await load(selected,result.data.createdCycleId,undefined,input.copyFromCycleId?2:1);
        setNotice(input.copyFromCycleId
          ? "已创建"+input.name+"评价并沿用培养方案。请上传本届教学大纲，往届成绩未带入。"
          : "已创建"+input.name+"评价，请上传本届培养方案。");
        return true;
      }
      if (input.action === "export" && onExport) onExport(result.data.report, result.data.comparisonReport);
      if (!preview && input.action === "workspace" && tab !== "permissions") {
        navigateTab("permissions", result.data.id, "");
        return true;
      }
      const id = input.action === "workspace" ? result.data.id : selected;
      await load(id, input.action === "workspace" ? "" : cycleId);
      setDraft(null);
      setNotice(
        input.action === "workflow" && input.step === "unpublish"
          ? "已撤销发布。专业管理员可修改本届材料并重新送审，原成绩和审核记录已保留。"
          : input.action === "export" ? "文件已导出，操作已记录。" : "已保存。",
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
  async function exportReport(comparison?: ComparisonExport) {
    if (!report || !state || !cycle) return;
    await mutate(
      {
        action: "export",
        cycleId: cycle.id,
        comparisonCycleId: comparison?.cycle.id,
        reason: comparison ? "导出毕业要求达成度对比 · " + cycle.name + "与" + comparison.cycle.name : "导出毕业要求达成数据",
        format: "report",
      },
      (report, other) => {
        const current=resultSide(state, cycle, report);
        if (comparison) {
          if (!other) throw Error("未读取到对比届次，请刷新后重试");
          const baseline=resultSide(state, comparison.cycle, other);
          saveCsv(state.name + "-" + cycle.name + "与" + baseline.name + "对比",
            comparisonExportRows(state.name, current, baseline, comparison.choices));
          return;
        }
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
          ["版本", current.version, cycle.phase==="历史补录"?"参考阈值":"阈值", current.threshold],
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
            "目标达成度",
            "贡献值",
            "复核状态",
          ],
        );
        for (const p of current.plan?.points ?? [])
          for (const t of p.supports)
            for (const g of t.goals) {
              const a = (report.scores ?? cycle.scores)[t.course]?.[g.id];
              rows.push([
                p.id,
                t.course,
                t.level ?? "",
                t.weight,
                g.id,
                a ?? null,
                a == null ? null : a * t.weight * g.weight,
                (report.statuses ?? workspace?.statuses)?.[t.course] ?? "",
              ]);
            }
        saveCsv(state.name + "-" + cycle.name, rows);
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
  const exportReportCsv = manager && !isMajorAdmin ? exportReport : undefined;
  // P0-2: 校级单专业穿透默认严格只读；仅在后端 30 分钟 emergencyGrant 有效窗口内开放写操作
  const schoolEmergencyActive = Boolean(
    isSchoolAdmin &&
      state?.emergencyGrant &&
      state.emergencyGrant.by === data.user.id &&
      Date.parse(state.emergencyGrant.until) > Date.now(),
  );
  const effectiveReadOnly = isSchoolAdmin && !schoolEmergencyActive;

  const tabs: [string, string][] = manager
    ? isCollegeAdmin
      ? [
          ...(preview
            ? []
            : ([
                ["home", "院级评价驾驶舱"],
                ["approval", "毕业要求达成度审核"],
              ] as [string, string][])),
          ["permissions", "本院专业与授权"],
          ["plan", "培养方案与大纲"],
          ["instances", "历届评价档案"],
          ["overview", "各专业达成度"],
          ["improvement", "本院持续改进督办"],
          ["audit", "本院审计与追溯"],
        ]
      : [
          ...(preview
            ? []
            : [
                ["home", isSchoolAdmin ? "单专业概览" : "专业总览"] as [
                  string,
                  string,
                ],
              ]),
          ...(isSchoolAdmin
            ? ([
                ["approval", "五步评价核查"],
                ["plan", "培养方案与大纲"],
                ["points", "指标点管理"],
                ["instances", "历届评价档案"],
                ["courses", "课程目标达成数据"],
                ["overview", "毕业要求达成度"],
                ["improvement", "历届对比与持续改进"],
              ] as [string, string][])
            : ([
                ["wizard", "毕业要求达成度评价"],
                ["plan", "培养方案与大纲"],
                ["points", "指标点管理"],
                ["instances", "历届评价档案"],
                ["courses", "课程目标达成数据"],
                ["overview", "毕业要求达成度"],
                ["improvement", "历届对比与持续改进"],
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
  const flow = workspace && state && cycle && report ?
    approvalFlow(state,cycle,report,workspace.statuses,workspace.sourceProblems) : null;
  const activeReview = state && cycle ? batchReview(state, cycle) : null;
  const reviewCycle = reviewTarget && reviewTarget.workspace === workspace?.id
    ? state?.cycles.find((c) => c.id === reviewTarget.id)
    : undefined;
  const review = state && reviewCycle ? batchReview(state, reviewCycle) : null;
  function showReview(target: Cycle) {
    setReviewTarget({workspace: selected, id: target.id});
  }
  const returnPoint = cycle?.phase === "已退回" && searchParams.get("review") === "point" &&
    searchParams.get("cycleId") === cycle.id ? cycle.attainment?.returnPoint : undefined;
  const reviewSelector = currentTab==="approval" && cycle && !preview ? (
    <ReviewBatchSelect data={data} busy={busy||loading} missing={!!missingReview}
      target={missingReview ?? {id:selected,name:cycle.name,cycleId}}
      onSelect={({id,name,cycleId:explicit})=>{
        const matches=sameBatchCandidates(data.summaries,id,name);
        const batch=explicit ?? (matches.length===1?matches[0].cycleId:undefined);
        setReviewTarget(null);
        setNotice("");
        setError("");
        if (!batch) {
          setMissingReview({id,name});
          const url=new URL(window.location.href);
          url.searchParams.set("workspaceId",id);
          url.searchParams.set("unavailable",name);
          url.searchParams.delete("cycleId");
          window.history.replaceState(null,"",url);
          return;
        }
        void load(id,batch,undefined,rawStepParam>=1 && rawStepParam<=5 ? rawStepParam : 5);
      }}/>
  ) : null;
  const schoolHome = isSchoolAdmin && !preview && currentTab==="home";
  const workbench = isMajorAdmin && !preview && (currentTab === "home" || currentTab === "wizard");
  const currentMajor = data.workspaces.find(w => w.id === selected);
  const currentTabTitle =
    tabs.find((t) => t[0] === currentTab)?.[1] ??
    (currentTab === "permissions" ? "组织与授权引导" : "工程教育认证");
  if (missingReview && reviewSelector) return <div className="space-y-5">
    <PageHeader title={currentTabTitle} description="按专业和评价批次查看五步材料及审核记录。"/>
    {reviewSelector}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
  </div>;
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
    // Keep the annual board mounted while loading the cohort selected in its row.
    <ObjectiveProvider key={selected+":"+(currentTab==="improvement" ? "improvement" : currentTab==="plan" && isMajorAdmin ? "plan" : cycleId)} state={state} cycle={cycle} report={report}
      workspaceId={preview||isSchoolAdmin?undefined:workspace?.id} revision={workspace?.revision}>
    <div className="accreditation-workspace w-full min-w-0 space-y-5">
      {!workbench && <PageHeader
        eyebrow={
          isSchoolAdmin ? "校级监管 · 单专业穿透核查" : undefined
        }
        title={currentTabTitle}
        description={
          isSchoolAdmin
            ? "按批次核查五步材料及审核记录。需补正时，可在评价合规检查中下发督办。"
            : currentTab==="improvement" ? isCollegeAdmin
              ? "跟进本院各专业的督办和整改进度，也可以按专业查看历届结果。"
              : "查看单届毕业要求达成情况，也可以选择另一届进行对比，跟进改进任务。"
            : isCollegeAdmin
              ? currentTab==="home" ? "跨批次处理全院待办，按所选评价批次查看各专业的材料和达成度。"
                : currentTab==="plan" ? "按评价批次核对培养方案、教学大纲和指标点支撑关系，由专业管理员维护方案。"
                : "按毕业要求复核各专业达成度，核对证据、退回补正、发布并手动归档。"
              : currentTab==="instances" ? "查阅历届评价进度、课程快照和评价报告，或继续未完成的评价。"
              : currentTab==="wizard" ? "按届次核对达成度结果并提交学院审核，发布后可预览评价报告。"
              : "按专业和年级组织评价，维护培养方案与课程目标映射，汇总课程达成度结果。"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {(currentTab==="approval" || schoolHome) && cycle && !flow?.historical && (
              <button type="button" aria-haspopup="dialog" className={button} disabled={busy || loading} onClick={()=>showReview(cycle)}>
                <History size={15} aria-hidden/>审核记录
              </button>
            )}
            <button
              className={button}
              disabled={busy || loading || reviewDirty}
              onClick={() => void load(selected, cycleId)}
            >
              <RefreshCw size={16} />
              {loading ? "正在读取…" : "刷新正式结果"}
            </button>
            {exportReportCsv && !schoolHome && currentTab!=="improvement" && currentTab!=="approval" && (
              <button
                className={button}
                disabled={busy || loading || reviewDirty}
                onClick={() => void exportReportCsv()}
              >
                <Download size={16} />
                导出数据 CSV
              </button>
            )}
            {isCollegeAdmin &&
              !preview &&
              collegeDetailView &&
              (currentTab === "overview" || currentTab === "plan") && (
                <button
                  type="button"
                  className={button}
                  onClick={() => {
                    setCollegeDetailView(false);
                    navigateTab(currentTab, selected, cycleId);
                  }}
                >
                  <ArrowLeft size={16} />
                  返回全院专业总览看板
                </button>
              )}
            {isSchoolAdmin && !preview && currentTab==="approval" && (
              <Link href={fromSource==="compliance" ? "/admin/governance/compliance?"+new URLSearchParams({cycleName:cycle?.name??""})
                : "/admin?"+new URLSearchParams({cycleName:searchParams.get("scopeBatch")??cycle?.name??"",collegeId:searchParams.get("scopeCollege")??"ALL"})} className={button}>
                <ArrowLeft size={16} />
                {fromSource==="compliance"?"返回评价合规检查":"返回校级驾驶舱"}
              </Link>
            )}
          </div>
        }
      />}
      {isSchoolAdmin && !preview && currentTab!=="approval" && (
        <SchoolDrilldownBar
          workspaceId={selected}
          state={state ?? null}
          currentUserId={data.user.id}
          fromSource={fromSource}
          busy={busy || loading}
          onToggleEmergency={async (mode, emergencyReason) => {
            const ok = await mutate({
              action: "emergencyIntervention",
              mode,
              reason: emergencyReason,
            });
            if (ok) {
              setNotice(
                mode === "unlock"
                  ? "已开启 30 分钟校级应急干预窗口，并已写入不可篡改全校审计日志。"
                  : "已关闭校级应急干预窗口，恢复服务端只读保护。",
              );
            }
            return ok;
          }}
        />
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
      {notice && !(manager && state && cycle && report && flow && currentTab==="wizard" && !flow.historical && notice.startsWith("操作失败")) && (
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
      {reviewSelector}
      {!reviewSelector && !(isMajorAdmin && ["instances", "plan"].includes(currentTab)) && (
        <div className={workbench ? "flex flex-wrap items-center gap-3" : "flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/70 bg-slate-50/70 px-3.5 py-2"}>
          {workbench && (
            <div className="mr-auto min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{currentTabTitle}</h1>
              <p className="mt-1 text-sm wrap-anywhere text-slate-600">
                {currentMajor && currentMajor.collegeName + " / " + currentMajor.name}
                {activeReview && !flow?.historical && " · " + activeReview.plan.version + "培养方案"}
              </p>
            </div>
          )}
          {(!workbench || data.workspaces.length > 1 || !currentMajor) && <label className="flex max-w-full items-center gap-2 text-xs text-slate-600">
            当前专业
            <select
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500"
              disabled={busy || loading || reviewDirty}
              value={selected}
              onChange={(e) => {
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
          </label>}
          {state && currentTab!=="improvement" && (
            <label className="flex items-center gap-2 text-xs text-slate-500">
              评价批次
              <select
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-sky-500"
                disabled={busy || loading || reviewDirty}
                value={cycleId}
                onChange={(e) => {
                  const target = state.cycles.find(c=>c.id===e.target.value);
                  setNotice("");
                  void load(selected, e.target.value, undefined, currentTab==="wizard" && target ? resumeEvaluationStep(state,target) : undefined);
                }}
              >
                {[...state.cycles].sort(newestFirst).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.locked ? " · 已归档" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          {manager && !preview && workspace?.hasSimulation && cycle && (
            <Link
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              href={"/teacher/accreditation/simulation?" + new URLSearchParams({ workspaceId: workspace.id, cycleId: cycle.id })}
            >
              查看模拟发布
            </Link>
          )}
          {manager && activeReview && cycle && ["points","courses"].includes(currentTab) && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>方案版本 <b className="text-slate-800">{activeReview.plan.version}</b></span>
            </div>
          )}
          {isMajorAdmin && currentTab==="wizard" && state && workspace && (
            <NewEvaluation
              state={state}
              collegeName={data.workspaces.find(w=>w.id===selected)?.collegeName??""}
              busy={busy||loading}
              error={notice}
              onOpen={target=>{
                setNotice("");
                if(target.phase==="历史补录") navigateTab("improvement",selected,target.id);
                else void load(selected,target.id,undefined,resumeEvaluationStep(state,target));
              }}
              onCreate={(name,source)=>mutate({
                action:"cycle",name,copyFromCycleId:source?.id,
                reason:source ? "新建"+name+"评价，沿用"+source.name+"培养方案结构" : "新建"+name+"评价，待上传培养方案",
              })}
            />
          )}
          {workbench ? (
            <button type="button" className={button} disabled={busy || loading || reviewDirty} onClick={() => void load(selected, cycleId)}>
              <RefreshCw size={15} aria-hidden/>{loading ? "读取中…" : "刷新"}
            </button>
          ) : <span
            className={
              "ml-auto inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold " +
              (isSchoolAdmin
                ? "border-slate-200 bg-slate-100 text-slate-800"
                : isCollegeAdmin
                  ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                  : "border-sky-200 bg-sky-50 text-sky-800")
            }
          >
            {roleBadgeText} · {data.user.name}
          </span>}
        </div>
      )}
      {showInlineTabs && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
          {tabs.filter(([id]) => !isSchoolAdmin || id!=="home").map(([id, name]) => (
            <button
              key={id}
              onClick={() => navigateTab(id)}
              className={
                "rounded-lg px-4 py-2 text-sm transition " +
                ((schoolHome ? "approval" : currentTab) === id
                  ? "bg-white font-semibold text-sky-700 shadow-sm"
                  : "text-slate-600 hover:bg-white/60 hover:text-slate-900")
              }
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {workbench && currentTab==="home" && flow && !flow.historical && cycle && state && (
        <MajorHomeProgress key={"progress:"+selected+":"+cycleId} flow={flow} state={state} cycle={cycle}
          onReview={() => showReview(cycle)} busy={busy||loading} connected={connected}
          open={(section,step)=>navigateTab(section,selected,cycleId,step ? {
            step:String(step),
            review:flow.reportReturned && cycle.attainment?.returnPoint ? "point" : undefined,
            course:flow.reportReturned ? cycle.attainment?.returnIssues?.[0]?.course : undefined,
          }:undefined)}/>
      )}
      {!preview && currentTab !== "wizard" && fromWizardStep && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-sky-50/80 to-white px-4 py-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-indigo-950">
            <span className="rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
              来自毕业要求达成度评价
            </span>
            <span>
              你正在处理评价流程{" "}
              <strong>
                步骤 0{fromWizardStep}（{fromWizardStep === 5 && flow?.published ? "评价结果与报告" : WIZARD_STEP_TITLES[fromWizardStep]}）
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
              返回毕业要求达成度评价（继续步骤 {fromWizardStep}）
            </button>
            {fromWizardStep < 5 && (
              <button
                type="button"
                onClick={() =>
                  navigateTab("wizard", selected, cycleId, {
                    step: String(fromWizardStep + 1),
                  })
                }
                className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-50"
              >
                直接进入评价步骤 {fromWizardStep + 1} →
              </button>
            )}
          </div>
        </div>
      )}
      {!preview &&
        !schoolHome && !(currentTab === "home" && isCollegeAdmin && workspace) &&
        currentTab !== "courses" &&
        currentTab !== "audit" && currentTab !== "approval" &&
        !(currentTab === "overview" && isCollegeAdmin) && (
          <Coordination
            key={selected + cycleId + currentTab}
            data={data}
            tab={currentTab}
            onlySection={currentTab === "overview" ? "inbox" : undefined}
            busy={busy || loading}
            readOnly={effectiveReadOnly}
            save={mutate}
          />
        )}
      {!preview &&
        workspace &&
        !schoolHome && !["instances", "improvement", "courses", "approval", "overview", "plan", "points"].includes(
          currentTab,
        ) &&
        !(
          (currentTab === "overview" || currentTab === "plan") &&
          isCollegeAdmin
        ) && (
          <Workflow
            key={currentTab==="home" ? "home:"+workspace.collegeManager+":"+data.workspaces.find(w=>w.id===selected)?.collegeId : selected + cycleId + workspace.revision + currentTab}
            data={data}
            save={mutate}
            tab={currentTab}
            busy={busy || loading}
            readOnly={effectiveReadOnly}
            open={(section, id, batch, extra) => {
              navigateTab(section, id, batch, extra);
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
      {manager && state && cycle && report && (currentTab === "approval" || schoolHome) && (
        <CollegeApprovalWizard
          key={"approval:" + selected + ":" + cycleId}
          readOnly={!isCollegeAdmin}
          entries={workspace?.approvalEntries}
          step={rawStepParam || 5}
          onStepChange={step=>{
            const url=new URL(window.location.href);
            url.searchParams.set("step",String(step));
            window.history.replaceState(null,"",url);
          }}
          state={state}
          cycle={cycle}
          report={report}
          statuses={workspace?.statuses ?? {}}
          sourceProblems={workspace?.sourceProblems ?? []}
          currentUserId={data.user.id}
          busy={busy || loading}
          onMutate={isCollegeAdmin ? mutate : async()=>false}
          onExportReport={() => void exportReport()}
          onNavigate={(section, options) =>
            navigateTab(section, selected, cycleId, options)
          }
        />
      )}
      {manager && state && cycle && report && flow && currentTab === "wizard" && (
        <AiEvaluationWizard
          saveError={notice.startsWith("操作失败") ? notice : undefined}
          workspaceId={preview ? undefined : selected}
          key={selected + ":" + cycle.id}
          state={state}
          cycle={cycle}
          report={report}
          flow={flow}
          initialPoint={returnPoint}
          initialCourse={cycle.phase==="已退回" ? cycle.attainment?.returnIssues?.find(i=>i.course===searchParams.get("course"))?.course : undefined}
          renderApproval={(allowSubmit,locate,controls)=>(
            <ApprovalTracker state={state} cycle={cycle} report={report} flow={flow} busy={busy||loading}
              userId={data.user.id} save={mutate} allowSubmit={allowSubmit} locate={locate}
              workbench={workbench && controls ? {...controls,connected,onReview:()=>showReview(cycle)} : undefined}/>
          )}
          initialStep={preview ? resumeEvaluationStep(state,cycle) : !rawStepParam&&(cycle.phase || flow.published)?5:wizardStepFromUrl}
          sourceProblems={workspace?.sourceProblems ?? []}
          clearNotice={() => setNotice("")}
          busy={busy || loading}
          onReviewCourseName={async input=>{
            const label = {merge:"合并课名", keep:"保留两门", undo:"撤销课程名称确认"}[input.decision];
            const ok=await mutate({
              action:"reviewCourseName",cycleId:cycle.id,...input,
              reason:label+" · "+input.from+" → "+input.to,
            });
            if(ok) setNotice("");
            return ok;
          }}
          onSaveSyllabi={async items=>{
            const ok=await mutate({action:"importSyllabi",cycleId:cycle.id,items,reason:"按教学大纲匹配课程目标与指标点"});
            if(ok) setNotice("");
            return ok;
          }}
          reviewDirty={reviewDirty}
          onReviewDirty={setReviewDirty}
          onSaveReview={(edits)=>mutate({
            action:"reviewPoints",cycleId:cycle.id,edits,
            reason:"评价数据核对，更新 " + new Set(edits.map(e=>e.pointId)).size + " 个指标点的课程支撑权重或 OBJ",
          })}
          onApplyParsedPlan={async (parsed, resetDownstream) => {
            const nextPlan = planSchema.parse({
              threshold: parsed.threshold ?? state.threshold,
              source: parsed.source,
              planOriginal: parsed.planOriginal,
              referenceReport: parsed.referenceReport,
              requirements: parsed.requirements,
              points: parsed.points,
              courses: parsed.courses.map(c=>c.goals.length || parsed.referenceReport ? c : {...c,syllabusTargets:[]}),
              name: state.name,
              version: parsed.version || state.version,
              confirmed: false,
            });
            const ok = await mutate({
              action: "plan",
              importDocument: true,
              resetDownstream,
              cycleId: cycle.id,
              plan: nextPlan,
              reason: "毕业要求达成度评价解析文档：" + parsed.source,
            });
            if (ok) setNotice("");
            return ok;
          }}
          onBatchEqualizeZeroWeights={async (saveReason) => {
            const ok = await mutate({
              action: "batchEqualizeZeroWeights",
              cycleId: cycle.id,
              reason: saveReason,
            });
            if (ok) {
              setNotice(
                "已按支撑课程均分初值，原始权重保留在审核记录中，可在表格内继续调整。",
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
            if (ok) setNotice("");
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
            if (ok) setNotice("");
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
          onReview={showReview}
          state={state}
          busy={busy || loading}
          onNavigateReport={(id) =>
            navigateTab("improvement", selected, id, {
              from: "instances",
            })
          }
          onNavigateCourses={(id) => isCollegeAdmin?navigateTab("overview",selected,id,{view:"detail",subTab:"courses"}):navigateTab("courses", selected, id)}
          onNavigateOverview={(id) => navigateTab(isCollegeAdmin?"approval":"overview", selected, id)}
          onEvaluation={isMajorAdmin ? (target) => navigateTab("wizard", selected, target.id, {
            step: String(resumeEvaluationStep(state, target)),
          }) : undefined}
          onImportHistoricalCycle={
            isCollegeAdmin
              ? async (payload) => {
                  const ok = await mutate({
                    action: "archiveHistoricalCycle",
                    ...payload,
                  });
                  if (ok) {
                    setNotice(
                      `已补录并冻结历史归档届次「${payload.name}」，可在「历届对比与持续改进」中查看。`,
                    );
                  }
                  return ok;
                }
              : undefined
          }
        />
      )}
      {manager && state && currentTab === "points" && (
        <div className="space-y-4">
          <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => selectPointsTab("weights")}
              className={
                "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (pointsSubTab === "weights"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              ① 指标点课程权重矩阵（W）
            </button>
            <button
              type="button"
              onClick={() => selectPointsTab("alpha")}
              className={
                "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (pointsSubTab === "alpha"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              ② 课程目标对应矩阵
            </button>
          </div>
          {pointsSubTab === "weights" ? (
            <PointsGroupedView
              key={selected+":"+cycleId+":"+(returnPoint??"")}
              returnPoint={returnPoint}
              state={state}
              busy={busy || loading}
              disabled={effectiveReadOnly || !!cycle && isEvaluationReadOnly(cycle)}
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
          ) : (
            <MappingPanel
              key={selected + ":" + cycleId}
              revision={workspace?.revision ?? 0}
              notice={notice}
              onSyllabus={() => navigateTab("plan", selected, cycleId, { subTab: "syllabus" })}
              plan={state}
              cycle={cycle}
              busy={busy || loading}
              readOnly={effectiveReadOnly}
              save={mutate}
            />
          )}
        </div>
      )}
      {manager && state && report && currentTab === "overview" && (
        isCollegeAdmin && !preview && cycle ? (
          !collegeDetailView ? (
            <CollegeMajorsBoard
              mode="overview"
              collegeName={
                data.workspaces.find((w) => w.id === selected)?.collegeName ??
                "本院"
              }
              cycleName={cycle.name}
              items={(() => {
                const curCollegeId = data.workspaces.find(
                  (cur) => cur.id === selected,
                )?.collegeId;
                const teacherMap = new Map(
                  data.teachers.map((t) => [t.id, t.name]),
                );
                return data.workspaces
                  .filter((w) => w.collegeId === curCollegeId)
                  .map((w) => {
                    const matches=sameBatchCandidates(data.summaries,w.id,cycle.name);
                    const matched=matches.length===1?matches[0]:undefined;
                    return {
                      id: w.id,
                      name: w.name,
                      collegeName: w.collegeName,
                      cycleId: matched?.cycleId ?? "",
                      cycleName: matched?.name ?? cycle.name,
                      version: matched?.version ?? "无此批次",
                      managerNames: (matched?.managers ?? []).map(
                        (mid) => teacherMap.get(mid) ?? mid,
                      ),
                      planStatus: matched?.plan ?? "无此批次",
                      planIssues: matched?.planIssues ?? 0,
                      pointCount: matched?.pointCount ?? 0,
                      totalCourses: matched?.total ?? 0,
                      receivedCourses: matched?.received ?? 0,
                      reviewedCourses: matched?.reviewed ?? 0,
                      reportPhase: matched?.phase ?? "无此批次",
                      progress: matched?.progress ?? matched?.steps?.reviewStage,
                      reviewVersion: matched?.reviewVersion,
                      minimumAttainment: matched?.minimumAttainment ?? null,
                      trial: matched?.trial,
                      threshold: matched?.threshold ?? state.threshold,
                    };
                  });
              })()}
              onEnterMajor={(wsId, batchId) => {
                setCollegeDetailView(true);
                navigateTab("overview", wsId, batchId, { view: "detail" });
              }}
            />
          ) : (
            <CollegeAttainmentReviewBoard
              key={selected + cycleId + collegeOverviewSubTab}
              data={data}
              state={state}
              cycle={cycle}
              report={report}
              statuses={workspace?.statuses ?? {}}
              sourceProblems={workspace?.sourceProblems ?? []}
              currentUserId={data.user.id}
              initialSubTab={collegeOverviewSubTab}
              busy={busy || loading}
              onMutate={mutate}
              onExportReport={() => void exportReport()}
              onGoApprovalWizard={(step) =>
                navigateTab("approval", selected, cycleId, { step })
              }
            />
          )
        ) : (
        <>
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
          />
        </>
        )
      )}
      {manager && state && currentTab === "plan" && (
        isCollegeAdmin && !preview && cycle ? (
          !collegeDetailView ? (
            <CollegeMajorsBoard
              mode="plan"
              collegeName={
                data.workspaces.find((w) => w.id === selected)?.collegeName ??
                "本院"
              }
              cycleName={cycle.name}
              items={(() => {
                const curCollegeId = data.workspaces.find(
                  (cur) => cur.id === selected,
                )?.collegeId;
                const teacherMap = new Map(
                  data.teachers.map((t) => [t.id, t.name]),
                );
                return data.workspaces
                  .filter((w) => w.collegeId === curCollegeId)
                  .map((w) => {
                    const matches=sameBatchCandidates(data.summaries,w.id,cycle.name);
                    const matched=matches.length===1?matches[0]:undefined;
                    return {
                      id: w.id,
                      name: w.name,
                      collegeName: w.collegeName,
                      cycleId: matched?.cycleId ?? "",
                      cycleName: matched?.name ?? cycle.name,
                      version: matched?.version ?? "无此批次",
                      managerNames: (matched?.managers ?? []).map(
                        (mid) => teacherMap.get(mid) ?? mid,
                      ),
                      planStatus: matched?.plan ?? "无此批次",
                      planIssues: matched?.planIssues ?? 0,
                      pointCount: matched?.pointCount ?? 0,
                      totalCourses: matched?.total ?? 0,
                      receivedCourses: matched?.received ?? 0,
                      reviewedCourses: matched?.reviewed ?? 0,
                      reportPhase: matched?.phase ?? "无此批次",
                      progress: matched?.progress ?? matched?.steps?.reviewStage,
                      reviewVersion: matched?.reviewVersion,
                      minimumAttainment: matched?.minimumAttainment ?? null,
                      trial: matched?.trial,
                      threshold: matched?.threshold ?? state.threshold,
                    };
                  });
              })()}
              onEnterMajor={(wsId, batchId) => {
                setCollegeDetailView(true);
                navigateTab("plan", wsId, batchId, { view: "detail" });
              }}
            />
          ) : (
            <CollegePlanReviewBoard
              key={selected + cycleId + workspace.revision}
              state={state}
              cycle={cycle}
              busy={busy || loading}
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
              onGoApprovalWizard={(step) =>
                navigateTab("approval", selected, cycleId, { step })
              }
            />
          )
        ) : (
        <PlanVersionHub
          onReview={showReview}
          key={planSubTabFromUrl + ":" + selected}
          workspaceId={selected}
          state={state}
          cycles={state.cycles}
          currentCycle={cycle}
          teachers={data.teachers.filter(
            (t) =>
              preview ||
              workspace?.staffIds?.includes(t.id) ||
              state.courses.some((c) => c.teacherId === t.id),
          )}
          initialSubTab={planSubTabFromUrl}
          busy={busy || loading}
          locked={effectiveReadOnly || !!cycle && isEvaluationReadOnly(cycle)}
          onSelectCycle={(id) => void load(selected, id)}
          onApplyParsedPlan={async (targetCycleId, parsed) => {
            const reopened = !!state.cycles.find(c => c.id === targetCycleId)?.attainment?.revocationReason;
            const nextPlan = planSchema.parse({
              threshold: parsed.threshold ?? state.threshold,
              source: parsed.source,
              planOriginal: parsed.planOriginal,
              referenceReport: parsed.referenceReport,
              requirements: parsed.requirements,
              points: parsed.points,
              courses: reopened ? parsed.courses.map(c => c.goals.length || parsed.referenceReport ? c : {...c, syllabusTargets: []}) : parsed.courses,
              name: state.name,
              version: parsed.version || state.version,
              confirmed: false,
            });
            return mutate({
              action: "plan",
              cycleId: targetCycleId,
              ...(reopened ? { importDocument: true, resetDownstream: true } : {}),
              plan: nextPlan,
              reason: "培养方案详情页原地重传识别：" + parsed.source,
            });
          }}
          onExportPlan={(targetCycleId, kind, download) =>
            void mutate(
              {
                action: "export",
                format: "plan",
                cycleId: targetCycleId,
                reason: kind === "方案" ? "导出培养方案" : "导出教学大纲汇总",
              },
              download,
            )
          }
          onSyncCourseSyllabus={async (payload) => {
            const ok = await mutate({
              action: "syncCourseSyllabus",
              ...payload,
            });
            if (ok) {
              setNotice(
                payload.syncToTeacherCourse && payload.teacherId
                  ? `已关联《${payload.targetCourse}》对应的平台课程。`
                  : `已更新《${payload.targetCourse}》大纲与课程配置。`,
              );
            }
            return ok;
          }}
          onGoWizard={isMajorAdmin ? (targetId, step = 4) => navigateTab("wizard",selected,targetId,{step:String(step)}) : undefined}
          onGoPoints={() => navigateTab("points")}
        />
        )
      )}
      {manager && state && cycle && currentTab === "courses" && (
        <>
          <CourseObjectivesTable
            key={selected+cycle.id+(searchParams.get("review")??"")}
            showReturned={searchParams.get("review")==="returned"}
            report={report}
            state={state}
            cycle={cycle}
            statuses={workspace?.statuses ?? {}}
            sourceProblems={workspace?.sourceProblems ?? []}
            teachers={data.teachers}
            gradebooks={data.gradebooks}
            canReplaceBinding={Boolean(workspace?.collegeManager)}
            readOnly={effectiveReadOnly}
            locked={
              cycle.locked ||
              cycle.phase === "已发布" ||
              cycle.phase === "院级审核"
            }
            busy={busy || loading}
            onGoWizardBatch={
              !effectiveReadOnly && !isSchoolAdmin
                ? () => navigateTab("wizard")
                : undefined
            }
            onGoPoints={() => {
              setPointsSubTab("alpha");
              navigateTab("points");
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
            onMutate={mutate}
          />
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
            <CollegeOrgAuthHub
              colleges={data.colleges}
              workspaces={data.workspaces}
              summaries={data.summaries}
              teachers={data.teachers}
              staffIds={workspace?.staffIds ?? []}
              selectedWorkspaceId={selected}
              currentExpires={workspace?.expires ?? ""}
              busy={busy || loading}
              onSelectWorkspace={(wsId) => load(wsId, "")}
              onCreateMajor={({ collegeId: targetCollegeId, name, template: tpl }) =>
                mutate({
                  action: "workspace",
                  collegeId: targetCollegeId,
                  name,
                  template: tpl,
                })
              }
              onSaveManagers={({ workspaceId: wsId, userIds, expires, reason: r }) =>
                mutate({
                  action: "managers",
                  workspaceId: wsId,
                  userIds,
                  expires,
                  reason: r,
                })
              }
              onProvisioned={() => void load(selected, cycleId)}
            />
          )}
        </div>
      )}
      {manager && state && cycle && report && currentTab === "improvement" && (
        <EvaluationReportBoard
          supervision={!preview && !isSchoolAdmin && workspace ? {
            role: isCollegeAdmin ? "college" : "major",
            workspaceId: workspace.id,
            taskId: searchParams.get("taskId"),
            fromArchives: fromSource === "instances",
          } : undefined}
          onBackToInstances={() => navigateTab("instances", selected, cycle.id)}
          onCycleChange={(id) => {setNotice(""); void load(selected, id);}}
          readOnly={effectiveReadOnly}
          onReview={() => showReview(cycle)}
          state={state}
          cycle={cycle}
          report={report}
          busy={busy || loading}
          onExportReport={exportReportCsv}
          mappingError={notice.startsWith("操作失败") ? notice : undefined}
          onSaveMapping={(cycleId, comparisonCycleId, requirementId, comparisonRequirementId, reset) =>
            mutate({
              action: "saveComparisonMapping",
              cycleId,
              comparisonCycleId,
              requirementId,
              comparisonRequirementId,
              reset,
              reason: reset ? "恢复毕业要求自动对应" : comparisonRequirementId === null
                ? "确认毕业要求无对应项" : "核对跨届毕业要求对应关系",
            })
          }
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
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="评价追溯栏目切换"
            className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={auditSubTab === "events"}
              onClick={() => setAuditSubTab("events")}
              className={
                "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (auditSubTab === "events"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              ① 认证变更记录（{workspace?.events.length ?? 0} 条）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={auditSubTab === "compare"}
              onClick={() => setAuditSubTab("compare")}
              className={
                "rounded-lg px-3.5 py-2 text-xs font-bold transition " +
                (auditSubTab === "compare"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              ② 历史评价版本对比
            </button>
          </div>

          {auditSubTab === "events" ? (
            <AuditEventsPanel
              key={selected + cycleId}
              events={workspace?.events ?? []}
              teachers={data.teachers}
              currentUser={data.user}
            />
          ) : (
            !preview && (
              <Coordination
                key={"audit-compare-" + selected + cycleId}
                data={data}
                tab="audit"
                busy={busy || loading}
                readOnly={effectiveReadOnly}
                save={mutate}
              />
            )
          )}
        </div>
      )}
      {manager && workspace && state && reviewCycle && review && (
        <BatchReviewDialog
          key={workspace.id+":"+reviewCycle.id+":"+workspace.revision}
          review={review}
          cycle={reviewCycle}
          teachers={data.teachers}
          busy={busy || loading}
          onClose={() => setReviewTarget(null)}
          readEntries={async () => {
            if (workspace.cycleId === reviewCycle.id) return workspace.approvalEntries ?? [];
            // The main payload contains only the selected batch's audit entries.
            // Reading another row must not switch the page or replace an open editor.
            const query = new URLSearchParams({workspaceId: workspace.id, cycleId: reviewCycle.id});
            const response = preview
              ? await preview(reviewCycle.id)
              : await fetch(apiBase+"?"+query, {cache:"no-store"});
            if (!response.ok) throw Error("读取审核记录失败");
            const result = await response.json();
            const target = (result.data as Payload | undefined)?.workspace;
            if (!result.success || target?.id !== workspace.id || target.cycleId !== reviewCycle.id)
              throw Error("审核记录批次不符");
            return target.approvalEntries ?? [];
          }}
          onContinue={isMajorAdmin && currentTab !== "wizard" && !((currentTab === "instances" || currentTab === "plan") && isEvaluationReadOnly(reviewCycle)) ? (target) => {
            if (target === "report") navigateTab("improvement", selected, reviewCycle.id);
            else navigateTab("wizard", selected, reviewCycle.id, {
              step: review.key === "RETURNED"
                ? String(reviewCycle.attainment?.returnIssues?.[0]?.step ?? (reviewCycle.attainment?.returnPoint ? 4 : 5))
                : review.key === "DRAFT" ? String(resumeEvaluationStep(state,reviewCycle)) : "5",
            });
          } : undefined}
        />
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
                  <p className="text-xs text-slate-500">培养方案保存后即可使用。材料核对完成后，在「毕业要求达成度评价」提交达成度报告。</p>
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
                      confirmed: false,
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
    </ObjectiveProvider>
  );
}

function AuditEventsPanel({
  events,
  teachers,
  currentUser,
}: {
  events: NonNullable<Payload["workspace"]>["events"];
  teachers: Payload["teachers"];
  currentUser: Payload["user"];
}) {
  const PAGE_SIZE = 8;
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState("ALL");
  const [query, setQuery] = useState("");

  const actorName = (actorId: string) =>
    teachers.find((t) => t.id === actorId)?.name ??
    (actorId === currentUser.id ? currentUser.name : actorId);

  const actionTypes = [...new Set(events.map((e) => e.action))];
  const q = query.trim().toLowerCase();
  const filtered = events.filter((e) => {
    if (actionFilter !== "ALL" && e.action !== actionFilter) return false;
    if (q) {
      const hay = [
        actionLabels[e.action] ?? e.action,
        actorName(e.actorId),
        e.reason,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <section className={card + " space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">认证变更记录</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            按时间倒序展示方案修订、复核与发布追溯记录，每页展示 {PAGE_SIZE} 条。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="搜索操作、人员或依据…"
              className="w-52 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
            />
          </div>
          <select
            aria-label="按操作类型筛选"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500"
          >
            <option value="ALL">全部操作类型（{events.length}）</option>
            {actionTypes.map((act) => (
              <option key={act} value={act}>
                {actionLabels[act] ?? act}
              </option>
            ))}
          </select>
        </div>
      </div>

      {pageItems.length > 0 ? (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
          {pageItems.map((e) => (
            <div
              key={e.id}
              className="flex flex-col gap-1 px-4 py-3 text-xs transition hover:bg-slate-50/60"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-sky-50 px-2 py-0.5 font-bold text-sky-800">
                    {actionLabels[e.action] ?? e.action}
                  </span>
                  <span className="font-medium text-slate-700">
                    {actorName(e.actorId)}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {new Date(e.createdAt).toLocaleString("zh-CN")}
                </span>
              </div>
              <p className="text-slate-600">{e.reason}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
          {events.length === 0 ? "暂无变更记录" : "当前筛选条件下无匹配记录"}
        </p>
      )}

      {filtered.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span className="tabular-nums">
            第 {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} 条，共{" "}
            {filtered.length} 条（第 {safePage} / {totalPages} 页）
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={button + " !px-2.5 !py-1 !text-xs"}
            >
              <ChevronLeft className="size-3.5" />
              上一页
            </button>
            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPage(p)}
                  className={
                    "min-w-7 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition " +
                    (p === safePage
                      ? "bg-sky-700 text-white"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-sky-50")
                  }
                >
                  {p}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={button + " !px-2.5 !py-1 !text-xs"}
            >
              下一页
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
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
        平台授课教师（选填）
        <select
          className={field + " mt-2 w-full"}
          value={c.teacherId}
          onChange={(e) =>
            update((p) => {
              const target = p.courses[index];
              target.teacherId = e.target.value;
              target.teacher = teachers.find((t) => t.id === target.teacherId)?.name ?? "";
              target.sourceCourseId = "";
            })
          }
        >
          <option value="">不指定教师</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm text-slate-600">
        关联平台课程（选填）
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
          <option value="">文件导入（默认）</option>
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
                        delete s.equalObjFallback;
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
      <h3 className="font-medium">每个观测点选择一个课程目标</h3>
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
              <select aria-label={name+" 指标点 "+pt.id+" 对应 OBJ"} className={field}
value={support.goals.length===1&&support.goals[0].weight===1?support.goals[0].id:""}
onChange={e=>{const id=e.target.value;update(p=>{
 const s=p.points.find(x=>x.id===pt.id)?.supports.find(x=>x.course===name);
 if(!s)return;
 delete s.equalObjFallback;
 s.goals=[{id,weight:1}];
})}}>
<option value="" disabled>{support.goals.length>1?"多项待核对":"请选择 OBJ"}</option>
{c.goals.map(g=><option key={g.id} value={g.id}>{g.id} · {g.name}</option>)}
</select>
            </div>
          );
        })}
    </>
  );
}
