"use client";
import { ArrowLeft, ChevronDown, Download, History } from "lucide-react";
import { SurveyAttainmentFields } from "./survey-attainment-fields";
import {
  manualSurveySchema,
  type SurveyTarget,
} from "@/services/quality-reports/manual-survey";

import { PageHeader } from "@/components/dashboard/page-header";
import { ReportFlow } from "./report-flow";
import { GradeTemplateButton } from "./grade-template-dialog";
import type {
  GradeAnomalyStudent,
  GradeSummary,
} from "@/services/quality-reports/grade-summary";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ReviewEditor } from "./review-editor";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { DeleteReportButton } from "./delete-report-button";
import { StatusBadge } from "@/components/ui/status-badge";
import { useReportProgress } from "./use-report-progress";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { FileDropzone } from "@/components/ui/file-dropzone";
import Link from "next/link";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ReportHistoryStep } from "./report-history-step";
import { ReportStatusField } from "./report-status-field";
import {
  buildClassroomReportOverviews,
  resolveClassroomActiveGradebookId,
  resolveInitialActiveClassroom,
} from "./classroom-scope-helpers";
import {
  ClassroomOverviewTable,
  ClassroomScopeBar,
} from "./classroom-scope-bar";

interface GradebookOption {
  surveyTargets: SurveyTarget[];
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
  gradeSummary?: GradeSummary & {
    hasGrades: boolean;
    anomalyStudents?: GradeAnomalyStudent[];
    outcomes: Array<{
      code: string;
      title: string;
      attainmentIndex: number | null;
      attained: boolean | null;
    }>;
  };
}
export interface ReportItem {
  courseName?: string;
  reviewStats?:
    import("@/services/quality-reports/review-stats").ReviewStats | null;
  classroom: { id: string | null; name: string } | null;
  templateName: string;
  id: string;
  versionNumber: number;
  classroomVersionNumber?: number;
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

interface Workspace {
  historyOptions?: Array<{ id: string; label: string }>;
  currentSchemeId: string | null;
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

interface ReportMetadata {
  courseNature: string;
  credits: string;
  majorClass: string;
  college: string;
  major: string;
  teachingMethodDetails: string;
  scoringCriteria: string;
}

interface ReportContentProps {
  archived?: boolean;
  courseId: string;
  classroomId?: string;
  initialGradebookId?: string;
  initialPublicationId?: string;
  focusedReportId?: string;
  autoReviewed?: boolean;
  reviewActions: HTMLDivElement | null;
}

export function QualityReportWorkspace({
  backLink,
  ...props
}: Omit<ReportContentProps, "reviewActions"> & {
  backLink: React.ReactNode;
}) {
  const [reviewActions, setReviewActions] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <>
      <PageHeader
        title={props.archived ? "历史教学质量报告" : "教学质量报告"}
        description={props.archived ? "可审核已有初稿。审核通过后，该班最新正式版可用于同一课程分类的历史对比。" : "汇总课程成绩、目标达成与教学反馈，支持自定义 Word 模板。"}
        actions={
          <>
            <div ref={setReviewActions} className="peer empty:hidden" />
            <div className="hidden flex-wrap items-center gap-2 peer-empty:flex">
              {backLink}
            </div>
          </>
        }
      />
      <ReportContent
        {...props}
        reviewActions={reviewActions}
      />
    </>
  );
}

function ReportContent({
  reviewActions,
  courseId,
  classroomId,
  initialGradebookId,
  focusedReportId,
  archived = false,
  autoReviewed = false,
}: ReportContentProps) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [activeTab, setActiveTab] = useState<"create" | "records">(
    archived || focusedReportId ? "records" : "create",
  );
  const tabsId = useId();
  const recordsTabRef = useRef<HTMLButtonElement>(null);
  const createTabRef = useRef<HTMLButtonElement>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [reportFilter, setReportFilter] = useState("ALL");
  const [activeClassroomId, setActiveClassroomId] = useState<string>(
    classroomId ?? "ALL",
  );
  const [historyOrigin, setHistoryOrigin] = useState<{ id: string; filter: string } | null>(null);
  const initializedScope = useRef(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pendingGenerationId, setPendingGenerationId] = useState<string | null>(
    null,
  );
  const pendingReport = workspace?.reports.find(
    (item) => item.id === pendingGenerationId,
  );
  const generation = useReportProgress(pendingGenerationId, pendingReport);
  const [gradeReviewed, setGradeReviewed] = useState(false);
  const [reviewedPublicationId, setReviewedPublicationId] = useState<
    string | null
  >(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [showAnomalies, setShowAnomalies] = useState(false);
  const [step1ConfirmOpen, setStep1ConfirmOpen] = useState(false);
  const [modalShowAnomalies, setModalShowAnomalies] = useState(false);

  const [metadata, setMetadata] = useState<ReportMetadata | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [templateSelection, setTemplateSelection] = useState<TemplateSelection>(
    {},
  );
  const [templateMeta, setTemplateMeta] = useState<{
    id: string;
    name: string;
    matchedCount: number;
    confirmed: boolean;
  } | null>(null);
  const [templateJustUpdated, setTemplateJustUpdated] = useState(false);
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
    if (initializedScope.current) return data;
    initializedScope.current = true;

    const overviews = buildClassroomReportOverviews(
      data.classrooms,
      data.gradebooks,
      data.surveys,
      data.reports,
    );
    const report = data.reports.find((report) => report.id === focusedReportId);
    const resolvedScope =
      report?.classroom?.id &&
      !overviews.some((item) => item.classroomId === report.classroom?.id)
        ? "HISTORY"
        : initialGradebookId || focusedReportId
          ? resolveInitialActiveClassroom(
              data.gradebooks.find(({ id }) => id === initialGradebookId)
                ?.classroom.id ??
                report?.classroom?.id ??
                classroomId ??
                undefined,
              initialGradebookId,
              overviews,
            )
          : "ALL";
    setActiveClassroomId(resolvedScope);

    const matchedOverview = overviews.find(
      (item) => item.classroomId === resolvedScope,
    );
    const selectedId =
      initialGradebookId ??
      resolveClassroomActiveGradebookId(resolvedScope, data.gradebooks);
    const matchedBook = data.gradebooks.find(({ id }) => id === selectedId);
    const defaults = matchedBook?.syllabusDefaults ?? data.metadataDefaults;
    if (autoReviewed && matchedBook?.gradeSummary?.hasGrades) {
      setGradeReviewed(true);
      setReviewedPublicationId(matchedBook.currentPublication?.id ?? null);
      setStep(2);
    }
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
    return data;
  }, [
    autoReviewed,
    courseId,
    classroomId,
    initialGradebookId,
    focusedReportId,
  ]);

  useEffect(() => {
    void load().catch((reason: unknown) =>
      setError(reason instanceof Error ? reason.message : "报告工作区加载失败"),
    );
  }, [load]);

  // 从另一标签页审核历史报告后，仅更新可选版本，保留正在填写的表单。
  useEffect(() => {
    if (archived) return;
    const controller = new AbortController();
    async function refreshOptions() {
      try {
        const response = await fetch(`/api/teacher/courses/${courseId}/quality-reports`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) return;
        const result = (await response.json()) as ApiEnvelope<Workspace>;
        const options = result.data?.historyOptions;
        if (result.success && options && !controller.signal.aborted)
          setWorkspace(current => current ? {...current, historyOptions: options} : current);
      } catch {
        // 网络中断时保留先前加载的选项，提交时服务端仍会校验版本。
      }
    }
    window.addEventListener("focus", refreshOptions);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refreshOptions);
    };
  }, [archived, courseId]);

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
    resolveClassroomActiveGradebookId(
      activeClassroomId,
      workspace?.gradebooks ?? [],
    );
  const boundGradebook = workspace?.gradebooks.find(
    (item) => item.id === gradebookId,
  );
  const reportSyllabusVersion = boundGradebook
    ? boundGradebook.scheme.publishedSyllabusVersion
    : (workspace?.metadataDefaults.publishedSyllabusVersion ?? null);
  const reportGradeComposition = boundGradebook
    ? boundGradebook.syllabusDefaults.gradeComposition
    : workspace?.metadataDefaults.gradeComposition;
  const activeBookHasGrades = Boolean(boundGradebook?.gradeSummary?.hasGrades);
  const isDraftMode = Boolean(
    boundGradebook && !boundGradebook.currentPublication,
  );
  const canSubmit =
    step === 2 &&
    gradeReviewed &&
    Boolean(boundGradebook) &&
    activeBookHasGrades &&
    (isDraftMode ||
      boundGradebook?.currentPublication?.id === reviewedPublicationId);

  function resetReview() {
    setStep(1);
    setGradeReviewed(false);
    setReviewedPublicationId(null);
    setDuplicate(null);
  }

  async function createDraftGradebookAndEnter() {
    if (!activeOverview || busy || !workspace?.currentSchemeId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/teacher/courses/" + courseId + "/gradebooks",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroomId: activeOverview.classroomId,
            expectedSchemeId: workspace.currentSchemeId,
          }),
        },
      );
      const result = (await response.json()) as ApiEnvelope<{ id: string }>;
      if (!response.ok || !result.success || !result.data)
        throw new Error(result.error ?? "创建评价数据失败。");
      window.location.assign(
        withTeacherReturnOrigin(
          `/teacher/courses/${courseId}/gradebook/${result.data.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}`,
          {
            type: "course-subpage",
            courseId,
            subpage: "quality-report",
            classroomId: activeOverview.classroomId,
          },
        ),
      );
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "创建评价数据失败，请重试。",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleSelectClassroom(nextId: string) {
    if (busy || surveyBusy || templateBusy || nextId === activeClassroomId)
      return;
    setActiveClassroomId(nextId);
    setShowHistory(false);
    setShowAnomalies(false);
    setStep1ConfirmOpen(false);
    setModalShowAnomalies(false);
    setPendingGenerationId(null);
    setStep(1);
    setReportFilter("ALL");
    setReviewingReportId(null);
    setError(null);
    setMessage(null);
    setDuplicate(null);
    resetReview();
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
        nextBook?.syllabusDefaults ?? workspace?.metadataDefaults;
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
  const [surveyMode, setSurveyMode] = useState<
    "NONE" | "PLATFORM" | "UPLOAD" | "MANUAL"
  >("NONE");
  const [surveyFile, setSurveyFile] = useState<File | null>(null);
  const [surveyHeaders, setSurveyHeaders] = useState<string[]>([]);
  const [surveyBusy, setSurveyBusy] = useState(false);
  const [surveyError, setSurveyError] = useState("");
  const surveyTargets = boundGradebook?.surveyTargets ?? [];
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
      const history = values.get("historySelection");
      if (history === "pending")
        throw new Error("请等历史报告读取成功，或选择跳过对比。");
      if (surveyMode === "UPLOAD" && !surveyFile)
        throw new Error("请上传问卷汇总文件。");
      if (surveyMode === "PLATFORM" && !values.get("surveyId"))
        throw new Error("请选择平台问卷。");
      if (!canSubmit) throw new Error("请审查并确认当前发布版本后生成。");
      const selected = workspace?.gradebooks.find(
        (item) => item.id === gradebookId,
      );
      const outcome = selected?.outcomeAttainmentRuns.find(
        (item) =>
          selected.currentPublication &&
          item.gradebookPublicationId === selected.currentPublication.id,
      );
      const manual =
        surveyMode === "MANUAL"
          ? manualSurveySchema.safeParse({
              outcomes: surveyTargets.map(({ code }, index) => ({
                code,
                attainment: Number(
                  values.get("surveyAttainment" + index) || NaN,
                ),
              })),
            })
          : null;
      if (manual && !manual.success)
        throw new Error(
          !surveyTargets.length
            ? "未找到课程目标，请先检查台账绑定的大纲。"
            : manual.error.issues[0]?.code === "custom"
              ? manual.error.issues[0].message
              : "请为每个课程目标填写 0 到 1 之间的问卷达成度。",
        );
      const surveySelection = manual?.success
        ? { mode: "MANUAL", data: manual.data }
        : surveyMode === "UPLOAD"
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
        sourceType: "PLATFORM",
        gradebookId,
        ...(selected?.currentPublication
          ? { expectedPublicationId: selected.currentPublication.id }
          : { expectedPublicationId: null, useDraftSnapshot: true }),
        confirmed: true,
        outcomeAttainmentRunId: outcome?.id,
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
        ...(history ? { historySelection: JSON.parse(String(history)) } : {}),
        regenerate: forceRegenerate,
      };
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      if (surveyMode === "UPLOAD" && surveyFile) body.set("survey", surveyFile);
      const response = await fetch(
        `/api/teacher/courses/${courseId}/quality-reports`,
        { method: "POST", body },
      );
      const payload = (await response.json()) as ApiEnvelope<{
        reused?: boolean;
        shouldExecute?: boolean;
        report?: { id: string; versionNumber?: number; status?: string };
      }>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告生成请求失败");
      const queued = payload.data;
      // 成绩与模板完全一致时，后端会复用已有记录：既没有新任务，也不会有新版本。
      // 以前这里照样提示「任务已提交」，点按钮看起来像没反应。
      if (queued?.reused && !queued.shouldExecute) {
        const status = queued.report?.status ?? "SUCCEEDED";
        const existingReport = workspace?.reports.find(
          (item) => item.id === queued.report?.id,
        );
        setDuplicate({
          versionNumber:
            existingReport?.classroomVersionNumber ??
            queued.report?.versionNumber ??
            0,
          status,
          running: status === "QUEUED" || status === "PROCESSING",
        });
        return;
      } else {
        const nextReportId = queued?.report?.id ?? null;
        setMessage(
          queued?.reused
            ? "已重新唤起该任务的生成流程，完成后将自动打开审核。"
            : "已提交生成任务，正在生成初稿，完成后将自动打开审核。",
        );
        setReportFilter("ALL");
        setShowHistory(false);
        setReviewingReportId(nextReportId);
        setPendingGenerationId(nextReportId);
        resetReview();
        if (nextReportId) {
          setStep(3);
        } else {
          setActiveTab("records");
          recordsTabRef.current?.focus();
        }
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

  const historicalReports = (workspace?.reports ?? []).filter(
    (report) =>
      report.classroom?.id &&
      !overviews.some((item) => item.classroomId === report.classroom?.id),
  );
  const classReports =
    activeClassroomId === "HISTORY"
      ? historicalReports
      : (workspace?.reports ?? []).filter(
          (report) =>
            activeClassroomId === "ALL" ||
            report.classroom?.id === activeClassroomId,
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

  if (!workspace && !error)
    return (
      <div
        role="status"
        aria-busy="true"
        className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600"
      >
        正在加载报告工作区…
      </div>
    );
  if (!workspace)
    return (
      <div
        role="alert"
        className="rounded-xl border border-slate-200 bg-white p-6"
      >
        <p className="text-sm text-rose-700">{error}</p>
        <button
          type="button"
          className="mt-3 rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985]"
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

  const inHistory = activeClassroomId === "HISTORY";
  const returnId = resolveInitialActiveClassroom(
    historyOrigin?.id ?? classroomId ?? undefined,
    undefined,
    overviews,
  );
  const returnClass = overviews.find(item => item.classroomId === returnId);
  const historyAction = !archived && (inHistory || historicalReports.length > 0) && (
    <button
      type="button"
      disabled={busy || surveyBusy || templateBusy}
      className="ml-auto inline-flex h-9 min-w-0 max-w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-sky-800 transition hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600 disabled:opacity-50 sm:max-w-xs"
      onClick={() => {
        const origin = historyOrigin;
        if (inHistory && origin?.id !== returnId) {
          handleSelectClassroom(returnId);
        } else {
          setActiveClassroomId(inHistory ? returnId : "HISTORY");
          setReportFilter(inHistory ? origin?.filter ?? "ALL" : "ALL");
          setReviewingReportId(null);
          resetReview();
        }
        setHistoryOrigin(inHistory ? null : { id: activeClassroomId, filter: reportFilter });
      }}
    >
      {inHistory ? <ArrowLeft size={15} aria-hidden /> : <History size={15} aria-hidden />}
      <span className="truncate">
        {inHistory ? (returnClass ? "返回 " + returnClass.classroomName : "返回教学班总览") : "历史教学班报告"}
      </span>
      {!inHistory && <span className="rounded-full bg-sky-50 px-1.5 tabular-nums">{historicalReports.length}</span>}
    </button>
  );

  const reportRecordsSection = (
    <section
      id="quality-report-review"
      className="scroll-mt-20 space-y-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            {activeOverview
              ? `${activeOverview.classroomName} · 生成记录`
              : activeClassroomId === "HISTORY"
                ? "历史教学班 · 生成记录"
                : "全部教学班 · 生成记录"}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            查看生成进度、逐项核对 AI 分析文字并下载正式文件。
          </p>
        </div>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5">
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
              className={`rounded-md px-2.5 py-1 text-xs transition ${
                reportFilter === value
                  ? "bg-white font-semibold text-[#0369a1] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {inHistory && historyAction}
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
            ? archived ? "该归档课程暂无报告记录。" : activeOverview
              ? `${activeOverview.classroomName}暂无报告记录。`
              : "暂无教学质量报告记录，请点击上方教学班进入生成。"
            : "没有符合当前状态筛选的报告。"}
          {!archived && activeOverview && reportFilter === "ALL" ? (
            <button
              type="button"
              className="ms-2 font-medium text-[#0369a1] underline"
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
                className="rounded-[4px] border border-slate-200 p-3.5 transition hover:border-[#0369a1]/35"
                id={`quality-report-${report.id}`}
                key={report.id}
                tabIndex={-1}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-semibold text-slate-900">
                        报告 v
                        {report.classroomVersionNumber ?? report.versionNumber}{" "}
                        ·{" "}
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
                    <p className="text-xs font-medium text-[#0369a1]">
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
                        {archived ? "报告生成失败。" : "生成失败，可重新提交触发重试。"}
                        <button
                          type="button"
                          onClick={activeOverview ? goToCreate : undefined}
                          hidden={archived || !activeOverview}
                          className="ms-2 font-medium underline"
                        >
                          返回生成设置
                        </button>
                      </p>
                    ) : null}
                  </div>
                  <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
                  {report.status === "SUCCEEDED" ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {report.reviewStatus === "APPROVED" ? (
                        <a
                          className="rounded-lg border border-sky-200 bg-[#f0f9ff] px-2.5 py-1.5 text-xs font-semibold text-[#0369a1] transition hover:bg-[#e0f2fe]"
                          href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=docx`}
                        >
                          下载正式 DOCX
                        </a>
                      ) : null}
                      <a
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                        href={`/api/teacher/courses/${courseId}/quality-reports/${report.id}/download?artifact=xlsx`}
                      >
                        下载成绩工作簿
                      </a>
                      {report.reviewStatus === "PENDING_REVIEW" ? (
                        <button
                          type="button"
                          onClick={() => setReviewingReportId(report.id)}
                          className="rounded-lg bg-[#0369a1] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#075985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                        >
                          进入审核
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {report.status !== "QUEUED" && report.status !== "PROCESSING" && (
                    <DeleteReportButton
                      endpoint={`/api/teacher/courses/${courseId}/quality-reports/${report.id}`}
                      label={`报告 v${report.classroomVersionNumber ?? report.versionNumber}`}
                      onDeleted={async () => {
                        if (reviewingReportId === report.id) setReviewingReportId(null);
                        await load();
                      }}
                    />
                  )}
                  </div>
                </div>

                {(report.status === "QUEUED" ||
                  report.status === "PROCESSING") && (
                  <div className="mt-3">
                    <div
                      role="progressbar"
                      aria-label={`报告 v${report.classroomVersionNumber ?? report.versionNumber} 生成进度`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={report.backgroundJob?.progress ?? 0}
                      className="h-1.5 overflow-hidden rounded-full bg-slate-100"
                    >
                      <div
                        className="ui-job-progress h-full rounded-full bg-[#0369a1]"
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
              className="w-full rounded-[4px] border border-dashed border-slate-300 py-2 text-xs font-medium text-[#0369a1] hover:bg-[#f0f9ff]/50"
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

  const editing =
    activeTab === "records" &&
    classReports.find((r) => r.id === reviewingReportId && awaitingReview(r));
  const exportReport =
    editing ||
    (activeTab === "create" &&
    step === 3 &&
    pendingReport?.status === "SUCCEEDED" &&
    pendingReport.classroom?.id === activeClassroomId
      ? pendingReport
      : null);
  const exportBase = exportReport
    ? `/api/teacher/courses/${courseId}/quality-reports/${exportReport.id}/download?artifact=xlsx`
    : boundGradebook
      ? `/api/teacher/gradebooks/${boundGradebook.id}/export`
      : null;

  return (
    <>
      {editing && (
        <ReviewEditor
          key={editing.id}
          reviewActions={reviewActions}
          report={editing}
          courseId={courseId}
          onExit={async (approved) => {
            if (approved) {
              await load();
              setReportFilter("ALL");
              setMessage(
                `报告 v${editing.classroomVersionNumber ?? editing.versionNumber} 已审核，可下载正式 DOCX。`,
              );
            }
            setReviewingReportId(null);
          }}
        />
      )}
      <div hidden={Boolean(editing)} className="space-y-4">
        {archived || activeClassroomId === "HISTORY" ? (
          reportRecordsSection
        ) : activeClassroomId === "ALL" ? (
          <div data-guide-target="qr-classroom-bar">
            <ClassroomOverviewTable
              actions={historyAction}
              courseId={courseId}
              initialClassroomId={classroomId}
              overviews={overviews}
              onEnterClassroom={handleSelectClassroom}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {/* 进入单班后才展示顶部班级切换条 */}
            <div data-guide-target="qr-classroom-bar">
              <ClassroomScopeBar
                actions={historyAction}
                overviews={overviews}
                activeClassroomId={activeClassroomId}
                onSelectClassroom={handleSelectClassroom}
                disabled={busy || surveyBusy || templateBusy}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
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
                    className={`flex min-w-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                      activeTab === tab
                        ? "bg-white text-[#0369a1] shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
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
              {exportBase && (
                <details
                  key={exportBase}
                  className="relative"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget))
                      event.currentTarget.open = false;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.currentTarget.open = false;
                      event.currentTarget.querySelector("summary")?.focus();
                    }
                  }}
                >
                  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-sky-800 hover:bg-sky-50">
                    <Download aria-hidden="true" className="size-4" />
                    导出成绩单
                    <ChevronDown aria-hidden="true" className="size-4" />
                  </summary>
                  <div className="absolute right-0 z-30 mt-1.5 grid w-60 gap-1 rounded-lg border border-slate-200 bg-white p-1 text-sm shadow-lg">
                    {["含课程目标达成度", "不含课程目标达成度"].map(
                      (label, index) => (
                        <a
                          key={label}
                          className="rounded-md px-3 py-2 text-slate-800 hover:bg-sky-50 focus-visible:bg-sky-50"
                          href={
                            index === 0
                              ? exportBase
                              : exportBase +
                                (exportReport ? "-basic" : "?format=basic")
                          }
                          onClick={(event) =>
                            event.currentTarget
                              .closest("details")
                              ?.removeAttribute("open")
                          }
                        >
                          {label}（.xlsx）
                        </a>
                      ),
                    )}
                  </div>
                </details>
              )}
            </div>
            <div
              role="tabpanel"
              id={`${tabsId}-create-panel`}
              aria-labelledby={`${tabsId}-create`}
              hidden={activeTab !== "create"}
              className={activeTab === "create" ? "ui-panel-enter" : undefined}
            >
              <ReportFlow
                course
                step={step}
                canAdvanceStep2={Boolean(boundGradebook && activeBookHasGrades)}
                canAdvanceStep3={Boolean(pendingGenerationId)}
                onStepClick={(nextStep) => {
                  if (nextStep === 1) {
                    setStep(1);
                    setError(null);
                    setDuplicate(null);
                  } else if (
                    nextStep === 2 &&
                    boundGradebook &&
                    activeBookHasGrades
                  ) {
                    if (gradeReviewed) {
                      setReviewedPublicationId(
                        boundGradebook.currentPublication?.id ?? null,
                      );
                      setStep(2);
                    } else {
                      setModalShowAnomalies(false);
                      setStep1ConfirmOpen(true);
                    }
                  } else if (nextStep === 3 && pendingGenerationId) {
                    setStep(3);
                  }
                }}
                summary={boundGradebook?.gradeSummary ?? null}
                basis="每位学生的总评四舍五入取整后统计，课程目标达成度保持原精度。"
                template={Boolean(templateSelection.templateFileVersionId)}
                survey={surveyMode !== "NONE"}
                notice={
                  !boundGradebook || !activeBookHasGrades
                    ? "请先在形成性评价数据导入或录入学生成绩。"
                    : ""
                }
              >
                {step === 1 && activeOverview && (
                  <section
                    data-guide-target="qr-source-section"
                    className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-slate-900">
                            {activeOverview.classroomName} · 核对成绩与达成度
                          </h2>
                          {boundGradebook?.currentPublication ? (
                            <StatusBadge tone="success">
                              已发布 v
                              {boundGradebook.currentPublication.versionNumber}
                            </StatusBadge>
                          ) : boundGradebook ? (
                            <StatusBadge tone="info">
                              草稿态（免发布可直接出报告）
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">
                              未建评价数据
                            </StatusBadge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {!boundGradebook
                            ? "当前班级尚未创建形成性评价数据，请先创建并导入或录入成绩。"
                            : !activeBookHasGrades
                              ? "当前形成性评价数据尚未录入学生成绩，请先前往形成性评价数据导入 Excel 或同步平台作业。"
                              : isDraftMode
                                ? "已直接读取形成性评价数据中实时算好的总评与课程目标达成度，核对无误即可直接生成报告，无需先向学生发布。"
                                : "已读取本班正式发布成绩与课程目标达成度，核对无误后进入下一步。"}
                        </p>
                      </div>

                      {boundGradebook && activeBookHasGrades && (
                        <GradeTemplateButton key={boundGradebook.id} courseId={courseId} gradebookId={boundGradebook.id} disabled={busy} />
                      )}
                      {boundGradebook ? (
                        <Link
                          href={withTeacherReturnOrigin(
                            `/teacher/courses/${courseId}/gradebook/${boundGradebook.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}`,
                            {
                              type: "course-subpage",
                              courseId,
                              subpage: "quality-report",
                              classroomId: activeOverview.classroomId,
                            },
                          )}
                          className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700"
                        >
                          核对形成性评价数据 ↗
                        </Link>
                      ) : null}
                    </div>

                    {!boundGradebook || !activeBookHasGrades ? (
                      <div className="space-y-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600">
                        <p>
                          {!workspace?.currentSchemeId
                            ? "课程尚未发布正式考核方案，请先发布考核方案再建立形成性评价数据。"
                            : "请先完成学生分项成绩录入或导入，系统将自动计算总评与课程目标达成度。"}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {boundGradebook ? (
                            <Link
                              href={withTeacherReturnOrigin(
                                `/teacher/courses/${courseId}/gradebook/${boundGradebook.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}`,
                                {
                                  type: "course-subpage",
                                  courseId,
                                  subpage: "quality-report",
                                  classroomId: activeOverview.classroomId,
                                },
                              )}
                              className="rounded-lg bg-[#0369a1] px-3.5 py-2 font-semibold text-white hover:bg-[#075985]"
                            >
                              前往本班形成性评价数据导入/录分 →
                            </Link>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || !workspace?.currentSchemeId}
                              onClick={() =>
                                void createDraftGradebookAndEnter()
                              }
                              className="rounded-lg bg-[#0369a1] px-3.5 py-2 font-semibold text-white hover:bg-[#075985] disabled:opacity-50"
                            >
                              {busy
                                ? "创建中…"
                                : "创建本班形成性评价数据并录分 →"}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-2.5 text-xs tabular-nums sm:grid-cols-4">
                          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                            <div className="text-slate-500">有效成绩人数</div>
                            <div className="mt-1 text-base font-bold text-slate-900">
                              {boundGradebook.gradeSummary?.scores.length ?? 0}{" "}
                              / {boundGradebook.gradeSummary?.total ?? 0} 人
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                            <div className="text-slate-500">总评平均分</div>
                            <div className="mt-1 text-base font-bold text-[#0369a1]">
                              {(() => {
                                const s =
                                  boundGradebook.gradeSummary?.scores ?? [];
                                return s.length
                                  ? (
                                      s.reduce((sum, v) => sum + v, 0) /
                                      s.length
                                    ).toFixed(2)
                                  : "—";
                              })()}
                            </div>
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                            <div className="text-slate-500">及格率</div>
                            <div className="mt-1 text-base font-bold text-emerald-700">
                              {(() => {
                                const s =
                                  boundGradebook.gradeSummary?.scores ?? [];
                                return s.length
                                  ? `${((s.filter((v) => v >= 60).length / s.length) * 100).toFixed(1)}%`
                                  : "—";
                              })()}
                            </div>
                          </div>
                          {(() => {
                            const anomalies =
                              boundGradebook.gradeSummary?.anomalyStudents ??
                              [];
                            const missingTotal =
                              boundGradebook.gradeSummary?.missing ?? 0;
                            const clickable =
                              anomalies.length > 0 || missingTotal > 0;
                            if (!clickable) {
                              return (
                                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                                  <div className="text-slate-500">
                                    待补分 / 缺缓考
                                  </div>
                                  <div className="mt-1 text-base font-bold text-slate-900">
                                    0 人
                                  </div>
                                </div>
                              );
                            }
                            return (
                              <button
                                type="button"
                                aria-expanded={showAnomalies}
                                onClick={() =>
                                  setShowAnomalies((open) => !open)
                                }
                                className={`rounded-lg border p-3 text-left transition ${
                                  showAnomalies
                                    ? "border-amber-400 bg-amber-50/80 ring-2 ring-amber-400/20"
                                    : "border-amber-200 bg-amber-50/50 hover:border-amber-300"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 text-amber-800">
                                  <span>待补分 / 缺缓考</span>
                                  <span className="text-[11px] font-medium">
                                    {showAnomalies ? "收起 ▴" : "查看名单 ▾"}
                                  </span>
                                </div>
                                <div className="mt-1 text-base font-bold text-amber-900">
                                  {missingTotal || anomalies.length} 人
                                </div>
                              </button>
                            );
                          })()}
                        </div>

                        {showAnomalies &&
                        (boundGradebook.gradeSummary?.anomalyStudents?.length ??
                          0) > 0 ? (
                          <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-amber-950">
                                待补分 / 特殊状态学生名单（
                                {
                                  boundGradebook.gradeSummary!.anomalyStudents!
                                    .length
                                }{" "}
                                人）
                              </span>
                              <Link
                                href={withTeacherReturnOrigin(
                                  `/teacher/courses/${courseId}/gradebook/${boundGradebook.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}&abnormalOnly=1`,
                                  {
                                    type: "course-subpage",
                                    courseId,
                                    subpage: "quality-report",
                                    classroomId: activeOverview.classroomId,
                                  },
                                )}
                                className="font-medium text-[#0369a1] hover:underline"
                              >
                                在形成性评价数据中仅看异常 →
                              </Link>
                            </div>
                            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                              {boundGradebook.gradeSummary!.anomalyStudents!.map(
                                (student) => {
                                  const locator =
                                    student.studentNo || student.studentName;
                                  return (
                                    <div
                                      key={student.studentId}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-100 bg-white px-3 py-2"
                                    >
                                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                                        {student.studentNo ? (
                                          <span className="font-mono text-[11px] text-slate-500">
                                            {student.studentNo}
                                          </span>
                                        ) : null}
                                        <span className="font-medium text-slate-900">
                                          {student.studentName}
                                        </span>
                                        <div className="flex flex-wrap gap-1">
                                          {student.reasons.map((reason) => (
                                            <span
                                              key={reason}
                                              className="rounded bg-amber-100/80 px-1.5 py-0.5 text-[11px] text-amber-900"
                                            >
                                              {reason}
                                            </span>
                                          ))}
                                        </div>
                                      </div>
                                      <Link
                                        href={withTeacherReturnOrigin(
                                          `/teacher/courses/${courseId}/gradebook/${boundGradebook.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}&studentNo=${encodeURIComponent(locator)}`,
                                          {
                                            type: "course-subpage",
                                            courseId,
                                            subpage: "quality-report",
                                            classroomId:
                                              activeOverview.classroomId,
                                          },
                                        )}
                                        className="shrink-0 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700"
                                      >
                                        去形成性评价数据定位 →
                                      </Link>
                                    </div>
                                  );
                                },
                              )}
                            </div>
                          </div>
                        ) : null}

                        {boundGradebook.gradeSummary?.outcomes?.length ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">
                                课程目标达成度（形成性评价实时核算）
                              </span>
                              <span className="text-slate-500">
                                考核方案 v{boundGradebook.scheme.versionNumber}
                              </span>
                            </div>
                            <div className="grid gap-2.5 text-xs tabular-nums sm:grid-cols-3">
                              {boundGradebook.gradeSummary.outcomes.map((o) => (
                                <div
                                  key={o.code}
                                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5"
                                >
                                  <span
                                    className="truncate font-medium text-slate-700"
                                    title={o.title}
                                  >
                                    {o.code}
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      o.attainmentIndex === null
                                        ? "text-slate-400"
                                        : o.attained
                                          ? "text-emerald-700"
                                          : "text-rose-700"
                                    }`}
                                  >
                                    {o.attainmentIndex !== null
                                      ? Number(o.attainmentIndex.toFixed(2)).toFixed(2)
                                      : "—"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {error ? (
                          <p role="alert" className="text-xs text-rose-700">
                            {error}
                          </p>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3.5">
                          <span className="text-xs text-slate-500">
                            点击右侧按钮后将弹窗核对本班成绩与目标达成度快照（已发布与草稿形成性评价数据均需核对确认）。
                          </span>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setError(null);
                              setModalShowAnomalies(false);
                              setStep1ConfirmOpen(true);
                            }}
                            className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-45"
                          >
                            下一步：确认报告配置 →
                          </button>
                        </div>
                      </>
                    )}
                  </section>
                )}
                {step === 2 && (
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
                    <section
                      data-guide-target="qr-source-section"
                      className="min-w-0 space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                    >
                      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
                        <h2 className="text-base font-semibold text-slate-900">
                          新建分析报告
                        </h2>
                        <p className="text-xs text-slate-600">
                          确认成绩版本后生成初稿，完成审核后下载正式报告
                        </p>
                      </header>
                      <section className="space-y-3">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                          <span className="inline-flex h-5.5 items-center justify-center rounded-md border border-sky-200 bg-[#f0f9ff] px-2 font-mono text-[11px] font-bold text-[#0369a1]">
                            01
                          </span>
                          报告样式与课程信息
                        </h3>
                        <p className="text-xs leading-5 text-slate-600">
                          可直接使用系统模板。上传自定义 Word
                          模板后，请确认文件中的填写位置，再核对课程信息。
                        </p>
                        <div
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-all ${
                            templateJustUpdated
                              ? "border-emerald-300 bg-emerald-50/70 ring-2 ring-emerald-500/15"
                              : "border-slate-200 bg-slate-50"
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-medium text-slate-900">
                                {templateSelection.templateFileVersionId
                                  ? (templateMeta?.name ?? "自定义 Word 模板")
                                  : "系统默认模板"}
                              </p>
                              {templateJustUpdated ? (
                                <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  {templateSelection.templateFileVersionId &&
                                  templateMeta
                                    ? `✓ 已更换 · 已匹配 ${templateMeta.matchedCount} 处`
                                    : "✓ 已切换为系统默认模板"}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-xs text-slate-600">
                              {templateSelection.templateFileVersionId &&
                              !templateSelection.templateMappingConfirmed
                                ? "待确认模板字段"
                                : templateJustUpdated
                                  ? "已生效，生成正式报告时将按此模板排版并重绘图表。"
                                  : "模板已就绪"}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {templateSelection.templateFileVersionId ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setTemplateSelection({});
                                  setTemplateMeta(null);
                                  setTemplateJustUpdated(true);
                                }}
                                className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
                              >
                                恢复系统默认
                              </button>
                            ) : null}
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              onClick={() => setTemplateOpen(true)}
                              className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                            >
                              更换 / 上传模板
                            </button>
                          </div>
                        </div>
                        <details className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5">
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
                                        ? {
                                            ...current,
                                            credits: event.target.value,
                                          }
                                        : current,
                                    )
                                  }
                                  step="0.5"
                                  type="number"
                                  value={metadata?.credits ?? ""}
                                />
                              </ReportStatusField>
                              <ReportStatusField
                                label={<> 专业、年级、班级 </>}
                              >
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
                                        ? {
                                            ...current,
                                            college: event.target.value,
                                          }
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
                                        ? {
                                            ...current,
                                            major: event.target.value,
                                          }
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
                                                    teachingMethodDetails:
                                                      example,
                                                  }
                                                : current,
                                            ),
                                        )
                                      }
                                      placeholder="例如：讲授、课堂演示、分组实践；说明实际开展及其与课程目标的关系。"
                                      value={
                                        metadata?.teachingMethodDetails ?? ""
                                      }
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
                                                scoringCriteria:
                                                  event.target.value,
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
                      <section className="space-y-3 border-t border-slate-200 pt-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span className="inline-flex h-5.5 items-center justify-center rounded-md border border-sky-200 bg-[#f0f9ff] px-2 font-mono text-[11px] font-bold text-[#0369a1]">
                              02
                            </span>
                            成绩来源
                          </h3>
                        </div>
                        <p className="text-sm text-slate-700">
                          使用已核对的{activeOverview?.classroomName ?? ""}
                          形成性评价数据
                          {boundGradebook?.currentPublication
                            ? `（正式发布版本 v${boundGradebook.currentPublication.versionNumber}）`
                            : "（形成性评价数据核对草稿快照，未向学生公布）"}
                        </p>
                      </section>

                      <section className="space-y-3 border-t border-slate-200 pt-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span className="inline-flex h-5.5 items-center justify-center rounded-md border border-sky-200 bg-[#f0f9ff] px-2 font-mono text-[11px] font-bold text-[#0369a1]">
                              03
                            </span>
                            问卷来源（选填）
                          </h3>
                          <div className="inline-flex flex-wrap gap-1 rounded-[4px] bg-slate-100 p-0.5">
                            {(
                              [
                                ["NONE", "跳过问卷"],
                                ["PLATFORM", "平台问卷"],
                                ["MANUAL", "按课程目标填写"],
                                ["UPLOAD", "上传问卷结果"],
                              ] as const
                            ).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={surveyMode === mode}
                                className={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition ${
                                  surveyMode === mode
                                    ? "bg-white text-[#0369a1] shadow-xs"
                                    : "text-slate-600 hover:text-slate-900"
                                }`}
                                onClick={() => setSurveyMode(mode)}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <SurveyAttainmentFields
                          key={gradebookId}
                          active={surveyMode === "MANUAL"}
                          surveyTargets={surveyTargets}
                        />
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
                                    : "请先选择形成性评价数据或关联教学班"}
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
                                  <label
                                    key={name}
                                    className="space-y-1 text-sm"
                                  >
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
                                    [
                                      "countColumn",
                                      "样本数",
                                      /人数|样本|数量/u,
                                    ],
                                    ["meanColumn", "量表均值", /均值|平均/u],
                                  ] as const
                                ).map(([name, label, pattern]) => (
                                  <label
                                    key={name}
                                    className="space-y-1 text-sm"
                                  >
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
                      <ReportHistoryStep
                        courseId={courseId}
                        key={gradebookId}
                        options={workspace.historyOptions ?? []}
                        outcomes={boundGradebook?.gradeSummary?.outcomes ?? []}
                      />
                    </section>
                    <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>
                          {boundGradebook?.currentPublication
                            ? `已核对 ${activeOverview?.classroomName} 正式发布成绩 v${boundGradebook.currentPublication.versionNumber}`
                            : `已核对 ${activeOverview?.classroomName} 形成性评价草稿快照（免发布直接生成）`}
                        </span>
                      </div>

                      {error ? (
                        <p
                          role="alert"
                          className="bg-danger-soft text-destructive rounded-lg p-3 text-sm"
                        >
                          {error}
                        </p>
                      ) : null}
                      {duplicate ? (
                        <div
                          role="status"
                          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
                        >
                          <p>
                            {duplicate.running
                              ? `该成绩与模板已有一份报告 v${duplicate.versionNumber} 正在生成，本次没有重复提交。`
                              : `成绩和模板都没有变化，已生成过报告 v${duplicate.versionNumber}，本次没有重复生成。`}
                            如需按当前代码或模板重新出一版，请点下面按钮。
                          </p>
                          <button
                            className="mt-2 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                            disabled={busy || !canSubmit}
                            onClick={() => {
                              if (formRef.current)
                                void submit(formRef.current, true);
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
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy || surveyBusy || templateBusy}
                            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1] disabled:opacity-50"
                            onClick={() => {
                              setStep(1);
                              setError(null);
                              setDuplicate(null);
                            }}
                          >
                            ← 上一步：核对成绩
                          </button>
                          <button
                            className="rounded-lg bg-[#0369a1] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:cursor-not-allowed disabled:opacity-50"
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
                    </div>
                  </form>
                )}
                {step === 3 &&
                  (() => {
                    if (pendingReport?.status === "SUCCEEDED" && generation.ready) {
                      return (
                        <ReviewEditor
                          courseId={courseId}
                          report={pendingReport}
                          reviewActions={
                            activeTab === "create" ? reviewActions : null
                          }
                          onExit={async () => {
                            setPendingGenerationId(null);
                            setReviewingReportId(null);
                            setStep(1);
                            setActiveTab("records");
                            await load();
                          }}
                        />
                      );
                    }
                    if (pendingReport?.status === "FAILED") {
                      return (
                        <section className="space-y-4 rounded-xl border border-rose-200 bg-rose-50/60 p-6">
                          <div className="space-y-1">
                            <h2 className="text-base font-semibold text-rose-900">
                              本次报告生成失败
                            </h2>
                            <p className="text-sm text-rose-800">
                              {pendingReport.backgroundJob?.errorCode
                                ? `生成过程中出现异常（${pendingReport.backgroundJob.errorCode}），请检查模板或补充信息后重试。`
                                : "生成过程中出现异常，请检查模板或补充信息后重试。"}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPendingGenerationId(null);
                                setStep(2);
                              }}
                              className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985]"
                            >
                              ← 返回修改配置
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPendingGenerationId(null);
                                setActiveTab("records");
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                            >
                              前往生成记录查看
                            </button>
                          </div>
                        </section>
                      );
                    }
                    return (
                      <section aria-live="polite" className="space-y-4">
                        <AiTaskProgressCard
                          title={`${activeOverview?.classroomName ?? "教学质量报告"} · 完成后将自动进入全文审核`}
                          progress={generation.value}
                          stages={[
                            "读取形成性评价数据成绩",
                            "核算目标达成度",
                            "AI 撰写分析",
                            "重绘分布图表",
                            "准备全文审核",
                          ]}
                          subtitle="系统正在汇总成绩与课程目标达成度并生成初稿，完成后将自动打开全文审核工作区。"
                        />
                        <div className="flex flex-wrap items-center justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab("records");
                              recordsTabRef.current?.focus();
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                          >
                            后台等待，先看生成记录 →
                          </button>
                        </div>
                      </section>
                    );
                  })()}
              </ReportFlow>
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
          open={step1ConfirmOpen && Boolean(boundGradebook && activeOverview)}
          title={`生成前核对确认（${activeOverview?.classroomName ?? ""}）`}
          closeLabel="取消核对确认"
          showCloseButton
          panelClassName="max-w-lg"
          onClose={() => setStep1ConfirmOpen(false)}
        >
          {boundGradebook && activeOverview ? (
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">
                  确认无误后将锁定以下形成性评价数据快照，进入第 2
                  步配置与生成：
                </p>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    boundGradebook.currentPublication
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-sky-50 text-[#0369a1]"
                  }`}
                >
                  {boundGradebook.currentPublication
                    ? `正式发布 v${boundGradebook.currentPublication.versionNumber}`
                    : "形成性评价草稿核对版"}
                </span>
              </div>

              {(() => {
                const summary = boundGradebook.gradeSummary;
                const scores = summary?.scores ?? [];
                const avg = scores.length
                  ? (
                      scores.reduce((sum, v) => sum + v, 0) / scores.length
                    ).toFixed(2)
                  : "—";
                const rate = scores.length
                  ? `${((scores.filter((v) => v >= 60).length / scores.length) * 100).toFixed(1)}%`
                  : "—";
                const anomalies = summary?.anomalyStudents ?? [];
                const missingTotal = summary?.missing ?? 0;
                const hasAnomaly = anomalies.length > 0 || missingTotal > 0;
                const outcomes = summary?.outcomes ?? [];

                return (
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                      <span className="text-slate-600">有效成绩与总评</span>
                      <strong className="text-slate-900 tabular-nums">
                        {scores.length} / {summary?.total ?? 0} 人 · 均分 {avg}{" "}
                        · 及格率 {rate}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                      <span className="text-slate-600">课程目标达成度</span>
                      <strong
                        className={
                          outcomes.length
                            ? "text-emerald-700"
                            : "text-slate-600"
                        }
                      >
                        {outcomes.length
                          ? `✓ ${outcomes.length} 项均已实时核算`
                          : "暂未配置课程目标（仍可生成）"}
                      </strong>
                    </div>
                    {hasAnomaly ? (
                      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-amber-900">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>待补分 / 缺缓考名单</span>
                          <div className="flex items-center gap-2">
                            <strong>
                              {missingTotal || anomalies.length} 人未计入均值
                            </strong>
                            {anomalies.length > 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setModalShowAnomalies((open) => !open)
                                }
                                className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
                              >
                                {modalShowAnomalies
                                  ? "收起名单 ▴"
                                  : "查看名单 ▾"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                        {modalShowAnomalies && anomalies.length > 0 ? (
                          <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-amber-200 bg-white p-2 text-[11px] text-amber-950">
                            {anomalies.slice(0, 8).map((student) => (
                              <div key={student.studentId}>
                                •{" "}
                                {student.studentNo
                                  ? `${student.studentNo} `
                                  : ""}
                                {student.studentName}（
                                {student.reasons.join("、")}）
                              </div>
                            ))}
                            {anomalies.length > 8 ? (
                              <div className="text-amber-700">
                                另有 {anomalies.length - 8}{" "}
                                人，可点击左下角前往形成性评价数据查看全部。
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-emerald-800">
                        <span>待补分 / 缺缓考名单</span>
                        <strong>✓ 0 人（全员已计入）</strong>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <Link
                  href={withTeacherReturnOrigin(
                    `/teacher/courses/${courseId}/gradebook/${boundGradebook.id}?classroomId=${encodeURIComponent(activeOverview.classroomId)}${
                      (boundGradebook.gradeSummary?.anomalyStudents?.length ??
                        0) > 0 ||
                      (boundGradebook.gradeSummary?.missing ?? 0) > 0
                        ? "&abnormalOnly=1"
                        : ""
                    }`,
                    {
                      type: "course-subpage",
                      courseId,
                      subpage: "quality-report",
                      classroomId: activeOverview.classroomId,
                    },
                  )}
                  onClick={() => setStep1ConfirmOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                >
                  先去形成性评价数据处理 ↗
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep1ConfirmOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setGradeReviewed(true);
                      setReviewedPublicationId(
                        boundGradebook.currentPublication?.id ?? null,
                      );
                      setStep1ConfirmOpen(false);
                      setStep(2);
                    }}
                    className="rounded-lg bg-[#0369a1] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#075985]"
                  >
                    确认无误，进入第 2 步 →
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </EditorDialog>

        <EditorDialog
          open={templateOpen}
          title="更换 / 上传自定义 Word 模板"
          busy={templateBusy}
          closeLabel="关闭模板设置"
          showCloseButton
          panelClassName="max-w-2xl"
          onClose={() => setTemplateOpen(false)}
        >
          <div className="mt-4">
            <QualityReportTemplatePicker
              courseId={courseId}
              disabled={busy}
              initialSelectedId={templateSelection.templateFileVersionId ?? ""}
              onChange={(next) => {
                setTemplateSelection(next);
                setTemplateJustUpdated(true);
              }}
              onBusyChange={setTemplateBusy}
              onTemplateMetaChange={setTemplateMeta}
              onConfirmClose={() => {
                setTemplateOpen(false);
                setTemplateJustUpdated(true);
              }}
            />
          </div>
        </EditorDialog>
      </div>
    </>
  );
}
