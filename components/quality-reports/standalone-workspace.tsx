"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import { ReviewEditor, type ReportItem } from "./quality-report-workspace";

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
  duplicateStudentNos: string[];
  components: Array<{ code: string; name: string; weight: number }>;
  rows: LedgerRow[];
};
type Component = { code: string; name: string; column: string; weight: number };
type Outcome = {
  code: string;
  title: string;
  description: string;
  threshold: number;
  allocations: Record<string, number>;
};
type Report = ReportItem & { courseName: string };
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
    threshold: number;
    participantCount: number;
  }>;
  survey: {
    responseCount: number;
    eligibleCount: number;
    responseRate: number;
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
  const [step4Tab, setStep4Tab] = useState<"ledger" | "preview">("ledger");
  const [ledgerFilter, setLedgerFilter] = useState<
    "all" | "normal" | "special" | "issue" | "fail"
  >("all");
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

  const [surveyFile, setSurveyFile] = useState<File | null>(null);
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
        "已自动按教学大纲填入课程信息、考核分项与课程目标，核对右侧预览无误即可生成。",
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
      setGradeFile(file);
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

  const buildPayloadAndKey = useCallback(() => {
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
        rowOverrides: Object.entries(rowOverrides).length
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

  async function handlePreviewOrGenerate(forceGenerate = false) {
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
        setStep(3);
        throw new Error(
          "请先在第 3 步确认成绩分项列已匹配，且所有分项权重合计为 100%。",
        );
      }
      if (!allocationsValid) {
        setStep(3);
        throw new Error(
          "请先在第 3 步确认每项成绩在各课程目标中的分配合计为 100%（可点「一键按目标均分」）。",
        );
      }
      const { input, key } = buildPayloadAndKey();
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      body.set("grade", gradeFile);
      if (surveyFile) body.set("survey", surveyFile);

      if (!forceGenerate && previewKey !== key) {
        const response = await fetch(`${base}/preview`, {
          method: "POST",
          body,
        });
        const payload = (await response.json()) as Envelope<CalculationPreview>;
        if (!response.ok || !payload.success || !payload.data)
          throw new Error(payload.error ?? "报告数据试算失败");
        setCalculationPreview(payload.data);
        setPreviewKey(key);
        setStep(4);
        const issueCount = payload.data.ledger?.issueCount ?? 0;
        setLedgerFilter(issueCount > 0 ? "issue" : "all");
        setLedgerQuery("");
        setStep4Tab(issueCount > 0 ? "ledger" : "preview");
        setSuccess(
          issueCount > 0
            ? `试算完成，台账检出 ${issueCount} 条待核对异常，已优先为你打开「成绩台账检查」。`
            : "试算完成且成绩台账 0 异常！请核对下方报告预览，确认无误即可一键生成。",
        );
        return;
      }

      const submitBody = new FormData();
      submitBody.set("input", JSON.stringify(input));
      submitBody.set("grade", gradeFile);
      if (surveyFile) submitBody.set("survey", surveyFile);
      submitBody.set("regenerate", "true");
      const response = await fetch(base, { method: "POST", body: submitBody });
      const payload = (await response.json()) as Envelope<unknown>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告生成请求失败");
      setSuccess(
        "AI 报告生成任务已提交！已为你切换到「历史生成记录」，可实时查看进度并在线审核下载。",
      );
      setPreviewKey("");
      await loadReports();
      setActiveTab("history");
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

  const pendingChecklist: string[] = [];
  if (!gradeFile || !gradePreview) pendingChecklist.push("上传成绩文件");
  if (!templateReady) pendingChecklist.push("补齐模板槽位");
  if (!courseBasicValid) pendingChecklist.push("补齐 4 项课程信息");
  if (gradePreview && !weightValid) pendingChecklist.push("成绩权重凑满 100%");
  if (gradePreview && !allocationsValid)
    pendingChecklist.push("目标矩阵每列凑满 100%");

  return (
    <div className="space-y-4">
      {/* 顶部双 Tab：新建质量报告 / 历史生成记录 */}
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
            历史生成记录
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
          {/* 顶部 01-04 四步状态卡（报告预览放在第 4 步） */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
                step === 1
                  ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-500/15"
                  : "border-slate-200 bg-white hover:border-sky-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-sky-700">
                  01
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    gradePreview && templateReady
                      ? "bg-emerald-50 text-emerald-700"
                      : syllabusParsing
                        ? "bg-sky-50 text-sky-700"
                        : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {syllabusParsing
                    ? `大纲解析中 ${syllabusJob?.progress ?? 0}%`
                    : gradePreview && templateReady
                      ? "✓ 资料已就绪"
                      : "待传成绩表"}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-900">
                上传资料与报告模板
              </div>
              <div className="truncate text-xs text-slate-500">
                {gradePreview
                  ? `成绩 ${gradePreview.rowCount} 行${syllabusApplied ? " · 大纲已自动填表" : ""}`
                  : "默认 2024 模板 · 选大纲即自动 AI 填表"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStep(2)}
              className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
                step === 2
                  ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-500/15"
                  : "border-slate-200 bg-white hover:border-sky-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-sky-700">
                  02
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    courseBasicValid
                      ? "bg-emerald-50 text-emerald-700"
                      : syllabusApplied
                        ? "bg-sky-50 text-sky-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {courseBasicValid
                    ? "✓ 4/4 必填已齐"
                    : `已填 ${requiredCourseFilledCount}/4 项`}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-900">
                核对课程核心信息
              </div>
              <div className="truncate text-xs text-slate-500">
                仅 4 项必填 · 其余 8 项非必填默认收起
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStep(3)}
              className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
                step === 3
                  ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-500/15"
                  : "border-slate-200 bg-white hover:border-sky-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-sky-700">
                  03
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    weightValid && allocationsValid
                      ? "bg-emerald-50 text-emerald-700"
                      : gradePreview
                        ? "bg-amber-50 text-amber-800"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {weightValid && allocationsValid
                    ? "✓ 配比已凑满"
                    : gradePreview
                      ? "待核对配比"
                      : "等待成绩表"}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-900">
                成绩权重与目标矩阵
              </div>
              <div className="truncate text-xs text-slate-500">
                {components.length
                  ? `${components.length} 项成绩（权重 ${weightSum}%）· ${outcomes.length} 个目标`
                  : "上传成绩表后自动匹配分项与目标矩阵"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setStep(4);
                if (pendingChecklist.length === 0 && !isPreviewSynced && !busy) {
                  void handlePreviewOrGenerate(false);
                }
              }}
              className={`flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
                step === 4
                  ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-500/15"
                  : "border-slate-200 bg-white hover:border-sky-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-sky-700">
                  04
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isPreviewSynced
                      ? "bg-emerald-50 text-emerald-700"
                      : pendingChecklist.length === 0
                        ? "bg-sky-50 text-sky-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {isPreviewSynced
                    ? "✓ 可一键生成"
                    : pendingChecklist.length === 0
                      ? "点击预览"
                      : `待完成 ${pendingChecklist.length} 项`}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-900">
                台账检查与报告预览
              </div>
              <div className="truncate text-xs text-slate-500">
                {calculationPreview?.ledger
                  ? calculationPreview.ledger.issueCount > 0
                    ? `检出 ${calculationPreview.ledger.issueCount} 项台账异常待核对`
                    : `台账 ${calculationPreview.ledger.totalCount} 人全通过 · 可预览生成`
                  : "核对学生成绩台账与 A4 报告预览"}
              </div>
            </button>
          </div>

          {/* 全宽单栏主内容区 */}
          <div className="min-w-0 space-y-4">
              {/* STEP 1: 上传资料与模板 */}
              {step === 1 ? (
                <section className="workspace-panel space-y-5">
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

                  {/* ④ 学生问卷汇总（选填 · 默认折叠收起） */}
                  <details
                    className="group rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 open:bg-white"
                    open={Boolean(surveyPreview)}
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-slate-700">
                      <span className="flex items-center gap-2">
                        <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" />
                        附加学生问卷汇总（选填）
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
                        {surveyPreview
                          ? `已传 ${surveyPreview.rowCount} 行`
                          : "无问卷可直接跳过"}
                      </span>
                    </summary>
                    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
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
                  </details>
                </section>
              ) : null}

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
                        className={inputClass}
                        placeholder="例如：Python 程序设计"
                        value={courseInfo.courseName}
                        onChange={(e) =>
                          setCourseField("courseName", e.target.value)
                        }
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        学期 <span className="text-red-600">*</span>
                      </span>
                      <input
                        className={inputClass}
                        placeholder="例如：2026-2027-2"
                        value={courseInfo.term}
                        onChange={(e) => setCourseField("term", e.target.value)}
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        授课教师 <span className="text-red-600">*</span>
                        <span className="ml-1.5 text-xs font-normal text-slate-400">
                          （已自动带出）
                        </span>
                      </span>
                      <input
                        className={inputClass}
                        value={courseInfo.teacherName}
                        onChange={(e) =>
                          setCourseField("teacherName", e.target.value)
                        }
                      />
                    </label>
                    <label className="block space-y-1 text-sm">
                      <span className="font-medium text-slate-800">
                        班级 <span className="text-red-600">*</span>
                      </span>
                      <input
                        className={inputClass}
                        placeholder="例如：计算机2401班"
                        value={courseInfo.classroomName}
                        onChange={(e) =>
                          setCourseField("classroomName", e.target.value)
                        }
                      />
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
              {step === 3 ? (
                <section className="workspace-panel space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        3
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
                      <div className="space-y-2.5">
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
                      <div className="space-y-2.5 border-t border-slate-100 pt-4">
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
                    </>
                  )}
                </section>
              ) : null}

              {/* STEP 4: 成绩台账检查 + A4 质感报告预览 */}
              {step === 4 ? (
                <section className="workspace-panel space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <span className="inline-flex size-6 items-center justify-center rounded-full bg-sky-700 text-xs font-bold text-white">
                        4
                      </span>
                      成绩台账检查 &amp; 报告预览
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="tablist"
                        aria-label="台账检查与报告预览切换"
                        className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-xs"
                      >
                        <button
                          role="tab"
                          type="button"
                          aria-selected={step4Tab === "ledger"}
                          onClick={() => setStep4Tab("ledger")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                            step4Tab === "ledger"
                              ? "bg-white text-sky-800 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          成绩台账检查
                          {calculationPreview?.ledger ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                calculationPreview.ledger.issueCount > 0
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {calculationPreview.ledger.issueCount > 0
                                ? `${calculationPreview.ledger.issueCount} 项待核对`
                                : `✓ ${calculationPreview.ledger.totalCount}人通过`}
                            </span>
                          ) : null}
                        </button>
                        <button
                          role="tab"
                          type="button"
                          aria-selected={step4Tab === "preview"}
                          onClick={() => setStep4Tab("preview")}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                            step4Tab === "preview"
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

                  {/* 子视图 1：成绩台账检查 */}
                  {step4Tab === "ledger" ? (
                    !calculationPreview?.ledger ? (
                      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                        <p className="text-sm text-slate-600">
                          点击下方「试算精确指标并预览」后，将自动逐人核查成绩台账（缺分、重复学号、特殊状态与不及格名单）。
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
                          立即体检台账并试算
                        </button>
                      </div>
                    ) : (() => {
                      const ledger = calculationPreview.ledger;
                      const q = ledgerQuery.trim().toLowerCase();
                      const filteredRows = ledger.rows.filter((row) => {
                        if (ledgerFilter === "issue" && row.issueKind !== "issue")
                          return false;
                        if (
                          ledgerFilter === "special" &&
                          row.issueKind !== "special"
                        )
                          return false;
                        if (ledgerFilter === "fail" && row.issueKind !== "fail")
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
                      const issueRows = ledger.rows.filter(
                        (r) => r.issueKind === "issue",
                      );
                      return (
                        <div className="space-y-3.5">
                          {/* 4 张台账体检卡（点击联动筛选） */}
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <button
                              type="button"
                              onClick={() => setLedgerFilter("all")}
                              className={`rounded-xl border p-3 text-left transition ${
                                ledgerFilter === "all"
                                  ? "border-sky-500 bg-sky-50/40"
                                  : "border-slate-200 bg-slate-50/60 hover:border-sky-300"
                              }`}
                            >
                              <div className="text-xs text-slate-500">
                                台账总人数
                              </div>
                              <div className="mt-0.5 text-xl font-bold tabular-nums text-slate-900">
                                {ledger.totalCount} 人
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {ledger.duplicateStudentNos.length > 0
                                  ? `发现 ${ledger.duplicateStudentNos.length} 个重复学号`
                                  : "按学号升序 · 无重复学号"}
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setLedgerFilter("normal")}
                              className={`rounded-xl border p-3 text-left transition ${
                                ledgerFilter === "normal"
                                  ? "border-emerald-500 bg-emerald-50/60"
                                  : "border-emerald-200/80 bg-emerald-50/40 hover:border-emerald-400"
                              }`}
                            >
                              <div className="text-xs text-emerald-800">
                                正常计入均分
                              </div>
                              <div className="mt-0.5 text-xl font-bold tabular-nums text-emerald-700">
                                {ledger.scoredCount} 人
                              </div>
                              <div className="mt-0.5 text-[11px] text-emerald-700/80">
                                均分{" "}
                                {calculationPreview.mean?.toFixed(2) ?? "—"} ·
                                不及格 {ledger.failCount} 人
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setLedgerFilter("special")}
                              className={`rounded-xl border p-3 text-left transition ${
                                ledgerFilter === "special"
                                  ? "border-amber-500 bg-amber-50/80"
                                  : "border-amber-200/80 bg-amber-50/40 hover:border-amber-400"
                              }`}
                            >
                              <div className="text-xs text-amber-800">
                                特殊状态（不计均分）
                              </div>
                              <div className="mt-0.5 text-xl font-bold tabular-nums text-amber-700">
                                {ledger.specialCount} 人
                              </div>
                              <div className="mt-0.5 text-[11px] text-amber-700/80">
                                缺考 / 缓考 / 免修等已自动排除
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setLedgerFilter("issue")}
                              className={`rounded-xl border p-3 text-left transition ${
                                ledger.issueCount > 0
                                  ? ledgerFilter === "issue"
                                    ? "border-red-500 bg-red-50"
                                    : "border-red-200 bg-red-50/60 hover:border-red-400"
                                  : "border-emerald-200/80 bg-emerald-50/40"
                              }`}
                            >
                              <div
                                className={`text-xs ${
                                  ledger.issueCount > 0
                                    ? "text-red-700"
                                    : "text-emerald-800"
                                }`}
                              >
                                缺分 / 异常待核对
                              </div>
                              <div
                                className={`mt-0.5 text-xl font-bold tabular-nums ${
                                  ledger.issueCount > 0
                                    ? "text-red-700"
                                    : "text-emerald-700"
                                }`}
                              >
                                {ledger.issueCount} 人
                              </div>
                              <div
                                className={`mt-0.5 text-[11px] ${
                                  ledger.issueCount > 0
                                    ? "text-red-600"
                                    : "text-emerald-700/80"
                                }`}
                              >
                                {ledger.issueCount > 0
                                  ? "建议核实后决定是否重传"
                                  : "台账体检全部通过 ✓"}
                              </div>
                            </button>
                          </div>

                          {/* 异常提醒横幅 */}
                          {issueRows.length > 0 ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-800">
                              <span>
                                <strong>台账核查提醒：</strong>检出{" "}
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
                                  ["issue", `缺分/异常 (${ledger.issueCount})`],
                                  [
                                    "special",
                                    `特殊状态 (${ledger.specialCount})`,
                                  ],
                                  ["fail", `不及格 <60 (${ledger.failCount})`],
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
                                已临时修正{" "}
                                <strong>
                                  {Object.keys(rowOverrides).length}
                                </strong>{" "}
                                位同学的台账记录（仅对本次报告生效，不改动原
                                Excel）。
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setRowOverrides({})}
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

                          {/* 成绩台账明细表 */}
                          <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
                            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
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
                                    加权总评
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
                                      colSpan={ledger.components.length + 5}
                                      className="px-4 py-8 text-center text-slate-400"
                                    >
                                      没有匹配的成绩台账记录
                                    </td>
                                  </tr>
                                ) : (
                                  filteredRows.map((row) => {
                                    const ov = rowOverrides[row.rowNumber];
                                    const currentStatus =
                                      ov?.status ??
                                      (row.status === "NOT_ENTERED"
                                        ? "SCORED"
                                        : row.status);
                                    return (
                                      <tr
                                        key={`${row.rowNumber}-${row.studentNo}`}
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
                                                aria-label={`${row.displayName}-${c.name}分数`}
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
                                        <td
                                          className={`px-3 py-2 font-mono font-semibold whitespace-nowrap ${
                                            row.issueKind === "fail"
                                              ? "text-red-600"
                                              : "text-slate-900"
                                          }`}
                                        >
                                          {ov
                                            ? "待重算"
                                            : row.totalScore == null
                                              ? "—"
                                              : row.totalScore.toFixed(1)}
                                        </td>
                                        <td className="px-3 py-1.5 whitespace-nowrap">
                                          <div className="flex items-center gap-2">
                                            <select
                                              aria-label={`${row.displayName}台账状态`}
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
                                              {ov ? "已临时修改" : row.issueLabel}
                                            </span>
                                            <span className="text-slate-500">
                                              {ov
                                                ? "点上方「应用修正并重新试算」生效"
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
                                {calculationPreview?.survey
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

              {/* 底部纯白毛玻璃悬浮确认条 */}
              <div className="workspace-panel sl-dock-obsidian sticky bottom-2 z-20 flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <button
                  type="button"
                  disabled={step === 1}
                  onClick={() =>
                    setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))
                  }
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40"
                >
                  ← 上一步
                </button>
                <div className="text-xs text-slate-600">
                  第 <strong className="font-mono text-slate-900">{step} / 4</strong> 步
                  {pendingChecklist.length > 0
                    ? ` · 还需完成：${pendingChecklist.join("、")}`
                    : " · 全部必填已就绪"}
                </div>
                {step < 3 ? (
                  <button
                    type="button"
                    onClick={() => setStep((s) => ((s + 1) as 1 | 2 | 3 | 4))}
                    className="tt-btn inline-flex h-9 items-center gap-1 rounded-lg px-4 text-xs font-semibold text-white transition"
                  >
                    下一步：{step === 1 ? "核对课程信息" : "权重与目标矩阵"}
                    <ChevronRight className="size-3.5" />
                  </button>
                ) : step === 3 ? (
                  <button
                    type="button"
                    disabled={busy || templateBusy || Boolean(readingGradeName)}
                    onClick={() => {
                      if (pendingChecklist.length === 0 && !isPreviewSynced) {
                        void handlePreviewOrGenerate(false);
                      } else {
                        setStep(4);
                      }
                    }}
                    className="tt-btn inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        正在试算…
                      </>
                    ) : (
                      <>
                        下一步：台账检查与预览
                        <ChevronRight className="size-3.5" />
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy || templateBusy || Boolean(readingGradeName)}
                    onClick={() => void handlePreviewOrGenerate(isPreviewSynced)}
                    className="sl-btn-ai inline-flex items-center gap-1.5 rounded-lg px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        正在处理…
                      </>
                    ) : isPreviewSynced ? (
                      <>
                        <Sparkles className="size-4" />
                        确认预览并一键生成报告
                      </>
                    ) : (
                      <>
                        <Sparkles className="size-4" />
                        试算精确指标并预览
                      </>
                    )}
                  </button>
                )}
              </div>
          </div>
        </div>
      ) : (
        /* 历史生成记录 Tab */
        <section className="workspace-panel space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                历史生成记录（{reports.length} 份）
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
                const reviewOpen = expandedReviewId === report.id;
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
                              onClick={() =>
                                setExpandedReviewId(
                                  reviewOpen ? null : report.id,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800"
                            >
                              {reviewOpen ? "收起审稿区" : "在线审核并定稿"}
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
                          "读取成绩台账",
                          "计算目标达成度",
                          "AI 撰写分析",
                          "重绘分布图表",
                          "打包 DOCX",
                        ]}
                      />
                    ) : null}

                    {isPendingReview && reviewOpen ? (
                      <div className="border-t border-slate-100 pt-3">
                        <ReviewEditor
                          courseId={null}
                          report={report}
                          onApproved={async () => {
                            setExpandedReviewId(null);
                            await loadReports();
                          }}
                        />
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
