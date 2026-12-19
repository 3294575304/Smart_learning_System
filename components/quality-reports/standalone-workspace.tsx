"use client";

import { SurveyAttainmentFields } from "./survey-attainment-fields";
import { manualSurveySchema } from "@/services/quality-reports/manual-survey";
import { ReportFlow, ReportSteps } from "./report-flow";
import { weightedTotal } from "@/services/quality-reports/grade-summary";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { EditorDialog } from "@/components/assignments/editor-dialog";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import { ReportHistoryStep } from "./report-history-step";
import { ReviewEditor } from "./review-editor";
import { type ReportItem } from "./quality-report-workspace";

type Preview = {
  headers: string[];
  rowCount: number;
  sheetName: string;
  sampleRows?: Array<{ rowNumber: number; values: string[] }>;
};
type LedgerRow = {
  rowNumber: number;
  studentNo: string;
  displayName: string;
  status: string;
  componentScores: Record<string, number | null>;
  totalScore: number | null;
  originalTotal: string;
  totalDelta: number | null;
  issueKind: "normal" | "fail" | "special" | "issue";
  issueLabel: string;
  issueNote: string;
};
type GradebookLedger = {
  totalCount: number;
  scoredCount: number;
  specialCount: number;
  issueCount: number;
  failCount: number;
  originalTotalColumn: string | null;
  duplicateStudentNos: string[];
  components: Array<{ code: string; name: string; weight: number }>;
  rows: LedgerRow[];
};
type Component = { code: string; name: string; column: string; weight: number };
type Outcome = {
  surveyValue?: string;
  code: string;
  title: string;
  description: string;
  threshold: number;
  allocations: Record<string, number>;
};
type Report = ReportItem & { courseName: string; historyTerm?: string };
type SourceRef = { page: number; quote?: string; verified?: boolean };
type SyllabusResult = {
  fileVersionId: string;
  checksumSha256: string;
  fileName: string;
  courseInfo: {
    courseName: string | null;
    courseCode: string | null;
    credits: number | null;
    courseNature?: string | null;
    applicableMajors?: string | null;
    teachingCollege?: string | null;
    offeredTerm?: string | null;
    sourceRefs: SourceRef[];
  };
  assessments: Array<{
    code: string;
    name: string;
    weight: number | null;
    description: string | null;
    sourceRefs: SourceRef[];
  }>;
  objectives: Array<{
    code: string;
    title: string;
    description: string;
    sourceRefs: SourceRef[];
  }>;
  objectiveAssessmentMappings: Array<{
    objectiveCode: string;
    assessmentCode: string;
    allocationRate: number | null;
  }>;
  teachingContent: string[];
  warnings: string[];
};
type SyllabusJob = {
  jobId: string;
  status: string;
  progress: number;
  errorCode: string | null;
  result: SyllabusResult | null;
};
type CalculationPreview = {
  courseName: string;
  templateName: string;
  participantCount: number;
  excludedCount: number;
  mean: number | null;
  distribution: Array<{ label: string; count: number }>;
  components: Array<{ name: string; mean: number | null; weight: number }>;
  outcomes: Array<{
    code: string;
    title: string;
    attainmentIndex: number | null;
    surveyNormalized: number | null;
    threshold: number;
    participantCount: number;
  }>;
  survey: {
    responseCount: number | null;
    eligibleCount: number | null;
    responseRate: number | null;
    isSuppressed: boolean;
    overallMean: number | null;
    outcomeCount: number;
    dimensionCount: number;
  } | null;
  ledger?: GradebookLedger;
};
type Envelope<T> = { success: boolean; data?: T; error?: string };

type CourseInfoForm = {
  courseName: string;
  courseNo: string;
  term: string;
  teacherName: string;
  classroomName: string;
  courseNature: string;
  credits: string;
  college: string;
  major: string;
  teachingMethodDetails: string;
  scoringCriteria: string;
};

const EMPTY_COURSE_INFO: CourseInfoForm = {
  courseName: "",
  courseNo: "",
  term: "",
  teacherName: "",
  classroomName: "",
  courseNature: "",
  credits: "",
  college: "",
  major: "",
  teachingMethodDetails: "",
  scoringCriteria: "",
};

const base = "/api/teacher/quality-reports/standalone";
const inputClass =
  "w-full h-9 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20";
const textareaClass =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20";
const secondaryBtnClass =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50";

function sourcePages(refs: SourceRef[]): string {
  const pages = [...new Set(refs.map((ref) => ref.page))];
  return pages.length ? `第 ${pages.join("、")} 页` : "待核对";
}

function ColumnSelect({
  headers,
  value,
  onChange,
  optional = false,
}: {
  headers: string[];
  value: string;
  onChange: (value: string) => void;
  optional?: boolean;
}) {
  return (
    <select
      className={inputClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      required={!optional}
    >
      <option value="">{optional ? "不使用" : "选择成绩列"}</option>
      {headers.map((header, index) => (
        <option key={`${index}-${header}`} value={header}>
          {header || `第 ${index + 1} 列`}
        </option>
      ))}
    </select>
  );
}

function splitEqually(count: number): number[] {
  if (count <= 0) return [];
  const baseVal = Math.floor(100 / count);
  const remainder = 100 - baseVal * count;
  return Array.from({ length: count }, (_, i) =>
    i < remainder ? baseVal + 1 : baseVal,
  );
}

export function StandaloneQualityReportWorkspace({
  teacherName,
}: {
  teacherName: string;
}) {
  const [activeTab, setActiveTab] = useState<"create" | "history">("create");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [pendingGenerationId, setPendingGenerationId] = useState<string | null>(
    null,
  );
  const [confirmed,setConfirmed]=useState(false);
  const [showStep2Errors, setShowStep2Errors] = useState(false);
  const [step3ConfirmOpen, setStep3ConfirmOpen] = useState(false);
  const [reviewTab, setReviewTab] = useState<"ledger" | "preview">("ledger");
  const [ledgerFilter, setLedgerFilter] = useState<
    "all" | "difference" | "normal" | "special" | "issue" | "fail"
  >("all");
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [ledgerQuery, setLedgerQuery] = useState("");
  const [rowOverrides, setRowOverrides] = useState<
    Record<
      number,
      {
        status?: "SCORED" | "ABSENT" | "DEFERRED" | "CHEATING" | "EXEMPT";
        componentScores?: Record<string, number | null>;
      }
    >
  >({});
  const [courseInfo, setCourseInfo] = useState<CourseInfoForm>(() => ({
    ...EMPTY_COURSE_INFO,
    teacherName,
  }));
  const [teachingContent, setTeachingContent] = useState("");
  const teachingItemCount = teachingContent
    .split("\n")
    .filter((line) => line.trim()).length;

  const appliedSyllabusJobRef = useRef<string | null>(null);
  const [syllabusFile, setSyllabusFile] = useState<File | null>(null);
  const [syllabusJob, setSyllabusJob] = useState<SyllabusJob | null>(null);
  const [syllabusBusy, setSyllabusBusy] = useState(false);
  const [syllabusApplied, setSyllabusApplied] = useState(false);
  const [syllabusError, setSyllabusError] = useState("");

  const [template, setTemplate] = useState<TemplateSelection>({});
  const [templateBusy, setTemplateBusy] = useState(false);

  const [gradeFile, setGradeFile] = useState<File | null>(null);
  const [readingGradeName, setReadingGradeName] = useState("");
  const [gradeReadError, setGradeReadError] = useState("");
  const [gradePreview, setGradePreview] = useState<Preview | null>(null);

  const [surveyMode, setSurveyMode] = useState<"NONE" | "MANUAL" | "UPLOAD">("NONE");
  const [uploadedSurvey, setSurveyFile] = useState<File | null>(null);
  const surveyFile = surveyMode === "UPLOAD" ? uploadedSurvey : null;
  const [surveyPreview, setSurveyPreview] = useState<Preview | null>(null);
  const [surveyResponseCount, setSurveyResponseCount] = useState("");
  const [surveyEligibleCount, setSurveyEligibleCount] = useState("");
  const [surveyColumns, setSurveyColumns] = useState({
    kind: "",
    code: "",
    title: "",
    count: "",
    mean: "",
  });

  const [idColumn, setIdColumn] = useState("");
  const [nameColumn, setNameColumn] = useState("");
  const [statusColumn, setStatusColumn] = useState("");
  const [components, setComponents] = useState<Component[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[]>([
    {
      code: "CO1",
      title: "课程目标 1",
      description: "",
      threshold: 60,
      allocations: {},
    },
  ]);

  const historySelectionRef = useRef<HTMLInputElement>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [calculationPreview, setCalculationPreview] =
    useState<CalculationPreview | null>(null);
  const [previewKey, setPreviewKey] = useState("");

  const loadReports = useCallback(async () => {
    const response = await fetch(base, { cache: "no-store" });
    const payload = (await response.json()) as Envelope<Report[]>;
    if (!response.ok || !payload.success)
      throw new Error(payload.error ?? "报告列表加载失败");
    setReports(payload.data ?? []);
  }, []);

  useEffect(() => {
    void loadReports()
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "报告列表加载失败"),
      )
      .finally(() => setLoading(false));
  }, [loadReports]);

  const hasRunningReport = reports.some(
    (item) => item.status === "QUEUED" || item.status === "PROCESSING",
  );

  useEffect(() => {
    if (!hasRunningReport) return;
    const timer = window.setInterval(
      () =>
        void loadReports().catch((reason: unknown) =>
          setError(reason instanceof Error ? reason.message : "进度刷新失败"),
        ),
      2500,
    );
    return () => window.clearInterval(timer);
  }, [loadReports, hasRunningReport]);

  useEffect(() => {
    if (!syllabusJob || !["PENDING", "RUNNING"].includes(syllabusJob.status))
      return;
    const timer = window.setInterval(() => {
      void fetch(`${base}/syllabus/${syllabusJob.jobId}`, { cache: "no-store" })
        .then(async (response) => {
          const payload = (await response.json()) as Envelope<SyllabusJob>;
          if (!response.ok || !payload.success || !payload.data)
            throw new Error(payload.error ?? "大纲解析进度获取失败");
          setSyllabusJob(payload.data);
          if (payload.data.status === "FAILED")
            setSyllabusError("教学大纲解析失败，请重新上传或手动填写。");
        })
        .catch((reason: unknown) =>
          setSyllabusError(
            reason instanceof Error ? reason.message : "大纲解析进度获取失败",
          ),
        );
    }, 2500);
    return () => window.clearInterval(timer);
  }, [syllabusJob]);

  const parseSyllabusFile = useCallback(
    async (file: File) => {
      setSyllabusBusy(true);
      setSyllabusError("");
      setSyllabusApplied(false);
      try {
        const body = new FormData();
        body.set("file", file);
        body.set("courseName", courseInfo.courseName);
        body.set("courseNo", courseInfo.courseNo);
        body.set("term", courseInfo.term);
        const response = await fetch(`${base}/syllabus`, {
          method: "POST",
          body,
        });
        const payload = (await response.json()) as Envelope<{
          jobId: string;
          status: string;
        }>;
        if (!response.ok || !payload.success || !payload.data)
          throw new Error(payload.error ?? "教学大纲上传失败");
        const jobResponse = await fetch(
          `${base}/syllabus/${payload.data.jobId}`,
          { cache: "no-store" },
        );
        const jobPayload = (await jobResponse.json()) as Envelope<SyllabusJob>;
        if (!jobResponse.ok || !jobPayload.success || !jobPayload.data)
          throw new Error(jobPayload.error ?? "大纲解析状态获取失败");
        setSyllabusJob(jobPayload.data);
      } catch (reason) {
        setSyllabusError(
          reason instanceof Error ? reason.message : "教学大纲上传失败",
        );
      } finally {
        setSyllabusBusy(false);
      }
    },
    [courseInfo.courseName, courseInfo.courseNo, courseInfo.term],
  );

  function setCourseField(name: keyof CourseInfoForm, value: string) {
    setCourseInfo((current) => ({ ...current, [name]: value }));
  }

  const applySyllabus = useCallback(
    (result: SyllabusResult) => {
      const info = result.courseInfo;
      const extracted: Partial<CourseInfoForm> = {};
      const assign = (
        name: keyof CourseInfoForm,
        value: string | number | null | undefined,
      ) => {
        if (value === null || value === undefined) return;
        const text = String(value).trim();
        if (text) extracted[name] = text;
      };
      assign("courseName", info.courseName);
      assign("courseNo", info.courseCode);
      assign("term", info.offeredTerm);
      assign("credits", info.credits);
      assign("courseNature", info.courseNature);
      assign("college", info.teachingCollege);
      assign("major", info.applicableMajors);
      assign(
        "scoringCriteria",
        result.assessments
          .filter((item) => item.description)
          .map((item) => `${item.name}：${item.description}`)
          .join("\n")
          .slice(0, 2000),
      );
      setCourseInfo((current) => ({ ...current, ...extracted }));
      if (result.teachingContent.length)
        setTeachingContent(result.teachingContent.join("\n"));
      const selected = result.assessments.slice(0, 30);
      if (selected.length)
        setComponents(
          selected.map((item) => ({
            code: item.code,
            name: item.name,
            weight: item.weight ?? 0,
            column:
              gradePreview?.headers.find(
                (header) => header === item.name || header.includes(item.name),
              ) ?? "",
          })),
        );
      if (result.objectives.length)
        setOutcomes(
          result.objectives.slice(0, 30).map((item) => ({
            code: item.code,
            title: item.title,
            description: item.description,
            threshold: 60,
            allocations: Object.fromEntries(
              result.objectiveAssessmentMappings
                .filter(
                  (mapping) =>
                    mapping.objectiveCode === item.code &&
                    mapping.allocationRate !== null,
                )
                .map((mapping) => [
                  mapping.assessmentCode,
                  mapping.allocationRate ?? 0,
                ]),
            ),
          })),
        );
      setSyllabusApplied(true);
      setCalculationPreview(null);
      setPreviewKey("");
      setSuccess(
        "已自动按教学大纲填入课程信息、考核分项与课程目标，请继续核对课程信息与成绩。",
      );
    },
    [gradePreview],
  );

  useEffect(() => {
    const job = syllabusJob;
    if (!job?.result || job.status !== "SUCCEEDED") return;
    if (appliedSyllabusJobRef.current === job.jobId) return;
    appliedSyllabusJobRef.current = job.jobId;
    applySyllabus(job.result);
  }, [syllabusJob, applySyllabus]);

  async function previewUploadedFile(file: File, type: "grade" | "survey") {
    setError("");
    const body = new FormData();
    body.set("file", file);
    const response = await fetch(`${base}/preview`, { method: "POST", body });
    const payload = (await response.json()) as Envelope<Preview>;
    if (!response.ok || !payload.success || !payload.data)
      throw new Error(payload.error ?? "文件预览失败");
    if (type === "grade") {
      setGradeFile(file);setRowOverrides({});setCalculationPreview(null);setPreviewKey("");
      setGradePreview(payload.data);
      setIdColumn(
        payload.data.headers.find((item) => /学号|编号/u.test(item)) ?? "",
      );
      setNameColumn(
        payload.data.headers.find((item) => /姓名/u.test(item)) ?? "",
      );
      setStatusColumn(
        payload.data.headers.find((item) => /状态|标识/u.test(item)) ?? "",
      );
      const first = payload.data.headers.find(
        (item) =>
          /成绩|分数|考试|作业|实验/u.test(item) && !/总评|最终/u.test(item),
      );
      setComponents((current) =>
        current.length && syllabusApplied
          ? current.map((item) => ({
              ...item,
              column:
                payload.data!.headers.find(
                  (header) =>
                    header === item.name || header.includes(item.name),
                ) ?? item.column,
            }))
          : first
            ? [{ code: "C1", name: first, column: first, weight: 100 }]
            : [],
      );
    } else {
      setSurveyFile(file);
      setSurveyPreview(payload.data);
      const pick = (pattern: RegExp) =>
        payload.data!.headers.find((item) => pattern.test(item)) ?? "";
      setSurveyColumns({
        kind: pick(/类型|类别/u),
        code: pick(/编码|代码/u),
        title: pick(/名称|指标|题目/u),
        count: pick(/人数|样本|数量/u),
        mean: pick(/均值|平均/u),
      });
    }
  }

  async function readGradeFile(file: File) {
    setReadingGradeName(file.name);
    setGradeReadError("");
    setGradeFile(null);
    setGradePreview(null);
    setCalculationPreview(null);
    setPreviewKey("");
    setRowOverrides({});
    try {
      await previewUploadedFile(file, "grade");
    } catch (reason: unknown) {
      setGradeReadError(
        reason instanceof Error ? reason.message : "成绩文件读取失败",
      );
    } finally {
      setReadingGradeName("");
    }
  }

  function changeComponent(index: number, patch: Partial<Component>) {
    setComponents((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function changeOutcome(index: number, patch: Partial<Outcome>) {
    setOutcomes((current) =>
      current.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  function balanceComponentWeights() {
    if (!components.length) return;
    const shares = splitEqually(components.length);
    setComponents((current) =>
      current.map((item, idx) => ({ ...item, weight: shares[idx] ?? 0 })),
    );
  }

  function balanceOutcomeAllocations() {
    if (!outcomes.length || !components.length) return;
    const shares = splitEqually(outcomes.length);
    setOutcomes((current) =>
      current.map((item, idx) => ({
        ...item,
        allocations: Object.fromEntries(
          components.map((part) => [part.code, shares[idx] ?? 0]),
        ),
      })),
    );
  }

  // 实时校验指标
  const weightSum = useMemo(
    () =>
      Math.round(
        components.reduce((sum, item) => sum + (Number(item.weight) || 0), 0) *
          100,
      ) / 100,
    [components],
  );
  const weightValid =
    components.length > 0 &&
    Math.abs(weightSum - 100) < 0.01 &&
    components.every((item) => item.name.trim() && item.column.trim());

  const columnAllocationSums = useMemo(
    () =>
      components.map((part) => {
        const sum = outcomes.reduce((acc, item) => {
          const val =
            item.allocations[part.code] ?? (outcomes.length === 1 ? 100 : 0);
          return acc + (Number(val) || 0);
        }, 0);
        return {
          code: part.code,
          name: part.name || part.code,
          sum: Math.round(sum * 100) / 100,
        };
      }),
    [components, outcomes],
  );

  const allocationsValid =
    outcomes.length > 0 &&
    components.length > 0 &&
    outcomes.every((o) => o.code.trim() && o.title.trim()) &&
    columnAllocationSums.every((col) => Math.abs(col.sum - 100) < 0.01);

  const requiredCourseFilledCount = [
    courseInfo.courseName,
    courseInfo.term,
    courseInfo.teacherName,
    courseInfo.classroomName,
  ].filter((v) => v.trim().length > 0).length;
  const courseBasicValid = requiredCourseFilledCount === 4;

  const optionalCourseFilledCount = [
    courseInfo.courseNo,
    courseInfo.courseNature,
    courseInfo.credits,
    courseInfo.college,
    courseInfo.major,
    teachingContent,
    courseInfo.teachingMethodDetails,
    courseInfo.scoringCriteria,
  ].filter((v) => String(v).trim().length > 0).length;

  const templateReady =
    !template.templateFileVersionId ||
    Boolean(template.templateMappingConfirmed);

  const manualSurvey = useMemo(
    () =>
      surveyMode === "MANUAL"
        ? {
            outcomes: outcomes.map((item) => ({
              code: item.code.trim(),
              attainment: Number(item.surveyValue || NaN),
            })),
          }
        : undefined,
    [outcomes, surveyMode],
  );
  const surveyFields = manualSurvey && (
    <SurveyAttainmentFields
      surveyTargets={outcomes}
      onChange={(index, surveyValue) => changeOutcome(index, { surveyValue })}
    />
  );

  const buildPayloadAndKey = useCallback((reset=false) => {
    const input = {
      courseName: courseInfo.courseName.trim(),
      courseNo: courseInfo.courseNo.trim(),
      term: courseInfo.term.trim(),
      teacherName: courseInfo.teacherName.trim(),
      classroomName: courseInfo.classroomName.trim(),
      courseNature: courseInfo.courseNature.trim(),
      credits: Number(courseInfo.credits) || 0,
      college: courseInfo.college.trim(),
      major: courseInfo.major.trim(),
      teachingMethodDetails: courseInfo.teachingMethodDetails.trim(),
      scoringCriteria: courseInfo.scoringCriteria.trim(),
      teachingContent: teachingContent.trim(),
      syllabusReference:
        syllabusApplied && syllabusJob?.result
          ? {
              jobId: syllabusJob.jobId,
              fileVersionId: syllabusJob.result.fileVersionId,
              checksumSha256: syllabusJob.result.checksumSha256,
            }
          : undefined,
      grade: {
        studentNoColumn: idColumn || undefined,
        nameColumn: nameColumn || undefined,
        statusColumn: statusColumn || undefined,
        components: components.map((item) => ({
          ...item,
          weight: (Number(item.weight) || 0) / 100,
        })),
        rowOverrides: !reset&&Object.entries(rowOverrides).length
          ? Object.entries(rowOverrides).map(([rowNo, patch]) => ({
              rowNumber: Number(rowNo),
              ...(patch.status ? { status: patch.status } : {}),
              ...(patch.componentScores
                ? { componentScores: patch.componentScores }
                : {}),
            }))
          : undefined,
      },
      outcomes: outcomes.map((item) => ({
        code: item.code.trim(),
        title: item.title.trim(),
        description: item.description.trim(),
        threshold: (Number(item.threshold) || 60) / 100,
        allocations: components
          .filter(
            (part) =>
              Number(
                item.allocations[part.code] ??
                  (outcomes.length === 1 ? 100 : 0),
              ) > 0,
          )
          .map((part) => ({
            componentCode: part.code,
            rate:
              Number(
                item.allocations[part.code] ??
                  (outcomes.length === 1 ? 100 : 0),
              ) / 100,
          })),
      })),
      manualSurvey,
      survey: surveyFile
        ? {
            responseCount: Number(surveyResponseCount) || 0,
            eligibleCount: Number(surveyEligibleCount) || 1,
            kindColumn: surveyColumns.kind,
            codeColumn: surveyColumns.code || undefined,
            titleColumn: surveyColumns.title,
            countColumn: surveyColumns.count,
            meanColumn: surveyColumns.mean,
          }
        : undefined,
      ...template,
    };
    const key = gradeFile
      ? `${JSON.stringify(input)}:${gradeFile.name}:${gradeFile.size}:${gradeFile.lastModified}:${surveyFile?.name ?? ""}:${surveyFile?.size ?? ""}:${surveyFile?.lastModified ?? ""}`
      : "";
    return { input, key };
  }, [
    courseInfo,
    teachingContent,
    syllabusApplied,
    syllabusJob,
    idColumn,
    nameColumn,
    statusColumn,
    components,
    outcomes,
    manualSurvey,
    surveyFile,
    surveyResponseCount,
    surveyEligibleCount,
    surveyColumns,
    template,
    gradeFile,
    rowOverrides,
  ]);

  const { key: currentSignature } = buildPayloadAndKey();
  const isPreviewSynced = Boolean(
    calculationPreview && previewKey && previewKey === currentSignature,
  );

  useEffect(()=>setConfirmed(false),[currentSignature]);
  const ledgerSource=calculationPreview?.ledger;
  const liveRows=(ledgerSource?.rows??[]).map(row=>{
    const patch=rowOverrides[row.rowNumber];
    const status=patch?.status??row.status;
    const regular=status==="SCORED"||status==="NOT_ENTERED";
    const weighted=status==="SCORED"?weightedTotal(ledgerSource!.components,{...row.componentScores,...patch?.componentScores}):null;
    const raw=Number(row.originalTotal);
    const original=row.originalTotal.trim()&&Number.isFinite(raw)&&raw>=0&&raw<=100?raw:null;
    const delta=weighted!==null&&original!==null?weighted-original:null;
    const totalDelta=delta!==null&&Math.abs(delta)<=0.005+1e-12?0:delta;
    const missing = regular && weighted === null;
    const differences = totalDelta !== null && totalDelta !== 0;
    const issueKind = row.issueLabel === "学号重复" || missing || weighted === 0
      ? "issue" : !regular ? "special" : weighted !== null && weighted < 60 ? "fail" : "normal";
    return {...row,issueKind,totalScore:weighted,weighted,totalDelta,missing,differences};
  });
  const issueRows = liveRows.filter(row => row.issueKind === "issue");
  const summary={
    scores:liveRows.flatMap(r=>r.totalScore===null?[]:[r.totalScore]),
    total:liveRows.length,missing:liveRows.filter(r=>r.missing).length,differences:liveRows.filter(r=>r.differences).length,
    weights:components.map(c=>c.name+" "+c.weight+"%").join(" · ")
  };

  async function handlePreviewOrGenerate(
    forceGenerate = false,
    reset = false,
    confirmedOverride = false,
  ) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (!gradeFile || !gradePreview) {
        setStep(1);
        throw new Error("请先在第 1 步上传成绩文件。");
      }
      if (!templateReady) {
        setStep(1);
        throw new Error(
          "所选自定义模板还有未确认的填写位置，请先在第 1 步「报告模板」里补齐。",
        );
      }
      if (!courseBasicValid) {
        setStep(2);
        throw new Error("请先在第 2 步补齐课程名称、学期、授课教师与班级。");
      }
      if (!weightValid) {
        setStep(2);
        throw new Error(
          "请先在第 2 步确认成绩分项列已匹配，且所有分项权重合计为 100%。",
        );
      }
      if (!allocationsValid) {
        setStep(2);
        throw new Error(
          "请先在第 2 步确认每项成绩在各课程目标中的分配合计为 100%（可点「一键按目标均分」）。",
        );
      }
      if (surveyMode === "UPLOAD" && !surveyFile) {
        setStep(1);
        throw new Error("请上传问卷汇总文件，或选择跳过问卷。");
      }
      if (manualSurvey && !manualSurveySchema.safeParse(manualSurvey).success) {
        setStep(2);
        throw new Error("请核对目标编码并填写各目标的问卷达成度（0–1）。");
      }
      const { input, key } = buildPayloadAndKey(reset);
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      body.set("grade", gradeFile);
      if (surveyFile) body.set("survey", surveyFile);

      if (!forceGenerate) {
        const response = await fetch(`${base}/preview`, {
          method: "POST",
          body,
        });
        const payload = (await response.json()) as Envelope<CalculationPreview>;
        if (!response.ok || !payload.success || !payload.data)
          throw new Error(payload.error ?? "报告数据试算失败");
        if(reset)setRowOverrides({});
        setCalculationPreview(payload.data);
        setPreviewKey(key);
        setStep(3);setConfirmed(false);
        const issueCount = payload.data.ledger?.issueCount ?? 0;
        setLedgerFilter("all");
        setLedgerQuery("");
        setReviewTab("ledger");
        setSuccess(
          issueCount > 0
            ? `试算完成，形成性评价数据检出 ${issueCount} 条待核对异常，已优先为你打开「形成性评价数据检查」。`
            : "试算完成。请核对系统加权总评和报告预览，确认后即可生成。",
        );
        return;
      }

      if (summary.missing || !(confirmed || confirmedOverride) || !isPreviewSynced || !summary.scores.length) throw new Error("请重新核对并确认成绩。");
      const submitBody = new FormData();
      const history = historySelectionRef.current?.value;
      if (history === "pending") throw new Error("请等待上一轮报告读取完成，或移除文件后继续。");
      submitBody.set("input", JSON.stringify(history ? { ...input, historySelection: JSON.parse(history) } : input));
      submitBody.set("grade", gradeFile);
      if (surveyFile) submitBody.set("survey", surveyFile);
      submitBody.set("regenerate", "true");
      const response = await fetch(base, { method: "POST", body: submitBody });
      const payload = (await response.json()) as Envelope<{report?:{id:string}}>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告生成请求失败");
      const nextReportId = payload.data?.report?.id ?? null;
      setSuccess(
        "AI 报告生成任务已提交！正在第 4 步等待初稿就绪，完成后将自动进入全文审核。",
      );
      setPreviewKey("");
      setExpandedReviewId(nextReportId);
      setPendingGenerationId(nextReportId);
      await loadReports();
      if (nextReportId) {
        setStep(4);
      } else {
        setActiveTab("history");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "操作失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  const syllabusResult = syllabusJob?.result ?? null;
  const syllabusParsing = Boolean(
    syllabusBusy ||
      (syllabusJob && ["PENDING", "RUNNING"].includes(syllabusJob.status)),
  );
  const maxDistCount = useMemo(
    () =>
      Math.max(
        1,
        ...(calculationPreview?.distribution.map((d) => d.count) ?? [1]),
      ),
    [calculationPreview],
  );

  const step2MissingItems: Array<{ key: string; label: string }> = [];
  if (!courseInfo.courseName.trim())
    step2MissingItems.push({ key: "courseName", label: "课程名称" });
  if (!courseInfo.term.trim())
    step2MissingItems.push({ key: "term", label: "学期" });
  if (!courseInfo.teacherName.trim())
    step2MissingItems.push({ key: "teacherName", label: "授课教师" });
  if (!courseInfo.classroomName.trim())
    step2MissingItems.push({ key: "classroomName", label: "班级" });
  if (manualSurvey && !manualSurveySchema.safeParse(manualSurvey).success)
    step2MissingItems.push({ key: "survey", label: "各目标的问卷达成度（0–1）" });
  if (gradePreview && !weightValid)
    step2MissingItems.push({ key: "weights", label: "成绩权重凑满 100%" });
  if (gradePreview && !allocationsValid)
    step2MissingItems.push({
      key: "allocations",
      label: "目标矩阵每列凑满 100%",
    });

  function focusStandaloneField(key: string) {
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(
        `[data-standalone-field="${key}"]`,
      );
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      const focusable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
          ? target
          : target.querySelector<HTMLElement>("input, select, button");
      focusable?.focus({ preventScroll: true });
    });
  }

  const pendingChecklist: string[] = [];
  if (!gradeFile || !gradePreview) pendingChecklist.push("上传成绩文件");
  if (!templateReady) pendingChecklist.push("补齐模板槽位");
  for (const item of step2MissingItems) pendingChecklist.push(item.label);

  const editing = activeTab === "history" && reports.find(r => r.id === expandedReviewId && r.status === "SUCCEEDED" && r.reviewStatus === "PENDING_REVIEW");
  if(editing)return <ReviewEditor key={editing.id} report={editing} courseId={null} onExit={async approved=>{
    if(approved){await loadReports();setSuccess("报告已审核，可下载正式 DOCX。")}
    setExpandedReviewId(null);
  }}/>;
  return (
    <div className="space-y-4">
      {/* 顶部双 Tab：新建质量报告 / 生成记录与审核 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="教学质量报告工作区切换"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1"
        >
          <button
            role="tab"
            type="button"
            aria-selected={activeTab === "create"}
            onClick={() => setActiveTab("create")}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition ${
              activeTab === "create"
                ? "bg-white text-sky-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Sparkles aria-hidden="true" className="size-4" />
            新建教学质量报告
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={activeTab === "history"}
            onClick={() => setActiveTab("history")}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition ${
              activeTab === "history"
                ? "bg-white text-sky-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <History aria-hidden="true" className="size-4" />
            生成记录与审核
            <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-xs font-semibold text-sky-700 tabular-nums">
              {reports.length}
            </span>
            {hasRunningReport ? (
              <span
                className="size-2 animate-pulse rounded-full bg-sky-600"
                title="有报告正在生成中"
              />
            ) : null}
          </button>
        </div>
        <p className="text-xs text-slate-500">
          当前支持 Python 程序设计课程 · 上传数据仅用于本次报告，不影响平台既有成绩
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <span>{success}</span>
        </div>
      ) : null}

      {activeTab === "create" ? (
        <div className="space-y-4">
          <ReportFlow
            course={false}
            step={step}
            canAdvanceStep2={Boolean(gradePreview && templateReady)}
            canAdvanceStep3={Boolean(isPreviewSynced)}
            onStepClick={(nextStep) => {
              if (nextStep === 1) {
                setStep(1);
              } else if (nextStep === 2 && gradePreview && templateReady) {
                setStep(2);
              } else if (nextStep === 3 && isPreviewSynced) {
                setStep(3);
              }
            }}
            summary={step >= 3 ? summary : null}
            basis="按系统加权总评统计，原表总评仅供参考"
            template={Boolean(template.templateFileVersionId)}
            survey={Boolean(manualSurvey || surveyFile)}
            notice={
              step === 4
                ? "报告初稿生成完成后将自动打开审核工作区。"
                : step === 3
                  ? summary.missing
                    ? "请补齐分项成绩或核实特殊状态后重新试算。"
                    : isPreviewSynced
                      ? "原表总评差异仅作提醒，不影响继续生成。"
                      : "成绩已修改，请重新试算后确认。"
                  : pendingChecklist.join(" · ") || "配置就绪，下一步逐人核对成绩。"
            }
            onLocate={kind=>{
              const row=liveRows.find(r=>r[kind]);
              if(!row)return;
              setLedgerFilter("all");setLedgerQuery("");setReviewTab("ledger");
              requestAnimationFrame(()=>document.getElementById("ledger-"+row.rowNumber)?.scrollIntoView({block:"center"}));
            }}>
          {/* 全宽单栏主内容区 */}
          <div className="min-w-0 space-y-4">
              {/* STEP 1: 上传资料与模板 */}
              <section className={step === 1 ? "workspace-panel space-y-5" : "hidden"}>
                {step === 1 && <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        1
                      </span>
                      上传资料与报告模板
                    </h2>
                    <span className="text-xs text-slate-500">
                      选中大纲与成绩表后自动识别，无需手动点解析
                    </span>
                  </div>

                  {/* ① 成绩文件（最核心必填，放第一位） */}
                  <div className="space-y-2.5 rounded-xl border border-sky-200/80 bg-sky-50/30 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="size-4 text-sky-700" />
                        <h3 className="text-sm font-semibold text-slate-900">
                          成绩文件
                          <span className="ml-1 text-red-600">*</span>
                        </h3>
                        {gradePreview ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            ✓ 已识别 {gradePreview.rowCount} 行
                          </span>
                        ) : null}
                      </div>
                      <Link
                        download
                        href="/api/teacher/gradebooks/system-template"
                        className={secondaryBtnClass}
                      >
                        <Download className="size-3.5" />
                        下载通用成绩模板
                      </Link>
                    </div>
                    <FileDropzone
                      accept=".xls,.xlsx,.csv"
                      ariaLabel="上传成绩文件"
                      buttonLabel={
                        readingGradeName ? "正在读取…" : "选择成绩文件"
                      }
                      compact
                      disabled={Boolean(readingGradeName) || busy}
                      description="支持 .xls / .xlsx / .csv，拖入后自动读取表头并匹配分项。"
                      onFilesSelected={(files) => {
                        const file = files[0];
                        if (file) void readGradeFile(file);
                      }}
                      selectedSummary={
                        gradePreview
                          ? `${gradeFile?.name ?? ""}（${gradePreview.sheetName} · ${gradePreview.rowCount} 行）`
                          : null
                      }
                      title="将成绩表拖拽到此处，或点击选择"
                    />
                    {readingGradeName ? (
                      <p
                        role="status"
                        className="flex items-center gap-2 text-xs text-sky-700"
                      >
                        <Loader2 className="size-3.5 animate-spin" />
                        正在读取「{readingGradeName}」的表头…
                      </p>
                    ) : null}
                    {gradeReadError ? (
                      <p role="alert" className="text-xs text-red-700">
                        读取失败：{gradeReadError}
                      </p>
                    ) : null}
                    {gradePreview?.sampleRows &&
                    gradePreview.sampleRows.length > 0 ? (
                      <div className="overflow-hidden rounded-lg border border-sky-200/80 bg-white">
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-50/80 px-3 py-1.5 text-xs">
                          <span className="font-medium text-sky-900">
                            原始表头与前 {gradePreview.sampleRows.length}{" "}
                            行速览（确认未读错工作表或表头行）
                          </span>
                          <span className="text-slate-500">
                            共 {gradePreview.headers.length} 列 ·{" "}
                            {gradePreview.rowCount} 行数据
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-t border-slate-100 bg-slate-50 text-slate-600">
                                <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                                  行号
                                </th>
                                {gradePreview.headers.map((h, idx) => (
                                  <th
                                    key={`${idx}-${h}`}
                                    className="px-2.5 py-1.5 font-medium whitespace-nowrap"
                                  >
                                    {h || `第 ${idx + 1} 列`}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-slate-700">
                              {gradePreview.sampleRows.map((row) => (
                                <tr key={row.rowNumber}>
                                  <td className="px-2.5 py-1.5 font-mono text-slate-400 whitespace-nowrap">
                                    第 {row.rowNumber} 行
                                  </td>
                                  {gradePreview.headers.map((_, colIdx) => (
                                    <td
                                      key={colIdx}
                                      className="max-w-[160px] truncate px-2.5 py-1.5 whitespace-nowrap"
                                    >
                                      {row.values[colIdx]?.trim() || "—"}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* ② 教学大纲（推荐 · 选中即自动 AI 解析） */}
                  <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="size-4 text-indigo-600" />
                        <h3 className="text-sm font-semibold text-slate-900">
                          教学大纲
                          <span className="ml-1.5 text-xs font-normal text-slate-500">
                            （推荐 · 上传后 AI 自动填表）
                          </span>
                        </h3>
                        {syllabusApplied ? (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                            AI 已自动回填
                          </span>
                        ) : null}
                      </div>
                      <Link
                        download
                        href={`${base}/syllabus-template`}
                        className={secondaryBtnClass}
                      >
                        <Download className="size-3.5" />
                        下载大纲模板
                      </Link>
                    </div>
                    <FileDropzone
                      accept=".pdf,.docx"
                      ariaLabel="上传教学大纲"
                      buttonLabel={
                        syllabusParsing ? "AI 解析中…" : "选择教学大纲"
                      }
                      compact
                      description="支持文本型 PDF 或 DOCX，选中后自动提取课程信息、考核权重与课程目标。"
                      disabled={syllabusParsing || busy}
                      onFilesSelected={(files) => {
                        const file = files[0] ?? null;
                        setSyllabusFile(file);
                        setSyllabusJob(null);
                        setSyllabusApplied(false);
                        setSyllabusError("");
                        if (file) void parseSyllabusFile(file);
                      }}
                      selectedSummary={syllabusFile?.name ?? null}
                      title="将教学大纲拖拽到此处，选中后自动开始 AI 解析"
                    />
                    {syllabusParsing ? (
                      <AiTaskProgressCard
                        title="AI 正在解析教学大纲"
                        progress={Math.max(10, syllabusJob?.progress ?? 10)}
                        stages={[
                          "读取文档结构",
                          "提取课程信息",
                          "识别考核权重",
                          "映射课程目标",
                        ]}
                        subtitle="解析完成后将自动回填下方表单，期间可继续上传成绩表。"
                      />
                    ) : null}
                    {syllabusError ? (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
                      >
                        <span>{syllabusError}</span>
                        {syllabusFile ? (
                          <button
                            type="button"
                            className="font-medium underline"
                            onClick={() => void parseSyllabusFile(syllabusFile)}
                          >
                            重新解析
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                    {syllabusResult ? (
                      <div className="rounded-lg border border-amber-200/80 bg-amber-50/60 px-3 py-2.5 text-xs text-amber-900">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">
                            已从「{syllabusResult.fileName}」提取课程信息（来源{" "}
                            {sourcePages(syllabusResult.courseInfo.sourceRefs)}
                            ）、{syllabusResult.assessments.length} 项考核、
                            {syllabusResult.objectives.length} 个课程目标
                          </span>
                          <button
                            type="button"
                            className="font-medium text-amber-900 underline"
                            onClick={() => applySyllabus(syllabusResult)}
                          >
                            重新应用建议
                          </button>
                        </div>
                        {syllabusResult.warnings.length > 0 ? (
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-amber-800">
                            {syllabusResult.warnings.map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* ③ 报告模板（默认 2024 版，支持切换/上传自定义模板） */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <QualityReportTemplatePicker
                      disabled={busy}
                      onChange={setTemplate}
                      onBusyChange={setTemplateBusy}
                    />
                  </div>

                  <section className="space-y-3 rounded-xl border border-slate-200 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-medium text-slate-700">问卷来源（选填）</h3>
                      <div className="inline-flex flex-wrap gap-1 rounded bg-slate-100 p-1">
                        {([
                          ["NONE", "跳过问卷"],
                          ["MANUAL", "按课程目标填写"],
                          ["UPLOAD", "上传问卷结果"],
                        ] as const).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={surveyMode === mode}
                            onClick={() => setSurveyMode(mode)}
                            className={`rounded px-3 py-1.5 text-sm font-medium ${surveyMode === mode ? "bg-white text-sky-700 shadow-sm" : "text-slate-600 hover:bg-white/60"}`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                    {manualSurvey && !syllabusApplied && (
                      <p className="text-xs text-slate-600">
                        应用大纲解析结果后会重置目标和达成度。也可在第 2 步编辑目标并填写达成度。
                      </p>
                    )}
                    {surveyFields}
                    <div hidden={surveyMode !== "UPLOAD"} className="space-y-3">
                      <p className="text-xs leading-5 text-slate-500">
                        没有问卷可直接跳过，报告会自动标注“本次未纳入问卷数据”。文件每行一个汇总指标，请勿上传逐份原始答卷。
                      </p>
                      <FileDropzone
                        accept=".xlsx,.csv"
                        ariaLabel="上传问卷汇总文件"
                        buttonLabel="选择问卷汇总"
                        compact
                        description="支持 .xlsx / .csv 问卷汇总表，选中后自动预览表头。"
                        onFilesSelected={(files) => {
                          const file = files[0];
                          if (file)
                            void previewUploadedFile(file, "survey").catch(
                              (reason: unknown) =>
                                setError(
                                  reason instanceof Error
                                    ? reason.message
                                    : "问卷预览失败",
                                ),
                            );
                        }}
                        selectedSummary={
                          surveyPreview
                            ? `${surveyPreview.sheetName}（${surveyPreview.rowCount} 行）`
                            : null
                        }
                        title="将问卷汇总表拖拽到此处，或点击选择"
                      />
                      <TemplateFormatHint>
                        可先
                        <Link
                          className="mx-1 font-medium text-sky-700 underline underline-offset-2"
                          download
                          href="/api/teacher/quality-reports/survey-template"
                        >
                          下载问卷汇总模板
                        </Link>
                        按模板填写后上传。
                      </TemplateFormatHint>
                      {surveyPreview ? (
                        <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-700">
                              {surveyPreview.sheetName} ·{" "}
                              {surveyPreview.rowCount} 行
                            </span>
                            <button
                              type="button"
                              className="text-xs text-red-600 hover:underline"
                              onClick={() => {
                                setSurveyMode("NONE");
                                setSurveyFile(null);
                                setSurveyPreview(null);
                                setCalculationPreview(null);
                                setPreviewKey("");
                              }}
                            >
                              移除问卷
                            </button>
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <label className="block space-y-1 text-xs">
                              <span className="font-medium text-slate-700">
                                有效回答数 <span className="text-red-600">*</span>
                              </span>
                              <input
                                className={inputClass}
                                type="number"
                                min="0"
                                value={surveyResponseCount}
                                onChange={(e) =>
                                  setSurveyResponseCount(e.target.value)
                                }
                              />
                            </label>
                            <label className="block space-y-1 text-xs">
                              <span className="font-medium text-slate-700">
                                应答人数 <span className="text-red-600">*</span>
                              </span>
                              <input
                                className={inputClass}
                                type="number"
                                min="1"
                                value={surveyEligibleCount}
                                onChange={(e) =>
                                  setSurveyEligibleCount(e.target.value)
                                }
                              />
                            </label>
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-3">
                            {(
                              [
                                ["kind", "指标类型", false],
                                ["code", "指标编码（选填）", true],
                                ["title", "指标名称", false],
                                ["count", "样本数", false],
                                ["mean", "量表均值", false],
                              ] as const
                            ).map(([key, label, optional]) => (
                              <label
                                key={key}
                                className="block space-y-1 text-xs"
                              >
                                <span className="font-medium text-slate-700">
                                  {label}
                                </span>
                                <ColumnSelect
                                  headers={surveyPreview.headers}
                                  value={surveyColumns[key]}
                                  onChange={(value) =>
                                    setSurveyColumns((cur) => ({
                                      ...cur,
                                      [key]: value,
                                    }))
                                  }
                                  optional={optional}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </section>
                </>}
                {/* 保持挂载，切换步骤时保留上传结果。 */}
                <ReportHistoryStep
                  selectionRef={historySelectionRef}
                  options={[]}
                  outcomes={outcomes.map((o) => ({ ...o, code: o.code.trim() }))}
                />
              </section>

              {/* STEP 2: 核对课程核心信息（仅 4 项必填，8 项选填默认折叠） */}
              {step === 2 ? (
                <section className="workspace-panel space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        2
                      </span>
                      核对课程核心信息
                      {syllabusApplied ? (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                          AI 已按大纲预填
                        </span>
                      ) : null}
                    </h2>
                    <span className="text-xs text-slate-500">
                      只需确认以下 4 项必填，其余非必填已默认收起
                    </span>
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        课程名称 <span className="text-red-600">*</span>
                      </span>
                      <input
                        data-standalone-field="courseName"
                        className={`${inputClass} ${
                          showStep2Errors && !courseInfo.courseName.trim()
                            ? "border-rose-400 ring-2 ring-rose-100"
                            : ""
                        }`}
                        placeholder="例如：Python 程序设计"
                        value={courseInfo.courseName}
                        onChange={(e) =>
                          setCourseField("courseName", e.target.value)
                        }
                      />
                      {showStep2Errors && !courseInfo.courseName.trim() ? (
                        <span className="block text-xs text-rose-600">
                          请填写课程名称
                        </span>
                      ) : null}
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        学期 <span className="text-red-600">*</span>
                      </span>
                      <input
                        data-standalone-field="term"
                        className={`${inputClass} ${
                          showStep2Errors && !courseInfo.term.trim()
                            ? "border-rose-400 ring-2 ring-rose-100"
                            : ""
                        }`}
                        placeholder="例如：2026-2027-2"
                        value={courseInfo.term}
                        onChange={(e) => setCourseField("term", e.target.value)}
                      />
                      {showStep2Errors && !courseInfo.term.trim() ? (
                        <span className="block text-xs text-rose-600">
                          请填写学期
                        </span>
                      ) : null}
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        授课教师 <span className="text-red-600">*</span>
                        <span className="ml-1.5 text-xs font-normal text-slate-400">
                          （已自动带出）
                        </span>
                      </span>
                      <input
                        data-standalone-field="teacherName"
                        className={`${inputClass} ${
                          showStep2Errors && !courseInfo.teacherName.trim()
                            ? "border-rose-400 ring-2 ring-rose-100"
                            : ""
                        }`}
                        value={courseInfo.teacherName}
                        onChange={(e) =>
                          setCourseField("teacherName", e.target.value)
                        }
                      />
                      {showStep2Errors && !courseInfo.teacherName.trim() ? (
                        <span className="block text-xs text-rose-600">
                          请填写授课教师
                        </span>
                      ) : null}
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        班级 <span className="text-red-600">*</span>
                      </span>
                      <input
                        data-standalone-field="className"
                        className={`${inputClass} ${
                          showStep2Errors && !courseInfo.classroomName.trim()
                            ? "border-rose-400 ring-2 ring-rose-100"
                            : ""
                        }`}
                        placeholder="例如：计算机2401班"
                        value={courseInfo.classroomName}
                        onKeyDown={(event) =>
                          completePlaceholderExampleOnTab(event, (example) =>
                            setCourseField("classroomName", example),
                          )
                        }
                        onChange={(e) =>
                          setCourseField("classroomName", e.target.value)
                        }
                      />
                      {showStep2Errors && !courseInfo.classroomName.trim() ? (
                        <span className="block text-xs text-rose-600">
                          请填写班级
                        </span>
                      ) : null}
                    </label>
                  </div>

                  {/* 其余 8 项非必填默认折叠 */}
                  <details className="group rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 open:bg-white">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-slate-700">
                      <span className="flex items-center gap-2">
                        <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" />
                        更多课程补充信息（选填：课程号、学分、学院、章节、授课与评分说明）
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {optionalCourseFilledCount > 0
                          ? `已填 ${optionalCourseFilledCount} 项`
                          : "可不填"}
                      </span>
                    </summary>
                    <div className="mt-3.5 space-y-3.5 border-t border-slate-100 pt-3.5">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <label className="block space-y-1 text-xs">
                          <span className="font-medium text-slate-700">
                            课程号
                          </span>
                          <input
                            className={inputClass}
                            value={courseInfo.courseNo}
                            onChange={(e) =>
                              setCourseField("courseNo", e.target.value)
                            }
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="font-medium text-slate-700">
                            学分
                          </span>
                          <input
                            className={inputClass}
                            type="number"
                            min={0}
                            max={20}
                            step={0.5}
                            value={courseInfo.credits}
                            onChange={(e) =>
                              setCourseField("credits", e.target.value)
                            }
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="font-medium text-slate-700">
                            课程性质
                          </span>
                          <input
                            className={inputClass}
                            placeholder="如：专业必修"
                            value={courseInfo.courseNature}
                            onChange={(e) =>
                              setCourseField("courseNature", e.target.value)
                            }
                          />
                        </label>
                        <label className="block space-y-1 text-xs sm:col-span-1">
                          <span className="font-medium text-slate-700">
                            学院
                          </span>
                          <input
                            className={inputClass}
                            value={courseInfo.college}
                            onChange={(e) =>
                              setCourseField("college", e.target.value)
                            }
                          />
                        </label>
                        <label className="block space-y-1 text-xs sm:col-span-2">
                          <span className="font-medium text-slate-700">
                            专业
                          </span>
                          <input
                            className={inputClass}
                            value={courseInfo.major}
                            onChange={(e) =>
                              setCourseField("major", e.target.value)
                            }
                          />
                        </label>
                      </div>
                      <label className="block space-y-1 text-xs">
                        <span className="font-medium text-slate-700">
                          教学内容与章节（每行一项 · 共 {teachingItemCount} 项）
                        </span>
                        <AutoResizeTextarea
                          className={textareaClass}
                          maxLength={6000}
                          minRows={3}
                          value={teachingContent}
                          onChange={(e) => setTeachingContent(e.target.value)}
                        />
                      </label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block space-y-1 text-xs">
                          <span className="font-medium text-slate-700">
                            教学方式说明
                          </span>
                          <textarea
                            className={`${textareaClass} min-h-20`}
                            maxLength={2000}
                            placeholder="例如：课堂讲授 + 上机实验 + 项目实践"
                            value={courseInfo.teachingMethodDetails}
                            onChange={(e) =>
                              setCourseField(
                                "teachingMethodDetails",
                                e.target.value,
                              )
                            }
                          />
                        </label>
                        <label className="block space-y-1 text-xs">
                          <span className="font-medium text-slate-700">
                            评分标准说明
                          </span>
                          <textarea
                            className={`${textareaClass} min-h-20`}
                            maxLength={2000}
                            placeholder="例如：平时作业按完成度评分，期末闭卷机考"
                            value={courseInfo.scoringCriteria}
                            onChange={(e) =>
                              setCourseField("scoringCriteria", e.target.value)
                            }
                          />
                        </label>
                      </div>
                    </div>
                  </details>
                </section>
              ) : null}

              {/* STEP 3: 成绩权重与课程目标二维矩阵 */}
              {step === 2 ? (
                <section className="workspace-panel space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        2
                      </span>
                      成绩分项权重 &amp; 课程目标分配矩阵
                    </h2>
                    {gradePreview ? (
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                          weightValid
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {Math.abs(weightSum - 100) < 0.01
                          ? "成绩权重合计：100% ✓"
                          : `当前权重合计：${weightSum}%（需 100%）`}
                      </span>
                    ) : null}
                  </div>

                  {!gradePreview ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                      <p className="text-sm text-slate-600">
                        请先在第 1 步上传成绩表，系统将自动识别表头并生成权重与目标矩阵。
                      </p>
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="mt-3 inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-800"
                      >
                        去第 1 步上传成绩表
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* 成绩分项权重 */}
                      <div data-standalone-field="weights" className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-800">
                            一、成绩分项与权重（合计 100%）
                          </h3>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={balanceComponentWeights}
                              className={secondaryBtnClass}
                            >
                              <Sparkles className="size-3.5 text-sky-700" />
                              一键均分权重
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setComponents((cur) => [
                                  ...cur,
                                  {
                                    code: `C${cur.length + 1}_${Date.now().toString().slice(-3)}`,
                                    name: "",
                                    column: "",
                                    weight: 0,
                                  },
                                ])
                              }
                              className={secondaryBtnClass}
                            >
                              <Plus className="size-3.5" />
                              添加分项
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {components.map((item, index) => (
                            <div
                              key={item.code}
                              className="grid items-end gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_96px_auto]"
                            >
                              <label className="block space-y-1 text-xs">
                                <span className="font-medium text-slate-600">
                                  分项名称
                                </span>
                                <input
                                  className={inputClass}
                                  placeholder="如：期末考试"
                                  value={item.name}
                                  onChange={(e) =>
                                    changeComponent(index, {
                                      name: e.target.value,
                                    })
                                  }
                                />
                              </label>
                              <label className="block space-y-1 text-xs">
                                <span className="font-medium text-slate-600">
                                  对应表格列
                                </span>
                                <ColumnSelect
                                  headers={gradePreview.headers}
                                  value={item.column}
                                  onChange={(value) =>
                                    changeComponent(index, { column: value })
                                  }
                                />
                              </label>
                              <label className="block space-y-1 text-xs">
                                <span className="font-medium text-slate-600">
                                  权重 %
                                </span>
                                <input
                                  className={`${inputClass} text-center font-mono`}
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  value={item.weight}
                                  onChange={(e) =>
                                    changeComponent(index, {
                                      weight: Number(e.target.value),
                                    })
                                  }
                                />
                              </label>
                              <button
                                type="button"
                                aria-label="移除该成绩分项"
                                onClick={() =>
                                  setComponents((cur) =>
                                    cur.filter((_, i) => i !== index),
                                  )
                                }
                                className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* 学号/姓名/特殊状态列默认折叠 */}
                        <details className="rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-2 text-xs">
                          <summary className="cursor-pointer font-medium text-slate-600">
                            高级列映射（已自动识别：学号={idColumn || "未用"} ·
                            姓名={nameColumn || "未用"} · 特殊状态=
                            {statusColumn || "未用"}）
                          </summary>
                          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-3">
                            {(
                              [
                                ["学生标识列", idColumn, setIdColumn],
                                ["姓名列", nameColumn, setNameColumn],
                                ["特殊状态列", statusColumn, setStatusColumn],
                              ] as const
                            ).map(([label, val, setter]) => (
                              <label key={label} className="block space-y-1">
                                <span className="text-slate-600">{label}</span>
                                <ColumnSelect
                                  headers={gradePreview.headers}
                                  value={val}
                                  onChange={setter}
                                  optional
                                />
                              </label>
                            ))}
                          </div>
                        </details>
                      </div>

                      {/* 二、课程目标 × 成绩分项 二维矩阵 */}
                      <div data-standalone-field="allocations" className="space-y-2.5 border-t border-slate-100 pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-slate-800">
                              二、课程目标与成绩分配矩阵
                            </h3>
                            <p className="text-xs text-slate-500">
                              每一列（每项成绩）在所有目标中的分配比例须合计 100%，底行实时校验。
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={balanceOutcomeAllocations}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-100"
                            >
                              <Sparkles className="size-3.5" />
                              一键按目标均分
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setOutcomes((current) => [
                                  ...current.map((item) => ({
                                    ...item,
                                    allocations: Object.fromEntries(
                                      components.map((part) => [
                                        part.code,
                                        item.allocations[part.code] ??
                                          (current.length === 1 ? 100 : 0),
                                      ]),
                                    ),
                                  })),
                                  {
                                    code: `CO${current.length + 1}`,
                                    title: `课程目标 ${current.length + 1}`,
                                    description: "",
                                    threshold: 60,
                                    allocations: {},
                                  },
                                ])
                              }
                              className={secondaryBtnClass}
                            >
                              <Plus className="size-3.5" />
                              添加目标
                            </button>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                          <table className="w-full min-w-[520px] border-collapse text-xs">
                            <thead>
                              <tr className="bg-slate-50 text-slate-700">
                                <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold">
                                  课程目标（编号 / 名称 / 阈值%）
                                </th>
                                {components.map((part) => (
                                  <th
                                    key={part.code}
                                    className="border-b border-l border-slate-200 px-2.5 py-2 text-center font-semibold"
                                  >
                                    <div>{part.name || part.code}</div>
                                    <div className="font-normal text-slate-400">
                                      权重 {part.weight}%
                                    </div>
                                  </th>
                                ))}
                                <th className="w-10 border-b border-l border-slate-200 px-2 py-2 text-center font-semibold">
                                  删
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {outcomes.map((item, index) => (
                                <tr
                                  key={index}
                                  className="border-b border-slate-100 bg-white last:border-b-0"
                                >
                                  <td className="px-2.5 py-2">
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        aria-label="目标编码"
                                        className="h-8 w-16 rounded border border-slate-200 px-1.5 font-mono text-xs"
                                        value={item.code}
                                        onChange={(e) =>
                                          changeOutcome(index, {
                                            code: e.target.value,
                                          })
                                        }
                                      />
                                      <input
                                        aria-label="目标名称"
                                        className="h-8 min-w-0 flex-1 rounded border border-slate-200 px-2 text-xs"
                                        value={item.title}
                                        onChange={(e) =>
                                          changeOutcome(index, {
                                            title: e.target.value,
                                          })
                                        }
                                      />
                                      <input
                                        aria-label="达成阈值"
                                        title="达成阈值 (%)"
                                        type="number"
                                        min="0"
                                        max="100"
                                        className="h-8 w-14 rounded border border-slate-200 px-1.5 text-center font-mono text-xs"
                                        value={item.threshold}
                                        onChange={(e) =>
                                          changeOutcome(index, {
                                            threshold: Number(e.target.value),
                                          })
                                        }
                                      />
                                    </div>
                                  </td>
                                  {components.map((part) => (
                                    <td
                                      key={part.code}
                                      className="border-l border-slate-100 px-2 py-2 text-center"
                                    >
                                      <div className="inline-flex items-center gap-1">
                                        <input
                                          aria-label={`${item.title}-${part.name}分配比例`}
                                          type="number"
                                          min="0"
                                          max="100"
                                          step="0.5"
                                          className="h-8 w-16 rounded border border-slate-200 bg-slate-50/50 px-1.5 text-center font-mono text-xs font-semibold text-slate-800 focus:border-sky-600 focus:bg-white focus:outline-none"
                                          value={
                                            item.allocations[part.code] ??
                                            (outcomes.length === 1 ? 100 : 0)
                                          }
                                          onChange={(e) =>
                                            changeOutcome(index, {
                                              allocations: {
                                                ...item.allocations,
                                                [part.code]: Number(
                                                  e.target.value,
                                                ),
                                              },
                                            })
                                          }
                                        />
                                        <span className="text-slate-400">%</span>
                                      </div>
                                    </td>
                                  ))}
                                  <td className="border-l border-slate-100 px-1.5 py-2 text-center">
                                    <button
                                      type="button"
                                      disabled={outcomes.length <= 1}
                                      aria-label="移除该课程目标"
                                      onClick={() =>
                                        setOutcomes((cur) =>
                                          cur.filter((_, i) => i !== index),
                                        )
                                      }
                                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-50/90 font-medium">
                                <td className="border-t border-slate-200 px-3 py-2 text-slate-700">
                                  各成绩项分配合计（须 = 100%）
                                </td>
                                {columnAllocationSums.map((col) => {
                                  const ok = Math.abs(col.sum - 100) < 0.01;
                                  const diff =
                                    Math.round((100 - col.sum) * 100) / 100;
                                  return (
                                    <td
                                      key={col.code}
                                      className="border-t border-l border-slate-200 px-2 py-2 text-center"
                                    >
                                      <span
                                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                          ok
                                            ? "bg-emerald-100 text-emerald-800"
                                            : "bg-red-100 text-red-700"
                                        }`}
                                      >
                                        {ok
                                          ? "100% ✓"
                                          : diff > 0
                                            ? `${col.sum}% (差${diff}%)`
                                            : `${col.sum}% (超${Math.abs(diff)}%)`}
                                      </span>
                                    </td>
                                  );
                                })}
                                <td className="border-t border-l border-slate-200" />
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                      {surveyFields}
                    </>
                  )}
                </section>
              ) : null}

              {/* STEP 4: 形成性评价数据检查 + A4 质感报告预览 */}
              {step === 3 ? (
                <section className="workspace-panel space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        3
                      </span>
                      形成性评价数据检查 &amp; 报告预览
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="tablist"
                        aria-label="形成性评价数据检查与报告预览切换"
                        className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs"
                      >
                        <button
                          role="tab"
                          type="button"
                          aria-selected={reviewTab === "ledger"}
                          onClick={() => setReviewTab("ledger")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                            reviewTab === "ledger"
                              ? "bg-white text-sky-800 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          形成性评价数据检查
                          {calculationPreview?.ledger ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                issueRows.length > 0
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {issueRows.length > 0
                                ? `${issueRows.length} 项待核对`
                                : `✓ ${calculationPreview.ledger.totalCount}人通过`}
                            </span>
                          ) : null}
                        </button>
                        <button
                          role="tab"
                          type="button"
                          aria-selected={reviewTab === "preview"}
                          disabled={!isPreviewSynced} onClick={() => setReviewTab("preview")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                            reviewTab === "preview"
                              ? "bg-white text-sky-800 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          A4 报告预览
                          {isPreviewSynced ? (
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              已试算
                            </span>
                          ) : null}
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={
                          busy || templateBusy || Boolean(readingGradeName)
                        }
                        onClick={() => void handlePreviewOrGenerate(false)}
                        className={secondaryBtnClass}
                      >
                        <RefreshCw className="size-3.5" />
                        重新试算
                      </button>
                    </div>
                  </div>

                  {/* 子视图 1：形成性评价数据检查 */}
                  <p className="rounded-lg bg-sky-50 px-4 py-3 text-sm text-sky-900" role="status">
                    统计和报告统一采用系统加权总评。原表总评仅供参考。
                    {summary.differences > 0 && `有 ${summary.differences} 人与原表不同，无需修正差值，可继续下一步。`}
                  </p>
                  {reviewTab === "ledger" ? (
                    !calculationPreview?.ledger ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                        <p className="text-sm text-slate-600">
                          点击下方「试算精确指标并预览」后，将自动逐人核查形成性评价数据（缺分、重复学号、特殊状态与不及格名单）。
                        </p>
                        <button
                          type="button"
                          disabled={
                            busy || templateBusy || Boolean(readingGradeName)
                          }
                          onClick={() => void handlePreviewOrGenerate(false)}
                          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                        >
                          <Sparkles className="size-3.5" />
                          立即体检形成性评价数据并试算
                        </button>
                      </div>
                    ) : (() => {
                      const ledger = calculationPreview.ledger;
                      const q = ledgerQuery.trim().toLowerCase();
                      const filteredRows = liveRows.filter((row) => {
                        if (row.rowNumber === editingRow) return true;
                        if (ledgerFilter === "difference" && !row.differences) return false;
                        if (ledgerFilter === "issue" && row.issueKind !== "issue")
                          return false;
                        if (
                          ledgerFilter === "special" &&
                          row.issueKind !== "special"
                        )
                          return false;
                        if (
                          ledgerFilter === "fail" &&
                          (row.totalScore === null || row.totalScore >= 60)
                        )
                          return false;
                        if (
                          ledgerFilter === "normal" &&
                          row.issueKind !== "normal" &&
                          row.issueKind !== "fail"
                        )
                          return false;
                        if (
                          q &&
                          !row.studentNo.toLowerCase().includes(q) &&
                          !row.displayName.toLowerCase().includes(q)
                        )
                          return false;
                        return true;
                      });

                      return (
                        <div className="space-y-3.5">
                          {issueRows.length > 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-800">
                              <span>
                                <strong>形成性评价数据核查提醒：</strong>检出{" "}
                                {issueRows.length} 条异常记录（如第{" "}
                                {issueRows[0].rowNumber} 行「
                                {issueRows[0].displayName ||
                                  issueRows[0].studentNo}
                                」：{issueRows[0].issueNote}
                                ）。如属 Excel 漏填或错录，修改后可返回第 1 步重传。
                              </span>
                              <button
                                type="button"
                                onClick={() => setStep(1)}
                                className="shrink-0 rounded-lg border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-50"
                              >
                                去第 1 步重传成绩表
                              </button>
                            </div>
                          ) : null}

                          {/* 筛选胶囊 + 搜索 */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              {(
                                [
                                  ["all", `全部 (${ledger.totalCount})`],
                                  ["difference", `原表差异提醒 (${summary.differences})`],
                                  ["issue", `缺分/异常 (${issueRows.length})`],
                                  [
                                    "special",
                                    `特殊状态 (${liveRows.filter(r=>r.issueKind==="special").length})`,
                                  ],
                                  ["fail", `不及格 <60 (${summary.scores.filter(score=>score<60).length})`],
                                ] as const
                              ).map(([key, label]) => (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() => setLedgerFilter(key)}
                                  className={`rounded-full border px-2.5 py-1 font-medium transition ${
                                    ledgerFilter === key
                                      ? "border-sky-700 bg-sky-700 text-white"
                                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            <input
                              type="search"
                              aria-label="搜索学号或姓名"
                              placeholder="搜索学号或姓名…"
                              value={ledgerQuery}
                              onChange={(e) => setLedgerQuery(e.target.value)}
                              className="h-8 w-52 rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-sky-600 focus:outline-none"
                            />
                          </div>

                          {/* 行内临时修正提醒条 */}
                          {Object.keys(rowOverrides).length > 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
                              <span>
                                {isPreviewSynced ? "已应用修正" : "已临时修正"}{" "}
                                <strong>
                                  {Object.keys(rowOverrides).length}
                                </strong>{" "}
                                位同学的形成性评价记录（仅对本次报告生效，不改动原
                                Excel）。
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy} onClick={() => void handlePreviewOrGenerate(false,true)}
                                  className="rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-medium text-slate-600 hover:bg-slate-50"
                                >
                                  重置修正
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handlePreviewOrGenerate(false)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1 font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                                >
                                  <Sparkles className="size-3" />
                                  应用修正并重新试算
                                </button>
                              </div>
                            </div>
                          ) : null}

                          {/* 形成性评价数据明细表 */}
                          <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
                            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                              <caption className="bg-white px-3 py-2 text-left text-slate-600">
                                {ledger.originalTotalColumn
                                  ? `原表总评取自「${ledger.originalTotalColumn}」列。差值 = 加权总评 − 原表总评，原表总评仅供参考。`
                                  : "未识别到原表总评列，分段按加权总评统计。"}
                              </caption>
                              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                                <tr>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    原表行号
                                  </th>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    学号 ↑
                                  </th>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    姓名
                                  </th>
                                  {ledger.components.map((c) => (
                                    <th
                                      key={c.code}
                                      className="border-b border-slate-200 px-2.5 py-2 font-semibold whitespace-nowrap"
                                    >
                                      {c.name} ({Math.round(c.weight * 100)}%)
                                    </th>
                                  ))}
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    原表总评（参考）
                                  </th>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    加权总评
                                  </th>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    差值
                                  </th>
                                  <th className="border-b border-slate-200 px-3 py-2 font-semibold whitespace-nowrap">
                                    状态修正 / 核查说明
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {filteredRows.length === 0 ? (
                                  <tr>
                                    <td
                                      colSpan={ledger.components.length + 7}
                                      className="px-4 py-8 text-center text-slate-400"
                                    >
                                      没有匹配的形成性评价数据记录
                                    </td>
                                  </tr>
                                ) : (
                                  filteredRows.map((row) => {
                                    const ov = rowOverrides[row.rowNumber];
                                    const currentStatus =
                                      ov?.status ??
                                      row.status;
                                    return (
                                      <tr
                                        onFocus={() => setEditingRow(row.rowNumber)}
                                        onBlur={event => {
                                          if (!event.currentTarget.contains(event.relatedTarget)) setEditingRow(null);
                                        }}
                                        id={"ledger-"+row.rowNumber} key={`${row.rowNumber}-${row.studentNo}`}
                                        className={
                                          ov
                                            ? "bg-sky-50/50"
                                            : row.issueKind === "issue"
                                              ? "bg-red-50/70"
                                              : row.issueKind === "special"
                                                ? "bg-amber-50/70"
                                                : "bg-white hover:bg-slate-50/70"
                                        }
                                      >
                                        <td className="px-3 py-2 font-mono text-slate-400 whitespace-nowrap">
                                          第 {row.rowNumber} 行
                                        </td>
                                        <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                                          {row.studentNo || "—"}
                                        </td>
                                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                                          {row.displayName || "—"}
                                        </td>
                                        {ledger.components.map((c) => {
                                          const hasOvScore =
                                            ov?.componentScores &&
                                            Object.prototype.hasOwnProperty.call(
                                              ov.componentScores,
                                              c.code,
                                            );
                                          const val = hasOvScore
                                            ? ov!.componentScores![c.code]
                                            : row.componentScores[c.code];
                                          return (
                                            <td
                                              key={c.code}
                                              className="px-2 py-1.5 whitespace-nowrap"
                                            >
                                              <input
                                                type="number"
                                                min="0"
                                                max="100"
                                                step="0.5"
                                                disabled={busy} aria-label={`${row.displayName}-${c.name}分数`}
                                                placeholder="空"
                                                value={val == null ? "" : val}
                                                onChange={(e) => {
                                                  const raw = e.target.value;
                                                  const parsed =
                                                    raw === ""
                                                      ? null
                                                      : Math.min(
                                                          100,
                                                          Math.max(
                                                            0,
                                                            Number(raw),
                                                          ),
                                                        );
                                                  setRowOverrides((prev) => ({
                                                    ...prev,
                                                    [row.rowNumber]: {
                                                      ...prev[row.rowNumber],
                                                      status:prev[row.rowNumber]?.status??(row.status==="NOT_ENTERED"?"SCORED":undefined),
                                                      componentScores: {
                                                        ...prev[row.rowNumber]
                                                          ?.componentScores,
                                                        [c.code]: parsed,
                                                      },
                                                    },
                                                  }));
                                                }}
                                                className={`h-7 w-16 rounded border px-1.5 text-center font-mono text-xs focus:border-sky-600 focus:bg-white focus:outline-none ${
                                                  val == null &&
                                                  row.issueKind === "issue"
                                                    ? "border-red-300 bg-white text-red-700 placeholder:text-red-400"
                                                    : hasOvScore
                                                      ? "border-sky-400 bg-sky-50 font-semibold text-sky-900"
                                                      : "border-transparent bg-transparent hover:border-slate-300 hover:bg-white"
                                                }`}
                                              />
                                            </td>
                                          );
                                        })}
                                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                                          {row.originalTotal || "—"}
                                        </td>
                                        <td
                                          className={`px-3 py-2 font-mono font-semibold whitespace-nowrap ${
                                            row.issueKind === "fail"
                                              ? "text-red-600"
                                              : "text-slate-900"
                                          }`}
                                        >
                                          {row.weighted?.toFixed(2)??"—"}</td>
                                        <td
                                          className={`px-3 py-2 font-mono whitespace-nowrap ${row.totalDelta ? "font-semibold text-amber-700" : ""}`}
                                        >
                                          {row.totalDelta === null
                                            ? "—"
                                            : `${row.totalDelta > 0 ? "+" : ""}${row.totalDelta.toFixed(2)}`}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                          <div className="flex items-center gap-2">
                                            <select
                                              disabled={busy} aria-label={`${row.displayName}形成性评价状态`}
                                              value={currentStatus}
                                              onChange={(e) => {
                                                const nextStatus = e.target
                                                  .value as
                                                  | "SCORED"
                                                  | "ABSENT"
                                                  | "DEFERRED"
                                                  | "CHEATING"
                                                  | "EXEMPT";
                                                setRowOverrides((prev) => ({
                                                  ...prev,
                                                  [row.rowNumber]: {
                                                    ...prev[row.rowNumber],
                                                    status: nextStatus,
                                                  },
                                                }));
                                              }}
                                              className="h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 focus:border-sky-600 focus:outline-none"
                                            >
                                              {row.status==="NOT_ENTERED"&&<option disabled value="NOT_ENTERED">未录入</option>}
                                              <option value="SCORED">
                                                正常计分
                                              </option>
                                              <option value="ABSENT">
                                                缺考
                                              </option>
                                              <option value="DEFERRED">
                                                缓考
                                              </option>
                                              <option value="EXEMPT">
                                                免修
                                              </option>
                                              <option value="CHEATING">
                                                作弊
                                              </option>
                                            </select>
                                            <span
                                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                                ov
                                                  ? "bg-sky-100 text-sky-800"
                                                  : row.issueKind === "issue"
                                                    ? "bg-red-100 text-red-700"
                                                    : row.issueKind ===
                                                        "special"
                                                      ? "bg-amber-100 text-amber-800"
                                                      : row.issueKind === "fail"
                                                        ? "bg-rose-100 text-rose-700"
                                                        : "bg-emerald-100 text-emerald-800"
                                              }`}
                                            >
                                              {ov && !isPreviewSynced ? "已临时修改" : row.issueLabel}
                                            </span>
                                            <span className="text-slate-500">
                                              {ov && !isPreviewSynced
                                                ? "已实时重算，请更新报告预览"
                                                : row.issueNote}
                                            </span>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    /* 子视图 2：居中 A4 Word 质感报告预览 */
                    <div className="rounded-2xl border border-slate-200 bg-slate-100/90 p-4 sm:p-6">
                      <div className="mx-auto max-w-3xl space-y-4 rounded-xl border border-slate-200/90 bg-white p-6 text-slate-900 shadow-sm sm:p-8">
                        <div className="border-b border-slate-100 pb-3 text-center">
                          <div className="text-lg font-bold tracking-wide text-slate-900">
                            《{courseInfo.courseName.trim() || "待填课程名称"}》课程教学质量分析报告
                          </div>
                          <div className="mt-1 text-xs text-slate-500">
                            {courseInfo.term.trim() || "待填学期"} · 班级：
                            {courseInfo.classroomName.trim() || "待填班级"} ·
                            授课教师：
                            {courseInfo.teacherName.trim() || "待填教师"}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="border-l-3 border-sky-700 pl-2.5 text-sm font-semibold text-slate-800">
                            一、成绩总览与考核构成
                          </div>
                          <div className="grid grid-cols-2 gap-2.5 text-center sm:grid-cols-4">
                            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
                              <div className="text-xs text-slate-500">
                                有效成绩人数
                              </div>
                              <div className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                                {calculationPreview
                                  ? `${calculationPreview.participantCount} 人`
                                  : gradePreview
                                    ? `${gradePreview.rowCount} 行`
                                    : "—"}
                              </div>
                            </div>
                            <div className="rounded-lg bg-sky-50/70 px-3 py-2.5">
                              <div className="text-xs text-slate-500">
                                课程总评均分
                              </div>
                              <div className="mt-0.5 text-lg font-bold tabular-nums text-sky-800">
                                {calculationPreview?.mean != null
                                  ? calculationPreview.mean.toFixed(2)
                                  : "待试算"}
                              </div>
                            </div>
                            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
                              <div className="text-xs text-slate-500">
                                特殊/排除人数
                              </div>
                              <div className="mt-0.5 text-lg font-bold tabular-nums text-amber-700">
                                {calculationPreview
                                  ? `${calculationPreview.excludedCount} 人`
                                  : "—"}
                              </div>
                            </div>
                            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
                              <div className="text-xs text-slate-500">
                                报告模板与问卷
                              </div>
                              <div className="mt-1 truncate text-xs font-semibold text-slate-800">
                                {calculationPreview?.templateName ??
                                  "系统默认 · 2024 版"}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {manualSurvey
                                  ? `已手填 ${outcomes.length} 项问卷达成度`
                                  : calculationPreview?.survey
                                  ? `问卷 ${calculationPreview.survey.responseCount}/${calculationPreview.survey.eligibleCount} 份`
                                  : surveyFile
                                    ? "已附加问卷"
                                    : "未纳入问卷"}
                              </div>
                            </div>
                          </div>
                          <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                            考核权重：
                            {components.length
                              ? components
                                  .map((c) => `${c.name || c.code} ${c.weight}%`)
                                  .join(" + ")
                              : "上传成绩表后自动显示"}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="border-l-3 border-sky-700 pl-2.5 text-sm font-semibold text-slate-800">
                            二、成绩分数段分布
                          </div>
                          {calculationPreview?.distribution.length ? (
                            <div className="space-y-1.5 rounded-lg bg-slate-50/80 p-3.5">
                              {calculationPreview.distribution.map((bucket) => (
                                <div
                                  key={bucket.label}
                                  className="flex items-center gap-3 text-xs"
                                >
                                  <span className="w-20 shrink-0 text-slate-600">
                                    {bucket.label}
                                  </span>
                                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200/80">
                                    <div
                                      className="h-full rounded-full bg-sky-600 transition-all"
                                      style={{
                                        width: `${Math.round((bucket.count / maxDistCount) * 100)}%`,
                                      }}
                                    />
                                  </div>
                                  <span className="w-12 shrink-0 text-right font-mono text-slate-700">
                                    {bucket.count} 人
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-4 text-center text-xs text-slate-400">
                              点击下方「试算精确指标并预览」后在此实时绘制分数段分布
                            </div>
                          )}
                        </div>

                        <div className="space-y-2">
                          <div className="border-l-3 border-sky-700 pl-2.5 text-sm font-semibold text-slate-800">
                            三、课程目标达成度评价（共 {outcomes.length} 项）
                          </div>
                          <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-xs">
                            {(calculationPreview?.outcomes ?? outcomes).map(
                              (o) => {
                                const calc = calculationPreview?.outcomes.find(
                                  (item) => item.code === o.code,
                                );
                                const idx = calc?.attainmentIndex ?? null;
                                const th =
                                  calc != null
                                    ? calc.threshold * 100
                                    : "threshold" in o
                                      ? o.threshold
                                      : 60;
                                const achieved =
                                  idx !== null && idx * 100 >= th;
                                return (
                                  <div
                                    key={o.code}
                                    className="flex items-center justify-between gap-2 px-3 py-2"
                                  >
                                    <span className="truncate text-slate-700">
                                      <strong>{o.code}</strong> · {o.title}
                                      {calc?.surveyNormalized != null && (
                                        <span className="block text-xs text-sky-700">
                                          问卷达成度 {calc.surveyNormalized}
                                        </span>
                                      )}
                                    </span>
                                    <span
                                      className={`shrink-0 font-mono font-semibold ${
                                        idx === null
                                          ? "text-slate-400"
                                          : achieved
                                            ? "text-emerald-700"
                                            : "text-amber-700"
                                      }`}
                                    >
                                      {idx === null
                                        ? `达成阈值 ${th.toFixed(0)}%`
                                        : `${(idx * 100).toFixed(1)}% · ${achieved ? "达成 ✓" : "未达成 !"}`}
                                    </span>
                                  </div>
                                );
                              },
                            )}
                          </div>
                        </div>

                        <div className="rounded-lg border border-dashed border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5 text-xs leading-5 text-indigo-800">
                          ✨ 确认生成后，AI 将结合以上精确统计数据，自动撰写《成绩分布分析》《课程目标达成分析》《教学反思与持续改进措施》并按所选模板导出可在线审稿的正式 DOCX。
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              ) : null}

              {step === 4 &&
                (() => {
                  const pendingReport = reports.find(
                    (r) => r.id === pendingGenerationId,
                  );
                  if (pendingReport?.status === "SUCCEEDED") {
                    return (
                      <ReviewEditor
                        key={pendingReport.id}
                        report={pendingReport}
                        courseId={null}
                        onExit={async (approved) => {
                          if (approved) {
                            await loadReports();
                            setSuccess("报告已审核，可下载正式 DOCX。");
                          }
                          setPendingGenerationId(null);
                          setExpandedReviewId(null);
                          setStep(1);
                          setActiveTab("history");
                        }}
                      />
                    );
                  }
                  if (pendingReport?.status === "FAILED") {
                    return (
                      <section className="workspace-panel space-y-4 border-rose-200 bg-rose-50/50">
                        <div className="space-y-1">
                          <h2 className="text-base font-semibold text-rose-900">
                            本次报告生成失败
                          </h2>
                          <p className="text-xs text-rose-800">
                            {pendingReport.backgroundJob?.errorCode
                              ? `生成过程中出现异常（${pendingReport.backgroundJob.errorCode}），请检查模板或成绩后重试。`
                              : "生成过程中出现异常，请检查模板或成绩后重试。"}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPendingGenerationId(null);
                              setStep(3);
                            }}
                            className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985]"
                          >
                            ← 返回成绩核对
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingGenerationId(null);
                              setActiveTab("history");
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
                    <section className="workspace-panel space-y-4">
                      <AiTaskProgressCard
                        title={`AI 正在生成《${courseInfo.courseName || "教学质量报告"}》${pendingReport ? ` v${pendingReport.versionNumber}` : ""}`}
                        progress={Math.max(
                          8,
                          pendingReport?.backgroundJob?.progress ?? 8,
                        )}
                        stages={[
                          "读取形成性评价数据",
                          "计算目标达成度",
                          "AI 撰写分析",
                          "重绘分布图表",
                          "打包 DOCX",
                        ]}
                        subtitle="初稿生成完成后将自动进入全文审核工作区，无需去记录列表手动查找。"
                      />
                      <div className="flex flex-wrap justify-end">
                        <button
                          type="button"
                          onClick={() => setActiveTab("history")}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                        >
                          后台等待，先看生成记录 →
                        </button>
                      </div>
                    </section>
                  );
                })()}

              {step !== 4 ? (
                <div className="workspace-panel sticky bottom-2 z-20 flex flex-wrap items-center gap-3 bg-white p-4 text-sm">
                {step > 1 && (
                  <button
                    type="button"
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    disabled={busy}
                    onClick={() => {
                      setConfirmed(false);
                      setShowStep2Errors(false);
                      setStep(step === 3 ? 2 : 1);
                    }}
                  >
                    上一步
                  </button>
                )}
                {step === 2 && step2MissingItems.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-medium text-amber-800">
                      待补齐（点击定位）：
                    </span>
                    {step2MissingItems.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setShowStep2Errors(true);
                          focusStandaloneField(item.key);
                        }}
                        className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 transition hover:border-amber-300 hover:bg-amber-100"
                      >
                        {item.label} ↗
                      </button>
                    ))}
                  </div>
                ) : null}
                {step === 3 && isPreviewSynced ? (
                  <span className="text-xs text-slate-500">
                    点击右侧按钮将弹窗核对数据并正式生成报告。
                  </span>
                ) : null}
                <button
                  type="button"
                  className="ml-auto rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
                  disabled={
                    busy ||
                    templateBusy ||
                    Boolean(readingGradeName) ||
                    (step === 1 && (!gradePreview || !templateReady))
                  }
                  onClick={() => {
                    if (step === 1) {
                      if (historySelectionRef.current?.value === "pending") {
                        setError("请等待上一轮报告读取完成，或移除文件后继续。");
                        return;
                      }
                      setShowStep2Errors(false);
                      setStep(2);
                      return;
                    }
                    if (step === 2) {
                      if (step2MissingItems.length > 0) {
                        setShowStep2Errors(true);
                        setError(
                          `请先补齐：${step2MissingItems.map((i) => i.label).join("、")}`,
                        );
                        focusStandaloneField(step2MissingItems[0].key);
                        return;
                      }
                      setShowStep2Errors(false);
                      void handlePreviewOrGenerate(false);
                      return;
                    }
                    if (isPreviewSynced) {
                      setStep3ConfirmOpen(true);
                    } else {
                      void handlePreviewOrGenerate(false);
                    }
                  }}
                >
                  {busy
                    ? "处理中…"
                    : step === 1
                      ? "下一步：信息与考核配置"
                      : step === 2
                        ? "下一步：成绩核对与预览"
                        : isPreviewSynced
                          ? "生成报告并进入审核"
                          : "重新试算并更新预览"}
                </button>
                </div>
              ) : null}
          </div>
          </ReportFlow>
        </div>
      ) : (
        /* 生成记录与审核 Tab */
        <section className="workspace-panel space-y-4">
          <ReportSteps course={false} step={4}/>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                生成记录与审核（{reports.length} 份）
              </h2>
              <p className="text-xs text-slate-500">
                生成完成后可先下载审核稿或在线审核定稿，定稿后可导出正式 DOCX。
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={secondaryBtnClass}
                onClick={() =>
                  void loadReports().catch((reason: unknown) =>
                    setError(
                      reason instanceof Error ? reason.message : "刷新失败",
                    ),
                  )
                }
              >
                <RefreshCw className="size-3.5" />
                刷新状态
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("create")}
                className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800"
              >
                <Plus className="size-3.5" />
                新建报告
              </button>
            </div>
          </div>

          {loading ? (
            <p role="status" className="py-8 text-center text-sm text-slate-500">
              正在加载历史记录…
            </p>
          ) : reports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
              暂无历史报告记录，可先切换到「新建教学质量报告」生成第一份报告。
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((report) => {
                const isRunning =
                  report.status === "QUEUED" || report.status === "PROCESSING";
                const isPendingReview =
                  report.status === "SUCCEEDED" &&
                  report.reviewStatus === "PENDING_REVIEW";

                return (
                  <article
                    key={report.id}
                    className={`space-y-3 rounded-xl border p-4 ${
                      isRunning
                        ? "border-sky-200 bg-sky-50/40"
                        : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {report.courseName} · v{report.versionNumber}
                          </h3>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              report.status === "SUCCEEDED"
                                ? report.reviewStatus === "APPROVED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                                : report.status === "FAILED"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-sky-100 text-sky-800"
                            }`}
                          >
                            {report.status === "SUCCEEDED"
                              ? report.reviewStatus === "APPROVED"
                                ? "已审核定稿"
                                : "待审核"
                              : report.status === "FAILED"
                                ? "生成失败"
                                : `AI 生成中 ${report.backgroundJob?.progress ?? 0}%`}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          模板：{report.templateName}
                          {report.status === "FAILED"
                            ? " · 可使用相同文件重新提交"
                            : ""}
                        </p>
                      </div>

                      {report.status === "SUCCEEDED" ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {isPendingReview ? (
                            <button
                              type="button"
                              onClick={() => setExpandedReviewId(report.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800"
                            >
                              进入审核
                            </button>
                          ) : null}
                          {report.reviewStatus === "APPROVED" ? (
                            <a
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                              href={`${base}/${report.id}/download?artifact=docx`}
                            >
                              <Download className="size-3.5" />
                              下载正式 DOCX
                            </a>
                          ) : null}
                          <a
                            className={secondaryBtnClass}
                            href={`${base}/${report.id}/download?artifact=draft-docx`}
                          >
                            下载审核稿
                          </a>
                          <a
                            className={secondaryBtnClass}
                            href={`${base}/${report.id}/download?artifact=xlsx`}
                          >
                            下载成绩工作簿
                          </a>
                        </div>
                      ) : null}
                    </div>

                    {isRunning ? (
                      <AiTaskProgressCard
                        title={`AI 正在生成《${report.courseName}》v${report.versionNumber}`}
                        progress={Math.max(8, report.backgroundJob?.progress ?? 8)}
                        stages={[
                          "读取形成性评价数据",
                          "计算目标达成度",
                          "AI 撰写分析",
                          "重绘分布图表",
                          "打包 DOCX",
                        ]}
                      />
                    ) : null}

                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      <EditorDialog
        open={step3ConfirmOpen}
        title={`生成前核对确认（${courseInfo.classroomName || courseInfo.courseName || "独立报告"}）`}
        closeLabel="取消核对确认"
        showCloseButton
        panelClassName="max-w-lg"
        onClose={() => setStep3ConfirmOpen(false)}
      >
        <div className="mt-3 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              确认无误后将按以下试算快照生成 AI 分析初稿并进入审核：
            </p>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0369a1]">
              独立上传成绩 · 本次报告专用
            </span>
          </div>

          {(() => {
            const scores = summary.scores;
            const avg = scores.length
              ? (
                  scores.reduce((sum, v) => sum + v, 0) / scores.length
                ).toFixed(2)
              : "—";
            const rate = scores.length
              ? `${((scores.filter((v) => v >= 60).length / scores.length) * 100).toFixed(1)}%`
              : "—";
            return (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                  <span className="text-slate-600">有效成绩与总评</span>
                  <strong className="text-slate-900 tabular-nums">
                    {scores.length} / {summary.total} 人 · 均分 {avg} · 及格率{" "}
                    {rate}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                  <span className="text-slate-600">课程目标达成度</span>
                  <strong className="text-emerald-700">
                    ✓ {outcomes.length} 项均已实时核算
                  </strong>
                </div>
                {summary.missing > 0 ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-amber-900">
                    <span>待补分 / 异常人数</span>
                    <strong>{summary.missing} 人需先在表格中补齐</strong>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-emerald-800">
                    <span>待补分 / 异常人数</span>
                    <strong>✓ 0 人（全员已计入）</strong>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={() => {
                setStep3ConfirmOpen(false);
                setReviewTab("ledger");
              }}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
            >
              先去核对表格
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStep3ConfirmOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy || summary.missing > 0 || !summary.scores.length}
                onClick={() => {
                  setConfirmed(true);
                  setStep3ConfirmOpen(false);
                  void handlePreviewOrGenerate(true, false, true);
                }}
                className="rounded-lg bg-[#0369a1] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
              >
                确认无误，生成报告 →
              </button>
            </div>
          </div>
        </div>
      </EditorDialog>
    </div>
  );
}
