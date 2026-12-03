"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import { courseSummaryCoverage } from "@/services/quality-reports/summary-coverage";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";
import { withClassroomQuery } from "@/lib/course-classroom";
import { SectionPanel } from "@/components/ui/workspace";
import { WorkflowNavigation } from "@/components/ui/workflow-navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { FileDropzone } from "@/components/ui/file-dropzone";
import Link from "next/link";
import { ReportStatusField } from "./report-status-field";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import { REPORT_WORKFLOW_STEPS, reportWorkflowStage } from "./workflow";

interface GradebookOption {
  id: string;
  classroom: { id: string; name: string };
  scheme: { versionNumber: number };
  currentPublication: { id: string; versionNumber: number } | null;
  outcomeAttainmentRuns: Array<{
    id: string;
    versionNumber: number;
    gradebookPublicationId: string;
  }>;
}
export interface ReportItem {
  classroom: { id: string | null; name: string } | null;
  templateName: string;
  id: string;
  versionNumber: number;
  sourceType: "PLATFORM" | "UPLOAD";
  status: "QUEUED" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  reviewStatus: "PENDING_REVIEW" | "APPROVED";
  aiStatus: "NOT_ATTEMPTED" | "SUCCEEDED" | "FALLBACK" | string;
  narrativeSnapshotJson: unknown;
  reviewedNarrativeJson: unknown;
  reviewedAt: string | null;
  reviewComment: string | null;
  createdAt: string;
  backgroundJob: { progress: number; errorCode: string | null } | null;
}

function SourceReadyIndicator({ label }: { label: string }) {
  return (
    <CircleCheck
      aria-label={label}
      role="img"
      className="size-5 shrink-0 fill-emerald-700 text-white"
      strokeWidth={2.5}
    />
  );
}

function ReviewCompletionIndicator({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const complete = value.trim().length > 0;
  const Icon = complete ? CircleCheck : CircleAlert;
  return (
    <span
      aria-label={`${label}${complete ? "已填写" : "待填写"}`}
      className="shrink-0"
      role="img"
      title={`${label}${complete ? "已填写" : "待填写"}`}
    >
      <Icon
        aria-hidden="true"
        className={`size-5 ${complete ? "fill-emerald-700 text-white" : "fill-red-700 text-white"}`}
        strokeWidth={2.5}
      />
    </span>
  );
}

interface Workspace {
  surveys: Array<{ id: string; title: string; classroomId: string }>;
  classrooms: Array<{ id: string; name: string }>;
  gradebooks: GradebookOption[];
  reports: ReportItem[];
  metadataDefaults: {
    gradeComposition: string;
    courseNature: string;
    credits: number;
    majorClass: string;
    college: string;
    major: string;
    teachingMethodDetails: string;
    scoringCriteria: string;
    publishedSyllabusVersion: number | null;
  };
}
interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

interface Narrative {
  gradeAnalysis: string;
  outcomeAnalysis: string;
  outcomeDetails: Array<{ code: string; analysis: string }>;
  studentEvaluation: string;
  courseSummary: string;
  improvementMeasures: string;
}

interface QualityAuditIssue {
  code: string;
  severity: "ERROR" | "WARNING" | "INFO";
  category: string;
  title: string;
  message: string;
  action: string;
}

interface QualityAudit {
  status: "READY" | "NEEDS_REVIEW" | "INCOMPLETE";
  counts: { errors: number; warnings: number; info: number };
  issues: QualityAuditIssue[];
}

const qualityAuditSeverity = {
  ERROR: { order: 0, label: "严重", color: "bg-red-50 text-red-700" },
  WARNING: { order: 1, label: "待完善", color: "bg-amber-50 text-amber-800" },
  INFO: { order: 2, label: "提示", color: "bg-sky-50 text-sky-800" },
} as const;

interface ReportMetadata {
  courseNature: string;
  credits: string;
  majorClass: string;
  college: string;
  major: string;
  teachingMethodDetails: string;
  scoringCriteria: string;
}

function narrativeValue(value: unknown): Narrative | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const outcomeDetails = Array.isArray(item.outcomeDetails)
    ? item.outcomeDetails.flatMap((detail) => {
        if (!detail || typeof detail !== "object" || Array.isArray(detail))
          return [];
        const record = detail as Record<string, unknown>;
        return typeof record.code === "string" &&
          typeof record.analysis === "string"
          ? [{ code: record.code, analysis: record.analysis }]
          : [];
      })
    : [];
  for (const key of [
    "gradeAnalysis",
    "outcomeAnalysis",
    "studentEvaluation",
    "courseSummary",
    "improvementMeasures",
  ])
    if (typeof item[key] !== "string") return null;
  return {
    gradeAnalysis: item.gradeAnalysis as string,
    outcomeAnalysis: item.outcomeAnalysis as string,
    outcomeDetails,
    studentEvaluation: item.studentEvaluation as string,
    courseSummary: item.courseSummary as string,
    improvementMeasures: item.improvementMeasures as string,
  };
}

function qualityAuditValue(value: unknown): QualityAudit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const audit = (value as Record<string, unknown>).qualityAudit;
  if (!audit || typeof audit !== "object" || Array.isArray(audit)) return null;
  const record = audit as Record<string, unknown>;
  if (
    !["READY", "NEEDS_REVIEW", "INCOMPLETE"].includes(String(record.status)) ||
    !Array.isArray(record.issues) ||
    !record.counts ||
    typeof record.counts !== "object"
  )
    return null;
  const counts = record.counts as Record<string, unknown>;
  const issues = record.issues.flatMap((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const current = item as Record<string, unknown>;
    if (
      typeof current.code !== "string" ||
      !["ERROR", "WARNING", "INFO"].includes(String(current.severity)) ||
      typeof current.category !== "string" ||
      typeof current.title !== "string" ||
      typeof current.message !== "string" ||
      typeof current.action !== "string"
    )
      return [];
    return [current as unknown as QualityAuditIssue];
  });
  return {
    status: record.status as QualityAudit["status"],
    counts: {
      errors: Number(counts.errors) || 0,
      warnings: Number(counts.warnings) || 0,
      info: Number(counts.info) || 0,
    },
    issues,
  };
}

export function ReviewEditor({
  courseId,
  report,
  onApproved,
}: {
  courseId: string | null;
  report: ReportItem;
  onApproved: () => Promise<void>;
}) {
  const initial = narrativeValue(report.narrativeSnapshotJson);
  const qualityAudit = qualityAuditValue(report.narrativeSnapshotJson);
  const auditIssues = qualityAudit?.issues.sort(
    (left, right) =>
      qualityAuditSeverity[left.severity].order -
      qualityAuditSeverity[right.severity].order,
  );
  const [draft, setDraft] = useState<Narrative | null>(initial);
  const [reviewComment, setReviewComment] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!draft)
    return (
      <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
        AI 初稿结构无效，不能进入审核；请重新生成报告。
      </p>
    );
  const setField = (
    field: Exclude<keyof Narrative, "outcomeDetails">,
    value: string,
  ) =>
    setDraft((current) => (current ? { ...current, [field]: value } : current));
  async function approve() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        courseId
          ? `/api/teacher/courses/${courseId}/quality-reports/${report.id}/review`
          : `/api/teacher/quality-reports/standalone/${report.id}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...draft, reviewComment }),
        },
      );
      const payload = (await response.json()) as ApiEnvelope<unknown>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告审核失败");
      setConfirmOpen(false);
      await onApproved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "报告审核失败");
    } finally {
      setBusy(false);
    }
  }
  const fields: Array<{
    key: Exclude<keyof Narrative, "outcomeDetails">;
    label: string;
  }> = [
    { key: "gradeAnalysis", label: "成绩分析" },
    { key: "outcomeAnalysis", label: "课程目标总体分析" },
    { key: "studentEvaluation", label: "学生评价概括" },
    { key: "courseSummary", label: "课程总结" },
    { key: "improvementMeasures", label: "持续改进措施" },
  ];
  return (
    <div className="mt-5 min-w-0 space-y-6 border-t border-slate-200 pt-5">
      <h3 className="text-base font-semibold text-slate-900">AI 分析初稿</h3>
      {auditIssues?.length ? (
        <section aria-label="初稿完整性审查">
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {auditIssues.map((issue) => {
              const { label, color } = qualityAuditSeverity[issue.severity];
              return (
                <li
                  className="grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-3 py-3 text-sm"
                  key={issue.code}
                >
                  <span
                    className={`justify-self-center rounded-full px-2.5 py-1 text-center text-xs font-semibold whitespace-nowrap ${color}`}
                  >
                    {label}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium text-slate-900">{issue.title}</p>
                    <p className="text-slate-700">{issue.message}</p>
                    <p className="text-xs leading-5 text-slate-600">
                      建议操作 {issue.action}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {fields.slice(0, 2).map((field) => (
        <label
          className="block text-base font-medium text-slate-800"
          key={field.key}
        >
          {field.label}
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <AutoResizeTextarea
              className="min-w-0 flex-1 rounded-md border bg-white px-4! py-3! leading-relaxed"
              maxLength={3000}
              onChange={(event) => setField(field.key, event.target.value)}
              required
              value={draft[field.key]}
            />
            <ReviewCompletionIndicator
              label={field.label}
              value={draft[field.key]}
            />
          </div>
        </label>
      ))}
      {draft.outcomeDetails.map((detail, index) => (
        <label
          className="block text-base font-medium text-slate-800"
          key={detail.code}
        >
          课程目标 {detail.code} 分析
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <AutoResizeTextarea
              className="min-w-0 flex-1 rounded-md border bg-white px-4! py-3! leading-relaxed"
              maxLength={3000}
              onChange={(event) =>
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        outcomeDetails: current.outcomeDetails.map(
                          (item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, analysis: event.target.value }
                              : item,
                        ),
                      }
                    : current,
                )
              }
              required
              value={detail.analysis}
            />
            <ReviewCompletionIndicator
              label={`课程目标 ${detail.code} 分析`}
              value={detail.analysis}
            />
          </div>
        </label>
      ))}
      {fields.slice(2).map((field) => (
        <label
          className="block text-base font-medium text-slate-800"
          key={field.key}
        >
          {field.label}
          <div className="mt-2 flex min-w-0 items-center gap-2">
            <AutoResizeTextarea
              className="min-w-0 flex-1 rounded-md border bg-white px-4! py-3! leading-relaxed"
              maxLength={3000}
              onChange={(event) => setField(field.key, event.target.value)}
              required
              value={draft[field.key]}
            />
            <ReviewCompletionIndicator
              label={field.label}
              value={draft[field.key]}
            />
          </div>
        </label>
      ))}
      <label className="block text-base font-medium text-slate-800">
        本次审核备注（选填，仅平台留痕）
        <AutoResizeTextarea
          className="mt-2 block w-full rounded-md border bg-white px-4! py-3! leading-relaxed"
          minRows={2}
          maxLength={1000}
          onChange={(event) => setReviewComment(event.target.value)}
          value={reviewComment}
        />
      </label>
      <div className="border-t border-slate-200 pt-4 text-sm">
        <p className="font-medium">课程总结 · 四项内容核对</p>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {courseSummaryCoverage(draft.courseSummary).map((topic) => (
            <li
              key={topic.label}
              className={topic.covered ? "text-emerald-800" : "text-amber-800"}
            >
              {topic.covered ? "已提及" : "待补充"} · {topic.label}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-600">
          按主题词辅助检查，不能替代教师核实事实、数值和论证。资料不足可写明待补充；模板格式保持不变。
        </p>
      </div>
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <a
          className="rounded-md border bg-white px-3 py-2 text-sm"
          href={
            courseId
              ? `/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=draft-docx`
              : `/api/teacher/quality-reports/standalone/${report.id}/download?artifact=draft-docx`
          }
        >
          下载 AI 审核稿
        </a>
        <button
          className="rounded-md bg-sky-700 px-3 py-2 text-sm text-white disabled:opacity-50"
          disabled={busy}
          onClick={() => {
            setError(null);
            setConfirmOpen(true);
          }}
          type="button"
        >
          {busy ? "正在生成正式版…" : "确认审核并生成正式 DOCX"}
        </button>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title={`核对并确认报告 v${report.versionNumber}`}
        confirmLabel="确认并生成正式 DOCX"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void approve()}
      >
        <p>
          请确认已核对所有统计、分析文字和改进措施。确认后将生成不可变的正式
          DOCX，审核意见、签字和日期仍留给平台外审查。
        </p>
        {qualityAudit?.counts.errors ? (
          <p className="text-warning">
            自动审查仍有 {qualityAudit.counts.errors}{" "}
            项严重数据缺口。确认不会补造缺失数据，正式报告仍会保留对应说明。
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

export function QualityReportWorkspace({
  courseId,
  classroomId,
  initialGradebookId,
  focusedReportId,
}: {
  courseId: string;
  classroomId?: string;
  initialGradebookId?: string;
  focusedReportId?: string;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [reportFilter, setReportFilter] = useState("ALL");
  const [reportClassroomId, setReportClassroomId] = useState(
    classroomId ?? "ALL",
  );
  const [sourceType, setSourceType] = useState<"PLATFORM" | "UPLOAD">(
    "PLATFORM",
  );
  const [gradebookId, setGradebookId] = useState("");
  const [uploadClassroomId, setUploadClassroomId] = useState(classroomId ?? "");
  const [metadata, setMetadata] = useState<ReportMetadata | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateSelection, setTemplateSelection] = useState<TemplateSelection>(
    {},
  );
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** 输入与已生成记录完全一致时后端会复用旧记录（不新建任务），这里把这件事说清楚。 */
  const [duplicate, setDuplicate] = useState<{
    versionNumber: number;
    status: string;
    running: boolean;
  } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  /**
   * 服务端按 classroomId 过滤报告列表。上传成绩时可以选另一个班（默认还会取
   * 第一个已发布成绩的班），若仍按页面的班级过滤，新生成的记录根本不会出现在
   * 「生成记录」里，看起来就是点了没反应。生成到别的班时把范围放宽到全部。
   */
  const [listClassroomId, setListClassroomId] = useState<string | undefined>(
    classroomId,
  );
  const load = useCallback(
    async (scope: string | undefined = listClassroomId) => {
      const response = await fetch(
        withClassroomQuery(
          `/api/teacher/courses/${courseId}/quality-reports`,
          scope,
        ),
        { cache: "no-store" },
      );
      const payload = (await response.json()) as ApiEnvelope<Workspace>;
      if (!response.ok || !payload.success || !payload.data)
        throw new Error(payload.error ?? "报告工作区加载失败");
      setWorkspace(payload.data);
      setRefreshError(null);
      const availableGradebooks = payload.data.gradebooks.filter(
        (item) => item.currentPublication,
      );
      const defaultGradebook =
        availableGradebooks.find((item) => item.id === initialGradebookId) ??
        availableGradebooks.find((item) => item.classroom.id === classroomId) ??
        availableGradebooks[0];
      setGradebookId(
        (current) =>
          availableGradebooks.find((item) => item.id === current)?.id ??
          defaultGradebook?.id ??
          "",
      );
      setUploadClassroomId(
        (current) => current || defaultGradebook?.classroom.id || "",
      );
      setMetadata(
        (current) =>
          current ?? {
            courseNature: payload.data!.metadataDefaults.courseNature,
            credits: payload.data!.metadataDefaults.credits
              ? String(payload.data!.metadataDefaults.credits)
              : "",
            majorClass:
              payload.data!.classrooms.find((item) => item.id === scope)
                ?.name ||
              payload.data!.metadataDefaults.majorClass ||
              defaultGradebook?.classroom.name ||
              "",
            college: payload.data!.metadataDefaults.college,
            major: payload.data!.metadataDefaults.major,
            teachingMethodDetails:
              payload.data!.metadataDefaults.teachingMethodDetails,
            scoringCriteria: payload.data!.metadataDefaults.scoringCriteria,
          },
      );
    },
    [courseId, classroomId, listClassroomId, initialGradebookId],
  );
  useEffect(() => {
    void load().catch((reason: unknown) =>
      setError(reason instanceof Error ? reason.message : "报告工作区加载失败"),
    );
  }, [load]);
  useEffect(() => {
    if (
      !workspace?.reports.some(
        (item) => item.status === "QUEUED" || item.status === "PROCESSING",
      )
    )
      return;
    const timer = window.setInterval(
      () =>
        void load().catch((reason: unknown) =>
          setRefreshError(
            reason instanceof Error ? reason.message : "进度更新失败，请重试",
          ),
        ),
      2500,
    );
    return () => window.clearInterval(timer);
  }, [load, workspace?.reports]);
  const classroomOptions = useMemo(
    () =>
      Array.from(
        new Map(
          [
            ...(workspace?.classrooms ?? []),
            ...(workspace?.gradebooks ?? []).map((item) => item.classroom),
          ].map((item) => [item.id, item]),
        ).values(),
      ),
    [workspace?.gradebooks, workspace?.classrooms],
  );
  const [surveyMode, setSurveyMode] = useState<"NONE" | "PLATFORM" | "UPLOAD">(
    "NONE",
  );
  const [surveyFile, setSurveyFile] = useState<File | null>(null);
  const [selectedSurveyId, setSelectedSurveyId] = useState("");
  const [surveyFieldsReady, setSurveyFieldsReady] = useState(false);
  const [surveyHeaders, setSurveyHeaders] = useState<string[]>([]);
  const [surveyBusy, setSurveyBusy] = useState(false);
  const [surveyError, setSurveyError] = useState("");
  const surveyClassroomId =
    sourceType === "PLATFORM"
      ? workspace?.gradebooks.find((item) => item.id === gradebookId)?.classroom
          .id
      : uploadClassroomId;
  const surveyOptions =
    workspace?.surveys.filter(
      (item) => item.classroomId === surveyClassroomId,
    ) ?? [];
  const selectedSurvey = surveyOptions.find(
    (item) => item.id === selectedSurveyId,
  );

  async function previewSurvey(selected: File) {
    setSurveyBusy(true);
    setSurveyError("");
    setSurveyFile(null);
    setSurveyFieldsReady(false);
    setSurveyHeaders([]);
    try {
      const body = new FormData();
      body.set("file", selected);
      const response = await fetch(
        "/api/teacher/quality-reports/standalone/preview",
        { method: "POST", body },
      );
      const payload = (await response.json()) as ApiEnvelope<{
        headers: string[];
      }>;
      if (!response.ok || !payload.success || !payload.data)
        throw new Error(payload.error ?? "问卷汇总读取失败。");
      setSurveyHeaders(payload.data.headers);
      setSurveyFile(selected);
    } catch (error) {
      setSurveyError(
        error instanceof Error ? error.message : "问卷汇总读取失败。",
      );
    } finally {
      setSurveyBusy(false);
    }
  }

  async function submit(form: HTMLFormElement, forceRegenerate = false) {
    setBusy(true);
    setError(null);
    setMessage(null);
    setDuplicate(null);
    try {
      if (
        templateSelection.templateFileVersionId &&
        !templateSelection.templateMappingConfirmed
      )
        throw new Error("请先确认模板字段对应关系");
      const values = new FormData(form);
      if (surveyMode === "UPLOAD" && !surveyFile)
        throw new Error("请上传问卷汇总文件。");
      if (surveyMode === "PLATFORM" && !values.get("surveyId"))
        throw new Error("请选择平台问卷。");
      if (sourceType === "UPLOAD" && !file) throw new Error("请选择成绩文件");
      const selected = workspace?.gradebooks.find(
        (item) => item.id === gradebookId,
      );
      const outcome = selected?.outcomeAttainmentRuns.find(
        (item) =>
          item.gradebookPublicationId === selected.currentPublication?.id,
      );
      const surveySelection =
        surveyMode === "UPLOAD"
          ? {
              mode: surveyMode,
              mapping: {
                responseCount: Number(values.get("responseCount")),
                eligibleCount: Number(values.get("eligibleCount")),
                kindColumn: values.get("kindColumn"),
                codeColumn: values.get("codeColumn") || undefined,
                titleColumn: values.get("titleColumn"),
                countColumn: values.get("countColumn"),
                meanColumn: values.get("meanColumn"),
              },
            }
          : surveyMode === "PLATFORM"
            ? { mode: surveyMode, surveyId: values.get("surveyId") }
            : { mode: surveyMode };
      const input = {
        ...templateSelection,
        sourceType,
        ...(sourceType === "PLATFORM"
          ? {
              gradebookId,
              expectedPublicationId: selected?.currentPublication?.id,
              outcomeAttainmentRunId: outcome?.id,
            }
          : { classroomId: uploadClassroomId || undefined }),
        ...Object.fromEntries(
          [
            "courseNature",
            "credits",
            "majorClass",
            "college",
            "major",
            "teachingMethodDetails",
            "scoringCriteria",
          ].map((name) => [name, values.get(name)]),
        ),
        surveySelection,
        regenerate: forceRegenerate,
      };
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      if (sourceType === "UPLOAD" && file) body.set("file", file);
      if (surveyMode === "UPLOAD" && surveyFile) body.set("survey", surveyFile);
      const response = await fetch(
        `/api/teacher/courses/${courseId}/quality-reports`,
        { method: "POST", body },
      );
      const payload = (await response.json()) as ApiEnvelope<{
        reused?: boolean;
        shouldExecute?: boolean;
        report?: { versionNumber?: number; status?: string };
      }>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告生成请求失败");
      const queued = payload.data;
      // 成绩与模板完全一致时，后端会复用已有记录：既没有新任务，也不会有新版本。
      // 以前这里照样提示「任务已提交」，点按钮看起来像没反应。
      if (queued?.reused && !queued.shouldExecute) {
        const status = queued.report?.status ?? "SUCCEEDED";
        setDuplicate({
          versionNumber: queued.report?.versionNumber ?? 0,
          status,
          running: status === "PROCESSING",
        });
      } else {
        setMessage(
          queued?.reused
            ? "已重新唤起该任务的生成流程；完成后刷新即可看到结果。"
            : sourceType === "PLATFORM"
              ? "报告生成任务已提交；如当前成绩尚无达成度版本，系统会先自动完成确定性计算。"
              : "报告生成任务已提交；系统将按正式目标—考核方式占比在报告快照内计算达成度，上传成绩不会写入正式成绩台账。",
        );
      }
      const targetClassroom =
        sourceType === "PLATFORM"
          ? (workspace?.gradebooks.find((item) => item.id === gradebookId)
              ?.classroom.id ?? "ALL")
          : uploadClassroomId || "UNASSOCIATED";
      setReportClassroomId(targetClassroom);
      // 新报告不一定属于页面当前班（上传时可以选别的班，平台模式也可能换班），
      // 范围不匹配就放宽到「全部」，否则列表里看不到刚生成的记录。
      const nextScope =
        targetClassroom === "ALL" || targetClassroom === listClassroomId
          ? listClassroomId
          : undefined;
      if (nextScope !== listClassroomId) setListClassroomId(nextScope);
      else await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "报告生成请求失败");
    } finally {
      setBusy(false);
    }
  }
  const filteredReports = (workspace?.reports ?? []).filter(
    (report) =>
      (reportClassroomId === "ALL" ||
        (reportClassroomId === "UNASSOCIATED"
          ? !report.classroom?.id
          : report.classroom?.id === reportClassroomId)) &&
      (reportFilter === "ALL" ||
        (reportFilter === "REVIEW"
          ? report.status === "SUCCEEDED" &&
            report.reviewStatus === "PENDING_REVIEW"
          : reportFilter === "DONE"
            ? report.reviewStatus === "APPROVED"
            : report.status === "FAILED")),
  );
  const focusedReport = filteredReports.find(
    (report) => report.id === focusedReportId,
  );
  const orderedReports = focusedReport
    ? [
        focusedReport,
        ...filteredReports.filter((report) => report.id !== focusedReport.id),
      ]
    : filteredReports;
  const hasFocusedReport = !!focusedReport;
  useEffect(() => {
    if (!hasFocusedReport || !focusedReportId) return;
    document.getElementById(`quality-report-${focusedReportId}`)?.focus();
  }, [hasFocusedReport, focusedReportId]);
  if (!workspace && !error)
    return (
      <div
        role="status"
        aria-busy="true"
        className="bg-card rounded-xl border p-6"
      >
        正在加载报告工作区…
      </div>
    );
  if (!workspace)
    return (
      <div role="alert" className="rounded-xl border bg-white p-6">
        <p className="text-sm text-red-700">{error}</p>
        <button
          type="button"
          className="mt-3 rounded-lg bg-sky-700 px-4 py-2 text-sm text-white"
          onClick={() => {
            setError(null);
            void load().catch((reason: unknown) =>
              setError(reason instanceof Error ? reason.message : "加载失败"),
            );
          }}
        >
          重新加载工作区
        </button>
      </div>
    );
  return (
    <div className="space-y-6">
      <WorkflowNavigation
        steps={REPORT_WORKFLOW_STEPS}
        current={reportWorkflowStage(
          [...filteredReports]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .find((item) => item.id === focusedReportId) ??
            [...filteredReports].sort((a, b) =>
              b.createdAt.localeCompare(a.createdAt),
            )[0],
        )}
      />
      <form
        id="quality-report-create"
        ref={formRef}
        className="workspace-panel bg-card scroll-mt-20 space-y-6 rounded-xl border p-4 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-5">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              新建分析报告
            </h2>
          </div>
          <span className="bg-brand-soft text-brand-strong rounded-md px-3 py-1.5 text-xs font-medium">
            生成审核稿 → 教师核对 → 下载正式报告
          </span>
        </div>
        <section className="space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-xs text-sky-700">
              1
            </span>
            报告样式
            {!templateBusy &&
            (!templateSelection.templateFileVersionId ||
              templateSelection.templateMappingConfirmed) ? (
              <SourceReadyIndicator label="报告样式已配置" />
            ) : null}
          </h3>
          <QualityReportTemplatePicker
            courseId={courseId}
            disabled={busy}
            onChange={setTemplateSelection}
            onBusyChange={setTemplateBusy}
          />
        </section>
        <section className="space-y-4 border-t pt-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-sky-100 text-xs text-sky-700">
              2
            </span>
            成绩来源
            {(
              sourceType === "PLATFORM"
                ? workspace.gradebooks.some(
                    (item) =>
                      item.id === gradebookId && item.currentPublication,
                  )
                : Boolean(file)
            ) ? (
              <SourceReadyIndicator label="成绩来源已选择" />
            ) : null}
          </h3>
          <div className="flex flex-col items-start gap-3 lg:flex-row lg:items-end">
            <div className="flex w-fit flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {(["PLATFORM", "UPLOAD"] as const).map((value) => (
                <button
                  className={`rounded-lg px-4 py-2 text-sm font-medium transition ${sourceType === value ? "bg-white text-sky-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                  key={value}
                  disabled={busy || templateBusy}
                  aria-pressed={sourceType === value}
                  onClick={() => {
                    setSourceType(value);
                    setReportClassroomId(
                      value === "PLATFORM"
                        ? (workspace.gradebooks.find(
                            (item) => item.id === gradebookId,
                          )?.classroom.id ?? "ALL")
                        : uploadClassroomId || "UNASSOCIATED",
                    );
                  }}
                  type="button"
                >
                  {value === "PLATFORM" ? "平台正式数据" : "上传成绩文件"}
                </button>
              ))}
            </div>
            {sourceType === "UPLOAD" ? (
              <label className="block w-full min-w-0 text-sm lg:ml-auto lg:max-w-md">
                关联教学班（核对名单并关联问卷）
                <select
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  onChange={(event) => {
                    const value = event.target.value;
                    setUploadClassroomId(value);
                    setReportClassroomId(value || "UNASSOCIATED");
                    const classroom = classroomOptions.find(
                      (item) => item.id === value,
                    );
                    const previous = classroomOptions.find(
                      (item) => item.id === uploadClassroomId,
                    )?.name;
                    if (classroom)
                      setMetadata((current) =>
                        current &&
                        (!current.majorClass || current.majorClass === previous)
                          ? { ...current, majorClass: classroom.name }
                          : current,
                      );
                  }}
                  value={uploadClassroomId}
                >
                  <option value="">不关联（不会自动纳入问卷）</option>
                  {classroomOptions.map((classroom) => (
                    <option key={classroom.id} value={classroom.id}>
                      {classroom.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          {sourceType === "PLATFORM" ? (
            <label className="block text-sm">
              已发布成绩台账
              <select
                className="mt-1 w-full rounded-md border px-3 py-2"
                onChange={(event) => {
                  const next = workspace.gradebooks.find(
                    (item) => item.id === event.target.value,
                  )?.classroom.name;
                  const previous = workspace.gradebooks.find(
                    (item) => item.id === gradebookId,
                  )?.classroom.name;
                  setGradebookId(event.target.value);
                  setMetadata((current) =>
                    current &&
                    next &&
                    (!current.majorClass || current.majorClass === previous)
                      ? { ...current, majorClass: next }
                      : current,
                  );
                }}
                required
                value={gradebookId}
              >
                <option value="">
                  {workspace.gradebooks.length
                    ? "请选择"
                    : "最新考核方案暂无已发布成绩"}
                </option>
                {workspace.gradebooks.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.classroom.name} · 考核方案 v
                    {item.scheme.versionNumber} · 成绩版本 v
                    {item.currentPublication!.versionNumber}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="space-y-1.5 text-sm">
              <span className="font-medium">
                成绩文件（XLS/XLSX/CSV，最大 10 MB）
              </span>
              <FileDropzone
                accept=".xls,.xlsx,.csv"
                ariaLabel="上传成绩文件"
                buttonLabel="选择成绩文件"
                className="flex min-h-32 flex-col justify-center"
                description="按正式考核方案识别成绩列与权重；关联教学班后逐行核对名单，外班记录将阻止生成。课程目标达成度按有效分项逐人计算。"
                disabled={busy || templateBusy}
                onFilesSelected={(files) => {
                  setError(null);
                  setFile(files[0] ?? null);
                }}
                selectedSummary={file?.name ?? null}
                title="将成绩文件拖拽到此处，或点击选择"
              />
              <TemplateFormatHint>
                如果因文件格式或表头原因识别失败，请
                <Link
                  className="mx-1 font-medium text-sky-700 underline underline-offset-2 hover:text-sky-900"
                  download
                  href="/api/teacher/gradebooks/system-template"
                >
                  下载系统通用模板
                </Link>
                ，填写后重新上传。
              </TemplateFormatHint>
            </div>
          )}
        </section>
        <section className="space-y-4 border-t pt-5">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid size-6 place-items-center rounded-full bg-sky-100 text-sky-700">
              3
            </span>
            问卷来源（选填）
            {(surveyMode === "NONE" ||
              (surveyMode === "PLATFORM" && selectedSurvey) ||
              (surveyMode === "UPLOAD" && surveyFile && surveyFieldsReady)) && (
              <SourceReadyIndicator
                label={
                  surveyMode === "NONE" ? "已选择跳过问卷" : "问卷来源已配置"
                }
              />
            )}
          </h3>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["NONE", "跳过问卷"],
                ["PLATFORM", "平台问卷"],
                ["UPLOAD", "上传问卷结果"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={surveyMode === mode}
                className={`rounded-md border px-3 py-2 text-sm ${surveyMode === mode ? "bg-sky-100 text-sky-800" : "bg-white text-slate-600"}`}
                onClick={() => {
                  if (surveyMode !== mode) setSurveyFieldsReady(false);
                  setSurveyMode(mode);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {surveyMode === "PLATFORM" && (
            <label className="block space-y-1 text-sm">
              已结束且有汇总的平台问卷
              <select
                key={surveyClassroomId}
                name="surveyId"
                required
                value={selectedSurvey?.id ?? ""}
                onChange={(event) => setSelectedSurveyId(event.target.value)}
                className="w-full rounded-md border bg-white px-3 py-2"
              >
                <option value="">
                  {surveyOptions.length
                    ? "请选择问卷"
                    : surveyClassroomId
                      ? "当前教学班暂无可用问卷"
                      : "请先选择成绩台账或关联教学班"}
                </option>
                {surveyOptions.map((survey) => (
                  <option key={survey.id} value={survey.id}>
                    {survey.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {surveyMode === "UPLOAD" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500">
                  请替换或删除模板中的示例行，再上传问卷汇总。
                </p>
                <Link
                  className="rounded-md border bg-white px-3 py-2 text-sm text-sky-700 hover:bg-sky-50"
                  href="/api/teacher/quality-reports/survey-template"
                  download
                >
                  下载问卷汇总模板
                </Link>
              </div>
              <FileDropzone
                accept=".xlsx,.csv"
                ariaLabel="上传问卷汇总文件"
                buttonLabel="选择问卷汇总"
                compact
                disabled={surveyBusy || busy}
                description="每行填写一个汇总指标，可用总体、目标、维度或主题。均值为 1–5，目标编码须与课程目标一致。请勿上传逐份答卷。"
                onFilesSelected={(files) => {
                  if (files[0]) void previewSurvey(files[0]);
                }}
                selectedSummary={surveyFile?.name ?? null}
                title="将问卷汇总文件拖拽到此处，或点击选择"
              />
              {surveyBusy && (
                <p role="status" className="text-sm text-sky-700">
                  正在读取问卷汇总…
                </p>
              )}
              {surveyError && (
                <p role="alert" className="text-sm text-red-700">
                  {surveyError}
                </p>
              )}
              {surveyFile && (
                <div
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                  onChange={(event) =>
                    setSurveyFieldsReady(
                      !event.currentTarget.querySelector(":invalid"),
                    )
                  }
                >
                  {(
                    [
                      ["responseCount", "有效回答数", 0],
                      ["eligibleCount", "应答人数", 1],
                    ] as const
                  ).map(([name, label, min]) => (
                    <label key={name} className="space-y-1 text-sm">
                      {label}
                      <input
                        name={name}
                        required
                        type="number"
                        min={min}
                        className="w-full rounded-md border px-3 py-2"
                      />
                    </label>
                  ))}
                  {(
                    [
                      ["kindColumn", "指标类型", /类型|类别/u],
                      ["codeColumn", "指标编码（选填）", /编码|代码/u],
                      ["titleColumn", "指标名称", /名称|^指标$|题目/u],
                      ["countColumn", "样本数", /人数|样本|数量/u],
                      ["meanColumn", "量表均值", /均值|平均/u],
                    ] as const
                  ).map(([name, label, pattern]) => (
                    <label key={name} className="space-y-1 text-sm">
                      {label}
                      <select
                        name={name}
                        required={name !== "codeColumn"}
                        defaultValue={
                          surveyHeaders.find((header) =>
                            pattern.test(header),
                          ) ?? ""
                        }
                        className="w-full rounded-md border bg-white px-3 py-2"
                      >
                        <option value="">请选择源文件列</option>
                        {surveyHeaders.filter(Boolean).map((header, index) => (
                          <option key={index} value={header}>
                            {header}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
        <details className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            核对课程信息与考核方案{" "}
            <span className="ml-2 text-xs font-normal text-slate-500">
              {workspace?.metadataDefaults.publishedSyllabusVersion
                ? `已读取正式大纲 v${workspace.metadataDefaults.publishedSyllabusVersion} · 点击查看或修改`
                : "部分信息需要补充"}
            </span>
          </summary>
          <div className="mt-4 space-y-4">
            {workspace?.metadataDefaults.gradeComposition && (
              <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
                <strong>大纲总评成绩构成：</strong>
                {workspace.metadataDefaults.gradeComposition}
                <span className="mt-1 block text-xs text-sky-700">
                  总评权重与各考核方式中的课程目标占比分别计算；生成后固定保存本次大纲版本。
                </span>
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <ReportStatusField label={<> 课程性质 </>}>
                <input
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  name="courseNature"
                  onChange={(event) =>
                    setMetadata((current) =>
                      current
                        ? { ...current, courseNature: event.target.value }
                        : current,
                    )
                  }
                  value={metadata?.courseNature ?? ""}
                />
              </ReportStatusField>
              <ReportStatusField label={<> 学分 </>}>
                <input
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  min="0"
                  name="credits"
                  onChange={(event) =>
                    setMetadata((current) =>
                      current
                        ? { ...current, credits: event.target.value }
                        : current,
                    )
                  }
                  step="0.5"
                  type="number"
                  value={metadata?.credits ?? ""}
                />
              </ReportStatusField>
              <ReportStatusField label={<> 专业、年级、班级 </>}>
                <input
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  name="majorClass"
                  onChange={(event) =>
                    setMetadata((current) =>
                      current
                        ? { ...current, majorClass: event.target.value }
                        : current,
                    )
                  }
                  value={metadata?.majorClass ?? ""}
                />
              </ReportStatusField>
              <ReportStatusField label={<> 学院 </>}>
                <input
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  name="college"
                  onChange={(event) =>
                    setMetadata((current) =>
                      current
                        ? { ...current, college: event.target.value }
                        : current,
                    )
                  }
                  value={metadata?.college ?? ""}
                />
              </ReportStatusField>
              <ReportStatusField label={<> 专业 </>}>
                <input
                  className="mt-1 w-full rounded-md border px-3 py-2"
                  name="major"
                  onChange={(event) =>
                    setMetadata((current) =>
                      current
                        ? { ...current, major: event.target.value }
                        : current,
                    )
                  }
                  value={metadata?.major ?? ""}
                />
              </ReportStatusField>
              <div className="rounded-xl border border-sky-100 bg-white p-4 md:col-span-2">
                <h4 className="text-sm font-semibold text-slate-800">
                  教学实施事实（独立输入）
                </h4>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  请按本学期真实情况填写。留空时报告会提示教师核实；AI
                  不会仅凭成绩推测授课方式或评分细则。
                </p>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <ReportStatusField label="实际授课方式与实施说明" optional>
                    <textarea
                      className="mt-1 min-h-24 w-full rounded-md border px-3 py-2"
                      maxLength={2000}
                      name="teachingMethodDetails"
                      onChange={(event) =>
                        setMetadata((current) =>
                          current
                            ? {
                                ...current,
                                teachingMethodDetails: event.target.value,
                              }
                            : current,
                        )
                      }
                      onKeyDown={(event) =>
                        completePlaceholderExampleOnTab(event, (example) =>
                          setMetadata((current) =>
                            current
                              ? {
                                  ...current,
                                  teachingMethodDetails: example,
                                }
                              : current,
                          ),
                        )
                      }
                      placeholder="例如：讲授、课堂演示、分组实践；说明实际开展及其与课程目标的关系。"
                      value={metadata?.teachingMethodDetails ?? ""}
                    />
                  </ReportStatusField>
                  <ReportStatusField label="实际评分细则与执行情况" optional>
                    <textarea
                      className="mt-1 min-h-24 w-full rounded-md border px-3 py-2"
                      maxLength={2000}
                      name="scoringCriteria"
                      onChange={(event) =>
                        setMetadata((current) =>
                          current
                            ? {
                                ...current,
                                scoringCriteria: event.target.value,
                              }
                            : current,
                        )
                      }
                      placeholder="说明评分标准、评分点及执行情况；不要只重复考核权重。"
                      value={metadata?.scoringCriteria ?? ""}
                    />
                  </ReportStatusField>
                </div>
              </div>
            </div>
          </div>
        </details>
        {error ? (
          <p
            role="alert"
            className="bg-danger-soft text-destructive rounded-md p-3 text-sm"
          >
            {error}
          </p>
        ) : null}
        {message ? (
          <p
            role="status"
            className="bg-success-soft text-success rounded-md p-3 text-sm"
          >
            {message}
          </p>
        ) : null}
        {duplicate ? (
          <div
            role="status"
            className="rounded-md bg-amber-50 p-3 text-sm text-amber-900"
          >
            <p>
              {duplicate.running
                ? `该成绩与模板已有一份报告 v${duplicate.versionNumber} 正在生成，本次没有重复提交。`
                : `成绩和模板都没有变化，已生成过报告 v${duplicate.versionNumber}，本次没有重复生成。`}
              如需按当前代码或模板重新出一版，请点下面按钮。
            </p>
            <button
              className="mt-2 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
              disabled={busy}
              onClick={() => {
                if (formRef.current) void submit(formRef.current, true);
              }}
              type="button"
            >
              重新生成一版
            </button>
          </div>
        ) : null}
        {templateSelection.templateFileVersionId &&
        !templateSelection.templateMappingConfirmed ? (
          <p className="text-xs text-amber-700" role="alert">
            所选模板还有填写位置没有确认对应字段，按钮暂时不可点。请在上方「报告样式」里完成确认。
          </p>
        ) : null}
        <button
          className="rounded-xl bg-sky-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 disabled:opacity-50"
          disabled={
            busy ||
            templateBusy ||
            surveyBusy ||
            Boolean(
              templateSelection.templateFileVersionId &&
              !templateSelection.templateMappingConfirmed,
            )
          }
          type="submit"
        >
          {busy ? "正在提交…" : "生成分析报告"}
        </button>
      </form>

      <section
        id="quality-report-review"
        className="workspace-panel bg-card scroll-mt-20 rounded-xl border p-4 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <div className="shrink-0">
            <h2 className="text-lg font-semibold text-slate-900">生成记录</h2>
            <p className="mt-1 text-xs text-slate-500">
              查看进度、审核文字或下载已完成的报告。
            </p>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              记录班级
              <select
                className="h-10 max-w-64 rounded-lg border bg-white px-3"
                value={reportClassroomId}
                onChange={(event) => {
                  setReportClassroomId(event.target.value);
                  setShowHistory(false);
                }}
              >
                <option value="ALL">
                  {classroomId ? "当前班级全部记录" : "全部教学班"}
                </option>
                <option value="UNASSOCIATED">独立上传（未关联班级）</option>
                {classroomOptions.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 lg:ml-auto">
              {[
                ["ALL", "全部"],
                ["REVIEW", "待审核"],
                ["DONE", "已审核"],
                ["FAILED", "失败"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={reportFilter === value}
                  onClick={() => {
                    setReportFilter(value);
                    setShowHistory(false);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs ${reportFilter === value ? "bg-white font-medium text-sky-700 shadow-sm" : "text-slate-500"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {focusedReportId &&
        !workspace.reports.some((report) => report.id === focusedReportId) ? (
          <p role="status" className="mt-3 text-sm text-slate-600">
            该报告不在当前课程或班级的生成记录中。
          </p>
        ) : null}
        {refreshError && (
          <p
            role="alert"
            className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"
          >
            {refreshError}
            <button
              type="button"
              className="ml-2 underline"
              onClick={() =>
                void load().catch((reason: unknown) =>
                  setRefreshError(
                    reason instanceof Error ? reason.message : "更新失败",
                  ),
                )
              }
            >
              刷新进度
            </button>
          </p>
        )}
        {!filteredReports.length ? (
          <p className="mt-3 text-sm text-gray-500">
            {reportFilter === "ALL"
              ? "暂无报告，选择上方模板与数据后即可生成。"
              : "没有符合当前条件的报告。"}
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {orderedReports
              .slice(0, showHistory ? undefined : 3)
              .map((report) => (
                <div
                  className="rounded-xl border border-slate-200 p-4 transition hover:border-sky-200"
                  id={`quality-report-${report.id}`}
                  key={report.id}
                  tabIndex={-1}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">
                        报告 v{report.versionNumber} ·{" "}
                        {report.sourceType === "PLATFORM"
                          ? "平台数据"
                          : "上传数据"}
                      </p>
                      <StatusBadge
                        tone={
                          report.status === "FAILED"
                            ? "danger"
                            : report.reviewStatus === "APPROVED" &&
                                report.status === "SUCCEEDED"
                              ? "success"
                              : "info"
                        }
                      >
                        {report.status === "QUEUED"
                          ? "等待生成"
                          : report.status === "PROCESSING"
                            ? "正在生成"
                            : report.status === "FAILED"
                              ? "生成失败"
                              : report.reviewStatus === "APPROVED"
                                ? "已审核"
                                : "待教师核对"}
                      </StatusBadge>
                      <p className="mt-1 text-sm font-medium text-sky-800">
                        {report.classroom?.id
                          ? report.classroom.name
                          : "独立上传 · 未关联教学班"}
                      </p>
                      <p className="mt-1 text-xs break-words text-slate-500">
                        模板：{report.templateName}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {new Date(report.createdAt).toLocaleString("zh-CN")} ·{" "}
                        {report.status === "QUEUED"
                          ? "等待生成"
                          : report.status === "PROCESSING"
                            ? "正在生成"
                            : report.status === "FAILED"
                              ? "生成失败"
                              : report.reviewStatus === "APPROVED"
                                ? "已审核"
                                : "待审核"}
                        {report.backgroundJob &&
                        (report.status === "QUEUED" ||
                          report.status === "PROCESSING")
                          ? ` · ${report.backgroundJob.progress}%`
                          : ""}
                      </p>
                      {report.status === "FAILED" ? (
                        <p className="mt-1 text-xs text-red-700">
                          生成失败，可重新提交触发重试。
                          <a
                            href="#quality-report-create"
                            className="ml-2 font-medium underline"
                          >
                            返回生成设置
                          </a>
                        </p>
                      ) : null}
                    </div>
                    {report.status === "SUCCEEDED" ? (
                      <div className="flex flex-wrap gap-2">
                        {report.reviewStatus === "APPROVED" ? (
                          <a
                            className="rounded-md border px-3 py-2 text-sm"
                            href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=docx`}
                          >
                            下载正式 DOCX
                          </a>
                        ) : null}
                        <a
                          className="rounded-md border px-3 py-2 text-sm"
                          href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=xlsx`}
                        >
                          下载成绩工作簿
                        </a>
                      </div>
                    ) : null}
                  </div>
                  {(report.status === "QUEUED" ||
                    report.status === "PROCESSING") && (
                    <div className="mt-4">
                      <div
                        role="progressbar"
                        aria-label={`报告 v${report.versionNumber} 生成进度`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={report.backgroundJob?.progress ?? 0}
                        className="h-1.5 overflow-hidden rounded-full bg-slate-100"
                      >
                        <div
                          className="h-full rounded-full bg-sky-500 transition-all"
                          style={{
                            width: `${Math.max(3, report.backgroundJob?.progress ?? 0)}%`,
                          }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        后台处理中，可继续使用其他功能。
                      </p>
                    </div>
                  )}
                  {report.status === "SUCCEEDED" &&
                  report.reviewStatus === "PENDING_REVIEW" ? (
                    <details
                      id={`quality-report-review-${report.id}`}
                      open={report.id === focusedReportId || undefined}
                      className="mt-4"
                    >
                      <summary className="ml-auto w-fit cursor-pointer rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700">
                        查看并审核分析内容
                      </summary>
                      <ReviewEditor
                        courseId={courseId}
                        onApproved={load}
                        report={report}
                      />
                    </details>
                  ) : null}
                  {report.status === "SUCCEEDED" &&
                  report.reviewStatus === "APPROVED" ? (
                    <p className="mt-2 text-xs text-slate-500">
                      已于
                      {report.reviewedAt
                        ? ` ${new Date(report.reviewedAt).toLocaleString("zh-CN")}`
                        : ""}
                      完成人工审核；正式 DOCX 已冻结，后续修改请生成新报告版本。
                    </p>
                  ) : null}
                </div>
              ))}
            {filteredReports.length > 3 && (
              <button
                type="button"
                className="w-full rounded-lg border border-dashed py-2.5 text-sm text-sky-700 hover:bg-sky-50"
                onClick={() => setShowHistory(!showHistory)}
              >
                {showHistory
                  ? "收起历史记录"
                  : `展开更早记录（${filteredReports.length - 3} 份）`}
              </button>
            )}
          </div>
        )}
      </section>
      <SectionPanel id="quality-report-download" label="正式文件下载指引">
        <h2 className="text-base font-semibold">下载正式报告</h2>
        <p className="text-muted-foreground mt-2 text-sm leading-6">
          生成成功后，先在记录中逐项核对审核稿。教师确认后，该记录才会提供正式
          DOCX；成绩工作簿也从对应记录下载。
        </p>
        <button
          type="button"
          onClick={() => setReportFilter("DONE")}
          className="text-brand-strong mt-3 min-h-11 rounded-lg border px-4 text-sm font-medium"
        >
          查看已审核记录
        </button>
      </SectionPanel>
    </div>
  );
}
