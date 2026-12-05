"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { ReportStatusField, ReportStatusIcon } from "./report-status-field";
import { QualityReportTemplatePicker } from "./quality-report-template-picker";
import { ReviewEditor, type ReportItem } from "./quality-report-workspace";
import { FileDropzone } from "@/components/ui/file-dropzone";
import Link from "next/link";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import type { TemplateSelection } from "@/services/quality-reports/template-schema";

type Preview = { headers: string[]; rowCount: number; sheetName: string };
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
};
type Envelope<T> = { success: boolean; data?: T; error?: string };
// 课程信息用受控字段：AI 解析结果直接写进表单，教师再逐项核对修改。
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
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const buttonClass =
  "rounded-lg border border-sky-300 px-3 py-2 text-sm font-medium text-sky-800 hover:bg-sky-50 disabled:opacity-50";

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
      <option value="">{optional ? "不使用" : "选择列"}</option>
      {headers.map((header, index) => (
        <option key={`${index}-${header}`} value={header}>
          {header || `第 ${index + 1} 列`}
        </option>
      ))}
    </select>
  );
}

export function StandaloneQualityReportWorkspace({
  teacherName,
}: {
  teacherName: string;
}) {
  const [courseInfo, setCourseInfo] = useState<CourseInfoForm>(() => ({
    ...EMPTY_COURSE_INFO,
    teacherName,
  }));
  const [teachingContent, setTeachingContent] = useState("");
  const teachingItemCount = teachingContent
    .split("\n")
    .filter((line) => line.trim()).length;
  const formRef = useRef<HTMLFormElement>(null);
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
  const [surveyFile, setSurveyFile] = useState<File | null>(null);
  const [gradePreview, setGradePreview] = useState<Preview | null>(null);
  const [surveyPreview, setSurveyPreview] = useState<Preview | null>(null);
  const [idColumn, setIdColumn] = useState("");
  const [nameColumn, setNameColumn] = useState("");
  const [statusColumn, setStatusColumn] = useState("");
  const [components, setComponents] = useState<Component[]>([]);
  const [outcomes, setOutcomes] = useState<Outcome[]>([
    {
      code: "1",
      title: "课程目标 1",
      description: "",
      threshold: 60,
      allocations: {},
    },
  ]);
  const [surveyColumns, setSurveyColumns] = useState({
    kind: "",
    code: "",
    title: "",
    count: "",
    mean: "",
  });
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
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
  useEffect(() => {
    if (
      !reports.some(
        (item) => item.status === "QUEUED" || item.status === "PROCESSING",
      )
    )
      return;
    const timer = window.setInterval(
      () =>
        void loadReports().catch((reason: unknown) =>
          setError(reason instanceof Error ? reason.message : "进度刷新失败"),
        ),
      2500,
    );
    return () => window.clearInterval(timer);
  }, [loadReports, reports]);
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
  async function parseSyllabus() {
    if (!syllabusFile) return;
    setSyllabusBusy(true);
    setSyllabusError("");
    setSyllabusApplied(false);
    try {
      const values = new FormData(formRef.current ?? undefined);
      const body = new FormData();
      body.set("file", syllabusFile);
      for (const key of ["courseName", "courseNo", "term"])
        body.set(key, String(values.get(key) ?? ""));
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
  }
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
        // 只覆盖 AI 真正识别到的字段，未识别项保留教师已填内容。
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
        "已按大纲解析结果填入课程信息、成绩项目和课程目标，请逐项核对后修改。",
      );
    },
    [gradePreview],
  );
  // 解析成功后立即把建议填进下方表单，教师只需核对与修改，不必再点一次「应用」。
  useEffect(() => {
    const job = syllabusJob;
    if (!job?.result || job.status !== "SUCCEEDED") return;
    if (appliedSyllabusJobRef.current === job.jobId) return;
    appliedSyllabusJobRef.current = job.jobId;
    applySyllabus(job.result);
  }, [syllabusJob, applySyllabus]);
  async function preview(file: File, type: "grade" | "survey") {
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
    try {
      await preview(file, "grade");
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
  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      if (!gradeFile || !gradePreview)
        throw new Error("请先上传并预览成绩文件。");
      if (template.templateFileVersionId && !template.templateMappingConfirmed)
        throw new Error(
          "所选模板还有填写位置没确认对应内容，请在「报告模板」里补齐后再生成。",
        );
      if (!components.length || !outcomes.length)
        throw new Error("请确认成绩项目和课程目标。");
      const values = new FormData(form);
      const input = {
        courseName: values.get("courseName"),
        courseNo: values.get("courseNo"),
        term: values.get("term"),
        teacherName: values.get("teacherName"),
        classroomName: values.get("classroomName"),
        courseNature: values.get("courseNature"),
        credits: Number(values.get("credits")),
        college: values.get("college"),
        major: values.get("major"),
        teachingMethodDetails: values.get("teachingMethodDetails"),
        scoringCriteria: values.get("scoringCriteria"),
        teachingContent: values.get("teachingContent"),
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
            weight: item.weight / 100,
          })),
        },
        outcomes: outcomes.map((item) => ({
          code: item.code,
          title: item.title,
          description: item.description,
          threshold: item.threshold / 100,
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
              responseCount: Number(values.get("responseCount")),
              eligibleCount: Number(values.get("eligibleCount")),
              kindColumn: surveyColumns.kind,
              codeColumn: surveyColumns.code || undefined,
              titleColumn: surveyColumns.title,
              countColumn: surveyColumns.count,
              meanColumn: surveyColumns.mean,
            }
          : undefined,
        ...template,
      };
      const body = new FormData();
      body.set("input", JSON.stringify(input));
      body.set("grade", gradeFile);
      if (surveyFile) body.set("survey", surveyFile);
      const key = `${JSON.stringify(input)}:${gradeFile.name}:${gradeFile.size}:${gradeFile.lastModified}:${surveyFile?.name ?? ""}:${surveyFile?.size ?? ""}:${surveyFile?.lastModified ?? ""}`;
      if (previewKey !== key) {
        const response = await fetch(`${base}/preview`, {
          method: "POST",
          body,
        });
        const payload = (await response.json()) as Envelope<CalculationPreview>;
        if (!response.ok || !payload.success || !payload.data)
          throw new Error(payload.error ?? "报告数据预览失败");
        setCalculationPreview(payload.data);
        setPreviewKey(key);
        setSuccess("请核对计算预览；确认无误后再次点击生成。");
        return;
      }
      // 已确认预览，这次就是要落一份新报告：显式要求新建，
      // 否则同样的文件与参数会被后端判为重复输入、直接复用旧记录。
      const submitBody = new FormData();
      submitBody.set("input", JSON.stringify(input));
      submitBody.set("grade", gradeFile);
      if (surveyFile) submitBody.set("survey", surveyFile);
      submitBody.set("regenerate", "true");
      const response = await fetch(base, { method: "POST", body: submitBody });
      const payload = (await response.json()) as Envelope<unknown>;
      if (!response.ok || !payload.success)
        throw new Error(payload.error ?? "报告生成请求失败");
      setSuccess("报告生成任务已提交。完成后请审核分析内容，再下载正式 DOCX。");
      setPreviewKey("");
      await loadReports();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "报告生成请求失败");
    } finally {
      setBusy(false);
    }
  }
  const syllabusResult = syllabusJob?.result ?? null;
  // 只统计大纲里应有、但 AI 未识别出的字段；授课教师与班级来自平台，不在此列。
  const syllabusMissingLabels = syllabusResult
    ? (
        [
          ["课程名称", syllabusResult.courseInfo.courseName],
          ["课程号", syllabusResult.courseInfo.courseCode],
          ["学期", syllabusResult.courseInfo.offeredTerm],
          ["学分", syllabusResult.courseInfo.credits],
          ["课程性质", syllabusResult.courseInfo.courseNature],
          ["学院", syllabusResult.courseInfo.teachingCollege],
          ["专业", syllabusResult.courseInfo.applicableMajors],
        ] as Array<[string, string | number | null]>
      )
        .filter(([, value]) => value === null || value === "")
        .map(([label]) => label)
    : [];
  return (
    <div className="space-y-6">
      <form
        ref={formRef}
        className="space-y-6 rounded-xl border bg-white p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <div>
          <h2 className="text-lg font-semibold">新建独立报告</h2>
          <p className="text-sm text-slate-600">
            当前支持 Python
            程序设计课程。上传文件后确认字段、权重和目标分配；数据只用于本次报告，不写入平台成绩或问卷。
          </p>
        </div>
        <QualityReportTemplatePicker
          disabled={busy}
          onChange={setTemplate}
          onBusyChange={setTemplateBusy}
        />
        <section className="space-y-3 border-t pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">课程信息</h3>
              {syllabusApplied && (
                <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                  AI 已预填 · 待核对
                </span>
              )}
            </div>
            <Link
              className={buttonClass}
              href={`${base}/syllabus-template`}
              download
            >
              下载教学大纲模板
            </Link>
          </div>
          <p className="text-sm text-slate-600">
            可直接填写下表；也可上传文本型 PDF 或 DOCX，由 AI
            解析后自动填入课程信息、考核方式与课程目标，教师核对修改即可。
          </p>
          <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <FileDropzone
              accept=".pdf,.docx"
              ariaLabel="上传教学大纲"
              buttonLabel="选择教学大纲"
              compact
              description="支持文本型 PDF 或 DOCX，支持拖拽或点击上传。"
              disabled={syllabusBusy}
              onFilesSelected={(files) => {
                setSyllabusFile(files[0] ?? null);
                setSyllabusJob(null);
                setSyllabusApplied(false);
                setSyllabusError("");
              }}
              selectedSummary={syllabusFile?.name ?? null}
              title="将教学大纲文件拖拽到此处，或点击选择"
            />
            <button
              type="button"
              className={buttonClass}
              disabled={!syllabusFile || syllabusBusy}
              onClick={() => void parseSyllabus()}
            >
              {syllabusBusy ? "正在上传…" : "AI 解析教学大纲"}
            </button>
          </div>
          {syllabusJob &&
            ["PENDING", "RUNNING"].includes(syllabusJob.status) && (
              <p role="status" className="text-sm">
                大纲解析中，进度 {syllabusJob.progress}%。可继续填写其他信息。
              </p>
            )}
          {syllabusError && (
            <p role="alert" className="text-sm text-red-700">
              {syllabusError}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["courseName", "课程名称", true],
                ["courseNo", "课程号", false],
                ["term", "学期", true],
                ["teacherName", "授课教师", true],
                ["classroomName", "班级", true],
                ["courseNature", "课程性质", false],
                ["credits", "学分", false],
                ["college", "学院", false],
                ["major", "专业", false],
              ] as const
            ).map(([name, label, required]) => (
              <ReportStatusField
                key={name}
                label={
                  <>
                    {" "}
                    <span>{label}</span>{" "}
                  </>
                }
              >
                <input
                  className={inputClass}
                  name={name}
                  required={required}
                  type={name === "credits" ? "number" : "text"}
                  min={name === "credits" ? 0 : undefined}
                  max={name === "credits" ? 20 : undefined}
                  step={name === "credits" ? 0.5 : undefined}
                  value={courseInfo[name]}
                  onChange={(event) => setCourseField(name, event.target.value)}
                />
              </ReportStatusField>
            ))}
          </div>
          <ReportStatusField
            label={
              <> 教学内容与章节（每行一项） · 共 {teachingItemCount} 项 </>
            }
          >
            <AutoResizeTextarea
              className={inputClass}
              name="teachingContent"
              maxLength={6000}
              minRows={4}
              value={teachingContent}
              onChange={(event) => setTeachingContent(event.target.value)}
            />
          </ReportStatusField>
          <div className="grid gap-3 sm:grid-cols-2">
            <ReportStatusField label="教学方式说明" optional>
              <textarea
                className={inputClass}
                name="teachingMethodDetails"
                maxLength={2000}
                value={courseInfo.teachingMethodDetails}
                onChange={(event) =>
                  setCourseField("teachingMethodDetails", event.target.value)
                }
              />
            </ReportStatusField>
            <ReportStatusField label="评分标准说明" optional>
              <textarea
                className={inputClass}
                name="scoringCriteria"
                maxLength={2000}
                value={courseInfo.scoringCriteria}
                onChange={(event) =>
                  setCourseField("scoringCriteria", event.target.value)
                }
              />
            </ReportStatusField>
          </div>
          {syllabusResult && (
            <section
              aria-label="大纲解析提示"
              className="space-y-2 rounded-[10px] border border-amber-200/80 bg-amber-50/70 p-4 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-amber-900">
                  解析提示 · {syllabusResult.fileName}
                </h4>
                <button
                  type="button"
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50"
                  onClick={() => applySyllabus(syllabusResult)}
                >
                  重新应用解析建议
                </button>
              </div>
              <p className="text-xs leading-5 text-amber-900">
                上方字段已按解析结果自动填入，请对照下列来源页码逐项核对；标记为“待填写或核对”的字段仍需手工补充。
              </p>
              <ul className="space-y-1 text-xs leading-5 text-amber-900">
                <li>
                  基本信息：来源{" "}
                  {sourcePages(syllabusResult.courseInfo.sourceRefs)}
                </li>
                {syllabusResult.assessments.length > 0 && (
                  <li>
                    考核方式（已填入下方「成绩项目」）：{" "}
                    {syllabusResult.assessments
                      .map(
                        (item) =>
                          `${item.name} ${item.weight === null ? "权重待核对" : `${item.weight}%`}`,
                      )
                      .join(" · ")}
                    ；来源{" "}
                    {sourcePages(
                      syllabusResult.assessments.flatMap(
                        (item) => item.sourceRefs,
                      ),
                    )}
                  </li>
                )}
                {syllabusResult.objectives.length > 0 && (
                  <li>
                    课程目标（已填入下方「课程目标与成绩分配」）：{" "}
                    {syllabusResult.objectives
                      .map((item) => `${item.code} ${item.title}`)
                      .join(" · ")}
                    ；来源{" "}
                    {sourcePages(
                      syllabusResult.objectives.flatMap(
                        (item) => item.sourceRefs,
                      ),
                    )}
                  </li>
                )}
                {syllabusResult.teachingContent.length > 0 && (
                  <li>
                    教学内容：共 {syllabusResult.teachingContent.length}{" "}
                    项，已填入上方章节栏
                  </li>
                )}
                {syllabusMissingLabels.length > 0 && (
                  <li>
                    未识别、需手工补充：{syllabusMissingLabels.join("、")}
                  </li>
                )}
              </ul>
              {syllabusResult.warnings.length > 0 && (
                <div className="border-t border-amber-200/80 pt-2">
                  <p className="text-xs font-semibold text-amber-900">
                    待核对事项
                  </p>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-amber-800">
                    {syllabusResult.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </section>
        <section className="space-y-4 border-t pt-5">
          <h3 className="font-semibold">成绩文件与分项映射</h3>
          <FileDropzone
            accept=".xls,.xlsx,.csv"
            ariaLabel="上传成绩文件"
            buttonLabel={readingGradeName ? "正在读取…" : "选择成绩文件"}
            compact
            disabled={Boolean(readingGradeName) || busy}
            description="支持 .xls、.xlsx、.csv，拖拽或点击选择后自动预览表头。"
            onFilesSelected={(files) => {
              const file = files[0];
              if (file) void readGradeFile(file);
            }}
            selectedSummary={
              gradePreview
                ? `${gradePreview.sheetName}（${gradePreview.rowCount} 行）`
                : null
            }
            title="将成绩文件拖拽到此处，或点击选择"
          />
          <div role="status">
            {readingGradeName ? (
              <p className="flex items-center gap-2 text-sm text-sky-700">
                <span
                  aria-hidden="true"
                  className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
                />
                正在上传并读取「{readingGradeName}」的表头，请稍候…
              </p>
            ) : gradePreview ? (
              <p className="text-sm text-emerald-700">
                成绩文件已读取，识别到 {gradePreview.rowCount}{" "}
                行数据，可以核对下方的分项映射。
              </p>
            ) : null}
          </div>
          {gradeReadError && (
            <p className="text-sm text-red-700" role="alert">
              读取失败。{gradeReadError} 请重新选择成绩文件。
            </p>
          )}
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
          {gradePreview && (
            <>
              <p className="text-sm text-slate-600">
                {gradePreview.sheetName} · {gradePreview.rowCount}{" "}
                行。选择需要的列并填写权重，合计为 100%。
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  ["学生标识", idColumn, setIdColumn],
                  ["姓名", nameColumn, setNameColumn],
                  ["特殊状态", statusColumn, setStatusColumn],
                ].map(([label, value, setter]) => (
                  <ReportStatusField
                    key={String(label)}
                    label={<> {String(label)} </>}
                  >
                    <ColumnSelect
                      headers={gradePreview.headers}
                      value={value as string}
                      onChange={setter as (value: string) => void}
                      optional
                    />
                  </ReportStatusField>
                ))}
              </div>
              {components.map((item, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]"
                >
                  <ReportStatusField label={<> 项目名称 </>}>
                    <input
                      className={inputClass}
                      value={item.name}
                      onChange={(event) =>
                        changeComponent(index, { name: event.target.value })
                      }
                      required
                    />
                  </ReportStatusField>
                  <ReportStatusField label={<> 成绩列 </>}>
                    <ColumnSelect
                      headers={gradePreview.headers}
                      value={item.column}
                      onChange={(value) =>
                        changeComponent(index, { column: value })
                      }
                    />
                  </ReportStatusField>
                  <ReportStatusField label={<> 权重 % </>}>
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={item.weight}
                      onChange={(event) =>
                        changeComponent(index, {
                          weight: Number(event.target.value),
                        })
                      }
                      required
                    />
                  </ReportStatusField>
                  <button
                    className={buttonClass}
                    type="button"
                    onClick={() =>
                      setComponents((current) =>
                        current.filter((_, i) => i !== index),
                      )
                    }
                  >
                    移除
                  </button>
                </div>
              ))}
              <button
                className={buttonClass}
                type="button"
                onClick={() =>
                  setComponents((current) => [
                    ...current,
                    { code: `C${Date.now()}`, name: "", column: "", weight: 0 },
                  ])
                }
              >
                添加成绩项目
              </button>
              <p className="text-sm">
                当前权重合计：
                {components
                  .reduce((sum, item) => sum + item.weight, 0)
                  .toFixed(2)}
                %
              </p>
            </>
          )}
        </section>
        <section className="space-y-4 border-t pt-5">
          <h3 className="font-semibold">课程目标与成绩分配</h3>
          <p className="text-sm text-slate-600">
            每项成绩在所有课程目标间的分配比例须合计 100%。
          </p>
          {outcomes.map((item, index) => (
            <div
              key={index}
              className="relative space-y-3 rounded-lg border p-3 pr-11"
            >
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr_8rem_auto]">
                <label className="text-sm">
                  目标编码
                  <input
                    className={inputClass}
                    value={item.code}
                    onChange={(event) =>
                      changeOutcome(index, { code: event.target.value })
                    }
                    required
                  />
                </label>
                <label className="text-sm">
                  目标名称
                  <input
                    className={inputClass}
                    value={item.title}
                    onChange={(event) =>
                      changeOutcome(index, { title: event.target.value })
                    }
                    required
                  />
                </label>
                <label className="text-sm">
                  达成阈值 %
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={item.threshold}
                    onChange={(event) =>
                      changeOutcome(index, {
                        threshold: Number(event.target.value),
                      })
                    }
                    required
                  />
                </label>
                <button
                  className={buttonClass}
                  type="button"
                  onClick={() =>
                    setOutcomes((current) =>
                      current.filter((_, i) => i !== index),
                    )
                  }
                >
                  移除目标
                </button>
              </div>
              <label className="block text-sm">
                课程目标内容
                <AutoResizeTextarea
                  className={`${inputClass} min-h-20`}
                  minRows={3}
                  maxLength={3000}
                  value={item.description}
                  onChange={(event) =>
                    changeOutcome(index, { description: event.target.value })
                  }
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-3">
                {components.map((part) => (
                  <label key={part.code} className="text-sm">
                    {part.name || part.code} 分配 %
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={
                        item.allocations[part.code] ??
                        (outcomes.length === 1 ? 100 : 0)
                      }
                      onChange={(event) =>
                        changeOutcome(index, {
                          allocations: {
                            ...item.allocations,
                            [part.code]: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <span className="absolute top-1/2 right-3 -translate-y-1/2">
                <ReportStatusIcon
                  filled={
                    Boolean(item.code.trim() && item.title.trim()) &&
                    [
                      item.threshold,
                      ...components.map(
                        (part) =>
                          item.allocations[part.code] ??
                          (outcomes.length === 1 ? 100 : 0),
                      ),
                    ].every(
                      (value) =>
                        Number.isFinite(value) && value >= 0 && value <= 100,
                    )
                  }
                />
              </span>
            </div>
          ))}
          <button
            className={buttonClass}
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
                  code: String(current.length + 1),
                  title: `课程目标 ${current.length + 1}`,
                  description: "",
                  threshold: 60,
                  allocations: {},
                },
              ])
            }
          >
            添加课程目标
          </button>
        </section>
        <section className="space-y-4 border-t pt-5">
          <h3 className="font-semibold">问卷汇总文件与字段映射（选填）</h3>
          <p className="text-sm text-slate-600">
            没有问卷可以直接跳过，报告会标注“本次未纳入问卷数据”，不生成学生调查问卷附件。
            文件每行一个汇总指标；类型使用“总体、目标、维度、主题”，均值为
            1–5。目标编码须与上方课程目标一致。请勿上传逐份答卷。
          </p>
          <FileDropzone
            accept=".xlsx,.csv"
            ariaLabel="上传问卷汇总文件"
            buttonLabel="选择问卷汇总"
            compact
            description="支持 .xlsx、.csv 问卷汇总表，拖拽或点击选择后自动预览。"
            onFilesSelected={(files) => {
              const file = files[0];
              if (file)
                void preview(file, "survey").catch((reason: unknown) =>
                  setError(
                    reason instanceof Error ? reason.message : "问卷预览失败",
                  ),
                );
            }}
            selectedSummary={
              surveyPreview
                ? `${surveyPreview.sheetName}（${surveyPreview.rowCount} 行）`
                : null
            }
            title="将问卷汇总文件拖拽到此处，或点击选择"
          />
          <TemplateFormatHint>
            可先
            <Link
              className="mx-1 font-medium text-sky-700 underline underline-offset-2 hover:text-sky-900"
              download
              href="/api/teacher/quality-reports/survey-template"
            >
              下载问卷汇总模板
            </Link>
            ，按模板填写后上传。
          </TemplateFormatHint>
          {surveyPreview && (
            <>
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setSurveyFile(null);
                  setSurveyPreview(null);
                  setCalculationPreview(null);
                  setPreviewKey("");
                }}
              >
                移除问卷
              </button>
              <div className="grid gap-3 sm:grid-cols-2">
                <ReportStatusField label={<> 有效回答数 </>}>
                  <input
                    className={inputClass}
                    name="responseCount"
                    type="number"
                    min="0"
                    required
                  />
                </ReportStatusField>
                <ReportStatusField label={<> 应答人数 </>}>
                  <input
                    className={inputClass}
                    name="eligibleCount"
                    type="number"
                    min="1"
                    required
                  />
                </ReportStatusField>
              </div>
              <p className="text-sm text-slate-600">
                {surveyPreview.sheetName} · {surveyPreview.rowCount} 行
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(
                  [
                    ["kind", "指标类型"],
                    ["code", "指标编码（选填）"],
                    ["title", "指标名称"],
                    ["count", "样本数"],
                    ["mean", "量表均值"],
                  ] as const
                ).map(([key, label]) => (
                  <ReportStatusField key={key} label={<> {label} </>}>
                    <ColumnSelect
                      headers={surveyPreview.headers}
                      value={surveyColumns[key]}
                      onChange={(value) =>
                        setSurveyColumns((current) => ({
                          ...current,
                          [key]: value,
                        }))
                      }
                      optional={key === "code"}
                    />
                  </ReportStatusField>
                ))}
              </div>
            </>
          )}
        </section>
        {calculationPreview && (
          <section
            className="space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-4"
            aria-label="报告数据计算预览"
          >
            <h3 className="font-semibold">
              提交前核对 · {calculationPreview.courseName}
            </h3>
            <p className="text-sm">
              模板：{calculationPreview.templateName ?? "系统默认 · 2024 版"}
              ；有效成绩 {calculationPreview.participantCount}{" "}
              人，特殊状态或未录入 {calculationPreview.excludedCount} 人；均分{" "}
              {calculationPreview.mean?.toFixed(2) ?? "暂无"}。
            </p>
            <p className="text-sm">
              成绩分布：
              {calculationPreview.distribution
                .map((item) => `${item.label} ${item.count} 人`)
                .join("；")}
            </p>
            <p className="text-sm">
              分项：
              {calculationPreview.components
                .map(
                  (item) =>
                    `${item.name}（${(item.weight * 100).toFixed(1)}%）均分 ${item.mean?.toFixed(2) ?? "暂无"}`,
                )
                .join("；")}
            </p>
            <ul className="list-inside list-disc text-sm">
              {calculationPreview.outcomes.map((item) => (
                <li key={item.code}>
                  {item.title}：达成度{" "}
                  {item.attainmentIndex === null
                    ? "暂无"
                    : `${(item.attainmentIndex * 100).toFixed(2)}%`}
                  ，阈值 {(item.threshold * 100).toFixed(2)}%，有效{" "}
                  {item.participantCount} 人
                </li>
              ))}
            </ul>
            <p className="text-sm">
              问卷：
              {calculationPreview.survey
                ? `${calculationPreview.survey.responseCount}/${calculationPreview.survey.eligibleCount} 份，响应率 ${(calculationPreview.survey.responseRate * 100).toFixed(1)}%；${calculationPreview.survey.isSuppressed ? "小样本，细分结果已隐藏" : `总体均值 ${calculationPreview.survey.overallMean?.toFixed(2) ?? "暂无"}，目标 ${calculationPreview.survey.outcomeCount} 项、维度 ${calculationPreview.survey.dimensionCount} 项`}`
                : "本次未纳入（报告中将标注未纳入问卷数据）"}
            </p>
          </section>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
          >
            {success}
          </p>
        )}
        <button
          disabled={busy || templateBusy || Boolean(readingGradeName)}
          className="rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          type="submit"
        >
          {busy
            ? "正在处理…"
            : previewKey
              ? "确认预览并生成待审核稿"
              : "预览报告数据"}
        </button>
      </form>
      <section className="space-y-3 rounded-xl border bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">我的独立报告</h2>
          <button
            className={buttonClass}
            type="button"
            onClick={() =>
              void loadReports().catch((reason: unknown) =>
                setError(reason instanceof Error ? reason.message : "刷新失败"),
              )
            }
          >
            刷新
          </button>
        </div>
        {loading ? (
          <p role="status">正在加载…</p>
        ) : reports.length === 0 ? (
          <p className="text-sm text-slate-600">暂无独立报告。</p>
        ) : (
          reports.map((report) => (
            <article
              key={report.id}
              className="space-y-3 rounded-lg border p-4"
            >
              <div>
                <h3 className="font-medium">
                  {report.courseName} · v{report.versionNumber}
                </h3>
                <p className="text-sm text-slate-600">
                  {report.templateName} ·{" "}
                  {report.status === "SUCCEEDED"
                    ? report.reviewStatus === "APPROVED"
                      ? "已审核"
                      : "待审核"
                    : report.status === "FAILED"
                      ? "生成失败，可用相同文件重新提交"
                      : `生成中 ${report.backgroundJob?.progress ?? 0}%`}
                </p>
              </div>
              {(report.status === "QUEUED" ||
                report.status === "PROCESSING") && (
                <div
                  role="progressbar"
                  aria-label={`${report.courseName} v${report.versionNumber} 生成进度`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={report.backgroundJob?.progress ?? 0}
                  className="h-2 overflow-hidden rounded-full bg-slate-100"
                >
                  <div
                    className="ui-job-progress h-full rounded-full bg-sky-600"
                    style={{ width: `${report.backgroundJob?.progress ?? 0}%` }}
                  />
                </div>
              )}
              {report.status === "SUCCEEDED" && (
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["draft-docx", "下载审核稿"],
                      ["xlsx", "下载成绩工作簿"],
                      ...(report.reviewStatus === "APPROVED"
                        ? [["docx", "下载正式 DOCX"]]
                        : []),
                    ] as string[][]
                  ).map(([artifact, label]) => (
                    <a
                      key={artifact}
                      className={buttonClass}
                      href={`${base}/${report.id}/download?artifact=${artifact}`}
                    >
                      {label}
                    </a>
                  ))}
                </div>
              )}
              {report.status === "SUCCEEDED" &&
                report.reviewStatus === "PENDING_REVIEW" && (
                  <ReviewEditor
                    courseId={null}
                    report={report}
                    onApproved={loadReports}
                  />
                )}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
