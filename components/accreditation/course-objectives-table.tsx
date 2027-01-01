"use client";
import { EvaluationBadge, StatusIcon } from "./evaluation-status";

import { assignedTeacherName } from "@/services/accreditation/course-source";
import { CourseResults } from "./course-results";
import { completionLabel, courseMaterials, requiredCourses } from "@/services/accreditation/course-scope";
import { OptionalMaterials } from "./optional-materials";
import { courseSnapshotRows } from "@/services/accreditation/course-snapshot";
import type { Report } from "@/services/accreditation/calculation.mjs";
import { ObjectiveLink } from "./objective-detail";
import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Database,
  Download,
  FileSpreadsheet,
  Info,
  Link2,
  Sparkles,
  Upload,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import {
  formatAttainment,
  getCourseDataSourceKind,
  matchImportedCourseName,
  courseStatusLabel,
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
  showReturned = false,
  state,
  cycle,
  report,
  statuses,
  sourceProblems,
  teachers = [],
  gradebooks = [],
  canReplaceBinding = false,
  readOnly = false,
  locked,
  busy,
  onGoWizardBatch,
  onGoPoints,
  onSaveCourseObj,
  onMutate,
}: {
  showReturned?: boolean;
  state: Plan;
  cycle: Cycle;
  report?: Report;
  statuses: Record<string, string>;
  sourceProblems: string[];
  teachers?: Array<{ id: string; name: string }>;
  gradebooks?: Payload["gradebooks"];
  canReplaceBinding?: boolean;
  readOnly?: boolean;
  locked: boolean;
  busy: boolean;
  onGoWizardBatch?: () => void;
  onGoPoints?: () => void;
  onSaveCourseObj: (
    courseName: string,
    objectives: Array<{
      id: string;
      name: string;
      alpha: number;
      score: number;
    }>,
    reason: string,
  ) => Promise<boolean>;
  onMutate: (input: Record<string, unknown>) => Promise<boolean>;
}) {
  const [statusFilter, setStatusFilter] = useState<StatusKey>(
    showReturned ? "退回" : "ALL",
  );
  const [sourceFilter, setSourceFilter] = useState<SourceFilterKey>("ALL");
  const [csvPending, setCsvPending] = useState<CsvImportRow[]>([]);
  const [csvError, setCsvError] = useState("");
  const [detailCourse, setDetailCourse] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"obj" | "gradebook" | "points">(
    "obj",
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canWrite = !locked && !readOnly;

  const teacherNameMap = useMemo(
    () => new Map(teachers.map((t) => [t.id, t.name])),
    [teachers],
  );

  const required = useMemo(()=>new Set(requiredCourses(state)),[state]);
  const materials = useMemo(()=>courseMaterials(state,cycle),[state,cycle]);
  const breakdown = useMemo(
    () => summarizeDataSourceBreakdown({...state,courses:state.courses.filter(c=>required.has(c.name) && !materials.invalidReportCourses.includes(c.name))}, cycle),
    [state, cycle, required, materials],
  );

  const rows = useMemo(() => {
    return courseSnapshotRows(state, cycle).map((row) => {
      const { course, submitted } = row;
      const support = required.has(course.name);
      const invalid = materials.invalidReportCourses.includes(course.name);
      const reviewStatus = (invalid ? "待报送" : statuses[course.name] ??
        (submitted ? "待复核" : "待报送")) as Exclude<StatusKey, "ALL">;
      const sourceKind = getCourseDataSourceKind(cycle, course.name);
      const teacherName = assignedTeacherName(
        course,
        teacherNameMap.get(course.teacherId),
      );
      const cohortEntries = (cycle.cohort ?? []).filter(
        (co) => co.course === course.name,
      );
      return {
        ...row,
        teacherName,
        reviewStatus,
        sourceKind,
        cohortEntries,
        reviewNote:
          cycle.reviews?.[course.name]?.status === reviewStatus
            ? cycle.reviews[course.name].reason
            : undefined,
        support,
        statusLabel: !support ? "非支撑课" : invalid ? "成绩待补齐" : courseStatusLabel(reviewStatus),
      };
    });
  }, [state, cycle, statuses, teacherNameMap, required, materials]);

  const counts = useMemo(() => {
    const supportRows =
      rows.filter(r=>r.support);
    const waitingSubmit = supportRows.filter(
      (r) => r.reviewStatus === "待报送",
    ).length;
    const waitingReview = supportRows.filter(
      (r) => r.reviewStatus === "待复核",
    ).length;
    const returned = supportRows.filter((r) => r.reviewStatus === "退回").length;
    const approved = supportRows.filter((r) => r.reviewStatus === "通过").length;
    return {
      all: materials.totalCourses,
      submitted: materials.reportCount,
      waitingSubmit,
      waitingReview,
      returned,
      approved,
    };
  }, [rows, materials]);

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
          throw new Error(
            `第 ${index + 2} 行重复填写了 ${matched} · ${goalId}`,
          );
        }
        entry.scores[goalId] = num;
        map.set(matched, entry);
      }
      setCsvPending([...map.values()]);
    } catch (e) {
      setCsvError(e instanceof Error ? e.message : "CSV 读取失败");
    }
  }

  async function submitCsvImport() {
    const reason = await adminPrompt({
      title: `确认导入 ${csvPending.length} 门课程目标达成度`,
      label: "数据来源、参评范围及替换依据（必填）",
      inputType: "textarea",
      placeholder: "例如：导入 2026 级期末课程教学质量汇总报告 CSV",
      confirmLabel: "确认导入课程数据",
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
      {/* 1. 顶部合并式单行 4 列指标条（减少独立卡片堆叠） */}
      <div className="grid grid-cols-2 divide-y divide-slate-100 rounded-2xl border border-slate-200/90 bg-white py-3 shadow-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">总支撑课程</div>
          <div className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">
            {counts.all} 门
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            达标阈值 {state.threshold.toFixed(2)}
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">有效已归集</div>
          <div className="mt-0.5 text-xl font-extrabold text-sky-700 tabular-nums">
            {counts.submitted} / {counts.all}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            直连 {breakdown.directCount} · 报告/手工{" "}
            {breakdown.manualOrReportCount} · 协作{" "}
            {breakdown.collaborationCount}
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">
            待院级审核 / 已退回
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-slate-400 tabular-nums">
            <span className="text-indigo-800">{counts.waitingReview}</span> /{" "}
            <span className="text-rose-800">{counts.returned}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            待报送 {counts.waitingSubmit} 门
          </div>
        </div>
        <div className="px-4 py-1">
          <div className="text-xs font-semibold text-slate-500">院级已通过</div>
          <div className="mt-0.5 text-xl font-extrabold text-emerald-700 tabular-nums">
            {counts.approved} 门
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            通过率{" "}
            {completionLabel(counts.approved,counts.all)}
          </div>
        </div>
      </div>

      <OptionalMaterials items={materials.optionalMaterials} />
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

      {counts.waitingReview > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-xs text-sky-900">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-700" />
          {cycle.phase === "院级审核"
            ? "达成度报告已送审。院级审核通过并发布后，支撑课程将同步显示为已通过。"
            : cycle.phase === "已退回"
              ? "达成度报告已退回，请按院级意见补正并重新送审。课程无需单独送审。"
              : "课程数据已保存。请在评价向导第五步提交达成度报告，院级审核通过后将同步更新课程状态。"}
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
                确认导入课程数据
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
        <CourseResults
          plan={state}
          cycleId={cycle.id}
          rows={rows}
          report={report}
          published={Boolean(
            cycle.snapshot ||
            cycle.archivedReport ||
            cycle.phase === "已发布" ||
            cycle.locked,
          )}
          controls={{
            filterKey:
              statusFilter === "ALL" && sourceFilter === "ALL"
                ? ""
                : statusFilter + "|" + sourceFilter,
            include: (row) =>
              (statusFilter === "ALL" || (row.support && row.reviewStatus === statusFilter)) &&
              (sourceFilter === "ALL" || row.sourceKind === sourceFilter),
            toolbar: (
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
              </div>
            ),
            status: (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["ALL", `全部 (${rows.length})`],
                    ["待报送", `待报送 (${counts.waitingSubmit})`],
                    ["待复核", `待院级审核 (${counts.waitingReview})`],
                    ["退回", `已退回 (${counts.returned})`],
                    ["通过", `已通过 (${counts.approved})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(key);
                    }}
                    aria-pressed={statusFilter === key}
                    className={
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                      (statusFilter === key
                        ? "bg-sky-700 text-white shadow-xs"
                        : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-800")
                    }
                  >
                    {key !== "ALL" && (
                      <StatusIcon status={courseStatusLabel(key)} selected={statusFilter === key} />
                    )}
                    {label}
                  </button>
                ))}
              </div>
            ),
            source: (
              <select
                aria-label="按数据来源筛选"
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value as SourceFilterKey);
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-sky-500"
              >
                <option value="ALL">全部来源</option>
                <option value="DIRECT_GRADEBOOK">平台台账直连</option>
                <option value="REPORT_OR_MANUAL">报告 / 手工导入</option>
                <option value="COLLABORATION">跨院协作报送</option>
                <option value="PENDING">未报送</option>
              </select>
            ),
            cells: (row) => (
              <>
                <td className="min-w-0 wrap-anywhere @3xl:px-3 @3xl:py-2.5">
                  <div className="mb-0.5 text-[11px] text-slate-500 @3xl:hidden">
                    来源 / 参评证据
                  </div>
                  <div className="font-medium text-slate-700">
                    {SOURCE_LABELS[row.sourceKind]}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                    {row.participants !== null
                      ? `${row.cohortEntries.length} 班 · ${row.participants} 人`
                      : row.submitted
                        ? "无单生明细"
                        : "—"}
                  </div>
                </td>
                <td className="min-w-0 wrap-anywhere @3xl:px-3 @3xl:py-2.5">
                  <EvaluationBadge
                    status={row.statusLabel}
                    title={row.reviewStatus === "待复核" ? "随达成度报告统一审核" : row.reviewNote}
                  />
                  {row.reviewStatus === "退回" && (
                    <p className="mt-1 max-w-60 text-xs break-words whitespace-pre-wrap text-rose-800">
                      {row.reviewNote}
                    </p>
                  )}
                </td>
                <td className="text-right @3xl:px-3 @3xl:py-2.5">
                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCourse(row.course.name);
                        setDetailTab(
                          !canWrite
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
                    {canWrite &&
                      row.course.sourceCourseId &&
                      (row.reviewStatus === "待报送" ||
                        row.reviewStatus === "退回") && (
                        <button
                          type="button"
                          disabled={busy}
                          title="向任课教师发送站内催报提醒"
                          onClick={() => void handleRemind(row.course.name)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-medium text-slate-600 hover:border-sky-300 hover:text-sky-700 disabled:opacity-40"
                        >
                          <Bell className="size-3" />
                          催报
                        </button>
                      )}
                  </div>
                </td>
              </>
            ),
          }}
        />
      </section>

      {/* 3. 单课就地操作与证据溯源 3-Tab 弹窗（替代底部静默表单，同时恢复 cohort 参评人数明细） */}
      {activeDetailRow && (
        <AdminModal
          open
          onClose={() => setDetailCourse(null)}
          size="xl"
          busy={busy}
          title={`${activeDetailRow.course.name} · 课程目标达成与证据详情`}
          badge={<EvaluationBadge status={activeDetailRow.statusLabel} />}
          description={[
            activeDetailRow.teacherName && "任课教师：" + activeDetailRow.teacherName,
            "来源：" + SOURCE_LABELS[activeDetailRow.sourceKind],
          ].filter(Boolean).join(" · ")}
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
                关联指标点与 OBJ 映射（{activeDetailRow.mapping.totalPoints}）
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
                    b.course.id === activeDetailRow.course.sourceCourseId,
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
                    每个指标点对应本课程的一个
                    OBJ，贡献值为课程权重乘以该目标的达成度。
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
                      前往指标点管理调整 OBJ →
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
                              课程权重 W ={" "}
                              {(entry.courseWeight * 100).toFixed(1)}%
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
                                <ObjectiveLink
                                  course={activeDetailRow.course.name}
                                  goal={g.id}
                                />{" "}
                                {entry.alphaValid ? "" : "· 待核对"}
                              </span>
                            ))
                          ) : (
                            <span className="text-amber-700">
                              尚未选择本指标点对应的 OBJ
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
            当前暂无平台直连教学班参评明细（若为 CSV /
            报告导入或尚未绑定已发布成绩台账，则无单班参评记录）。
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

      {/* 只有已关联的平台课程才可直连成绩台账。 */}
      {canEdit && course.sourceCourseId && (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900">
              关联平台成绩台账（选填）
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
                      <ObjectiveLink course={course.name} goal={g.id} /> ·{" "}
                      {g.name}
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
