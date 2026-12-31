"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FileSpreadsheet,
  GitBranch,
  Info,
  Link2,
  Search,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import {
  formatAttainment,
  getCourseDataSourceKind,
  matchImportedCourseName,
  summarizeCoursePointMappings,
  summarizeDataSourceBreakdown,
  type CourseDataSourceKind,
} from "@/services/accreditation/helpers";
import type { Cycle, Plan } from "@/services/accreditation/schemas";
import type { readAccreditation } from "@/services/accreditation/service";
import { CourseReportObjPanel } from "./incremental-editors";

type Payload = Awaited<ReturnType<typeof readAccreditation>>;
type StatusKey = "ALL" | "待报送" | "待复核" | "退回" | "通过";
type SourceFilterKey = "ALL" | CourseDataSourceKind;

interface CsvImportRow {
  rawCourse: string;
  course: string;
  fuzzy: boolean;
  scores: Record<string, number>;
}

const PAGE_SIZE = 15;

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const aiBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";
const field =
  "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100";

const SOURCE_LABELS: Record<CourseDataSourceKind, string> = {
  DIRECT_GRADEBOOK: "平台台账直连",
  COLLABORATION: "跨院协作报送",
  REPORT_OR_MANUAL: "报告 / 手工导入",
  PENDING: "未报送",
};

function downloadCsvTemplate(courses: Plan["courses"], cycle: Cycle) {
  const rows = courses
    .filter((t) => !cycle.bindings?.[t.name])
    .flatMap((t) =>
      (t.goals.length ? t.goals : [{ id: "OBJ-1", name: "课程目标 1" }]).map(
        (g) =>
          [t.name, g.id, ""]
            .map(
              (s) =>
                '"' + s.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"',
            )
            .join(","),
      ),
    );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff课程,OBJ,达成度\r\n" + rows.join("\r\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  a.download = "课程目标报送模板.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function CourseObjectivesTable({
  showReturned=false,
  state,
  cycle,
  statuses,
  sourceProblems,
  teachers = [],
  gradebooks = [],
  currentUserId = "",
  canReplaceBinding = false,
  readOnly = false,
  allowReview = !readOnly,
  locked,
  reviewLocked = locked,
  busy,
  collaborationCount = 0,
  pendingCollaborationCount = 0,
  exceptionsCount = 0,
  pendingExceptionsCount = 0,
  onOpenCoordination,
  onGoWizardBatch,
  onGoPoints,
  onSaveCourseObj,
  onMutate,
}: {
  showReturned?: boolean;
  state: Plan;
  cycle: Cycle;
  statuses: Record<string, string>;
  sourceProblems: string[];
  teachers?: Array<{ id: string; name: string }>;
  gradebooks?: Payload["gradebooks"];
  currentUserId?: string;
  canReplaceBinding?: boolean;
  readOnly?: boolean;
  allowReview?: boolean;
  locked: boolean;
  reviewLocked?: boolean;
  busy: boolean;
  collaborationCount?: number;
  pendingCollaborationCount?: number;
  exceptionsCount?: number;
  pendingExceptionsCount?: number;
  onOpenCoordination?: (kind: "collaboration" | "exceptions") => void;
  onGoWizardBatch?: () => void;
  onGoPoints?: () => void;
  onSaveCourseObj: (
    courseName: string,
    objectives: Array<{ id: string; name: string; alpha: number; score: number }>,
    reason: string,
  ) => Promise<boolean>;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusKey>(showReturned?"退回":"ALL");
  const [sourceFilter, setSourceFilter] = useState<SourceFilterKey>("ALL");
  const [onlyReviewable, setOnlyReviewable] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedCourses, setSelectedCourses] = useState<string[]>([]);
  const [csvPending, setCsvPending] = useState<CsvImportRow[]>([]);
  const [csvError, setCsvError] = useState("");
  const [detailCourse, setDetailCourse] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"obj" | "gradebook" | "points">(
    "obj",
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canWrite = !locked && !readOnly;
  const canDoReview = !reviewLocked && allowReview;

  const teacherNameMap = useMemo(
    () => new Map(teachers.map((t) => [t.id, t.name])),
    [teachers],
  );

  const breakdown = useMemo(
    () => summarizeDataSourceBreakdown(state, cycle),
    [state, cycle],
  );

  const rows = useMemo(() => {
    return state.courses.map((course) => {
      const scores = cycle.scores[course.name] ?? {};
      const mapping = summarizeCoursePointMappings(state, course.name, scores);
      const objs = course.goals.map((g) => {
        const val = scores[g.id];
        return {
          id: g.id,
          name: g.name,
          score: typeof val === "number" && Number.isFinite(val) ? val : null,
        };
      });
      const submitted = Boolean(cycle.submitted[course.name]);
      const reviewStatus = (statuses[course.name] ??
        (submitted ? "待复核" : "待报送")) as Exclude<StatusKey, "ALL">;
      const sourceKind = getCourseDataSourceKind(cycle, course.name);
      const teacherName =
        (course.teacherId && teacherNameMap.get(course.teacherId)) ||
        course.teacher ||
        "未分配";
      const cohortEntries = (cycle.cohort ?? []).filter(
        (co) => co.course === course.name,
      );
      const participantCount =
        cohortEntries.length > 0
          ? cohortEntries.reduce((sum, item) => sum + item.count, 0)
          : null;
      const isSelfAuthored =
        Boolean(currentUserId) &&
        (cycle.authors?.[course.name] === currentUserId ||
          course.teacherId === currentUserId);
      const reviewDisabledReason = !canDoReview
        ? reviewLocked
          ? "当前批次已发布或归档，不可复核"
          : "当前为只读监管视图"
        : reviewStatus === "待报送"
          ? "课程尚未报送数据"
          : isSelfAuthored
            ? "由您本人导入或任课，按交叉复核规范须由其他管理员复核"
            : null;
      const reviewable = reviewDisabledReason === null;
      const reviewNote = cycle.reviews?.[course.name]?.reason;
      const belowThreshold = objs.some(
        (o) => o.score !== null && o.score < state.threshold,
      );

      return {
        course,
        teacherName,
        mapping,
        objs,
        submitted,
        reviewStatus,
        sourceKind,
        cohortEntries,
        participantCount,
        isSelfAuthored,
        reviewable,
        reviewDisabledReason,
        reviewNote,
        belowThreshold,
      };
    });
  }, [
    state,
    cycle,
    statuses,
    teacherNameMap,
    currentUserId,
    canDoReview,
    reviewLocked,
  ]);

  const counts = useMemo(() => {
    const waitingSubmit = rows.filter((r) => r.reviewStatus === "待报送").length;
    const waitingReview = rows.filter((r) => r.reviewStatus === "待复核").length;
    const returned = rows.filter((r) => r.reviewStatus === "退回").length;
    const approved = rows.filter((r) => r.reviewStatus === "通过").length;
    const selfBlockedPending = rows.filter(
      (r) => r.reviewStatus === "待复核" && r.isSelfAuthored,
    ).length;
    return {
      all: rows.length,
      submitted: rows.length - waitingSubmit,
      waitingSubmit,
      waitingReview,
      returned,
      approved,
      selfBlockedPending,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== "ALL" && r.reviewStatus !== statusFilter)
        return false;
      if (sourceFilter !== "ALL" && r.sourceKind !== sourceFilter) return false;
      if (onlyReviewable && !r.reviewable) return false;
      if (q) {
        const hay = [
          r.course.name,
          r.teacherName,
          ...r.mapping.pointIds,
          r.reviewStatus,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, statusFilter, sourceFilter, onlyReviewable, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () =>
      filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage],
  );

  async function handleCsvFile(file: File) {
    setCsvPending([]);
    setCsvError("");
    try {
      if (file.size > 1_500_000) throw new Error("CSV 文件大小不能超过 1.5 MB");
      const lines = (await file.text())
        .replace(/^\uFEFF/, "")
        .trim()
        .split(/\r?\n/);
      const header = lines.shift()?.replaceAll('"', "").trim();
      if (header !== "课程,OBJ,达成度" || !lines.length) {
        throw new Error("请按标准模板填写 UTF-8 CSV（表头：课程,OBJ,达成度）");
      }
      const planCourseNames = state.courses.map((c) => c.name);
      const map = new Map<string, CsvImportRow>();
      for (const [index, rawLine] of lines.entries()) {
        if (!rawLine.trim()) continue;
        const fields = rawLine
          .match(/(?:"(?:[^"]|"")*"|[^,"]+)(?=,|$)/g)
          ?.map((x) => x.replace(/^"|"$/g, "").replaceAll('""', '"').trim());
        if (
          !fields ||
          fields.length !== 3 ||
          rawLine.match(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g)?.length !== 2
        ) {
          throw new Error(`CSV 第 ${index + 2} 行列格式错误`);
        }
        const [rawCourse, goalId, valText] = fields;
        const { matched, fuzzy } = matchImportedCourseName(
          rawCourse,
          planCourseNames,
        );
        if (!matched) {
          throw new Error(
            `第 ${index + 2} 行课程《${rawCourse}》在当前培养方案中没有唯一匹配，请核对完整课程名和序号`,
          );
        }
        const target = state.courses.find((c) => c.name === matched);
        const num = Number(valText);
        if (
          !target?.goals.some((g) => g.id === goalId) ||
          !valText ||
          !Number.isFinite(num) ||
          num < 0 ||
          num > 1
        ) {
          throw new Error(
            `第 ${index + 2} 行目标编号或达成度分值无效（须在 0~1 之间且属于《${matched}》）`,
          );
        }
        if (cycle.bindings?.[matched]) {
          throw new Error(
            `第 ${index + 2} 行《${matched}》已直连平台正式成绩台账，不可通过 CSV 覆盖`,
          );
        }
        const entry = map.get(matched) ?? {
          rawCourse,
          course: matched,
          fuzzy,
          scores: {},
        };
        if (Object.hasOwn(entry.scores, goalId)) {
          throw new Error(`第 ${index + 2} 行重复填写了 ${matched} · ${goalId}`);
        }
        entry.scores[goalId] = num;
        map.set(matched, entry);
      }
      setCsvPending([...map.values()]);
    } catch (e) {
      setCsvError(e instanceof Error ? e.message : "CSV 读取失败");
    }
  }

  async function submitReview(approve: boolean, list: string[]) {
    if (!list.length) return;
    const reason = await adminPrompt({
      title: `${approve ? "复核通过" : "退回补正"}（${list.length} 门课程）`,
      label: "复核依据 / 退回意见（必填，写入审计）",
      inputType: "textarea",
      placeholder: approve
        ? "核对课程目标达成度与原始成绩/报告无误，确认通过"
        : "请说明需补正的具体目标或证据缺口…",
      confirmLabel: approve ? "确认通过" : "确认退回",
    });
    if (!reason) return;
    const ok = await onMutate({
      action: "review",
      cycleId: cycle.id,
      approve,
      courses: list,
      reason,
    });
    if (ok) setSelectedCourses([]);
  }

  async function submitCsvImport() {
    const reason = await adminPrompt({
      title: `确认导入 ${csvPending.length} 门课程目标达成度`,
      label: "数据来源、参评范围及替换依据（必填）",
      inputType: "textarea",
      placeholder: "例如：导入 2026 级期末课程教学质量汇总报告 CSV",
      confirmLabel: "确认导入并进入待复核",
    });
    if (!reason) return;
    const ok = await onMutate({
      action: "importScores",
      cycleId: cycle.id,
      rows: csvPending.map((r) => ({ course: r.course, scores: r.scores })),
      reason,
    });
    if (ok) setCsvPending([]);
  }

  async function handleRemind(courseName: string) {
    const reason = await adminPrompt({
      title: `催报提醒 · ${courseName}`,
      label: "发送给任课教师的催报说明",
      inputType: "textarea",
      placeholder: "请尽快完成本批次课程目标达成度核对与报送…",
      confirmLabel: "发送提醒",
    });
    if (!reason) return;
    await onMutate({
      action: "remind",
      cycleId: cycle.id,
      targetCourse: courseName,
      reason,
    });
  }

  const activeDetailRow = detailCourse
    ? (rows.find((r) => r.course.name === detailCourse) ?? null)
    : null;

  return (
    <div className="space-y-4">
      {/* 1. 顶部精简 4 KPI + 异常治理轻量徽标栏 */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">总支撑课程</div>
          <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
            {counts.all} 门
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            达标阈值 {state.threshold.toFixed(2)} · 统一四态流转
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">有效已归集</div>
          <div className="mt-1 text-2xl font-extrabold text-sky-700 tabular-nums">
            {counts.submitted} / {counts.all}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            直连 {breakdown.directCount} · 报告/手工{" "}
            {breakdown.manualOrReportCount} · 协作{" "}
            {breakdown.collaborationCount}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">
            待复核 / 已退回
          </div>
          <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
            {counts.waitingReview} / {counts.returned}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            待报送 {counts.waitingSubmit} 门
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">已复核通过</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
            {counts.approved} 门
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            通过率{" "}
            {counts.all > 0
              ? Math.round((counts.approved / counts.all) * 100)
              : 0}
            %
          </div>
        </div>
      </div>

      {/* 异常/协作轻量入口条（仅当有待办时高亮，0 条时紧凑收纳，不压占首屏） */}
      {(onOpenCoordination || onGoPoints) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <Database className="size-3.5 text-sky-700" />
            <span>
              {allowReview ? (
                <>
                  本页聚焦<strong>课程目标（OBJ）采集、证据核验与交叉复核</strong>
                  ；指标点权重与 α 映射规则请在「指标点管理」维护。
                </>
              ) : (
                <>
                  本页聚焦<strong>课程目标（OBJ）采集、数据核对与佐证维护</strong>
                  ；全部课程采齐并提交院级审核后，由院级管理员统一复核。
                </>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenCoordination && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenCoordination("collaboration")}
                  className={
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition " +
                    (pendingCollaborationCount > 0
                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                      : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-800")
                  }
                >
                  <GitBranch className="size-3.5" />
                  跨院课程协作（{collaborationCount}）
                </button>
                <button
                  type="button"
                  onClick={() => onOpenCoordination("exceptions")}
                  className={
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition " +
                    (pendingExceptionsCount > 0
                      ? "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100"
                      : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-800")
                  }
                >
                  <Users className="size-3.5" />
                  特殊学籍核对（{pendingExceptionsCount}/{exceptionsCount}）
                </button>
              </>
            )}
            {onGoPoints && (
              <button
                type="button"
                onClick={onGoPoints}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
              >
                去核定指标点 α 映射 →
              </button>
            )}
          </div>
        </div>
      )}

      {sourceProblems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-6 text-amber-900">
          <div className="mb-1 flex items-center gap-1.5 font-bold">
            <AlertTriangle className="size-3.5 shrink-0" />
            源成绩台账解析异常（{sourceProblems.length} 项）
          </div>
          {sourceProblems.map((p) => (
            <p key={p}>• {p}</p>
          ))}
        </div>
      )}

      {counts.selfBlockedPending > 0 && canDoReview && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-xs text-sky-900">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-700" />
          <span>
            当前有 <strong>{counts.selfBlockedPending} 门</strong>
            「待复核」课程由您本人导入或任课。按交叉复核规范，系统已自动禁用自审勾选，须由本专业其他管理员或院级管理员完成复核。
          </span>
        </div>
      )}

      {csvError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          {csvError}
        </div>
      )}

      {csvPending.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm text-sky-950">
              CSV 导入预览（共匹配 {csvPending.length} 门课程）
            </strong>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                className={primaryBtn}
                onClick={() => void submitCsvImport()}
              >
                确认导入并进入待复核
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => setCsvPending([])}
              >
                取消
              </button>
            </div>
          </div>
          <div className="max-h-52 space-y-1.5 overflow-auto rounded-xl border border-sky-100 bg-white p-3">
            {csvPending.map((r) => (
              <div
                key={r.course}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5 last:border-none last:pb-0"
              >
                <span className="font-semibold text-slate-900">
                  {r.course}
                  {r.fuzzy && (
                    <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      规范化匹配自「{r.rawCourse}」
                    </span>
                  )}
                </span>
                <span className="font-mono text-slate-600 tabular-nums">
                  {Object.entries(r.scores)
                    .map(
                      ([id, v]) =>
                        `${id}: ${formatAttainment(cycle.scores[r.course]?.[id], 4, "—")} → ${v.toFixed(4)}`,
                    )
                    .join("  |  ")}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. 唯一结构化数据主工作台 */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        {/* 顶部工具栏：左=统一四态筛选 + 来源筛选，右=采集导入 + 批量复核 */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["ALL", `全部 (${counts.all})`],
                ["待报送", `待报送 (${counts.waitingSubmit})`],
                ["待复核", `待复核 (${counts.waitingReview})`],
                ["退回", `已退回 (${counts.returned})`],
                ["通过", `已通过 (${counts.approved})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStatusFilter(key);
                  setPage(1);
                  setSelectedCourses([]);
                }}
                className={
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (statusFilter === key
                    ? "bg-sky-700 text-white shadow-xs"
                    : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
                }
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canWrite && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv"
                  hidden
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCsvFile(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  className={btn}
                  onClick={() => downloadCsvTemplate(state.courses, cycle)}
                >
                  <Download className="size-3.5" />
                  下载 CSV 模板
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={btn}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="size-3.5" />
                  导入 CSV
                </button>
                {onGoWizardBatch && (
                  <button
                    type="button"
                    disabled={busy}
                    className={aiBtn}
                    onClick={onGoWizardBatch}
                  >
                    <Sparkles className="size-3.5" />
                    AI 识别汇总报告
                  </button>
                )}
              </>
            )}
            {canDoReview && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className={btn}
                  onClick={() =>
                    setSelectedCourses(
                      filteredRows
                        .filter(
                          (r) => r.reviewable && r.reviewStatus === "待复核",
                        )
                        .map((r) => r.course.name),
                    )
                  }
                >
                  全选可复核项
                </button>
                <button
                  type="button"
                  disabled={busy || selectedCourses.length === 0}
                  className={primaryBtn}
                  onClick={() => void submitReview(true, selectedCourses)}
                >
                  批量通过 ({selectedCourses.length})
                </button>
              </>
            )}
          </div>
        </div>

        {/* 次级筛选行：搜索 + 来源过滤 + 仅看可复核 */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="搜索课程名称、教师或指标点…"
                className="w-60 rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500 focus:bg-white"
              />
            </div>
            <select
              aria-label="按数据来源筛选"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilterKey);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500"
            >
              <option value="ALL">全部来源</option>
              <option value="DIRECT_GRADEBOOK">平台台账直连</option>
              <option value="REPORT_OR_MANUAL">报告 / 手工导入</option>
              <option value="COLLABORATION">跨院协作报送</option>
              <option value="PENDING">未报送</option>
            </select>
            {canDoReview && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={onlyReviewable}
                  onChange={(e) => {
                    setOnlyReviewable(e.target.checked);
                    setPage(1);
                  }}
                />
                仅看我可复核
              </label>
            )}
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            共匹配 {filteredRows.length} 门课程 · 第 {safePage}/{totalPages} 页
          </span>
        </div>

        {/* 固定列对齐的主表（分页，无嵌套滚动条） */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                {canDoReview && (
                  <th className="w-9 px-3 py-2.5 text-center font-semibold">
                    选
                  </th>
                )}
                <th className="w-[22%] px-3 py-2.5 font-semibold">
                  支撑课程 / 任课教师
                </th>
                <th className="w-[15%] px-3 py-2.5 font-semibold">
                  支撑指标点 & α 映射
                </th>
                <th className="w-[27%] px-3 py-2.5 font-semibold">
                  课程目标（OBJ）达成度（4位精度）
                </th>
                <th className="w-[13%] px-3 py-2.5 font-semibold">
                  来源 / 参评证据
                </th>
                <th className="w-[10%] px-3 py-2.5 font-semibold">
                  {allowReview ? "复核状态" : "院级复核"}
                </th>
                <th className="px-3 py-2.5 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canDoReview ? 7 : 6}
                    className="py-10 text-center text-slate-400"
                  >
                    当前筛选条件下暂无匹配课程
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => {
                  const checked = selectedCourses.includes(row.course.name);
                  return (
                    <tr
                      key={row.course.name}
                      className={
                        "transition hover:bg-slate-50/70 " +
                        (row.belowThreshold ? "bg-rose-50/20" : "")
                      }
                    >
                      {canDoReview && (
                        <td className="px-3 py-3 text-center">
                          <input
                            type="checkbox"
                            disabled={!row.reviewable}
                            title={
                              row.reviewDisabledReason ?? "勾选以参与批量复核"
                            }
                            checked={checked}
                            onChange={(e) =>
                              setSelectedCourses((prev) =>
                                e.target.checked
                                  ? [...prev, row.course.name]
                                  : prev.filter((n) => n !== row.course.name),
                              )
                            }
                          />
                        </td>
                      )}
                      <td className="px-3 py-3">
                        <div className="font-bold text-slate-900">
                          {row.course.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          教师：
                          <span
                            className={
                              row.teacherName === "未分配"
                                ? "text-amber-700"
                                : "text-slate-600"
                            }
                          >
                            {row.teacherName}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {row.mapping.pointIds.map((pid) => (
                            <span
                              key={pid}
                              className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-sky-800"
                            >
                              {pid}
                            </span>
                          ))}
                        </div>
                        <div className="mt-1 text-[11px] tabular-nums">
                          {row.mapping.totalPoints === 0 ? (
                            <span className="text-slate-400">未关联指标点</span>
                          ) : row.mapping.allConfigured ? (
                            <span className="font-medium text-emerald-700">
                              ✓ {row.mapping.configuredPoints}/
                              {row.mapping.totalPoints} 项已核定 α
                            </span>
                          ) : (
                            <span className="font-medium text-amber-700">
                              ⚠ {row.mapping.configuredPoints}/
                              {row.mapping.totalPoints} 项已核定 α
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {row.objs.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {row.objs.map((o) => {
                              const low =
                                o.score !== null && o.score < state.threshold;
                              return (
                                <span
                                  key={o.id}
                                  title={`${o.id} · ${o.name}`}
                                  className={
                                    "inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums " +
                                    (o.score === null
                                      ? "bg-slate-100 text-slate-500"
                                      : low
                                        ? "bg-rose-100 text-rose-800 ring-1 ring-rose-200"
                                        : "bg-indigo-50 text-indigo-800")
                                  }
                                >
                                  <span>{o.id}</span>
                                  <span>
                                    {o.score !== null
                                      ? formatAttainment(o.score, 4, "—")
                                      : "—"}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            尚未配置课程目标（OBJ）
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-700">
                          {SOURCE_LABELS[row.sourceKind]}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                          {row.participantCount !== null
                            ? `${row.cohortEntries.length} 班 · ${row.participantCount} 人`
                            : row.submitted
                              ? "无单生明细"
                              : "—"}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          title={
                            row.reviewNote ||
                            row.reviewDisabledReason ||
                            undefined
                          }
                          className={
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                            (row.reviewStatus === "通过"
                              ? "bg-emerald-100 text-emerald-800"
                              : row.reviewStatus === "待复核"
                                ? "bg-sky-100 text-sky-800"
                                : row.reviewStatus === "退回"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-amber-100 text-amber-800")
                          }
                        >
                          {row.reviewStatus === "通过" && (
                            <CheckCircle2 className="size-3" />
                          )}
                          {row.reviewStatus}
                        </span>
                        {row.reviewStatus==="退回" && <p className="mt-1 max-w-60 text-xs break-words whitespace-pre-wrap text-rose-800">{row.reviewNote}</p>}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setDetailCourse(row.course.name);
                              setDetailTab(
                                readOnly
                                  ? row.cohortEntries.length > 0
                                    ? "gradebook"
                                    : "points"
                                  : "obj",
                              );
                            }}
                            className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 transition hover:bg-sky-100"
                          >
                            {canWrite
                              ? row.submitted
                                ? "编辑 / 证据"
                                : "录入 / 关联"
                              : "查看证据"}
                          </button>
                          {row.reviewable && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void submitReview(true, [row.course.name])
                                }
                                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                              >
                                通过
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void submitReview(false, [row.course.name])
                                }
                                className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                              >
                                退回
                              </button>
                            </>
                          )}
                          {canWrite &&
                            row.course.sourceCourseId &&
                            (row.reviewStatus === "待报送" ||
                              row.reviewStatus === "退回") && (
                              <button
                                type="button"
                                disabled={busy}
                                title="向任课教师发送站内催报提醒"
                                onClick={() =>
                                  void handleRemind(row.course.name)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-medium text-slate-600 hover:border-sky-300 hover:text-sky-700 disabled:opacity-40"
                              >
                                <Bell className="size-3" />
                                催报
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 分页控件 */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>
              显示第 {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredRows.length)} 条，共{" "}
              {filteredRows.length} 条
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={btn}
              >
                <ChevronLeft className="size-3.5" />
                上一页
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={btn}
              >
                下一页
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 3. 单课就地操作与证据溯源 3-Tab 弹窗（替代底部静默表单，同时恢复 cohort 参评人数明细） */}
      {activeDetailRow && (
        <AdminModal
          open
          onClose={() => setDetailCourse(null)}
          size="xl"
          busy={busy}
          title={`${activeDetailRow.course.name} · 课程目标达成与证据详情`}
          description={`任课教师：${activeDetailRow.teacherName} · 来源：${SOURCE_LABELS[activeDetailRow.sourceKind]} · 复核状态：${activeDetailRow.reviewStatus}`}
        >
          <div className="space-y-4">
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1">
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setDetailTab("obj")}
                  className={
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                    (detailTab === "obj"
                      ? "bg-white text-sky-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900")
                  }
                >
                  <FileSpreadsheet className="size-3.5" />
                  OBJ 录入 / 单课报告解析
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailTab("gradebook")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                  (detailTab === "gradebook"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900")
                }
              >
                <Link2 className="size-3.5" />
                平台台账与教学班参评证据（
                {activeDetailRow.cohortEntries.length}）
              </button>
              <button
                type="button"
                onClick={() => setDetailTab("points")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                  (detailTab === "points"
                    ? "bg-white text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900")
                }
              >
                <Database className="size-3.5" />
                关联指标点与 α 映射（{activeDetailRow.mapping.totalPoints}）
              </button>
            </div>

            {detailTab === "obj" && canWrite && (
              <CourseReportObjPanel
                key={activeDetailRow.course.name + cycle.id}
                course={activeDetailRow.course}
                state={state}
                cycle={cycle}
                disabled={locked}
                busy={busy}
                onSaveCourseObj={async (name, objectives, reason) => {
                  const ok = await onSaveCourseObj(name, objectives, reason);
                  if (ok) setDetailCourse(null);
                  return ok;
                }}
              />
            )}

            {detailTab === "gradebook" && (
              <CourseGradebookAndCohortPanel
                course={activeDetailRow.course}
                cycle={cycle}
                cohortEntries={activeDetailRow.cohortEntries}
                books={gradebooks.filter(
                  (b) =>
                    b.course.teacherId === activeDetailRow.course.teacherId &&
                    (!activeDetailRow.course.sourceCourseId ||
                      b.course.id === activeDetailRow.course.sourceCourseId),
                )}
                canEdit={canWrite}
                canReplace={canReplaceBinding}
                busy={busy}
                onSave={async (payload) => {
                  const ok = await onMutate(payload);
                  if (ok) setDetailCourse(null);
                  return ok;
                }}
              />
            )}

            {detailTab === "points" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    每个指标点独立核定课程目标分配比例 α（合计 = 1.00），有效权重
                    β = W × α。
                  </span>
                  {onGoPoints && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCourse(null);
                        onGoPoints();
                      }}
                      className="font-semibold text-sky-700 hover:underline"
                    >
                      前往指标点管理调整 α →
                    </button>
                  )}
                </div>
                {activeDetailRow.mapping.entries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
                    当前培养方案中该课程尚未关联指标点。
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {activeDetailRow.mapping.entries.map((entry) => (
                      <div key={entry.pointId} className="p-3.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-sky-100 px-2 py-0.5 font-mono font-bold text-sky-900">
                              指标点 {entry.pointId}
                            </span>
                            <span className="font-semibold text-slate-700 tabular-nums">
                              课程权重 W = {(entry.courseWeight * 100).toFixed(1)}%
                            </span>
                            {entry.level && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                                {entry.level}
                              </span>
                            )}
                          </div>
                          <span className="font-bold text-sky-800 tabular-nums">
                            对本指标达成度 A<sub>c</sub>：
                            {formatAttainment(entry.weightedScore, 4)}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {entry.pointDescription}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {entry.goals.length > 0 ? (
                            entry.goals.map((g) => (
                              <span
                                key={g.id}
                                className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-800 tabular-nums"
                              >
                                {g.id}: α={g.weight.toFixed(2)}, β=
                                {(entry.courseWeight * g.weight).toFixed(4)}
                              </span>
                            ))
                          ) : (
                            <span className="text-amber-700">
                              尚未核定本指标点的 OBJ 分配比例 α
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </AdminModal>
      )}
    </div>
  );
}

function CourseGradebookAndCohortPanel({
  course,
  cycle,
  cohortEntries,
  books,
  canEdit,
  canReplace,
  busy,
  onSave,
}: {
  course: Plan["courses"][number];
  cycle: Cycle;
  cohortEntries: NonNullable<Cycle["cohort"]>;
  books: Payload["gradebooks"];
  canEdit: boolean;
  canReplace: boolean;
  busy: boolean;
  onSave: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const binding = cycle.bindings?.[course.name];
  const [ids, setIds] = useState<string[]>(binding?.gradebookIds ?? []);
  const [mapping, setMapping] = useState<Record<string, string>>(
    binding?.goalMap ?? {},
  );
  const [why, setWhy] = useState("");

  return (
    <div className="space-y-4 text-xs">
      {/* L1 -> L2 教学班参评人数明细（原 workflow.tsx 死代码正式恢复至此） */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <h4 className="font-bold text-slate-900">
          教学班有效参评人数与单班达成度证据（L1 → L2）
        </h4>
        {cohortEntries.length === 0 ? (
          <p className="mt-1.5 text-slate-500">
            当前暂无平台直连教学班参评明细（若为 CSV / 报告导入或尚未绑定已发布成绩台账，则无单班参评记录）。
          </p>
        ) : (
          <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">教学班</th>
                  <th className="px-3 py-2 font-semibold">学期</th>
                  <th className="px-3 py-2 font-semibold">在班人数</th>
                  <th className="px-3 py-2 font-semibold">
                    各目标有效参评人数与单班达成度
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cohortEntries.map((item) => (
                  <tr key={item.className + item.term}>
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {item.className}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{item.term}</td>
                    <td className="px-3 py-2 tabular-nums">{item.count} 人</td>
                    <td className="px-3 py-2 font-mono text-slate-700 tabular-nums">
                      {item.goals
                        .map(
                          (g) =>
                            `${g.code}: ${g.participants}人 · ${g.value ?? "—"}`,
                        )
                        .join("  |  ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 平台成绩台账绑定配置 */}
      {canEdit && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900">
              绑定平台形成性评价成绩台账
            </h4>
            {binding && (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                已直连平台{canReplace ? "" : "（更换需院/校级确认）"}
              </span>
            )}
          </div>
          {!course.goals.length ? (
            <p className="text-amber-700">请先配置课程目标（OBJ）。</p>
          ) : (
            <>
              <div className="max-h-44 space-y-2 overflow-auto rounded-lg border border-slate-200 p-3">
                {books.length > 0 ? (
                  books.map((b) => (
                    <label
                      key={b.id}
                      className="flex items-start gap-2 text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={ids.includes(b.id)}
                        onChange={(e) =>
                          setIds((prev) =>
                            e.target.checked
                              ? [...prev, b.id]
                              : prev.filter((id) => id !== b.id),
                          )
                        }
                      />
                      <span>
                        <strong>
                          {b.course.name} · {b.course.term} · {b.classroom.name}
                        </strong>
                        {!b.currentPublicationId && (
                          <span className="ml-1 text-amber-700">
                            （未发布正式成绩）
                          </span>
                        )}
                        <span className="block text-[11px] text-slate-500">
                          源目标：
                          {b.scheme.outcomes
                            .map((o) => `${o.code} ${o.title}`)
                            .join("、")}
                        </span>
                      </span>
                    </label>
                  ))
                ) : (
                  <p className="text-slate-400">
                    该课程任课教师尚无可用的形成性评价成绩台账。
                  </p>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {course.goals.map((g) => (
                  <label
                    key={g.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2"
                  >
                    <span className="truncate font-semibold text-slate-700">
                      {g.id} · {g.name}
                    </span>
                    <input
                      className={field + " w-28"}
                      placeholder="源目标如 CO1"
                      value={mapping[g.id] ?? ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [g.id]: e.target.value,
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
              <textarea
                rows={2}
                className={field + " w-full"}
                placeholder="填写台账绑定依据（必填，将写入审计）"
                value={why}
                onChange={(e) => setWhy(e.target.value)}
              />
              <button
                type="button"
                disabled={
                  busy ||
                  !ids.length ||
                  !why.trim() ||
                  !course.goals.every((g) => mapping[g.id]?.trim())
                }
                className={primaryBtn}
                onClick={async () => {
                  if (
                    !binding &&
                    cycle.submitted[course.name] &&
                    !(await adminConfirm({
                      title: "切换为平台正式台账来源",
                      message:
                        "切换后将以平台已发布台账结果为准，并需重新复核。确认继续？",
                      confirmLabel: "确认绑定",
                      tone: "warning",
                    }))
                  ) {
                    return;
                  }
                  await onSave({
                    action: "binding",
                    cycleId: cycle.id,
                    targetCourse: course.name,
                    gradebookIds: ids,
                    goalMap: mapping,
                    reason: why.trim(),
                  });
                }}
              >
                保存绑定并读取正式结果
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
