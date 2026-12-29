"use client";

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
import type { Cycle, State } from "@/services/accreditation/schemas";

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

function downloadTextFile(fileName: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF" + content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PlanVersionHub({
  state,
  cycles,
  teachers,
  initialSubTab = "versions",
  busy,
  locked,
  onExportPlan,
  onFinalizePlan,
  onSyncCourseSyllabus,
  onGoWizard,
  onGoPoints,
  onGoInstances,
}: {
  state: State;
  cycles: Cycle[];
  teachers: TeacherOption[];
  initialSubTab?: "versions" | "syllabus";
  busy: boolean;
  locked: boolean;
  onExportPlan: () => void;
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
  onGoInstances: (cycleId?: string) => void;
}) {
  const [subTab, setSubTab] = useState<"versions" | "syllabus">(initialSubTab);
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | CourseCategory>("ALL");
  const [keyword, setKeyword] = useState("");
  const [parsingCourse, setParsingCourse] = useState<string | null>(null);
  const [parseError, setParseError] = useState("");
  const [syllabusModal, setSyllabusModal] = useState<ParsedSyllabusDraft | null>(null);
  const [summaryModalOpen, setSummaryModalOpen] = useState(false);

  const badPoints = useMemo(
    () =>
      state.points.filter((pt) => {
        const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
        return Math.abs(sum - 1) > 1e-6;
      }),
    [state.points],
  );

  const isFinalized = state.confirmed && state.approval?.status === "已通过";
  const statusLabel = isFinalized
    ? "当前学期已定版"
    : state.approval?.status === "待审核"
      ? "待审核"
      : state.approval?.status??"草稿（待送审）";

  const archivedCycles = cycles.filter((c) => c.locked);
  const currentCycle = cycles.find((c) => !c.locked) ?? cycles[0];

  const enrichedCourses = useMemo(
    () =>
      state.courses.map((course) => {
        const category = inferCourseCategory(course.name, course.category);
        const linkedPoints = state.points
          .filter((p) => p.supports.some((s) => s.course === course.name))
          .map((p) => p.id);
        return { ...course, effectiveCategory: category, linkedPoints };
      }),
    [state.courses, state.points],
  );

  const syllabusStats = useMemo(() => {
    const core = enrichedCourses.filter((c) => c.effectiveCategory === "CORE").length;
    const practice = enrichedCourses.filter((c) => c.effectiveCategory === "PRACTICE").length;
    const pub = enrichedCourses.filter((c) => c.effectiveCategory === "PUBLIC").length;
    const uploaded = enrichedCourses.filter(
      (c) => Boolean(c.syllabusName) || c.goals.length > 0,
    ).length;
    const syncedTeacher = enrichedCourses.filter(
      (c) => c.effectiveCategory !== "PUBLIC" && Boolean(c.sourceCourseId),
    ).length;
    return { core, practice, pub, uploaded, syncedTeacher };
  }, [enrichedCourses]);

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

  function handleExportSummaryCsv() {
    const header = [
      "课程名称",
      "课程归类",
      "支撑观测点",
      "教学大纲文档",
      "课程目标数",
      "课程目标明细",
      "责任教师",
      "教师端同步状态",
    ];
    const rows = enrichedCourses.map((c) => [
      c.name,
      CATEGORY_META[c.effectiveCategory].label,
      c.linkedPoints.join("、"),
      c.syllabusName || "尚未上传",
      String(c.goals.length),
      c.goals.map((g) => `${g.id}:${g.name}`).join("；"),
      c.effectiveCategory === "PUBLIC" ? "外院统筹" : c.teacher || "待分配",
      c.effectiveCategory === "PUBLIC"
        ? "仅收成绩不建课"
        : c.sourceCourseId
          ? "已同步教师端"
          : "待同步",
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    downloadTextFile(
      `${state.name}-${state.version}-专业教学大纲汇总.csv`,
      csv,
      "text/csv;charset=utf-8",
    );
  }

  function handleExportSummaryMarkdown() {
    const lines = [
      `# ${state.name}（${state.version}）专业教学大纲汇总`,
      "",
      `- 适用批次：${currentCycle?.name ?? "当前批次"}`,
      `- 方案规模：${state.requirements.length} 项毕业要求 · ${state.points.length} 个观测点 · ${state.courses.length} 门支撑课程`,
      `- 大纲关联进度：${syllabusStats.uploaded} / ${state.courses.length} 门`,
      `- 本院已同步教师端：${syllabusStats.syncedTeacher} / ${syllabusStats.core + syllabusStats.practice} 门`,
      "",
      "| 课程名称 | 归类 | 支撑观测点 | 大纲文档 | 课程目标（OBJ） | 责任教师 | 教师端状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...enrichedCourses.map((c) => {
        const objText =
          c.goals.length > 0
            ? c.goals.map((g) => `${g.id} ${g.name}`).join("<br/>")
            : "待提取";
        const teacherText =
          c.effectiveCategory === "PUBLIC" ? "外院统筹" : c.teacher || "待分配";
        const syncText =
          c.effectiveCategory === "PUBLIC"
            ? "仅收成绩"
            : c.sourceCourseId
              ? "已同步教师端"
              : "待分配同步";
        return `| ${c.name} | ${CATEGORY_META[c.effectiveCategory].label} | ${c.linkedPoints.join("、") || "-"} | ${c.syllabusName || "未上传"} | ${objText} | ${teacherText} | ${syncText} |`;
      }),
    ];
    downloadTextFile(
      `${state.name}-${state.version}-专业教学大纲汇总.md`,
      lines.join("\n"),
      "text/markdown;charset=utf-8",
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
            AI 支持解析：<strong>文本型 PDF</strong>、<strong>Word (.doc / .docx)</strong> 培养方案与教学大纲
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
                      (isFinalized
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800")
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
                  来源文档：<strong className="text-slate-700">{state.source}</strong> · 达标阈值{" "}
                  <strong className="text-slate-700 tabular-nums">
                    {state.threshold.toFixed(2)}
                  </strong>
                </p>

                {badPoints.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 text-xs text-rose-800">
                    <AlertTriangle className="size-3.5 shrink-0 text-rose-600" />
                    <span>
                      观测点 {badPoints.map((p) => p.id).join("、")} 权重和不为 1.00，请先微调后再定版。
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

                {!isFinalized && state.approval?.status!=="待审核" ? (
                  <button
                    type="button"
                    disabled={busy || locked || badPoints.length > 0}
                    onClick={async () => {
                      const confirmed = await adminConfirm({
                        title: "提交院级审核",
                        message: `确认将「${state.name} · ${state.version}」（${state.points.length}/${state.points.length} 观测点权重已通过校验）提交院级审核？\n\n请先确认逐指标 OBJ 分配已完成；提交后将进入院级审定，如需修改可随时撤回草稿。`,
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
                          ? "撤回送审后方案将回到「草稿」状态，可继续修改权重、课程大纲与 OBJ 映射后再重新提交院级审核。确认撤回？"
                          : "解除定版后方案将回到「草稿」状态，可重新调整结构权重后再提交审核。确认解除？",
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
                      : "撤回到草稿"}
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={onExportPlan}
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
                <div className="text-xs font-semibold text-slate-500">毕业要求</div>
                <div className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                  {state.requirements.length} 项
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">评价指标点</div>
                <div className="mt-1 text-xl font-extrabold text-sky-700 tabular-nums">
                  {state.points.length} 个
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">支撑课程数</div>
                <div className="mt-1 text-xl font-extrabold text-indigo-700 tabular-nums">
                  {state.courses.length} 门
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <div className="text-xs font-semibold text-slate-500">方案定版状态</div>
                <div
                  className={
                    "mt-1 text-base font-extrabold " +
                    (isFinalized ? "text-emerald-700" : "text-amber-700")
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
                  按年份留存培养方案版本与定版依据；局部微调观测点请前往「指标点管理」，关联教学大纲请切换上方标签。
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btn}
                  onClick={() => setSubTab("syllabus")}
                >
                  关联教学大纲 ({syllabusStats.uploaded}/{state.courses.length}) →
                </button>
                <button type="button" className={btn} onClick={onGoPoints}>
                  核对指标点权重矩阵 →
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">方案版本</th>
                    <th className="px-3 py-2.5 font-semibold">适用年级 / 批次</th>
                    <th className="px-3 py-2.5 font-semibold">来源文档</th>
                    <th className="px-3 py-2.5 font-semibold">结构规模</th>
                    <th className="px-3 py-2.5 font-semibold">状态</th>
                    <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-sky-50/30">
                    <td className="px-3 py-3 font-bold text-slate-900">
                      {state.version}
                    </td>
                    <td className="px-3 py-3 text-slate-700">
                      {currentCycle?.name ?? "当前批次"}
                    </td>
                    <td
                      className="max-w-xs truncate px-3 py-3 text-slate-600"
                      title={state.source}
                    >
                      {state.source}
                    </td>
                    <td className="px-3 py-3 text-slate-700 tabular-nums">
                      {state.requirements.length} 要求 · {state.points.length} 指标点 ·{" "}
                      {state.courses.length} 课
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={
                          "rounded-full px-2.5 py-0.5 font-bold " +
                          (isFinalized
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800")
                        }
                      >
                        {statusLabel}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex gap-3">
                        <button
                          type="button"
                          className="font-semibold text-sky-700 hover:underline"
                          onClick={onGoPoints}
                        >
                          查看指标
                        </button>
                        <button
                          type="button"
                          className="font-semibold text-slate-600 hover:underline"
                          onClick={onExportPlan}
                        >
                          导出
                        </button>
                      </div>
                    </td>
                  </tr>
                  {archivedCycles.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3 font-semibold text-slate-800">
                        {c.name} 归档快照
                      </td>
                      <td className="px-3 py-3 text-slate-600">{c.name}</td>
                      <td className="px-3 py-3 text-slate-500">
                        {c.archivedAt
                          ? `归档于 ${new Date(c.archivedAt).toLocaleDateString("zh-CN")}`
                          : "历史归档版本"}
                      </td>
                      <td className="px-3 py-3 text-slate-500 tabular-nums">
                        {state.requirements.length} 要求 · {state.points.length} 指标点 ·{" "}
                        {state.courses.length} 课
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">
                          历史归档
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          className="font-semibold text-sky-700 hover:underline"
                          onClick={() => onGoInstances(c.id)}
                        >
                          查看该届实例
                        </button>
                      </td>
                    </tr>
                  ))}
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
                {state.name}（{state.version}）· 上传课程大纲（PDF / Word）AI 自动提取课程目标（OBJ）；为本院课程分配责任教师后，系统按「同名优先绑定、无则自动建课」同步至教师端「课程管理」并标记「专业下发」。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSummaryModalOpen(true)}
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
                  <th className="px-3 py-2.5 font-semibold">责任教师与教师端同步</th>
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
                        <div className="font-bold text-slate-900">{course.name}</div>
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
                              <span className="max-w-[200px] truncate" title={course.syllabusName}>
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
                                  teachers.find((t) => t.id === nextTid)?.name || "";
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
                            (busy || locked || isParsing ? "pointer-events-none opacity-50" : "")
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
                              {course.syllabusName ? "更新大纲" : "上传并解析大纲"}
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

      {/* 一键生成专业教学大纲汇总弹窗（统一 AdminModal） */}
      <AdminModal
        open={summaryModalOpen}
        onClose={() => setSummaryModalOpen(false)}
        size="2xl"
        title={`${state.name}（${state.version}）· 专业教学大纲汇总表`}
        description={`已关联大纲 ${syllabusStats.uploaded}/${state.courses.length} 门 · 本院已同步教师端 ${syllabusStats.syncedTeacher}/${syllabusStats.core + syllabusStats.practice} 门 · 外院公共课 ${syllabusStats.pub} 门`}
        headerActions={
          <>
            <button
              type="button"
              onClick={handleExportSummaryCsv}
              className={primaryBtn}
            >
              <Download className="size-3.5" />
              导出 Excel / CSV
            </button>
            <button
              type="button"
              onClick={handleExportSummaryMarkdown}
              className={btn}
            >
              <FileText className="size-3.5" />
              导出 Markdown
            </button>
          </>
        }
      >
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">课程名称</th>
              <th className="px-3 py-2 font-semibold">归类</th>
              <th className="px-3 py-2 font-semibold">大纲与目标</th>
              <th className="px-3 py-2 font-semibold">责任教师</th>
              <th className="px-3 py-2 font-semibold">教师端同步</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {enrichedCourses.map((c) => (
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
                <td className="px-3 py-2.5 text-slate-600">
                  {c.syllabusName ? (
                    <span>
                      {c.syllabusName}（{c.goals.length} 个 OBJ）
                    </span>
                  ) : c.goals.length > 0 ? (
                    <span>已配 {c.goals.length} 个 OBJ</span>
                  ) : (
                    <span className="text-slate-400">未上传</span>
                  )}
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
