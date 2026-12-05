"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  CircleAlert,
  CircleCheck,
  FileSpreadsheet,
} from "lucide-react";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import { courseSummaryCoverage } from "@/services/quality-reports/summary-coverage";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { FileDropzone } from "@/components/ui/file-dropzone";
import Link from "next/link";
import { ReportStatusField } from "./report-status-field";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import {
  buildClassroomReportOverviews,
  resolveClassroomPublishedGradebookId,
  resolveInitialActiveClassroom,
} from "./classroom-scope-helpers";
import {
  ClassroomOverviewTable,
  ClassroomReadinessStrip,
  ClassroomScopeBar,
  MissingGradebookBanner,
  MissingGradebookGuideDialog,
} from "./classroom-scope-bar";

interface GradebookOption {
  id: string;
  classroom: { id: string; name: string };
  scheme: { versionNumber: number; publishedSyllabusVersion: number | null };
  syllabusDefaults: Omit<
    Workspace["metadataDefaults"],
    "publishedSyllabusVersion"
  >;
  currentPublication: {
    id: string;
    versionNumber: number;
    publishedAt?: string | null;
  } | null;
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
  columns = false,
}: {
  courseId: string | null;
  report: ReportItem;
  onApproved: () => Promise<void>;
  columns?: boolean;
}) {
  const initial = narrativeValue(report.narrativeSnapshotJson);
  const qualityAudit = qualityAuditValue(report.narrativeSnapshotJson);
  const auditIssues = qualityAudit
    ? [...qualityAudit.issues].sort(
        (left, right) =>
          qualityAuditSeverity[left.severity].order -
          qualityAuditSeverity[right.severity].order,
      )
    : [];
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
      <div
        className={`grid min-w-0 items-start gap-4 ${columns ? "@min-[40rem]:grid-cols-2" : ""}`}
      >
        {fields.slice(0, 2).map((field) => (
          <label
            className="block min-w-0 text-sm font-medium text-slate-800"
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
            className="block min-w-0 text-sm font-medium break-words text-slate-800"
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
            className="block min-w-0 text-sm font-medium text-slate-800"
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
      </div>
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
      <div className="rounded-lg border bg-white p-3 text-sm">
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
  initialPublicationId,
  focusedReportId,
}: {
  courseId: string;
  classroomId?: string;
  initialGradebookId?: string;
  initialPublicationId?: string;
  focusedReportId?: string;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [activeTab, setActiveTab] = useState<"create" | "records">(
    focusedReportId ? "records" : "create",
  );
  const tabsId = useId();
  const recordsTabRef = useRef<HTMLButtonElement>(null);
  const createTabRef = useRef<HTMLButtonElement>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [reportFilter, setReportFilter] = useState("ALL");
  const [activeClassroomId, setActiveClassroomId] = useState<string>(
    classroomId ?? "ALL",
  );
  const initializedScope = useRef(false);
  const [missingModalOpen, setMissingModalOpen] = useState(false);
  const promptedClassroomsRef = useRef<Set<string>>(new Set());
  const [templateOpen, setTemplateOpen] = useState(false);

  const [sourceType, setSourceType] = useState<"PLATFORM" | "UPLOAD">(
    "PLATFORM",
  );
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
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(
    null,
  );
  const autoOpenedFocus = useRef(false);

  const load = useCallback(async () => {
    const response = await fetch(
      `/api/teacher/courses/${courseId}/quality-reports`,
      { cache: "no-store" },
    );
    const payload = (await response.json()) as ApiEnvelope<Workspace>;
    if (!response.ok || !payload.success || !payload.data)
      throw new Error(payload.error ?? "报告工作区加载失败");
    const data = payload.data;
    setWorkspace(data);
    setRefreshError(null);
    if (initializedScope.current) return;
    initializedScope.current = true;

    const overviews = buildClassroomReportOverviews(
      data.classrooms,
      data.gradebooks,
      data.surveys,
      data.reports,
    );
    const report = data.reports.find((report) => report.id === focusedReportId);
    const resolvedScope =
      !classroomId && report && !report.classroom?.id
        ? "ALL"
        : resolveInitialActiveClassroom(
            classroomId ??
              data.gradebooks.find(({ id }) => id === initialGradebookId)
                ?.classroom.id ??
              report?.classroom?.id ??
              undefined,
            initialGradebookId,
            overviews,
          );
    setActiveClassroomId(resolvedScope);

    const matchedOverview = overviews.find(
      (item) => item.classroomId === resolvedScope,
    );
    const selectedId =
      initialGradebookId ??
      resolveClassroomPublishedGradebookId(resolvedScope, data.gradebooks);
    const defaults =
      data.gradebooks.find(({ id }) => id === selectedId)?.syllabusDefaults ??
      data.metadataDefaults;
    setMetadata(
      (current) =>
        current ?? {
          courseNature: defaults.courseNature,
          credits: defaults.credits ? String(defaults.credits) : "",
          majorClass:
            matchedOverview?.classroomName || defaults.majorClass || "",
          college: defaults.college,
          major: defaults.major,
          teachingMethodDetails: defaults.teachingMethodDetails,
          scoringCriteria: defaults.scoringCriteria,
        },
    );
  }, [courseId, classroomId, initialGradebookId, focusedReportId]);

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

  const overviews = useMemo(
    () =>
      buildClassroomReportOverviews(
        workspace?.classrooms ?? [],
        workspace?.gradebooks ?? [],
        workspace?.surveys ?? [],
        workspace?.reports ?? [],
      ),
    [workspace],
  );

  const historicalGradebook = workspace?.gradebooks.find(
    (item) =>
      item.id === initialGradebookId && item.classroom.id === activeClassroomId,
  );
  const activeOverview = useMemo(() => {
    const overview =
      overviews.find((item) => item.classroomId === activeClassroomId) ?? null;
    if (!overview || !historicalGradebook) return overview;
    const publication = historicalGradebook.currentPublication;
    return {
      ...overview,
      gradebookId: historicalGradebook.id,
      gradebookState: publication ? ("PUBLISHED" as const) : ("DRAFT" as const),
      publishedVersion: publication?.versionNumber ?? null,
      publishedAt: publication?.publishedAt ?? null,
    };
  }, [overviews, activeClassroomId, historicalGradebook]);
  const gradebookId =
    historicalGradebook?.id ??
    resolveClassroomPublishedGradebookId(
      activeClassroomId,
      workspace?.gradebooks ?? [],
    );
  const boundGradebook = workspace?.gradebooks.find(
    (item) => item.id === gradebookId,
  );
  const reportSyllabusVersion =
    sourceType === "PLATFORM" && boundGradebook
      ? boundGradebook.scheme.publishedSyllabusVersion
      : (workspace?.metadataDefaults.publishedSyllabusVersion ?? null);
  const reportGradeComposition =
    sourceType === "PLATFORM" && boundGradebook
      ? boundGradebook.syllabusDefaults.gradeComposition
      : workspace?.metadataDefaults.gradeComposition;
  const publicationChanged = Boolean(
    historicalGradebook &&
    initialPublicationId &&
    historicalGradebook.currentPublication?.id !== initialPublicationId,
  );

  useEffect(() => {
    if (
      activeTab === "create" &&
      activeOverview &&
      activeOverview.gradebookState !== "PUBLISHED" &&
      !promptedClassroomsRef.current.has(activeOverview.classroomId)
    ) {
      promptedClassroomsRef.current.add(activeOverview.classroomId);
      setMissingModalOpen(true);
    }
  }, [activeTab, activeOverview]);

  function handleSelectClassroom(nextId: string) {
    if (busy || surveyBusy || templateBusy || nextId === activeClassroomId)
      return;
    setActiveClassroomId(nextId);
    setShowHistory(false);
    setReportFilter("ALL");
    setReviewingReportId(null);
    setMissingModalOpen(false);
    setError(null);
    setMessage(null);
    setDuplicate(null);
    setSourceType("PLATFORM");
    setFile(null);
    setSurveyMode("NONE");
    setSurveyFile(null);
    setSurveyHeaders([]);
    setSurveyError("");
    const nextClassroom = overviews.find((item) => item.classroomId === nextId);
    if (nextClassroom) {
      const nextBook =
        workspace?.gradebooks.find(
          (book) =>
            book.classroom.id === nextId && book.id === initialGradebookId,
        ) ??
        workspace?.gradebooks.find(
          (book) => book.classroom.id === nextId && book.currentPublication,
        );
      const defaults =
        sourceType === "PLATFORM"
          ? nextBook?.syllabusDefaults
          : workspace?.metadataDefaults;
      setMetadata(
        (current) =>
          current && {
            ...current,
            ...(defaults
              ? {
                  courseNature: defaults.courseNature,
                  credits: defaults.credits ? String(defaults.credits) : "",
                  college: defaults.college,
                  major: defaults.major,
                  teachingMethodDetails: defaults.teachingMethodDetails,
                  scoringCriteria: defaults.scoringCriteria,
                }
              : {}),
            majorClass: nextClassroom.classroomName,
          },
      );
    }
  }
  const [surveyMode, setSurveyMode] = useState<"NONE" | "PLATFORM" | "UPLOAD">(
    "NONE",
  );
  const [surveyFile, setSurveyFile] = useState<File | null>(null);
  const [surveyHeaders, setSurveyHeaders] = useState<string[]>([]);
  const [surveyBusy, setSurveyBusy] = useState(false);
  const [surveyError, setSurveyError] = useState("");
  const surveyClassroomId = activeOverview?.classroomId;
  const surveyOptions =
    workspace?.surveys.filter(
      (item) => item.classroomId === surveyClassroomId,
    ) ?? [];

  async function previewSurvey(selected: File) {
    setSurveyBusy(true);
    setSurveyError("");
    setSurveyFile(null);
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
    if (!activeOverview || busy) return;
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
      if (sourceType === "PLATFORM" && publicationChanged)
        throw new Error("正式成绩版本已更新，请重新从历史台账进入。");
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
              expectedPublicationId:
                historicalGradebook && initialPublicationId
                  ? initialPublicationId
                  : selected?.currentPublication?.id,
              outcomeAttainmentRunId: outcome?.id,
            }
          : { classroomId: activeOverview.classroomId }),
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
          running: status === "QUEUED" || status === "PROCESSING",
        });
        return;
      } else {
        setMessage(
          queued?.reused
            ? "已重新唤起该任务的生成流程；完成后刷新即可看到结果。"
            : sourceType === "PLATFORM"
              ? "报告生成任务已提交；如当前成绩尚无达成度版本，系统会先自动完成确定性计算。"
              : "报告生成任务已提交；系统将按正式目标—考核方式占比在报告快照内计算达成度，上传成绩不会写入正式成绩台账。",
        );
        setReportFilter("ALL");
        setShowHistory(false);
        setReviewingReportId(null);
        setActiveTab("records");
        recordsTabRef.current?.focus();
      }
      await load().catch((reason: unknown) =>
        setRefreshError(
          reason instanceof Error ? reason.message : "进度更新失败，请重试",
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "报告生成请求失败");
    } finally {
      setBusy(false);
    }
  }

  const classReports = (workspace?.reports ?? []).filter(
    (report) =>
      activeClassroomId === "ALL" || report.classroom?.id === activeClassroomId,
  );
  const awaitingReview = (report: ReportItem) =>
    report.status === "SUCCEEDED" && report.reviewStatus === "PENDING_REVIEW";
  const reviewCount = classReports.filter(awaitingReview).length;
  const filteredReports = classReports.filter(
    (report) =>
      reportFilter === "ALL" ||
      (reportFilter === "REVIEW"
        ? awaitingReview(report)
        : reportFilter === "DONE"
          ? report.reviewStatus === "APPROVED"
          : report.status === "FAILED"),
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
  const focusedReady = focusedReport ? awaitingReview(focusedReport) : false;
  useEffect(() => {
    if (autoOpenedFocus.current || !focusedReportId || !focusedReady) return;
    autoOpenedFocus.current = true;
    setReviewingReportId(focusedReportId);
    document.getElementById(`quality-report-${focusedReportId}`)?.focus();
  }, [focusedReady, focusedReportId]);

  function goToCreate() {
    setActiveTab("create");
    createTabRef.current?.focus();
  }

  const activeGradebook = useMemo(
    () =>
      workspace?.gradebooks.find(
        (item) => item.id === gradebookId && Boolean(item.currentPublication),
      ) ?? null,
    [workspace?.gradebooks, gradebookId],
  );
  const canSubmitPlatform =
    sourceType === "PLATFORM" &&
    Boolean(activeGradebook) &&
    !publicationChanged;
  const canSubmit = sourceType === "UPLOAD" || canSubmitPlatform;

  if (!workspace && !error)
    return (
      <div
        role="status"
        aria-busy="true"
        className="rounded-[6px] border border-slate-200 bg-white p-6 text-sm text-slate-600"
      >
        正在加载报告工作区…
      </div>
    );
  if (!workspace)
    return (
      <div
        role="alert"
        className="rounded-[6px] border border-slate-200 bg-white p-6"
      >
        <p className="text-sm text-rose-700">{error}</p>
        <button
          type="button"
          className="mt-3 rounded-[4px] bg-[#1b56e8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1546c4]"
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

  const reportRecordsSection = (
    <section
      id="quality-report-review"
      className="scroll-mt-20 space-y-3 rounded-[6px] border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {activeOverview
              ? `${activeOverview.classroomName} · 生成记录`
              : "全部教学班 · 生成记录"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            查看生成进度、逐项核对 AI 分析文字并下载正式文件。
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-[4px] bg-slate-100 p-0.5">
          {[
            ["ALL", `全部 ${classReports.length}`],
            ["REVIEW", `待审核 ${reviewCount}`],
            [
              "DONE",
              `已审核 ${classReports.filter((item) => item.reviewStatus === "APPROVED").length}`,
            ],
            [
              "FAILED",
              `失败 ${classReports.filter((item) => item.status === "FAILED").length}`,
            ],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={reportFilter === value}
              onClick={() => {
                setReportFilter(value);
                setShowHistory(false);
                setReviewingReportId(null);
              }}
              className={`rounded-[3px] px-2.5 py-1 text-xs transition ${
                reportFilter === value
                  ? "bg-white font-semibold text-[#1b56e8] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {focusedReportId &&
      !workspace.reports.some((report) => report.id === focusedReportId) ? (
        <p role="status" className="text-xs text-slate-600">
          该报告不在当前课程或班级的生成记录中。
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
      {refreshError ? (
        <p
          role="alert"
          className="rounded-[4px] border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800"
        >
          {refreshError}
          <button
            type="button"
            className="ml-2 font-medium underline"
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
      ) : null}

      {!filteredReports.length ? (
        <div className="rounded-[4px] border border-dashed border-slate-200 px-4 py-8 text-center text-xs text-slate-500">
          {reportFilter === "ALL"
            ? activeOverview
              ? `${activeOverview.classroomName}暂无报告记录。`
              : "暂无教学质量报告记录，请点击上方教学班进入生成。"
            : "没有符合当前状态筛选的报告。"}
          {activeOverview && reportFilter === "ALL" ? (
            <button
              type="button"
              className="ms-2 font-medium text-[#1b56e8] underline"
              onClick={goToCreate}
            >
              去新建本班报告
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          {orderedReports
            .slice(0, showHistory ? undefined : 4)
            .map((report) => (
              <div
                className="rounded-[4px] border border-slate-200 p-3.5 transition hover:border-[#1b56e8]/35"
                id={`quality-report-${report.id}`}
                key={report.id}
                tabIndex={-1}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold text-slate-900">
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
                    </div>
                    <p className="text-xs font-medium text-[#1b56e8]">
                      {report.classroom?.id
                        ? report.classroom.name
                        : "独立上传 · 未关联教学班"}
                    </p>
                    <p className="text-[11px] break-words text-slate-500">
                      模板：{report.templateName} ·{" "}
                      {new Date(report.createdAt).toLocaleString("zh-CN")}
                      {report.backgroundJob &&
                      (report.status === "QUEUED" ||
                        report.status === "PROCESSING")
                        ? ` · ${report.backgroundJob.progress}%`
                        : ""}
                    </p>
                    {report.status === "FAILED" ? (
                      <p className="text-xs text-rose-700">
                        生成失败，可重新提交触发重试。
                        <button
                          type="button"
                          onClick={activeOverview ? goToCreate : undefined}
                          hidden={!activeOverview}
                          className="ms-2 font-medium underline"
                        >
                          返回生成设置
                        </button>
                      </p>
                    ) : null}
                  </div>
                  {report.status === "SUCCEEDED" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {report.reviewStatus === "APPROVED" ? (
                        <a
                          className="rounded-[4px] border border-[#1b56e8]/30 bg-[#eef4ff] px-2.5 py-1 text-xs font-medium text-[#1b56e8] hover:bg-[#e1ecff]"
                          href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=docx`}
                        >
                          下载正式 DOCX
                        </a>
                      ) : null}
                      <a
                        className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=xlsx`}
                      >
                        下载成绩工作簿
                      </a>
                      {report.reviewStatus === "PENDING_REVIEW" ? (
                        <button
                          type="button"
                          aria-controls={`quality-report-review-${report.id}`}
                          aria-expanded={reviewingReportId === report.id}
                          onClick={() =>
                            setReviewingReportId(
                              reviewingReportId === report.id
                                ? null
                                : report.id,
                            )
                          }
                          className="rounded-[4px] bg-[#1b56e8] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#1546c4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                        >
                          {reviewingReportId === report.id
                            ? "收起审核内容"
                            : "查看并审核分析内容"}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {(report.status === "QUEUED" ||
                  report.status === "PROCESSING") && (
                  <div className="mt-3">
                    <div
                      role="progressbar"
                      aria-label={`报告 v${report.versionNumber} 生成进度`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={report.backgroundJob?.progress ?? 0}
                      className="h-1.5 overflow-hidden rounded-full bg-slate-100"
                    >
                      <div
                        className="ui-job-progress h-full rounded-full bg-[#1b56e8]"
                        style={{
                          width: `${report.backgroundJob?.progress ?? 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      后台处理中，可继续使用其他功能。
                    </p>
                  </div>
                )}

                {report.status === "SUCCEEDED" &&
                report.reviewStatus === "PENDING_REVIEW" ? (
                  <div
                    hidden={reviewingReportId !== report.id}
                    id={`quality-report-review-${report.id}`}
                    className="mt-3"
                  >
                    {reviewingReportId === report.id ? (
                      <ReviewEditor
                        key={report.id}
                        columns
                        courseId={courseId}
                        report={report}
                        onApproved={async () => {
                          setReviewingReportId(null);
                          setReportFilter("ALL");
                          setMessage(
                            `报告 v${report.versionNumber} 已审核，可下载正式 DOCX。`,
                          );
                          await load().catch((reason: unknown) =>
                            setRefreshError(
                              reason instanceof Error
                                ? reason.message
                                : "更新失败",
                            ),
                          );
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}

                {report.status === "SUCCEEDED" &&
                report.reviewStatus === "APPROVED" ? (
                  <p className="mt-2 text-[11px] text-slate-500">
                    已于
                    {report.reviewedAt
                      ? ` ${new Date(report.reviewedAt).toLocaleString("zh-CN")}`
                      : ""}
                    完成人工审核；正式 DOCX 已冻结。
                  </p>
                ) : null}
              </div>
            ))}

          {filteredReports.length > 4 ? (
            <button
              type="button"
              className="w-full rounded-[4px] border border-dashed border-slate-300 py-2 text-xs font-medium text-[#1b56e8] hover:bg-[#eef4ff]/50"
              onClick={() => setShowHistory(!showHistory)}
            >
              {showHistory
                ? "收起历史记录"
                : `展开更早记录（${filteredReports.length - 4} 份）`}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );

  const publishedGradebookCount = overviews.filter(
    (item) => item.gradebookState === "PUBLISHED",
  ).length;
  const activeClassGradebookReady = activeOverview
    ? activeOverview.gradebookState === "PUBLISHED"
    : publishedGradebookCount > 0;

  return (
    <div className="space-y-4">
      <CourseFeatureGuide
        courseId={courseId}
        featureKey="quality-report"
        classroomId={
          activeClassroomId !== "ALL" ? activeClassroomId : undefined
        }
        title="教学质量报告"
        autoShow={workspace.reports.length === 0}
        steps={[
          {
            title: "选择目标教学班（按班隔离数据）",
            description:
              "顶部切换栏展示各教学班的成绩台账状态，点击单个教学班即可进入该班专属生成区，避免跨班误选。",
            targetSelector: '[data-guide-target="qr-classroom-bar"]',
          },
          {
            title: "确认成绩来源、结课问卷与报告模板",
            description:
              "优先引用本班已发布的正式成绩台账与结课问卷，也可按需切换上传外部成绩文件或自定义 DOCX 模板。",
            targetSelector: '[data-guide-target="qr-source-section"]',
          },
          {
            title: "查看生成进度、核对初稿并下载正式 DOCX",
            description:
              "提交生成后可在「生成记录与审核」页签查看进度、逐项核对 AI 分析文字，确认后下载正式 DOCX（审核意见与签字栏留白）。",
            targetSelector: '[data-guide-target="qr-records-tab"]',
          },
        ]}
        prerequisites={[
          {
            label: reportSyllabusVersion
              ? `已发布正式教学大纲 v${reportSyllabusVersion}`
              : "尚未发布正式教学大纲（建议先发布以自动带出课程目标）",
            ready: Boolean(reportSyllabusVersion),
            actionLabel: "去配置教学大纲",
            actionHref: `/teacher/courses/${courseId}/syllabus`,
          },
          {
            label: activeOverview
              ? activeClassGradebookReady
                ? `${activeOverview.classroomName} 已发布正式成绩台账 v${activeOverview.publishedVersion ?? 1}`
                : `${activeOverview.classroomName} 尚未发布正式成绩台账`
              : publishedGradebookCount > 0
                ? `已有 ${publishedGradebookCount} / ${overviews.length} 个教学班发布成绩台账`
                : "暂无教学班发布正式成绩台账",
            ready: activeClassGradebookReady,
            actionLabel: activeOverview ? "去发布本班台账" : "去配置成绩台账",
            actionHref: activeOverview
              ? `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(activeOverview.classroomId)}`
              : `/teacher/courses/${courseId}/gradebook`,
          },
        ]}
      />

      {/* 顶部全局教学班分班切换栏 */}
      <div data-guide-target="qr-classroom-bar">
        <ClassroomScopeBar
          overviews={overviews}
          activeClassroomId={activeClassroomId}
          onSelectClassroom={handleSelectClassroom}
          disabled={busy || surveyBusy || templateBusy}
        />
      </div>

      {/* 全部教学班（总览模式）：不跨班混选台账，展示各班就绪一览表 + 全课程历史记录 */}
      {activeClassroomId === "ALL" ? (
        <div className="space-y-4">
          <ClassroomOverviewTable
            courseId={courseId}
            overviews={overviews}
            onEnterClassroom={handleSelectClassroom}
          />
          {reportRecordsSection}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 单班就绪条 */}
          {activeOverview ? (
            <ClassroomReadinessStrip
              overview={activeOverview}
              publishedSyllabusVersion={reportSyllabusVersion}
            />
          ) : null}

          {/* 缺失台账页内引导横幅 */}
          {activeTab === "create" &&
          activeOverview &&
          activeOverview.gradebookState !== "PUBLISHED" ? (
            <MissingGradebookBanner
              courseId={courseId}
              overview={activeOverview}
              onSwitchToUpload={() => setSourceType("UPLOAD")}
            />
          ) : null}

          <div
            className={SECTION_TABS_LIST}
            role="tablist"
            aria-label="本班教学质量报告"
          >
            {(["create", "records"] as const).map((tab) => (
              <button
                key={tab}
                data-guide-target={
                  tab === "records" ? "qr-records-tab" : undefined
                }
                ref={tab === "create" ? createTabRef : recordsTabRef}
                type="button"
                role="tab"
                id={`${tabsId}-${tab}`}
                aria-controls={`${tabsId}-${tab}-panel`}
                aria-selected={activeTab === tab}
                tabIndex={activeTab === tab ? 0 : -1}
                className={sectionTabClass(activeTab === tab)}
                onClick={() => setActiveTab(tab)}
                onKeyDown={(event) => {
                  const target =
                    event.key === "Home"
                      ? "create"
                      : event.key === "End"
                        ? "records"
                        : event.key === "ArrowLeft" ||
                            event.key === "ArrowRight"
                          ? tab === "create"
                            ? "records"
                            : "create"
                          : null;
                  if (!target) return;
                  event.preventDefault();
                  setActiveTab(target);
                  (target === "create"
                    ? createTabRef
                    : recordsTabRef
                  ).current?.focus();
                }}
              >
                {tab === "create"
                  ? "新建本班报告"
                  : `生成记录与审核（${classReports.length}${reviewCount ? ` · ${reviewCount} 待审核` : ""}）`}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${tabsId}-create-panel`}
            aria-labelledby={`${tabsId}-create`}
            hidden={activeTab !== "create"}
            className={activeTab === "create" ? "ui-panel-enter" : undefined}
          >
            <form
              id="quality-report-create"
              ref={formRef}
              key={activeClassroomId}
              className="@container scroll-mt-20 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void submit(event.currentTarget);
              }}
            >
              <div className="grid min-w-0 gap-3 @min-[50rem]:grid-cols-2">
                <section
                  data-guide-target="qr-source-section"
                  className="min-w-0 space-y-4 rounded-[6px] border border-slate-200 bg-white p-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">
                    成绩来源与结课问卷
                  </h2>
                  {/* 1. 成绩来源（核心置顶） */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1b56e8] text-[11px] font-semibold text-white">
                          1
                        </span>
                        成绩来源
                      </h3>
                      <div className="inline-flex gap-1 rounded-[4px] bg-slate-100 p-0.5">
                        {(["PLATFORM", "UPLOAD"] as const).map((value) => (
                          <button
                            className={`rounded-[3px] px-3 py-1 text-xs font-medium transition ${
                              sourceType === value
                                ? "bg-white text-[#1b56e8] shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                            key={value}
                            disabled={busy || templateBusy}
                            aria-pressed={sourceType === value}
                            onClick={() => setSourceType(value)}
                            type="button"
                          >
                            {value === "PLATFORM"
                              ? "平台正式数据"
                              : "上传成绩文件"}
                          </button>
                        ))}
                      </div>
                    </div>

                    {sourceType === "PLATFORM" && publicationChanged ? (
                      <p role="alert" className="text-sm text-red-700">
                        正式成绩版本已更新，请重新从历史台账进入。
                      </p>
                    ) : null}
                    {sourceType === "PLATFORM" ? (
                      activeGradebook ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-emerald-200 bg-emerald-50/60 px-3.5 py-3">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800">
                              <CheckCircle2 className="h-4 w-4 shrink-0" />
                              {activeGradebook.classroom.name} ·{" "}
                              {reportSyllabusVersion
                                ? "教学大纲 v" + reportSyllabusVersion
                                : "大纲来源缺失"}{" "}
                              · 考核方案 v{activeGradebook.scheme.versionNumber}{" "}
                              · 正式成绩台账 v
                              {
                                activeGradebook.currentPublication!
                                  .versionNumber
                              }
                            </div>
                            <p className="text-xs text-emerald-900/75">
                              已锁定当前教学班正式发布版本
                              {activeGradebook.currentPublication?.publishedAt
                                ? ` · 发布于 ${new Date(activeGradebook.currentPublication.publishedAt).toLocaleDateString("zh-CN")}`
                                : ""}
                            </p>
                          </div>
                          <Link
                            href={withTeacherReturnOrigin(
                              `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(activeGradebook.classroom.id)}`,
                              {
                                type: "course-subpage",
                                courseId,
                                subpage: "quality-report",
                                classroomId: activeGradebook.classroom.id,
                              },
                            )}
                            className="inline-flex items-center gap-1 rounded-[4px] border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            查看台账
                          </Link>
                        </div>
                      ) : (
                        <div className="space-y-2 rounded-[4px] border border-dashed border-rose-200 bg-rose-50/40 px-4 py-4 text-center">
                          <p className="text-xs font-semibold text-rose-700">
                            {activeOverview?.classroomName ?? "当前班级"}
                            暂无可引用的已发布成绩台账
                          </p>
                          <p className="text-xs text-slate-600">
                            系统已拦截跨班混选，防止误用其他班级的成绩台账。
                          </p>
                          <div className="flex flex-wrap justify-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setMissingModalOpen(true)}
                              className="rounded-[4px] bg-[#1b56e8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1546c4]"
                            >
                              查看处理引导
                            </button>
                            <button
                              type="button"
                              onClick={() => setSourceType("UPLOAD")}
                              className="rounded-[4px] border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              改用上传成绩文件
                            </button>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="space-y-3 text-sm">
                        <p className="text-xs text-slate-700">
                          关联教学班（核对名单并关联问卷）
                          <strong className="mt-1 block">
                            {activeOverview?.classroomName}
                          </strong>
                        </p>
                        <div className="space-y-1.5">
                          <span className="text-xs font-medium text-slate-700">
                            成绩文件（XLS/XLSX/CSV，最大 10 MB）
                          </span>
                          <FileDropzone
                            accept=".xls,.xlsx,.csv"
                            ariaLabel="上传成绩文件"
                            buttonLabel="选择成绩文件"
                            className="flex min-h-28 flex-col justify-center"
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
                              className="mx-1 font-medium text-[#1b56e8] underline underline-offset-2"
                              download
                              href="/api/teacher/gradebooks/system-template"
                            >
                              下载系统通用模板
                            </Link>
                            ，填写后重新上传。
                          </TemplateFormatHint>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* 2. 问卷来源（选填） */}
                  <section className="space-y-3 border-t border-slate-100 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1b56e8] text-[11px] font-semibold text-white">
                          2
                        </span>
                        问卷来源（选填）
                      </h3>
                      <div className="inline-flex flex-wrap gap-1 rounded-[4px] bg-slate-100 p-0.5">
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
                            className={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition ${
                              surveyMode === mode
                                ? "bg-white text-[#1b56e8] shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                            onClick={() => setSurveyMode(mode)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {surveyMode === "PLATFORM" && (
                      <label className="block space-y-1 text-sm">
                        已结束且有汇总的平台问卷
                        <select
                          key={surveyClassroomId}
                          name="surveyId"
                          required
                          defaultValue=""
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
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                                [
                                  "codeColumn",
                                  "指标编码（选填）",
                                  /编码|代码/u,
                                ],
                                [
                                  "titleColumn",
                                  "指标名称",
                                  /名称|^指标$|题目/u,
                                ],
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
                                  {surveyHeaders
                                    .filter(Boolean)
                                    .map((header, index) => (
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
                </section>
                <section
                  data-guide-target="qr-source-section"
                  className="min-w-0 space-y-4 rounded-[6px] border border-slate-200 bg-white p-4"
                >
                  <h2 className="text-base font-semibold text-slate-900">
                    报告样式与课程信息
                  </h2>
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-slate-900">
                        {templateSelection.templateFileVersionId
                          ? "自定义 Word 模板"
                          : "系统默认 · 2024 版 Word 模板"}
                      </p>
                      <p className="text-xs text-slate-600">
                        {templateSelection.templateFileVersionId &&
                        !templateSelection.templateMappingConfirmed
                          ? "待确认模板字段"
                          : "模板已就绪"}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setTemplateOpen(true)}
                      className="tt-btn-line shrink-0"
                    >
                      更换 / 上传模板
                    </button>
                  </div>
                  <details className="rounded-[4px] border border-slate-200 bg-slate-50/60 p-3.5">
                    <summary className="cursor-pointer text-sm font-medium text-slate-700">
                      核对课程信息与考核方案{" "}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {reportSyllabusVersion
                          ? `已读取正式大纲 v${reportSyllabusVersion} · 点击查看或修改`
                          : "部分信息需要补充"}
                      </span>
                    </summary>
                    <div className="mt-4 space-y-4">
                      {reportGradeComposition && (
                        <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
                          <strong>大纲总评成绩构成：</strong>
                          {reportGradeComposition}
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
                                  ? {
                                      ...current,
                                      courseNature: event.target.value,
                                    }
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
                                  ? {
                                      ...current,
                                      majorClass: event.target.value,
                                    }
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
                            <ReportStatusField
                              label="实际授课方式与实施说明"
                              optional
                            >
                              <textarea
                                className="mt-1 min-h-24 w-full rounded-md border px-3 py-2"
                                maxLength={2000}
                                name="teachingMethodDetails"
                                onChange={(event) =>
                                  setMetadata((current) =>
                                    current
                                      ? {
                                          ...current,
                                          teachingMethodDetails:
                                            event.target.value,
                                        }
                                      : current,
                                  )
                                }
                                onKeyDown={(event) =>
                                  completePlaceholderExampleOnTab(
                                    event,
                                    (example) =>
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
                            <ReportStatusField
                              label="实际评分细则与执行情况"
                              optional
                            >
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
                </section>
              </div>
              <div className="min-w-0 space-y-3 rounded-[6px] border border-slate-200 bg-white p-4">
                {error ? (
                  <p
                    role="alert"
                    className="bg-danger-soft text-destructive rounded-md p-3 text-sm"
                  >
                    {error}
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
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <p className="text-xs text-slate-500">
                    提交后进入「生成记录与审核」查看进度，审核后可下载正式
                    DOCX。
                  </p>
                  <button
                    className="rounded-[4px] bg-[#1b56e8] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#1546c4] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={
                      busy ||
                      templateBusy ||
                      surveyBusy ||
                      !canSubmit ||
                      Boolean(
                        templateSelection.templateFileVersionId &&
                        !templateSelection.templateMappingConfirmed,
                      )
                    }
                    type="submit"
                  >
                    {busy ? "正在提交…" : "生成本班分析报告"}
                  </button>
                </div>
              </div>
            </form>
          </div>
          <div
            key={`${activeClassroomId}-records-${activeTab}`}
            role="tabpanel"
            id={`${tabsId}-records-panel`}
            aria-labelledby={`${tabsId}-records`}
            hidden={activeTab !== "records"}
            className={activeTab === "records" ? "ui-panel-enter" : undefined}
          >
            {reportRecordsSection}
          </div>
        </div>
      )}

      <EditorDialog
        open={templateOpen}
        title="更换 / 上传自定义 Word 模板"
        busy={templateBusy}
        placement="right"
        closeLabel="关闭模板设置"
        showCloseButton
        panelClassName="max-w-[min(100%,48rem)]"
        onClose={() => setTemplateOpen(false)}
      >
        <div className="mt-4">
          <QualityReportTemplatePicker
            courseId={courseId}
            disabled={busy}
            onChange={setTemplateSelection}
            onBusyChange={setTemplateBusy}
          />
        </div>
      </EditorDialog>

      {/* 缺失台账 / 草稿未发布 引导弹窗 */}
      <MissingGradebookGuideDialog
        open={missingModalOpen}
        courseId={courseId}
        overview={activeOverview}
        onClose={() => setMissingModalOpen(false)}
        onSwitchToUpload={() => setSourceType("UPLOAD")}
      />
    </div>
  );
}
