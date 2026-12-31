"use client";

import { planBadgeClass } from "./plan-status-style";
import { planStatusLabel } from "@/services/accreditation/plan-status";
import { useMemo, useState, type ChangeEvent } from "react";
import { AdminModal } from "@/components/ui/admin-modal";
import { adminConfirm } from "@/components/ui/admin-dialog";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  History,
  Info,
  Loader2,
  Lock,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import {
  planColumns,
  planRows,
  planWorkbook,
  syllabusWorkbook,
} from "@/services/accreditation/plan-workbook";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";

type CourseCategory = "CORE" | "PRACTICE" | "PUBLIC";

interface TeacherOption {
  id: string;
  name: string;
}

interface ParsedSyllabusDraft {
  courseName: string;
  fileName: string;
  summary: string;
  goals: { id: string; name: string }[];
  usedAi: boolean;
  teacherId: string;
  category: CourseCategory;
}

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-40";
const aiBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";

const PUBLIC_COURSE_PATTERN =
  /高等数学|大学物理|大学英语|体育|思政|思想道德|中国近现代史|马克思主义|习近平|毛泽东|形势与政策|军事|心理|创新创业|劳动教育|职业规划|线性代数|概率论|复变函数|物理实验/i;
const PRACTICE_COURSE_PATTERN =
  /课程设计|实习|实训|毕业设计|毕业论文|综合实践|实验|竞赛/i;

export function inferCourseCategory(
  name: string,
  saved?: CourseCategory,
): CourseCategory {
  if (saved) return saved;
  if (PUBLIC_COURSE_PATTERN.test(name)) return "PUBLIC";
  if (PRACTICE_COURSE_PATTERN.test(name)) return "PRACTICE";
  return "CORE";
}

const CATEGORY_META: Record<
  CourseCategory,
  { label: string; badgeClass: string; desc: string }
> = {
  CORE: {
    label: "本院核心课",
    badgeClass: "bg-sky-50 text-sky-800 ring-1 ring-sky-200",
    desc: "自动同步至教师端「课程管理」",
  },
  PRACTICE: {
    label: "本院实践环节",
    badgeClass: "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200",
    desc: "自动同步至教师端「课程管理」",
  },
  PUBLIC: {
    label: "外院公共课",
    badgeClass: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
    desc: "仅收成绩，不向本院教师下发建课",
  },
};

function enrichCourses(state: Plan) {
  return state.courses.map((course) => {
    const category = inferCourseCategory(course.name, course.category);
    const linkedPoints = state.points
      .filter((p) => p.supports.some((s) => s.course === course.name))
      .map((p) => p.id);
    return { ...course, effectiveCategory: category, linkedPoints };
  });
}

function getSyllabusStats(enrichedCourses: ReturnType<typeof enrichCourses>) {
  const core = enrichedCourses.filter(
    (c) => c.effectiveCategory === "CORE",
  ).length;
  const practice = enrichedCourses.filter(
    (c) => c.effectiveCategory === "PRACTICE",
  ).length;
  const pub = enrichedCourses.filter(
    (c) => c.effectiveCategory === "PUBLIC",
  ).length;
  const uploaded = enrichedCourses.filter(
    (c) => Boolean(c.syllabusName) || c.goals.length > 0,
  ).length;
  const syncedTeacher = enrichedCourses.filter(
    (c) => c.effectiveCategory !== "PUBLIC" && Boolean(c.sourceCourseId),
  ).length;
  return { core, practice, pub, uploaded, syncedTeacher };
}

export function summaryRows(plan: Plan) {
  return enrichCourses(plan).map((c) => [
    c.name,
    CATEGORY_META[c.effectiveCategory].label,
    c.linkedPoints.join("、"),
    c.syllabusName || "尚未上传",
    c.goals.length,
    c.goals.map((g) => `${g.id}:${g.name}`).join("；"),
    c.effectiveCategory === "PUBLIC" ? "外院统筹" : c.teacher || "待分配",
    c.effectiveCategory === "PUBLIC"
      ? "仅收成绩不建课"
      : c.sourceCourseId
        ? "已同步教师端"
        : "待同步",
  ]);
}

export function PlanVersionHub({
  state,
  cycles,
  currentCycle,
  teachers,
  initialSubTab = "versions",
  busy,
  locked,
  onExportPlan,
  onFinalizePlan,
  onSyncCourseSyllabus,
  onGoWizard,
  onGoPoints,
}: {
  state: State;
  cycles: Cycle[];
  currentCycle?: Cycle;
  teachers: TeacherOption[];
  initialSubTab?: "versions" | "syllabus";
  busy: boolean;
  locked: boolean;
  onExportPlan: (
    cycleId: string,
    kind: "方案" | "大纲",
    download: () => void,
  ) => void;
  onFinalizePlan: (mode: "lock" | "unlock", reason: string) => Promise<boolean>;
  onSyncCourseSyllabus: (payload: {
    targetCourse: string;
    category?: CourseCategory;
    teacherId?: string;
    syllabusName?: string;
    syllabusSummary?: string;
    goals?: { id: string; name: string }[];
    syncToTeacherCourse?: boolean;
    reason: string;
  }) => Promise<boolean>;
  onGoWizard: () => void;
  onGoPoints: () => void;
}) {
  const [subTab, setSubTab] = useState<"versions" | "syllabus">(initialSubTab);
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | CourseCategory>(
    "ALL",
  );
  const [keyword, setKeyword] = useState("");
  const [parsingCourse, setParsingCourse] = useState<string | null>(null);
  const [parseError, setParseError] = useState("");
  const [syllabusModal, setSyllabusModal] =
    useState<ParsedSyllabusDraft | null>(null);
  const [preview, setPreview] = useState<{
    kind: "方案" | "大纲";
    cycleId: string;
  } | null>(null);

  const badPoints = useMemo(
    () =>
      state.points.filter((pt) => {
        const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
        return Math.abs(sum - 1) > 1e-6;
      }),
    [state.points],
  );

  const isFinalized = state.confirmed && state.approval?.status === "已通过";
  const statusLabel = planStatusLabel(
    state.approval?.status,
    currentCycle?.locked,
  );
  const enrichedCourses = useMemo(() => enrichCourses(state), [state]);
  const syllabusStats = useMemo(
    () => getSyllabusStats(enrichedCourses),
    [enrichedCourses],
  );
  const active = currentCycle ?? cycles[0];
  const selected = cycles.find((c) => c.id === preview?.cycleId);
  const versionFor = (c: Cycle) => c.snapshot?.plan ?? c.plan ?? state;
  const versions = cycles
    .filter(
      (c) => c.id === active?.id || c.snapshot?.plan || c.plan || c.locked,
    )
    .sort(
      (a, b) =>
        versionFor(b).version.localeCompare(versionFor(a).version, "zh-CN", {
          numeric: true,
        }) || b.name.localeCompare(a.name, "zh-CN", { numeric: true }),
    );
  const summary = selected ? versionFor(selected) : state;
  const summaryCourses = useMemo(
    () => (summary === state ? enrichedCourses : enrichCourses(summary)),
    [summary, state, enrichedCourses],
  );
  const summaryStats = useMemo(
    () => getSyllabusStats(summaryCourses),
    [summaryCourses],
  );

  const filteredCourses = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return enrichedCourses.filter((c) => {
      if (categoryFilter !== "ALL" && c.effectiveCategory !== categoryFilter) {
        return false;
      }
      if (kw) {
        const hitName = c.name.toLowerCase().includes(kw);
        const hitTeacher = (c.teacher || "").toLowerCase().includes(kw);
        const hitPoints = c.linkedPoints.some((pid) => pid.includes(kw));
        return hitName || hitTeacher || hitPoints;
      }
      return true;
    });
  }, [enrichedCourses, categoryFilter, keyword]);

  async function handleUploadSyllabusFile(
    courseName: string,
    currentTeacherId: string,
    currentCategory: CourseCategory,
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setParseError("");
    setParsingCourse(courseName);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("courseName", courseName);
      const response = await fetch("/api/accreditation/ai/parse-syllabus", {
        method: "POST",
        body: formData,
      });
      const json = (await response.json()) as {
        success: boolean;
        error?: string;
        data?: {
          fileName: string;
          summary: string;
          goals: { id: string; name: string }[];
          usedAi: boolean;
        };
      };
      if (!response.ok || !json.success || !json.data) {
        throw new Error(json.error || "教学大纲解析失败");
      }
      setSyllabusModal({
        courseName,
        fileName: json.data.fileName,
        summary: json.data.summary,
        goals: json.data.goals,
        usedAi: json.data.usedAi,
        teacherId: currentTeacherId,
        category: currentCategory,
      });
    } catch (e) {
      setParseError(
        `《${courseName}》大纲解析失败：${e instanceof Error ? e.message : "请检查文件格式"}`,
      );
    } finally {
      setParsingCourse(null);
    }
  }

  function exportVersion(c: Cycle, kind: "方案" | "大纲") {
    const plan = versionFor(c);
    onExportPlan(c.id, kind, () => {
      const bytes =
        kind === "方案"
          ? planWorkbook(plan)
          : syllabusWorkbook(summaryRows(plan));
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download =
        [
          plan.name,
          plan.version,
          c.name,
          kind === "方案" ? "培养方案" : "教学大纲汇总",
        ].join("-") + ".xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
  }

  function versionActions(c: Cycle) {
    return (
      <div className="inline-grid grid-cols-2 gap-x-1 gap-y-1 font-medium whitespace-nowrap">
        {(["方案", "大纲"] as const).map((kind) => (
          <div key={kind} className="contents">
            <button
              type="button"
              className="rounded-md bg-sky-50 px-2.5 py-1.5 text-sky-800 transition hover:bg-sky-100"
              onClick={() => setPreview({ kind, cycleId: c.id })}
            >
              查看{kind}
            </button>
            <button
              type="button"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-slate-600 transition hover:bg-slate-100 hover:text-sky-800 disabled:opacity-50"
              title={`导出${kind}`}
              aria-label={`导出${c.name}${kind}`}
              onClick={() => exportVersion(c, kind)}
            >
              <Download className="size-3" aria-hidden="true" />
              导出
            </button>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 顶部双子标签切换栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-2 shadow-xs">
        <div className="inline-flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab("versions")}
            className={
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition " +
              (subTab === "versions"
                ? "bg-sky-700 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")
            }
          >
            <FileCheck2 className="size-3.5" />
            培养方案版本与定版
          </button>
          <button
            type="button"
            onClick={() => setSubTab("syllabus")}
            className={
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition " +
              (subTab === "syllabus"
                ? "bg-sky-700 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")
            }
          >
            <BookOpen className="size-3.5" />
            按培养方案关联教学大纲
            <span
              className={
                "rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums " +
                (subTab === "syllabus"
                  ? "bg-white/20 text-white"
                  : "bg-sky-50 text-sky-700")
              }
            >
              {syllabusStats.uploaded}/{state.courses.length}
            </span>
          </button>
        </div>

        {/* AI 支持文档格式清晰提示 */}
        <div className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50/80 px-3 py-1.5 text-[11px] font-medium text-indigo-800">
          <Info className="size-3.5 shrink-0 text-indigo-600" />
          <span>
            AI 支持解析：<strong>文本型 PDF</strong>、
            <strong>Word (.doc / .docx)</strong> 培养方案与教学大纲
          </span>
        </div>
      </div>

      {/* 子标签 ①：培养方案版本与定版 */}
      {subTab === "versions" && (
        <>
          <section className="rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50/75 via-white to-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                      planBadgeClass(statusLabel)
                    }
                  >
                    {isFinalized ? (
                      <Lock className="size-3" />
                    ) : (
                      <FileCheck2 className="size-3" />
                    )}
                    {statusLabel}
                  </span>
                  {currentCycle && (
                    <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      适用批次：{currentCycle.name}
                    </span>
                  )}
                  <span
                    className={
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                      (badPoints.length === 0
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-rose-50 text-rose-700 ring-1 ring-rose-200")
                    }
                  >
                    {badPoints.length === 0
                      ? `权重校验 ${state.points.length}/${state.points.length} 通过`
                      : `${badPoints.length} 项权重异常待核对`}
                  </span>
                </div>

                <h2 className="mt-2.5 text-xl font-extrabold text-slate-900">
                  {state.name} · {state.version}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  来源文档：
                  <strong className="text-slate-700">{state.source}</strong> ·
                  达标阈值{" "}
                  <strong className="text-slate-700 tabular-nums">
                    {state.threshold.toFixed(2)}
                  </strong>
                </p>

                {badPoints.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-800">
                    <AlertTriangle className="size-3.5 shrink-0 text-rose-600" />
                    <span>
                      观测点 {badPoints.map((p) => p.id).join("、")} 权重和不为
                      1.00，请先微调后再定版。
                    </span>
                    <button
                      type="button"
                      onClick={onGoPoints}
                      className="font-bold text-rose-700 underline underline-offset-2"
                    >
                      立即前往核对 →
                    </button>
                  </div>
                )}

                {locked && (
                  <p className="mt-2 text-xs font-medium text-amber-800">
                    当前批次已送审、发布或归档，方案已冻结为只读定版。
                  </p>
                )}
              </div>

              {/* 精简后仅保留 3 个高频核心动作按钮（移除冗余 导入PDF/JSON） */}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={aiBtn} onClick={onGoWizard}>
                  <Sparkles className="size-3.5" />
                  上传新版并 AI 解析
                </button>

                {!isFinalized && state.approval?.status !== "待审核" ? (
                  <button
                    type="button"
                    disabled={busy || locked || badPoints.length > 0}
                    onClick={async () => {
                      const confirmed = await adminConfirm({
                        title: "提交院级审核",
                        message: `确认将「${state.name} · ${state.version}」（${state.points.length}/${state.points.length} 观测点权重已通过校验）提交院级审核？\n\n请先确认逐指标 OBJ 分配已完成；提交后将进入院级审定，如需修改可撤回送审。`,
                        confirmLabel: "确认送审",
                        tone: "primary",
                      });
                      if (confirmed) {
                        void onFinalizePlan(
                          "lock",
                          `提交审核：${currentCycle?.name ?? "当前学期"} 培养方案`,
                        );
                      }
                    }}
                    className={primaryBtn}
                    title={
                      badPoints.length > 0
                        ? "请先修正权重异常观测点后再定版"
                        : "锁定权重结构并生效为当前学期方案"
                    }
                  >
                    <CheckCircle2 className="size-3.5" />
                    提交院级审核
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || locked}
                    onClick={async () => {
                      const isPendingReview =
                        state.approval?.status === "待审核";
                      const confirmed = await adminConfirm({
                        title: isPendingReview
                          ? "撤回院级送审"
                          : "解除方案定版",
                        message: isPendingReview
                          ? "撤回送审后方案将回到「待报送」状态，可继续修改权重、课程大纲与 OBJ 映射后再重新提交院级审核。确认撤回？"
                          : "解除定版后方案将回到「待报送」状态，可重新调整结构权重后再提交审核。确认解除？",
                        confirmLabel: isPendingReview ? "确认撤回" : "确认解除",
                        tone: "warning",
                      });
                      if (confirmed) {
                        void onFinalizePlan(
                          "unlock",
                          isPendingReview
                            ? "撤回送审以继续修订"
                            : "解除方案定版以继续修订",
                        );
                      }
                    }}
                    className={btn}
                  >
                    <Unlock className="size-3.5" />
                    {state.approval?.status === "待审核"
                      ? "撤回送审（修改）"
                      : "解除定版"}
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy || !active}
                  onClick={() => exportVersion(active, "方案")}
                  className={btn}
                >
                  <Download className="size-3.5" />
                  导出方案
                </button>
              </div>
            </div>

            {/* 4 项核心结构规模卡 */}
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">
                  毕业要求
                </div>
                <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                  {state.requirements.length} 项
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">
                  评价指标点
                </div>
                <div className="mt-1 text-xl font-extrabold text-sky-700 tabular-nums">
                  {state.points.length} 个
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">
                  支撑课程数
                </div>
                <div className="mt-1 text-xl font-extrabold text-indigo-700 tabular-nums">
                  {state.courses.length} 门
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">
                  方案审核状态
                </div>
                <div
                  className={
                    "mt-1 text-base font-extrabold " +
                    planBadgeClass(statusLabel, true)
                  }
                >
                  {statusLabel}
                </div>
              </div>
            </div>
          </section>

          {/* 历年培养方案版本归档库（完整保留「结构规模」列） */}
          <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
                  <History className="size-4 text-sky-700" />
                  历年培养方案版本库
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  共 {versions.length}{" "}
                  个版本，按年份从新到旧排列。选择对应版本查看或导出方案与大纲。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btn}
                  onClick={() => setSubTab("syllabus")}
                >
                  关联教学大纲 ({syllabusStats.uploaded}/{state.courses.length})
                  →
                </button>
                <button type="button" className={btn} onClick={onGoPoints}>
                  核对指标点权重矩阵 →
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[1000px] table-fixed text-left text-xs">
                <colgroup>
                  <col className="w-32" />
                  <col className="w-24" />
                  <col />
                  <col className="w-[22%]" />
                  <col className="w-[12%]" />
                  <col className="w-[18%]" />
                </colgroup>
                <thead className="bg-slate-50 text-slate-600">
                  <tr className="[&_th]:px-3 [&_th]:py-3 [&_th]:font-semibold">
                    <th scope="col">方案版本</th>
                    <th scope="col">适用批次</th>
                    <th scope="col">来源文档</th>
                    <th scope="col" className="text-center">
                      结构规模
                    </th>
                    <th scope="col" className="text-center">
                      审核状态
                    </th>
                    <th scope="col" className="text-center">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 border-t border-slate-200">
                  {versions.map((c) => {
                    const current = c.id === active?.id;
                    const plan = versionFor(c);
                    const label = current
                      ? statusLabel
                      : planStatusLabel(
                          c.snapshot?.approval?.status ??
                            c.planApproval?.status,
                          c.locked,
                        );
                    const [source, note] =
                      plan.source.split(/(?=（AI [^）]+）$)/u);
                    return (
                      <tr
                        key={c.id}
                        aria-current={current ? "true" : undefined}
                        className="bg-white transition-colors hover:bg-sky-50/70 [&_td]:px-3 [&_td]:py-3"
                      >
                        <th
                          scope="row"
                          className={`bg-transparent! px-3 py-3 text-sm font-semibold text-slate-900 ${current ? "shadow-[inset_3px_0_0_#0284c7]" : ""}`}
                        >
                          {plan.version}
                          {current && (
                            <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                              当前
                            </span>
                          )}
                        </th>
                        <td className="text-slate-600">{c.name}</td>
                        <td className="text-slate-700" title={plan.source}>
                          <div className="line-clamp-2 leading-5 break-all">
                            {source || "未记录来源"}
                          </div>
                          {note && (
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              {note.slice(1, -1)}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mx-auto grid max-w-60 grid-cols-3 divide-x divide-slate-200 text-center">
                            {[
                              ["毕业要求", plan.requirements.length],
                              ["指标点", plan.points.length],
                              ["课程", plan.courses.length],
                            ].map(([key, value]) => (
                              <div key={key}>
                                <div className="text-sm font-semibold text-slate-900 tabular-nums">
                                  {value}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {key}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="text-center">
                          <span
                            className={`inline-block rounded-full px-2.5 py-1 font-semibold whitespace-nowrap ${planBadgeClass(label)}`}
                          >
                            {label}
                          </span>
                        </td>
                        <td className="text-center">{versionActions(c)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* 子标签 ②：按培养方案关联教学大纲 + 教师端课程下发 + 大纲汇总 */}
      {subTab === "syllabus" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                按培养方案关联教学大纲
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {state.name}（{state.version}）· 上传课程大纲（PDF / Word）AI
                自动提取课程目标（OBJ）；为本院课程分配责任教师后，系统按「同名优先绑定、无则自动建课」同步至教师端「课程管理」并标记「专业下发」。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!active}
                onClick={() => setPreview({ kind: "大纲", cycleId: active.id })}
                className={primaryBtn}
              >
                <FileSpreadsheet className="size-3.5" />
                一键生成大纲汇总
              </button>
            </div>
          </div>

          {parseError && (
            <div className="mt-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              <span>{parseError}</span>
              <button
                type="button"
                onClick={() => setParseError("")}
                className="text-rose-500 hover:text-rose-800"
              >
                <X className="size-4" />
              </button>
            </div>
          )}

          {/* 课程三类分流筛选 + 搜索栏 */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["ALL", `全部课程 (${state.courses.length})`],
                  ["CORE", `本院核心课 (${syllabusStats.core})`],
                  ["PRACTICE", `本院实践环节 (${syllabusStats.practice})`],
                  ["PUBLIC", `外院公共课 (${syllabusStats.pub})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategoryFilter(key)}
                  className={
                    "rounded-xl px-3 py-1.5 text-xs font-semibold transition " +
                    (categoryFilter === key
                      ? "bg-sky-100 text-sky-900 ring-1 ring-sky-300"
                      : "bg-slate-100/80 text-slate-600 hover:bg-slate-200/70")
                  }
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索课程名、教师或观测点…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pr-3 pl-8 text-xs text-slate-700 outline-none focus:border-sky-400 focus:bg-white"
              />
            </div>
          </div>

          {/* 课程大纲与教师同步列表 */}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">培养方案课程</th>
                  <th className="px-3 py-2.5 font-semibold">课程归类</th>
                  <th className="px-3 py-2.5 font-semibold">教学大纲与 OBJ</th>
                  <th className="px-3 py-2.5 font-semibold">
                    责任教师与教师端同步
                  </th>
                  <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCourses.map((course) => {
                  const cat = course.effectiveCategory;
                  const isParsing = parsingCourse === course.name;
                  return (
                    <tr key={course.name} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3">
                        <div className="font-bold text-slate-900">
                          {course.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          支撑观测点：{course.linkedPoints.join("、") || "暂无"}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <select
                          disabled={busy || locked}
                          value={cat}
                          aria-label={`${course.name} 课程归类`}
                          onChange={(e) => {
                            const nextCat = e.target.value as CourseCategory;
                            void onSyncCourseSyllabus({
                              targetCourse: course.name,
                              category: nextCat,
                              reason: `调整《${course.name}》归类为${CATEGORY_META[nextCat].label}`,
                            });
                          }}
                          className={
                            "rounded-lg px-2 py-1 text-[11px] font-bold outline-none " +
                            CATEGORY_META[cat].badgeClass
                          }
                        >
                          <option value="CORE">本院核心课</option>
                          <option value="PRACTICE">本院实践环节</option>
                          <option value="PUBLIC">外院公共课</option>
                        </select>
                      </td>
                      <td className="px-3 py-3">
                        {course.syllabusName || course.goals.length > 0 ? (
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-emerald-700">
                              <FileText className="size-3.5 shrink-0" />
                              <span
                                className="max-w-[200px] truncate"
                                title={course.syllabusName}
                              >
                                {course.syllabusName || "已配置课程目标"}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {course.goals.slice(0, 4).map((g) => (
                                <span
                                  key={g.id}
                                  className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700"
                                  title={g.name}
                                >
                                  {g.id}
                                </span>
                              ))}
                              {course.goals.length > 4 && (
                                <span className="text-[10px] text-slate-400">
                                  +{course.goals.length - 4}
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">尚未上传大纲</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {cat === "PUBLIC" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500">
                            外院开设 · 仅收成绩不建课
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              disabled={busy || locked}
                              value={course.teacherId || ""}
                              aria-label={`${course.name} 责任教师`}
                              onChange={(e) => {
                                const nextTid = e.target.value;
                                const teacherName =
                                  teachers.find((t) => t.id === nextTid)
                                    ?.name || "";
                                void onSyncCourseSyllabus({
                                  targetCourse: course.name,
                                  category: cat,
                                  teacherId: nextTid,
                                  syncToTeacherCourse: Boolean(nextTid),
                                  reason: nextTid
                                    ? `分配《${course.name}》责任教师为 ${teacherName} 并同步教师端课程`
                                    : `取消《${course.name}》责任教师分配`,
                                });
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 outline-none focus:border-sky-400"
                            >
                              <option value="">待分配本院教师…</option>
                              {teachers.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                            {course.sourceCourseId && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                                <UserCheck className="size-3" />
                                已同步教师端
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <label
                          className={
                            "inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-[11px] font-bold text-sky-800 transition hover:bg-sky-100 " +
                            (busy || locked || isParsing
                              ? "pointer-events-none opacity-50"
                              : "")
                          }
                        >
                          {isParsing ? (
                            <>
                              <Loader2 className="size-3 animate-spin" />
                              AI 解析中…
                            </>
                          ) : (
                            <>
                              <Upload className="size-3" />
                              {course.syllabusName
                                ? "更新大纲"
                                : "上传并解析大纲"}
                            </>
                          )}
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx"
                            hidden
                            disabled={busy || locked || isParsing}
                            onChange={(e) =>
                              void handleUploadSyllabusFile(
                                course.name,
                                course.teacherId || "",
                                cat,
                                e,
                              )
                            }
                          />
                        </label>
                      </td>
                    </tr>
                  );
                })}
                {filteredCourses.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      没有匹配的课程记录
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* AI 教学大纲解析核对弹窗（统一 AdminModal） */}
      <AdminModal
        open={Boolean(syllabusModal)}
        onClose={() => setSyllabusModal(null)}
        busy={busy}
        size="lg"
        badge={
          syllabusModal ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
              <Sparkles className="size-3" />
              {syllabusModal.usedAi ? "AI 大纲解析完成" : "大纲结构提取完成"}
            </span>
          ) : null
        }
        title={
          syllabusModal
            ? `核对《${syllabusModal.courseName}》教学大纲与课程目标`
            : ""
        }
        description={
          syllabusModal ? `来源文件：${syllabusModal.fileName}` : undefined
        }
        footer={
          syllabusModal ? (
            <>
              <button
                type="button"
                onClick={() => setSyllabusModal(null)}
                className={btn}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const cleanGoals = syllabusModal.goals
                    .map((g) => ({ id: g.id.trim(), name: g.name.trim() }))
                    .filter((g) => g.id && g.name);
                  const ok = await onSyncCourseSyllabus({
                    targetCourse: syllabusModal.courseName,
                    category: syllabusModal.category,
                    teacherId:
                      syllabusModal.category === "PUBLIC"
                        ? ""
                        : syllabusModal.teacherId,
                    syllabusName: syllabusModal.fileName,
                    syllabusSummary: syllabusModal.summary,
                    goals: cleanGoals,
                    syncToTeacherCourse:
                      syllabusModal.category !== "PUBLIC" &&
                      Boolean(syllabusModal.teacherId),
                    reason: `上传并核对《${syllabusModal.courseName}》教学大纲（${syllabusModal.fileName}）`,
                  });
                  if (ok) setSyllabusModal(null);
                }}
                className={primaryBtn}
              >
                <CheckCircle2 className="size-3.5" />
                {syllabusModal.category !== "PUBLIC" && syllabusModal.teacherId
                  ? "保存大纲并同步至教师端"
                  : "保存教学大纲与目标"}
              </button>
            </>
          ) : null
        }
      >
        {syllabusModal && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                大纲摘要
              </label>
              <textarea
                rows={2}
                value={syllabusModal.summary}
                onChange={(e) =>
                  setSyllabusModal((prev) =>
                    prev ? { ...prev, summary: e.target.value } : prev,
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 outline-none focus:border-sky-400"
              />
            </div>

            {syllabusModal.category !== "PUBLIC" && (
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  同步下发至责任教师（保存时自动在教师端「课程管理」绑定或建课）
                </label>
                <select
                  value={syllabusModal.teacherId}
                  onChange={(e) =>
                    setSyllabusModal((prev) =>
                      prev ? { ...prev, teacherId: e.target.value } : prev,
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-sky-400"
                >
                  <option value="">暂不分配（仅保存大纲与 OBJ）</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  识别的课程目标（OBJ，共 {syllabusModal.goals.length} 项）
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSyllabusModal((prev) =>
                      prev
                        ? {
                            ...prev,
                            goals: [
                              ...prev.goals,
                              {
                                id: `OBJ-${prev.goals.length + 1}`,
                                name: "",
                              },
                            ],
                          }
                        : prev,
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                >
                  <Plus className="size-3.5" />
                  新增目标
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {syllabusModal.goals.map((g, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={g.id}
                      onChange={(e) =>
                        setSyllabusModal((prev) => {
                          if (!prev) return prev;
                          const next = [...prev.goals];
                          next[idx] = { ...next[idx], id: e.target.value };
                          return { ...prev, goals: next };
                        })
                      }
                      className="w-24 shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-sky-400"
                    />
                    <input
                      type="text"
                      value={g.name}
                      placeholder="输入课程目标描述"
                      onChange={(e) =>
                        setSyllabusModal((prev) => {
                          if (!prev) return prev;
                          const next = [...prev.goals];
                          next[idx] = { ...next[idx], name: e.target.value };
                          return { ...prev, goals: next };
                        })
                      }
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSyllabusModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                goals: prev.goals.filter((_, i) => i !== idx),
                              }
                            : prev,
                        )
                      }
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={preview?.kind === "方案" && !!selected}
        onClose={() => setPreview(null)}
        size="2xl"
        title={`${summary.name}（${summary.version}）· 培养方案`}
        description={`${selected?.name} · ${summary.requirements.length} 项毕业要求 · ${summary.points.length} 个指标点 · ${summary.courses.length} 门支撑课程`}
        headerActions={
          <button
            type="button"
            className={primaryBtn}
            disabled={busy}
            onClick={() => selected && exportVersion(selected, "方案")}
          >
            <Download className="size-3.5" />
            导出 Excel
          </button>
        }
      >
        {preview?.kind === "方案" && <PlanSummaryTable plan={summary} />}
      </AdminModal>

      {/* 一键生成专业教学大纲汇总弹窗（统一 AdminModal） */}
      <AdminModal
        open={preview?.kind === "大纲" && !!selected}
        onClose={() => setPreview(null)}
        size="2xl"
        title={`${summary.name}（${summary.version}）· 专业教学大纲汇总表`}
        description={`${selected?.name} · 已关联大纲 ${summaryStats.uploaded}/${summary.courses.length} 门 · 本院已同步教师端 ${summaryStats.syncedTeacher}/${summaryStats.core + summaryStats.practice} 门 · 外院公共课 ${summaryStats.pub} 门`}
        headerActions={
          <button
            type="button"
            disabled={busy}
            onClick={() => selected && exportVersion(selected, "大纲")}
            className={primaryBtn}
          >
            <Download className="size-3.5" />
            导出 Excel
          </button>
        }
      >
        <table className="w-full min-w-[760px] table-fixed text-left text-xs [overflow-wrap:anywhere]">
          <colgroup>
            <col className="w-[26%]" />
            <col className="w-[15%]" />
            <col className="w-[22%]" />
            <col className="w-[13%]" />
            <col className="w-[12%]" />
            <col className="w-[12%]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-slate-50 whitespace-nowrap text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">课程名称</th>
              <th className="px-3 py-2 font-semibold">归类</th>
              <th className="px-3 py-2 font-semibold">支撑指标点</th>
              <th className="px-3 py-2 text-center font-semibold">
                课程目标数
              </th>
              <th className="px-3 py-2 font-semibold">责任教师</th>
              <th className="px-3 py-2 font-semibold">教师端同步</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {summaryCourses.map((c) => (
              <tr key={c.name}>
                <td className="px-3 py-2.5 font-semibold text-slate-900">
                  {c.name}
                </td>
                <td className="px-3 py-2.5">
                  <span
                    className={
                      "rounded-md px-2 py-0.5 text-[10px] font-bold " +
                      CATEGORY_META[c.effectiveCategory].badgeClass
                    }
                  >
                    {CATEGORY_META[c.effectiveCategory].label}
                  </span>
                </td>
                <td className="px-3 py-2.5 leading-5 text-slate-600 tabular-nums">
                  {c.linkedPoints.length
                    ? c.linkedPoints.map((id, index) => (
                        <span
                          key={id}
                          className="inline-block whitespace-nowrap"
                        >
                          {id}
                          {index < c.linkedPoints.length - 1 && "、"}
                        </span>
                      ))
                    : "—"}
                </td>
                <td
                  className="px-3 py-2.5 text-center text-slate-700 tabular-nums"
                  title={c.syllabusName}
                >
                  {c.goals.length}
                </td>
                <td className="px-3 py-2.5 text-slate-700">
                  {c.effectiveCategory === "PUBLIC"
                    ? "外院统筹"
                    : c.teacher || "待分配"}
                </td>
                <td className="px-3 py-2.5">
                  {c.effectiveCategory === "PUBLIC" ? (
                    <span className="text-slate-400">仅收成绩</span>
                  ) : c.sourceCourseId ? (
                    <span className="font-semibold text-emerald-700">
                      已同步 ✓
                    </span>
                  ) : (
                    <span className="text-amber-600">待分配</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdminModal>
    </div>
  );
}

export function PlanSummaryTable({ plan }: { plan: Plan }) {
  return (
    <table className="w-full min-w-[700px] table-fixed border-separate border-spacing-0 border-t border-l border-slate-300 text-left text-xs leading-5 text-slate-800">
      <colgroup>
        <col className="w-[23%]" />
        <col className="w-[34%]" />
        <col className="w-[33%]" />
        <col className="w-[10%]" />
      </colgroup>
      <thead className="sticky top-0 z-10 bg-slate-100 text-center">
        <tr>
          {planColumns.map((title) => (
            <th
              key={title}
              scope="col"
              className="border-r border-b border-slate-300 px-2 py-2.5 font-semibold"
            >
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="[&_td]:border-r [&_td]:border-b [&_td]:border-slate-300 [&_td]:px-3 [&_td]:py-2 [&_td]:break-words">
        {planRows(plan).map(({ values, requirementSpan, pointSpan }, i) => (
          <tr key={i} className="hover:bg-sky-50">
            {requirementSpan > 0 && (
              <td
                rowSpan={requirementSpan}
                className="align-middle font-medium"
              >
                {values[0]}
              </td>
            )}
            {pointSpan > 0 && (
              <td rowSpan={pointSpan} className="align-top">
                <span className="font-medium">
                  {String(values[1]).match(/^\d+-\d+/)?.[0]}
                </span>{" "}
                {String(values[1]).replace(/^\d+-\d+\s*/, "")}
              </td>
            )}
            <td>{values[2]}</td>
            <td className="text-center tabular-nums">{values[3]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
