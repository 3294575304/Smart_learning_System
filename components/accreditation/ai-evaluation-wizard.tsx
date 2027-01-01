"use client";
import {CorrectionList,type ExplainCorrection} from "./correction-list";
import {correctionKeys,correctionLink,correctionStats} from "@/services/accreditation/corrections";
import type {ReturnIssue} from "@/services/accreditation/schemas";
import { OptionalMaterials } from "./optional-materials";
import { courseMaterials, requiredCourses } from "@/services/accreditation/course-scope";
import { EvaluationBadge } from "./evaluation-status";
import { awaitingPlan } from "@/services/accreditation/evaluation-cycles";
import { ReportReviewBoard } from "./report-review-board";
import { CourseReportUpload } from "./course-report-upload";
import {
  initialReportSelection,
  reportKey,
  reviewObjectives,
  stageAttainments,
  type ReportSelection,
} from "@/services/accreditation/report-review";
import "./report-review-board.css";
import {
  UploadFeedback,
  uploadLabel,
  type UploadStatus,
} from "./upload-feedback";
import { SyllabusStep } from "./syllabus-step";
import { ReportFeedback } from "./report-feedback";
import { IssueList, revealIssue } from "./issue-list";
import { ReviewAction } from "./course-report-guide";
import { evaluationProblems, messageProblems, reportProblems, uniqueIssues, type WizardIssue } from "@/services/accreditation/wizard-issues";
import {
  type BatchReportItem,
  combineReviewedReports,
  reportCourseNames,
  reportSourceIds,
} from "@/services/accreditation/report-aliases";
import { CourseNameCheck } from "./course-name-check";
import { pendingCourseNames, type NameReviewInput } from "@/services/accreditation/course-name-actions";
import { PointReviewTable } from "./point-review-table";
import type { ReviewSelection } from "@/services/accreditation/point-review";
import type { PointReviewEdit } from "@/services/accreditation/schemas";
import type { SyllabusEntry } from "@/services/accreditation/schemas";
import {
  needsPlanReplacement,
} from "@/services/accreditation/helpers";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Sparkles,
  X,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { adminConfirm } from "@/components/ui/admin-dialog";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";
import { CourseReportObjPanel } from "./incremental-editors";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import {
  mergeReports,
  reportCoverage,
  stageReports,
  type ReportUploadMode,
} from "@/services/accreditation/course-merge";
import { matchImportedCourseName } from "@/services/accreditation/helpers";
import {
  WizardUploadArea,
  wizardPrimaryButton as primaryBtn,
} from "./wizard-upload-area";
import { EvaluationResults } from "./evaluation-results";
import type { Flow } from "./approval-tracker";
import { preparation } from "@/services/accreditation/approval-flow";
import { reviewProblemAction, reviewSummary, wizardProgress } from "@/services/accreditation/wizard-progress";

const card = "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40";

export function AiEvaluationWizard({
  workspaceId,
  state,
  cycle,
  report,
  flow,
  renderApproval,
  initialStep = 1,
  linkedIssue, staleIssue, onExplain,
  sourceProblems = [],
  saveError,
  busy,
  clearNotice,
  onReviewCourseName,
  onSaveSyllabi,
  onApplyParsedPlan,
  onSaveReview,
  reviewDirty,
  onReviewDirty,
  onBatchEqualizeZeroWeights,
  onSaveCourseObj,
  onSaveCourseObjBatch,
  onNavigate,
}: {
  workspaceId?: string;
  state: State;
  cycle: Cycle;
  report: Report;
  flow: Flow;
  renderApproval: (allowSubmit: boolean, locate: () => void, controls?: {
    step: number; preview: () => void; blocked: boolean;
  }) => React.ReactNode;
  initialStep?: 1 | 2 | 3 | 4 | 5;
  linkedIssue?:ReturnIssue;
  staleIssue?:boolean;
  onExplain?:ExplainCorrection;
  sourceProblems?: string[];
  saveError?: string;
  busy: boolean;
  clearNotice: () => void;
  onReviewCourseName: (input: NameReviewInput) => Promise<boolean>;
  onSaveSyllabi: (entries: SyllabusEntry[]) => Promise<boolean>;
  reviewDirty: boolean;
  onReviewDirty: (dirty: boolean) => void;
  onSaveReview: (edits: PointReviewEdit[]) => Promise<boolean>;
  onApplyParsedPlan: (
    parsed: {
      referenceReport?: Plan["referenceReport"];
      source: string;
      planOriginal?: Plan["planOriginal"];
      name?: string;
      version?: string;
      threshold?: number;
      requirements: string[];
      points: Plan["points"];
      courses: Plan["courses"];
    },
    resetDownstream: boolean,
  ) => Promise<boolean>;
  onBatchEqualizeZeroWeights?: (reason: string) => Promise<boolean>;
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
  onSaveCourseObjBatch: (
    items: Array<{
      replaceGoals?: true;
      targetCourse: string;
      objectives: Array<{
        id: string;
        name: string;
        alpha: number;
        score: number;
      }>;
    }>,
    reason: string,
  ) => Promise<boolean>;
  onNavigate: (
    section: string,
    options?: { fromStep?: 1 | 2 | 3 | 4 | 5; subTab?: string },
  ) => void;
}) {
  const awaiting = awaitingPlan(state);
  const copiedFrom = state.cycles.find((c) => c.id === cycle.copiedFromCycleId);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(
    awaiting ? 1 : initialStep,
  );
  const [planStatus, setPlanStatus] = useState<UploadStatus | null>(null);
  const [syllabusStatus, setSyllabusStatus] = useState<UploadStatus | null>(
    null,
  );
  const [reportStatus, setReportStatus] = useState<UploadStatus | null>(null);
  const [planRevision, setPlanRevision] = useState(0);
  const [syllabusLocation, setSyllabusLocation] = useState<WizardIssue>();
  const hasPlanFile = /\.(pdf|docx?)($|[（(])/iu.test(state.source);

  useEffect(() => {
    setStep(awaiting ? 1 : initialStep);
  }, [initialStep, awaiting]);

  function selectStep(next: 1 | 2 | 3 | 4 | 5,correction?:ReturnIssue) {
    if (uploadBusy || (reviewDirty && step === 4 && next !== 4)) return;
    clearNotice();
    setStep(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      for(const key of correctionKeys)url.searchParams.delete(key);
      if(correction){
        const index=cycle.attainment?.returnIssues?.indexOf(correction);
        for(const [key,value] of Object.entries(correctionLink(cycle,index!==undefined&&index>=0?index:undefined))){
          if(value)url.searchParams.set(key,value);
        }
      }
      url.searchParams.set("step", String(next));
      window.history.replaceState(null, "", url);
    }
  }
  // Step 1 状态
  const [parsingPlan, setParsingPlan] = useState(false);
  const [planProgress, setPlanProgress] = useState(0);
  const [planStageText, setPlanStageText] = useState("");

  const [parsedAnomalies, setParsedAnomalies] = useState<
    Array<{ pointId?: string; message: string }>
  >([]);
  const [planDiagnosticNote, setPlanDiagnosticNote] = useState("");
  const planAbortRef = useRef<AbortController | null>(null);

  const [reviewSelection, setReviewSelection] = useState<ReviewSelection>({
    filter: "all",
    query: "",
    requirement: 1,
  });

  // Step 3 批量/汇总报告上传状态
  const [manualPicker, setManualPicker] = useState(false);
  const [manualSession, setManualSession] = useState(false);
  const [batchParsing, setBatchParsing] = useState(false);
  const [batchPercent, setBatchPercent] = useState(0);
  const [batchStageText, setBatchStageText] = useState("");
  const [batchError, setBatchError] = useState("");
  const [rawReports, setRawReports] = useState<BatchReportItem[]>([]);
  const batchItems = useMemo(
    () => combineReviewedReports(rawReports, state, cycle),
    [rawReports, state, cycle],
  );
  function removeReports(items: BatchReportItem[]) {
    const ids = reportSourceIds(items);
    setRawReports((rows) => rows.filter((row) => !ids.has(row.localId)));
  }
  const [fileIssues, setFileIssues] = useState<string[]>([]);
  const [selection, setSelection] = useState<ReportSelection>({
    ...initialReportSelection,
    query: "",
  });
  const [savingBatch, setSavingBatch] = useState(false);
  const [activeCourse, setActiveCourse] = useState("");
  const [editingDraft, setEditingDraft] = useState<string>();
  const [editError, setEditError] = useState("");
  const editDirty = useRef(false);
  const [scoreLocation, setScoreLocation] = useState<{goalId?:string; back: 3|4|5}>();
  function openCourse(name: string, target?:{goalId?:string; back: 3|4|5}, draft?: BatchReportItem) {
    setManualPicker(false);
    setEditingDraft(draft?.localId);
    setScoreLocation(target);
    editDirty.current = false;
    setEditError("");
    setActiveCourse(name);
  }
  const [showExtraTargets, setShowExtraTargets] = useState(false);
  const batchAbortRef = useRef<AbortController | null>(null);

  const namesInReview = useMemo(() => new Set(batchItems.map(r=>r.matchedCourse)),[batchItems]);

  const locked =
    cycle.locked || cycle.phase === "已发布" || cycle.phase === "院级审核";
  const reviewLocked =
    locked || Boolean(cycle.snapshot || cycle.archivedReport) || cycle.phase === "历史补录";
  const nameLocked = reviewLocked || !!cycle.archivedAt;
  const reportIssues = useMemo(
    () => reportProblems(batchItems, state, cycle, reviewLocked),
    [batchItems, state, cycle, reviewLocked],
  );
  const evaluationIssues = useMemo(
    () => evaluationProblems(state, report, cycle, namesInReview, sourceProblems),
    [state,report,cycle,namesInReview,sourceProblems],
  );
  const pendingNames = useMemo(
    () => awaiting || nameLocked ? [] : pendingCourseNames(state, cycle),
    [awaiting, nameLocked, state, cycle],
  );
  const {totalCourses,reportCount,syllabusCount,waitingSource,optionalMaterials,invalidReportCourses,missingSyllabusCourses} =
    useMemo(()=>courseMaterials(state,cycle),[state,cycle]);
  const allSubmitted = totalCourses>0 && reportCount===totalCourses;
  const savedCount = state.courses.filter(c=>cycle.submitted[c.name]).length;
  const replacePlan =
    needsPlanReplacement(state, cycle) ||
    batchItems.length > 0 ||
    syllabusStatus?.phase === "review" ||
    planStatus?.phase === "saved";
  const keepResults = cycle.retainedResults !== undefined;
  const planRepeat = replacePlan || !!planStatus;
  const resultTitle = flow.published ? "评价结果与报告" : "达成预览与送审";
  const zeroWeightPoints = useMemo(() => state.points.filter(
    pt=>pt.supports.length>0 && pt.supports.reduce((sum,s)=>sum+s.weight,0)<=1e-6
  ),[state.points]);
  const readyPointsCount = useMemo(
    () => report.points.filter((p) => p.value !== null).length,
    [report.points],
  );

  const weightIssues = evaluationIssues.filter(item=>item.field==="weight");
  const anomalousPointsCount = weightIssues.length;
  const planIssues = uniqueIssues([
    ...weightIssues,
    ...evaluationIssues.filter(item=>item.step===1),
    ...parsedAnomalies.filter(item=>!item.pointId).flatMap(item=>messageProblems(item.message,1,state)),
  ]);

  async function processPlanFile(file: File) {
    if (locked || uploadBusy) return;
    if (replacePlan) {
      const confirmed = await adminConfirm({
        title: "确认重新上传培养方案？",
        message: [
          "将用《" +
            file.name +
            "》替换「" +
            state.name +
            " · " +
            cycle.name +
            "」的培养方案。",
          keepResults
            ? "保留已保存的课程成绩。能唯一匹配且目标编号兼容的成绩继续使用，其余单独保留，不参与计算。旧大纲映射和数据核对记录将重置，未保存的上传内容会被清除。"
            : "保存成功后，将清除本批次的教学大纲映射（已关联 " +
              state.courses.filter(c=>c.syllabusTargets?.length).length +
              " 门）、课程质量报告（已保存 " +
              savedCount +
              " 门）及未保存的上传内容，重置审核和达成结果。",
          state.referenceReport?.length ? "原表 6 也将由新文档内容替换。" : "",
          "其他批次和历史归档不受影响。取消或上传失败将保留原数据。",
        ].join(""),
        confirmLabel: keepResults ? "替换方案并保留成绩" : "确认替换并重置",
        tone: "warning",
      });
      if (!confirmed) return;
    }

    clearNotice();
    setPlanStatus({ phase: "reading", repeat: planRepeat, detail: file.name });
    setParsingPlan(true);
    setParsedAnomalies([]);
    setPlanDiagnosticNote("");
    setPlanProgress(4);
    setPlanStageText(`正在上传《${file.name}》…`);

    const abortController = new AbortController();
    planAbortRef.current = abortController;
    const safetyTimer = window.setTimeout(
      () => abortController.abort(),
      120_000,
    );

    let targetPercent = 12;
    let finished = false;
    const smoothTimer = window.setInterval(() => {
      setPlanProgress((curr) => {
        if (finished) return 100;
        if (curr < targetPercent) {
          const stepDelta = Math.max(0.4, (targetPercent - curr) * 0.22);
          return Number(Math.min(targetPercent, curr + stepDelta).toFixed(1));
        }
        if (curr < 94) {
          return Number(Math.min(94, curr + 0.18).toFixed(1));
        }
        return curr;
      });
    }, 120);

    try {
      const form = new FormData();
      form.append("file", file);
      if (workspaceId) form.set("workspaceId", workspaceId);
      const response = await fetch("/api/accreditation/ai/parse-plan", {
        method: "POST",
        headers: { Accept: "text/event-stream" },
        body: form,
        signal: abortController.signal,
      });

      type ParsedPlanPayload = {
        documentMode?:
          "plan" | "application_weighted" | "application_unweighted";
        usedAI: boolean;
        source: string;
        planOriginal?: Plan["planOriginal"];
        name?: string;
        version?: string;
        threshold?: number;
        requirements: string[];
        points: Plan["points"];
        courses: Plan["courses"];
        extractedCourseScores?: Array<{
          usedAI: boolean;
          courseName: string;
          summary: string;
          objectives: Array<{
            id: string;
            name: string;
            alpha: number;
            score: number;
          }>;
        }>;
        referenceReport?: Plan["referenceReport"];
        anomalies: string[];
        diagnosticNote?: string;
      };

      let finalData: ParsedPlanPayload | null = null;
      const contentType = response.headers.get("content-type") ?? "";

      if (contentType.includes("text/event-stream") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const frames = sseBuffer.split("\n\n");
          sseBuffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const evt = JSON.parse(dataLine.slice(5).trim()) as {
              type: "progress" | "result" | "error";
              percent?: number;
              stage?: string;
              data?: ParsedPlanPayload;
              error?: string;
            };
            if (evt.type === "progress") {
              if (typeof evt.percent === "number") {
                targetPercent = Math.max(targetPercent, evt.percent);
              }
              if (evt.stage) setPlanStageText(evt.stage);
            } else if (evt.type === "error") {
              throw new Error(evt.error || "培养方案解析失败");
            } else if (evt.type === "result" && evt.data) {
              finalData = evt.data;
            }
          }
        }
      } else {
        const payload = (await response.json()) as {
          success?: boolean;
          error?: string;
          data?: ParsedPlanPayload;
        };
        if (!response.ok || !payload.success || !payload.data) {
          throw new Error(payload.error || "培养方案解析失败");
        }
        finalData = payload.data;
      }

      if (!finalData) {
        throw new Error("未收到解析结果，请重新上传重试");
      }

      finished = true;
      setPlanStatus({
        phase: "saving",
        repeat: planRepeat,
        detail: "正在保存《" + file.name + "》…",
      });
      const savedOk = await onApplyParsedPlan(finalData, replacePlan);
      if (!savedOk) throw Error("文档已解析，但未保存。请核对页面提示后重试。");
      setPlanStatus({
        phase: "saved",
        repeat: planRepeat,
        detail:
          "《" +
          file.name +
          "》已保存，含 " +
          finalData.courses.length +
          " 门课程、" +
          finalData.points.length +
          " 个指标点。" +
          (keepResults
            ? "已保留原成绩，请重新上传教学大纲并核对映射。"
            : replacePlan
              ? "本批次后续步骤已重置。"
              : ""),
      });
      setPlanRevision((x) => x + 1);
      setManualSession(false);
      setSyllabusStatus(null);
      resetReportFeedback();
      setReviewSelection({ filter: "all", query: "", requirement: 1 });
      setShowExtraTargets(false);
      setActiveCourse("");
      setPlanDiagnosticNote(finalData.diagnosticNote ?? "");
      setParsedAnomalies(
        finalData.anomalies.map((msg) => {
          const m = msg.match(/(\d+-\d+)/);
          return { pointId: m?.[1], message: msg };
        }),
      );

      // 若文档为《工程教育认证申请书（表 4 / 表 5）》，同步将提取出的课程 OBJ 达成度预载到步骤 3
      const preloaded = finalData.extractedCourseScores ?? [];
      if (preloaded.length > 0) {
        const newCourseNames = finalData.courses.map((c) => c.name);
        setRawReports(
          mergeReports(
            preloaded.map((c, ci) => ({
              localId: `appform-${Date.now()}-${ci}`,
              fileName: file.name,
              detectedCourseName: c.courseName,
              usedAI: c.usedAI,
              matchedCourse:
                matchImportedCourseName(c.courseName, newCourseNames).matched ??
                "",
              summary: c.summary,
              saved: false,
              objectives: c.objectives,
            })),
          ),
        );
      } else setRawReports([]);
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
      setPlanStatus({
        phase: aborted ? "cancelled" : "failed",
        repeat: planRepeat,
        detail: file.name + " · " + (aborted
          ? "已取消或超时，请重新上传。"
          : e instanceof Error ? e.message : "解析失败，请核对文件格式。"),
      });
      setPlanProgress(0);
    } finally {
      window.clearTimeout(safetyTimer);
      window.clearInterval(smoothTimer);
      setPlanProgress(0);
      setPlanStageText("");
      planAbortRef.current = null;
      setParsingPlan(false);
    }
  }

  function resetReportFeedback() {
    setBatchPercent(0);
    setBatchStageText("");
    setSelection((prev) => ({ ...initialReportSelection, layout:prev.layout }));
    setBatchError("");
    setReportStatus(null);
    setFileIssues([]);
  }
  const hasReports = savedCount > 0 || batchItems.length > 0;
  const focusUpload = step === 3 && !hasReports && !nameLocked;
  const coverage = reportCoverage(requiredCourses(state).map(name=>({name})), cycle, batchItems);
  const pending = batchItems.length;
  const importedReports = batchItems.filter(row=>!row.localId.startsWith("manual-"));
  // 手工录入期间仅展示已录入的课，避免把整份培养方案判为缺交。
  const manualOnly = manualSession && hasReports && !importedReports.length && !nameLocked;
  const entryCourses = useMemo(() => {
    if (nameLocked || (hasReports && !manualOnly)) return [];
    const required = new Set(requiredCourses(state));
    return state.courses.filter(c => required.has(c.name) &&
      !cycle.bindings?.[c.name] && !cycle.submitted[c.name] && !namesInReview.has(c.name));
  }, [state, cycle, namesInReview, hasReports, manualOnly, nameLocked]);
  const reportChecks = uniqueIssues([
    ...reportIssues,
    ...fileIssues.map((message): WizardIssue=>({message,step:3,field:"upload"})),
    ...evaluationIssues.filter(i=>i.step===3 && (hasReports || i.field==="source")),
  ]);
  const pendingText = [
    coverage.pending ? coverage.pending + " 门待保存" : "",
    coverage.unmatched ? coverage.unmatched + " 份未匹配" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const uploadBusy =
    busy ||
    parsingPlan ||
    batchParsing ||
    savingBatch ||
    syllabusStatus?.phase === "reading" ||
    syllabusStatus?.phase === "saving";
  function reportSaved(count: number, remaining: number) {
    setSelection(prev => {
      const saved = batchItems.find(item => reportKey("", item) === prev.key);
      return { ...prev, filter: !remaining && ["pending","review","missing"].includes(prev.filter) ? "all" : prev.filter,
        key: saved && !remaining ? reportKey(saved.matchedCourse) : prev.key };
    });
    setBatchPercent(0);
    setBatchStageText("");
    if (manualOnly && !fileIssues.length) {
      setReportStatus(null);
      return;
    }
    setReportStatus({
      phase: remaining ? "review" : fileIssues.length ? "failed" : "saved",
      repeat: reportStatus?.repeat ?? false,
      detail:
        "已保存 " +
        count +
        " 门课程报告。" +
        (remaining
          ? "还有报告待核对。"
          : fileIssues.length
            ? "部分文件未识别，请补传。"
            : "已按指标点更新计算结果。"),
    });
  }

  async function processBatchReportFiles(
    files: FileList | File[],
    mode: ReportUploadMode,
  ) {
    if (uploadBusy || batchAbortRef.current || nameLocked || !files.length) return;
    if (mode === "fill" && !coverage.canFill) return;
    const repeat = mode === "replace" && hasReports;
    const selectedFiles = Array.from(files);
    if (repeat && pending && !(await adminConfirm({
      title: "替换待保存的课程报告？",
      message: "成功识别新文件后将替换现有 " + pending + " 份未保存的报告，已保存的数据不变。",
      confirmLabel: "继续上传",
      tone: "warning",
    }))) return;
    clearNotice();
    resetReportFeedback();
    const list = selectedFiles.filter((f) =>
      /\.(pdf|docx?|xlsx|xls|csv)$/iu.test(f.name),
    );
    if (!list.length) {
      setReportStatus({
        phase: "failed",
        repeat,
        detail: "请选择 PDF、Word 或 Excel/CSV 格式的课程教学质量报告。",
      });
      setBatchError("");
      return;
    }
    setReportStatus({
      phase: "reading",
      repeat,
      detail:
        list.length === 1
          ? list[0].name
          : "共 " + list.length + " 份课程质量报告",
    });
    setBatchParsing(true);
    setBatchError("");
    setBatchPercent(4);
    setBatchStageText(
      list.length === 1
        ? `正在解析汇总报告《${list[0].name}》中的全部课程 OBJ…`
        : `正在批量解析 ${list.length} 份课程报告…`,
    );

    const abortController = new AbortController();
    batchAbortRef.current = abortController;
    const safetyTimer = window.setTimeout(
      () => abortController.abort(),
      150_000,
    );

    let targetPercent = 12;
    let finished = false;
    const smoothTimer = window.setInterval(() => {
      setBatchPercent((curr) => {
        if (finished) return 100;
        if (curr < targetPercent) {
          const delta = Math.max(0.4, (targetPercent - curr) * 0.22);
          return Number(Math.min(targetPercent, curr + delta).toFixed(1));
        }
        if (curr < 94) return Number(Math.min(94, curr + 0.18).toFixed(1));
        return curr;
      });
    }, 120);

    const reportNames = reportCourseNames(state, cycle);
    const errors = selectedFiles.filter(file=>!list.includes(file)).map(file=>"《"+file.name+"》文件格式不支持，请更换文件。");
    const results: BatchReportItem[] = [];

    try {
      for (let i = 0; i < list.length; i++) {
        if (abortController.signal.aborted) break;
        const file = list[i];
        const fileBasePct = Math.round((i / list.length) * 90);
        const fileSpanPct = Math.max(10, Math.round(90 / list.length));
        try {
          const form = new FormData();
          form.append("file", file);
          form.append("courseNames", JSON.stringify(reportNames.originals));
          const res = await fetch("/api/accreditation/ai/parse-course-report", {
            method: "POST",
            headers: { Accept: "text/event-stream" },
            body: form,
            signal: abortController.signal,
          });

          type MultiPayload = {
            usedAI: boolean;
            fileName: string;
            courses: Array<{
              usedAI: boolean;
              courseName: string;
              summary: string;
              objectives: Array<{
                id: string;
                name: string;
                alpha: number;
                score: number;
              }>;
            }>;
          };

          let multiData: MultiPayload | null = null;
          const contentType = res.headers.get("content-type") ?? "";
          if (contentType.includes("text/event-stream") && res.body) {
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let sseBuf = "";
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              sseBuf += decoder.decode(value, { stream: true });
              const frames = sseBuf.split("\n\n");
              sseBuf = frames.pop() ?? "";
              for (const frame of frames) {
                const line = frame
                  .split("\n")
                  .find((l) => l.startsWith("data:"));
                if (!line) continue;
                const evt = JSON.parse(line.slice(5).trim()) as {
                  type: "progress" | "result" | "error";
                  percent?: number;
                  stage?: string;
                  data?: MultiPayload;
                  error?: string;
                };
                if (evt.type === "progress") {
                  if (typeof evt.percent === "number") {
                    targetPercent = Math.max(
                      targetPercent,
                      fileBasePct +
                        Math.round((evt.percent / 100) * fileSpanPct),
                    );
                  }
                  if (evt.stage) setBatchStageText(evt.stage);
                } else if (evt.type === "error") {
                  throw new Error(evt.error || "解析失败");
                } else if (evt.type === "result" && evt.data) {
                  multiData = evt.data;
                }
              }
            }
          } else {
            const payload = (await res.json()) as {
              success?: boolean;
              error?: string;
              data?: MultiPayload;
            };
            if (!res.ok || !payload.success || !payload.data) {
              throw new Error(payload.error || "解析失败");
            }
            multiData = payload.data;
          }

          if (multiData?.courses?.length) {
            for (let ci = 0; ci < multiData.courses.length; ci++) {
              const c = multiData.courses[ci];
              results.push({
                localId: `upload-${Date.now()}-${i}-${ci}`,
                fileName: file.name,
                detectedCourseName: c.courseName,
                usedAI: c.usedAI,
                matchedCourse: reportNames.match(
                  c.courseName,
                  multiData.courses.length === 1 ? file.name : "",
                ),
                summary: c.summary,
                saved: false,
                objectives: c.objectives,
              });
            }
          } else {
            errors.push(`《${file.name}》未识别出有效课程 OBJ 数据`);
          }
        } catch (e) {
          const aborted = e instanceof DOMException && e.name === "AbortError";
          errors.push(
            aborted
              ? `《${file.name}》识别已取消或超时（建议拆分为更小文件或导出 Excel/CSV 汇总表秒级识别）`
              : `《${file.name}》：${e instanceof Error ? e.message : "解析失败"}`,
          );
          if (aborted) break;
        }
      }

      if (abortController.signal.aborted) {
        setReportStatus({
          phase: "cancelled",
          repeat,
          detail: "本次识别已取消或超时，未更改原有数据。",
        });
        return;
      }
      if (results.length > 0) {
        const staged = stageReports(
          rawReports,
          results,
          mode,
          coverage.missing,
        );
        if (staged.added) setManualSession(false);
        setRawReports(staged.rows);
        finished = true;
        if (mode === "fill" && !staged.added) {
          setReportStatus(null);
          setBatchError("没有匹配到缺少的课程，原列表未改变。请核对课程名称。");
        } else {
          const skippedExisting = staged.skipped - staged.unmatchedSkipped;
          setReportStatus({
            phase: "review",
            repeat,
            detail:
              mode === "fill"
                ? [
                    "已补入 " + staged.added + " 门缺失课程。",
                    skippedExisting
                      ? "跳过 " + skippedExisting + " 条已有记录。"
                      : "",
                    staged.unmatchedSkipped
                      ? staged.unmatchedSkipped + " 份未匹配，未加入列表。"
                      : "",
                  ].join("")
                : "",
          });
        }
      } else {
        setReportStatus({
          phase: "failed",
          repeat,
          detail:
            "本次未读取到有效报告。" +
            (pending ? "上次待保存列表已保留。" : ""),
        });
      }
      setFileIssues(errors);
    } finally {
      window.clearTimeout(safetyTimer);
      window.clearInterval(smoothTimer);
      setBatchPercent(0);
      setBatchStageText("");
      batchAbortRef.current = null;
      setBatchParsing(false);
    }
  }

  function differsFromSaved(item: BatchReportItem) {
    const scores = cycle.scores[item.matchedCourse];
    return (
      scores &&
      Object.keys(scores).length > 0 &&
      (Object.keys(scores).length !== item.objectives.length ||
        item.objectives.some((o) => scores[o.id] !== o.score))
    );
  }
  async function saveSingleBatchItem(item: BatchReportItem) {
    if (uploadBusy || nameLocked) return;
    setBatchError("");
    if (reportIssues.some(issue => issue.rowId === item.localId))
      return saveAllBatchItems(item);
    if (!item.matchedCourse) {
      setBatchError(
        `《${item.detectedCourseName || item.fileName}》尚未选择对应的支撑课程，请在下拉框中手动匹配后再保存。`,
      );
      return false;
    }
    if (
      batchItems.some(
        (x) =>
          !x.saved &&
          x.localId !== item.localId &&
          x.matchedCourse === item.matchedCourse,
      )
    ) {
      setBatchError("同一课程有多份结果，请先选择要保留的记录。");
      return false;
    }
    if (goalsChanged(item))
      return saveAllBatchItems(item);
    if (
      differsFromSaved(item) &&
      !(await adminConfirm({
        title: "确认更新《" + item.matchedCourse + "》的已存成绩？",
        message: item.objectives
          .map(
            (o) =>
              o.id +
              "：" +
              (cycle.scores[item.matchedCourse][o.id] ?? "无") +
              " → " +
              o.score,
          )
          .join("，"),
        confirmLabel: "确认更新",
        tone: "warning",
      }))
    )
      return false;
    setReportStatus({
      phase: "saving",
      repeat: reportStatus?.repeat ?? false,
      detail: item.matchedCourse,
    });
    const ok = await onSaveCourseObj(
      item.matchedCourse,
      item.objectives,
      item.localId.startsWith("manual-") ? item.summary : `核对《${item.fileName}》并保存 OBJ 达成值`,
    );
    if (ok) {
      reportSaved(1, pending - 1);
      setSelection(prev=>({...prev,key:reportKey(item.matchedCourse)}));
      removeReports([item]);
    } else {
      setReportStatus({
        phase: "failed",
        repeat: reportStatus?.repeat ?? false,
        detail: "保存未成功，请核对后重试。",
      });
    }
    return ok;
  }

  const conflicts = batchItems.filter(
    (i) => !i.saved && i.matchedCourse && differsFromSaved(i),
  );
  const changedCount = new Set(conflicts.map((i) => i.matchedCourse)).size;
  async function discardReports(items: BatchReportItem[]) {
    if (uploadBusy || nameLocked || !items.length) return;
    if (!(await adminConfirm({
      title: "移除待保存的报告？",
      message: "将丢弃 " + items.length + " 份未保存的修改，已保存的数据不变。",
      confirmLabel: "确认移除", tone: "warning",
    }))) return;
    removeReports(items);
    clearNotice();
    setBatchError("");
    if(items.length === pending) resetReportFeedback();
    else setSelection(prev=>({...prev,filter:"all"}));
  }
  function goalsChanged(item: BatchReportItem) {
    const course = state.courses.find((c) => c.name === item.matchedCourse);
    return (
      !!course?.goals.length &&
      (course.goals.length !== item.objectives.length ||
        item.objectives.some((o) => !course.goals.some((g) => g.id === o.id)))
    );
  }
  async function saveAllBatchItems(single?: BatchReportItem) {
    if (uploadBusy || nameLocked) return;
    setBatchError("");
    const unsaved = single ? [single] : batchItems;
    if (unsaved.length === 0) return;

    const problems = single
      ? reportIssues.filter((problem) => problem.rowId === single.localId)
      : reportIssues;
    if (problems.length) {
      if (single) jumpTo(problems[0]);
      else revealIssue("wizard-report-problems", "button");
      return;
    }
    const changed = unsaved.filter(differsFromSaved);
    const replacements = unsaved.filter(goalsChanged);
    if (!replacements.length && changed.length && !(await adminConfirm({
      title: "确认更新已保存的 OBJ 达成值？",
      message: "将覆盖 " + changed.length + " 门课程的达成值，并重新计算相关指标点。",
      confirmLabel: "确认更新并保存", tone: "warning",
    }))) return;

    if (
      replacements.length > 0 &&
      !(await adminConfirm({
        title: "按新大纲更新 " + replacements.length + " 门课程目标？",
        message:
          "将保存 " +
          unsaved.length +
          " 门课程，其中 " +
          changed.length +
          " 门覆盖原成绩。目标编号变化的课程将重新匹配指标点，请核对新的对应关系。",
        confirmLabel: "确认更新并保存",
        tone: "warning",
      }))
    )
      return;
    setSavingBatch(true);
    setReportStatus({
      phase: "saving",
      repeat: reportStatus?.repeat ?? false,
      detail: "正在保存 " + unsaved.length + " 门课程…",
    });
    try {
      const ok = await onSaveCourseObjBatch(
        unsaved.map((item) => ({
          ...(replacements.includes(item)
            ? { replaceGoals: true as const }
            : {}),
          targetCourse: item.matchedCourse,
          objectives: item.objectives,
        })),
        `批量保存 ${unsaved.length} 门课程，确认覆盖 ${changed.length} 门，按大纲重建 ${replacements.length} 门目标`,
      );
      if (ok) {
        removeReports(unsaved);
        reportSaved(unsaved.length, pending - unsaved.length);
      } else {
        setReportStatus({
          phase: "failed",
          repeat: reportStatus?.repeat ?? false,
          detail: "本次报告未保存，请核对后重试。",
        });
      }
    } finally {
      setSavingBatch(false);
    }
  }

  const mappings = useMemo(() => inspectMappings(state), [state]);
  const unmapped = mappings.filter((row) => !row.valid);
  const needReview = unmapped.length;
  const actionableMappings = evaluationIssues.filter((item) => item.field === "mapping").length;
  const syllabusSaveFailed = step === 2 && syllabusStatus?.phase === "failed" && !!saveError;

  const previewingSyllabus = syllabusStatus?.phase === "review";
  // 旧版本曾给带权重的培养方案追加申请书解析标记，按原文件名纠正。
  const sourceName = state.source.replace(/（认证申请书表格结构化解析）$/u, "");
  const isApplicationFormSource =
    /申请书/u.test(state.source) &&
    (!/培养方案/u.test(sourceName) || /申请书/u.test(sourceName)) &&
    allSubmitted &&
    !pending;
  const descriptions = awaiting
    ? ["待上传方案", "待上传", "待上传", "待核对", "待试算"]
    : [
        pendingNames.length ? pendingNames.length + " 组课名待确认" : state.requirements.length +
          " 项毕业要求 · " +
          state.points.length +
          " 个指标点",
        (previewingSyllabus ? "已保存 " : "已关联 ") +
          syllabusCount + " / " + totalCourses + " 门",
        focusUpload
          ? totalCourses + " 门支撑课程"
          : pending
          ? pendingText
          : invalidReportCourses.length ? `${reportCount} / ${totalCourses} 门成绩齐全`
          : reportCount + " / " + totalCourses + " 门已收齐",
        anomalousPointsCount || actionableMappings || previewingSyllabus
          ? [
              anomalousPointsCount && "权重待核对 " + anomalousPointsCount,
              previewingSyllabus
                ? "保存大纲后更新映射"
                : actionableMappings && "待核对映射 " + actionableMappings,
            ].filter(Boolean).join(" · ")
          : needReview ? "课程目标齐全后核对映射" : "权重与 OBJ 映射已核对",
        readyPointsCount + " / " + report.points.length + " 个指标点已计算",
      ];
  const prepared = preparation(state, cycle, needReview);
  if (pendingNames.length) prepared[0] = false;
  if (pending) prepared[2] = false;
  const outcomes = [planStatus, syllabusStatus, reportStatus];
  outcomes.forEach((s, i) => {
    if (s && s.phase !== "saved") prepared[i] = false;
  });
  const progress = wizardProgress({
    state,
    cycle,
    report,
    prepared,
    approval: flow,
    unsaved: coverage.pending + coverage.unmatched,
    weights: anomalousPointsCount,
    mapping: needReview,
    sources: sourceProblems.length,
  });
  const { done, issue } = progress;
  const awaitingFirstReport = focusUpload && !progress.returned &&
    !sourceProblems.length && !waitingSource && issue?.target === "reports";
  const waitingLabel =
    !progress.locked && !evaluationIssues.length && !reportIssues.length
      ? issue?.target === "reports"
        ? pending ? "待保存" : "待补齐"
        : issue?.target === "source" ? "待同步" : null
      : null;
  const steps = ([1, 2, 3, 4, 5] as const).map((num, i) => {
    const outcome = outcomes[i];
    const upcoming = awaitingFirstReport && num >= 4;
    const status: string =
      awaiting && num !== 1
        ? "blocked"
        : num === 1 && pendingNames.length && !uploadBusy
          ? "attention"
        : done[i]
          ? "complete"
          : num >= 4 && !upcoming && (issue || progress.returned)
            ? "attention"
            : num === step
              ? "recommended"
              : "pending";
    return {
      num,
      title: [
        "上传培养方案",
        "上传教学大纲",
        "上传课程质量报告",
        "评价数据核对",
        resultTitle,
      ][i],
      code: "0" + num,
      status,
      desc:
        upcoming ? (num === 4 ? "核对权重与 OBJ 映射" : "预览报告并提交复核") :
        outcome?.phase === "reading" || outcome?.phase === "saving"
          ? outcome.detail
          : descriptions[i],
      badgeLabel:
        upcoming ? "待开始" :
        manualOnly && num === 3 && pending && !outcome ? "待保存" :
        num === 1 && pendingNames.length && !uploadBusy
          ? "待确认"
          : num === 4
          ? waitingLabel ?? progress.reviewLabel
          : num === 5
            ? progress.resultLabel
            : outcome && (outcome.phase !== "saved" || done[i])
              ? uploadLabel(outcome)
              : done[i]
                ? "已完成"
                : status === "attention"
                  ? "待核对"
                  : step === num
                    ? "当前步骤"
                    : "待完成",
    };
  });
  const extraTargets = state.courses.flatMap((c) =>
    (c.syllabusTargets ?? []).flatMap((t) => {
      const extra = t.points.filter(
        (id) =>
          !state.points.some(
            (p) => p.id === id && p.supports.some((s) => s.course === c.name),
          ),
      );
      return !t.points.length || extra.length
        ? [
            c.name +
              " · " +
              t.id +
              "　" +
              (extra.length
                ? "方案未列支撑 " + extra.join("、")
                : "大纲未标明指标点") +
              "　" +
              t.evidence,
          ]
        : [];
    }),
  );
  const [confirming, setConfirming] = useState(false);
  function showReportProblems() {
    const firstDraft = batchItems[0];
    if (firstDraft && reportIssues.length) {
      jumpTo(reportIssues[0]);
      return;
    }
    setSelection({
      ...initialReportSelection,
      filter: firstDraft ? "pending" : "missing",
      key: firstDraft ? reportKey("", firstDraft) : "",
    });
    selectStep(3);
    revealIssue(hasReports ? "course-report-details" : "wizard-upload-3");
  }
  function resolveIssue() {
    if (!issue) return;
    switch (issue.target) {
      case "reports":
        showReportProblems();
        break;
      case "scores": {
        const invalid = evaluationIssues.find((item) => item.field === "score" || item.field === "source");
        if (invalid) jumpTo(invalid);
        else showReportProblems();
        break;
      }
      case "source":
        onNavigate("courses", { fromStep: step });
        break;
      case "plan":
        selectStep(1);
        revealIssue(pendingNames.length ? "wizard-course-names" : "wizard-upload-1");
        break;
      default:
        setReviewSelection({
          filter:
            issue.target === "weights"
              ? "weight"
              : issue.target === "mapping"
                ? "mapping"
                : "pending",
          requirement: 1,
          query: "",
        });
        selectStep(4);
    }
  }
  function jumpTo(target: WizardIssue,correction?:ReturnIssue) {
    if (uploadBusy || (reviewDirty && step === 4 && target.step !== 4)) return;
    const { course, pointId, field, goalId } = target;
    if (field==="source" || (field==="score" && !target.rowId && course && cycle.bindings?.[course])) {
      onNavigate("courses",{fromStep:step});
      return;
    }
    selectStep(target.step,correction);
    if (field === "upload") {
      revealIssue("wizard-upload-" + target.step, "input[type=file]:not([hidden])");
    } else if (target.step === 2) {
      setSyllabusLocation({...target});
      revealIssue("wizard-upload-2");
    } else if (target.step === 3 && (course || target.rowId)) {
      const row = batchItems.find(r=>target.rowId ? r.localId===target.rowId : r.matchedCourse===course);
      setSelection({...initialReportSelection,layout:"single",key:reportKey(course??"",row)});
      const name = row?.matchedCourse || course;
      const editable = name && !nameLocked && !cycle.bindings?.[name] && !row?.mergeIssue &&
        batchItems.filter(r=>r.matchedCourse===name).length<=1;
      if (field==="score" && name && editable && (!row || !!row.matchedCourse)) {
        openCourse(name,{goalId,back:step===4||step===5?step:3},row);
        if(goalId) revealIssue("course-score-"+goalId,"input");
      } else if (!hasReports) revealIssue("wizard-upload-3");
      else if(row) revealIssue("report-row-"+row.localId,"select:not(:disabled)");
      else revealIssue("report-course-"+course);
    } else if (target.step === 4) {
      const point = state.points.find(p=>p.id===pointId) ??
        state.points.find(p=>p.supports.some(s=>s.course===course));
      setReviewSelection({
        filter:"all",query:"",pointId:point?.id,
        requirement:point ? Number(point.id.split("-")[0]) : target.requirement ?? 1,
      });
      const focusCourse = course ?? (field==="weight"?point?.supports[0]?.course:undefined);
      if (point && focusCourse && point.supports.some(s=>s.course===focusCourse))
        revealIssue("review-row-" + point.id + "::" + focusCourse, field === "weight" ? "input:not(:disabled)" : "select:not(:disabled)");
      else revealIssue(point ? "review-point-" + point.id : "wizard-upload-4");
    } else if (target.step === 3) {
      // 退回意见可仅带指标点。保持学院指定的步骤，不改跳到权重核对页。
      setSelection(initialReportSelection);
      revealIssue(hasReports ? "course-report-details" : "wizard-upload-3");
    } else revealIssue("wizard-upload-" + target.step);
  }
  const corrections=correctionStats(cycle);
  function locateIssue(item = corrections.next?.issue) {
    if (item) jumpTo({
      ...item, message: item.reason,
      field: item.step === 4 && item.course && item.reason.includes("权重") ? "weight" : undefined,
    }, item);
    else if (cycle.attainment?.returnPoint)
      jumpTo({step:4,pointId:cycle.attainment.returnPoint,message:"退回补正"});
  }

  // Reopen a deep link once, after the matching plan has loaded. Polls must
  // not pull the user back to this row while they are editing another one.
  const linkedKey=linkedIssue?JSON.stringify([cycle.id,cycle.attainment?.version,linkedIssue]):"";
  const revealed=useRef("");
  const opener=useRef<()=>void>(()=>{});
  useEffect(()=>{opener.current=()=>{if(linkedIssue)locateIssue(linkedIssue)}});
  useEffect(()=>{
    if(!linkedKey){revealed.current="";return}
    if(awaiting||busy||uploadBusy||reviewDirty||revealed.current===linkedKey)return;
    revealed.current=linkedKey;
    opener.current();
  },[linkedKey,awaiting,busy,uploadBusy,reviewDirty]);
  function renderNotice(trial?:{points:Plan["points"];report:Report;invalid:WizardIssue[]}) {
    if (reviewLocked) return null;
    const invalidIds = new Set(trial?.invalid.map(i=>i.pointId));
    const current = trial ? [
      ...trial.invalid,
      ...evaluationProblems({...state,points:trial.points}, trial.report,cycle,namesInReview,sourceProblems)
        .filter(i=>i.field!=="weight"||!invalidIds.has(i.pointId)),
    ] : evaluationIssues;
    // 旧版的逐课退回也需要入口，已有逐条退回意见时不重复提示。
    const problems = [...reportIssues, ...current];
    for (const course of flow.returned) {
      if (cycle.attainment?.returnIssues?.some((item) => item.step === 3 && item.course === course) ||
          problems.some((item) => item.step === 3 && item.course === course)) continue;
      problems.push({
        step: 3, course, field: cycle.bindings?.[course] ? "source" : "score",
        message: cycle.reviews?.[course]?.reason || "课程数据需补正。",
      });
    }
    const syncErrors=new Set(current.filter(i=>i.field==="source" && i.course && !cycle.submitted[i.course] && cycle.bindings?.[i.course]).map(i=>i.course));
    const summary = reviewSummary({
      issue: issue?.target === "plan" && pendingNames.length
        ? { ...issue, message: `还有 ${pendingNames.length} 组课程名称待确认。`, label: "去第一步确认课名" }
        : issue,
      missing:coverage.missing.size, pending:coverage.pending+coverage.unmatched,
      syncing:Math.max(0,waitingSource-syncErrors.size),
      count:problems.length,dirty:!!trial,
    });
    if (!summary) {
      // 大纲材料的提示不增加送审条件。申请书已满足数据准备要求时无需重复上传。
      if (trial || prepared[1] || (!previewingSyllabus && !missingSyllabusCourses.length)) return null;
      const course = missingSyllabusCourses[0];
      return <ReviewAction
        issue={{
          message: previewingSyllabus ? "教学大纲还有未保存的识别结果。" :
            `还有 ${missingSyllabusCourses.length} 门支撑课程缺少教学大纲。`,
          label: previewingSyllabus ? "去第二步核对并保存" : "去第二步补充教学大纲",
          cool: true,
        }}
        disabled={uploadBusy}
        onResolve={() => jumpTo({step: 2, course: previewingSyllabus ? undefined : course, message:"核对教学大纲"})}
      />;
    }
    const single = !summary.label && problems.length === 1 && !trial ? problems[0] : undefined;
    return <ReviewAction
      issue={single ? reviewProblemAction(single, step) : summary}
      disabled={uploadBusy || !!trial}
      onResolve={single ? () => jumpTo(single) : resolveIssue}
    >
      {!single && <IssueList issues={problems} plan={state} onLocate={jumpTo} disabled={uploadBusy}
        reviewDirty={!!trial} label={summary.label?undefined:"查看并定位问题"}/>}
      {step===4 && !!zeroWeightPoints.length && !trial && onBatchEqualizeZeroWeights && (
        <button type="button" className={btn} disabled={uploadBusy}
          onClick={async()=>{
            const confirmed = await adminConfirm({
              title:"均分缺失的课程权重",
              message:`将为 ${zeroWeightPoints.length} 个权重合计为 0 的指标点按支撑课程数均分初值，并清除相应的待核对标记。原始权重保留在审核记录中。确认执行？`,
              confirmLabel:"确认均分初值",tone:"primary",
            });
            if(confirmed) await onBatchEqualizeZeroWeights(`按支撑课程数均分 ${zeroWeightPoints.length} 个零权重指标点的初值`);
          }}>均分零权重（{zeroWeightPoints.length}）</button>
      )}
    </ReviewAction>;
  }
  // 历史补录只含汇总分，没有本届培养方案，不能借用其他届次的课程。
  if (flow.historical) return renderApproval(false, locateIssue);

  const selectedCourseObj = state.courses.find((c) => c.name === activeCourse);
  const activeDraft = batchItems.find(r=>r.localId===editingDraft);
  const returnAfterEdit = !!scoreLocation && scoreLocation.back !== 3 && !activeDraft;

  return (
    <div className="space-y-5">
      {workspaceId && renderApproval(progress.canSubmit && !corrections.next && !uploadBusy && !reviewDirty, locateIssue, {
        step, preview: () => selectStep(5), blocked: uploadBusy || reviewDirty || awaiting,
      })}
      <section aria-label="评价材料与结果" className="relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-sky-50/80 to-white p-3 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 wrap-anywhere">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                <Sparkles className="size-3" />
                毕业要求达成度评价
              </span>
              <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                {state.name} · {state.version} · {cycle.name}
              </span>
              <EvaluationBadge status={flow.stage} />
            </div>
            <p className="mt-2 text-xs text-slate-600">
              {awaiting ? (
                "待上传培养方案"
              ) : (
                <>
                  {copiedFrom
                    ? "沿用" + copiedFrom.name + "培养方案 · "
                    : "来源文档："}
                  <strong className="text-slate-800">{state.source}</strong>
                </>
              )}
            </p>
          </div>
          <span className="text-xs text-slate-600">
            资料准备 {progress.preparedCount}/3
            {!awaiting && !focusUpload && (
              <>
                {" "}
                · 课程数据已收齐 {reportCount}/{totalCourses}
              </>
            )}
          </span>
        </div>

        {/* 借鉴课程建设 CourseSetupChecklist：01–05 五态步骤卡片 */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {steps.map((s) => {
            const active = step === s.num;
            const isComplete = s.status === "complete";
            const isRecommended = s.status === "recommended";
            const isAttention = s.status === "attention";
            const isBlocked = s.status === "blocked";
            return (
              <button
                key={s.num}
                type="button"
                aria-current={active ? "step" : undefined}
                disabled={
                  uploadBusy ||
                  (reviewDirty && s.num !== 4) ||
                  (awaiting && s.num !== 1)
                }
                onClick={() => selectStep(s.num)}
                className={
                  "group flex min-w-0 flex-col gap-2 rounded-xl border-[1.5px] p-2.5 text-left transition-all duration-200 " +
                  (active
                    ? "border-indigo-500 bg-white shadow-md ring-2 ring-indigo-100"
                    : isAttention
                      ? "border-amber-300 bg-amber-50/40 hover:border-amber-400"
                      : isRecommended
                        ? "border-sky-300 bg-white ring-1 ring-sky-200/80 hover:-translate-y-0.5 hover:border-sky-400"
                        : isComplete
                          ? "border-emerald-200 bg-white/95 hover:-translate-y-0.5 hover:border-emerald-300"
                          : isBlocked
                            ? "border-slate-200/80 bg-slate-50/70 opacity-90 hover:border-slate-300"
                            : "border-slate-200/80 bg-white/80 hover:border-indigo-300")
                }
              >
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={
                      "flex size-6 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold transition-transform group-hover:scale-105 " +
                      (isComplete
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : isAttention
                          ? "border-amber-200 bg-amber-100 text-amber-800"
                          : active
                            ? "border-transparent bg-gradient-to-br from-indigo-600 to-sky-600 text-white shadow-xs"
                            : isBlocked
                              ? "border-slate-200 bg-slate-100 text-slate-400"
                              : "border-sky-200 bg-sky-50 text-sky-700")
                    }
                  >
                    {isComplete ? (
                      <Check className="size-4" strokeWidth={2.5} />
                    ) : isAttention ? (
                      <AlertCircle className="size-4" />
                    ) : (
                      s.code
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="sr-only">{s.code}</span>
                      <span className="text-[13px] font-bold text-slate-900">
                        {s.title}
                      </span>
                    </div>
                    <span
                      className={
                        "mt-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold " +
                        (isComplete
                          ? "bg-emerald-50 text-emerald-700"
                          : isAttention
                            ? "bg-amber-100 text-amber-800"
                            : isRecommended
                              ? "bg-sky-50 text-sky-800"
                              : "bg-slate-100 text-slate-500")
                      }
                    >
                      {isComplete ? (
                        <CheckCircle2 className="size-2.5" />
                      ) : isAttention ? (
                        <AlertCircle className="size-2.5" />
                      ) : (
                        <Circle className="size-2.5" />
                      )}
                      {s.badgeLabel}
                    </span>
                  </div>
                </div>
                <div
                  className="text-[11px] leading-4 wrap-anywhere text-slate-500"
                  title={s.desc}
                >
                  {s.desc}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {!focusUpload && <OptionalMaterials items={optionalMaterials} />}
      {saveError && !activeCourse && !syllabusSaveFailed && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <span className="min-w-0 flex-1 basis-48 wrap-anywhere" role="alert">{saveError}</span>
          <IssueList issues={messageProblems(saveError,step,state)} plan={state} onLocate={jumpTo} reviewDirty={reviewDirty} label="查看出错位置" title="保存失败"/>
          <button type="button" className={btn} onClick={clearNotice}>关闭提示</button>
        </div>
      )}
      {staleIssue&&<p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">原补正链接已失效，请查看当前批次和最新审核记录。</p>}
      {flow.reportReturned&&<CorrectionList cycle={cycle} plan={state} disabled={busy||uploadBusy||reviewDirty}
        locate={locateIssue} onExplain={onExplain} step={step} onPreview={()=>selectStep(5)}/>}
      {!!cycle.retainedResults?.length && step <= 3 && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {cycle.name} ·
          重传后仅沿用匹配的成绩。目标编号或内容变化的课程需重新报送，原成绩保留供核对。
          <details className="mt-2">
            <summary className="cursor-pointer font-medium">
              查看未关联的 {cycle.retainedResults.length} 门原成绩（暂不参与计算）
            </summary>
            <div className="mt-2 max-h-64 overflow-auto">
              {cycle.retainedResults.map((r, i) => (
                <p key={i} className="border-t border-sky-100 py-2 text-xs">
                  <b>{r.course}</b>　
                  {Object.entries(r.scores)
                    .map(([goal, value]) => goal + " " + (value ?? "缺失"))
                    .join("　")}
                </p>
              ))}
            </div>
          </details>
        </div>
      )}
      {/* ==================== 步骤 1：拖拽上传培养方案 + AI 解析 + 异常定位 ==================== */}
      {step === 1 && (
        <section
          key="step-1"
          id="wizard-upload-1"
          className={card + " wizard-panel-enter space-y-4"}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                上传培养方案
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                自动匹配毕业要求、课程支撑权重和达标阈值。
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Sparkles className="size-3.5" />
              支持拖拽 · 自动初审
            </span>
          </div>
          <UploadFeedback
            status={
              saveError && planStatus?.phase==="failed" ? null : planStatus ??
              (hasPlanFile
                ? { phase: "saved", repeat: false, detail: state.source }
                : null)
            }
          />
          <WizardUploadArea
            prompt="将人才培养方案（PDF / DOCX）拖放到此处，或点击下方按钮上传"
            dragPrompt="松开鼠标即可开始 AI 解析人才培养方案"
            accept=".pdf,.doc,.docx"
            repeat={planRepeat}
            disabled={locked || parsingPlan || busy}
            onFiles={([file]) => void processPlanFile(file)}
            title={
              locked
                ? "达成度报告已送审、发布或归档，当前批次材料只读"
                : "上传或替换当前培养方案并重新执行 AI 解析"
            }
            label={
              parsingPlan
                ? planStatus?.phase === "saving"
                  ? "保存中…"
                  : planStatus?.repeat
                    ? "重新上传中…"
                    : "上传中…"
                : planRepeat
                  ? "重新上传培养方案"
                  : "选择培养方案"
            }
            actions={
              parsingPlan && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => planAbortRef.current?.abort()}
                >
                  <X className="size-3.5" />
                  取消本次识别
                </button>
              )
            }
          >
            {planStatus?.phase === "reading" && planProgress > 0 && (
              <div className="mx-auto mt-5 max-w-xl text-left">
                <div className="flex items-center justify-between gap-3 text-xs font-semibold text-indigo-800">
                  <span
                    className="min-w-0 flex-1 truncate"
                    title={planStageText}
                  >
                    {planStageText}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {Math.round(planProgress)}%
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-200/90">
                  <div
                    className="ai-progress-shimmer h-full rounded-full transition-[width] duration-150 ease-linear"
                    style={{ width: `${planProgress}%` }}
                  />
                </div>
              </div>
            )}
          </WizardUploadArea>

          {!awaiting && !parsingPlan && !reviewLocked && planIssues.length>0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/60 px-4 py-3 text-xs text-amber-900">
              培养方案有 {planIssues.length} 项待核对。
              <IssueList plan={state} issues={planIssues} title="培养方案核对提醒" label="查看并定位问题" onLocate={jumpTo} disabled={uploadBusy}/>
            </div>
          )}

          {planDiagnosticNote && (
            <p className="text-xs text-amber-800">{planDiagnosticNote}</p>
          )}
          {!awaiting && !parsingPlan && (
            <CourseNameCheck
              key={state.source + ":" + planRevision}
              plan={state}
              cycle={cycle}
              pending={pendingNames}
              disabled={uploadBusy || nameLocked}
              onReview={async (input) => {
                const ok = await onReviewCourseName(input);
                if (!ok) return false;
                setPlanStatus(null);
                if (input.decision !== "keep") {
                  setSyllabusStatus((prev) =>
                    prev?.phase === "review" ? { ...prev, detail: "" } : null,
                  );
                  resetReportFeedback();
                  setRawReports(rows => rows.map(row => {
                    if (row.saved) return row;
                    if (input.decision === "merge" && row.matchedCourse === input.from)
                      return {...row, matchedCourse:input.to};
                    if (input.decision === "undo" && row.detectedCourseName === input.from && row.matchedCourse === input.to)
                      return {...row, matchedCourse:input.from};
                    return row;
                  }));
                }
                return true;
              }}
            />
          )}
          {!awaiting && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                达标阈值 {state.threshold}
              </span>
              <button
                className={primaryBtn}
                disabled={uploadBusy}
                onClick={() => selectStep(2)}
              >
                下一步 · 上传教学大纲 →
              </button>
            </div>
          )}
        </section>
      )}
      <div hidden={step !== 2}>
        <SyllabusStep
          location={syllabusLocation}
          onLocate={jumpTo}
          key={state.source + ":" + planRevision}
          status={syllabusSaveFailed && saveError
            ? { ...syllabusStatus, detail: saveError }
            : syllabusStatus}
          onStatus={(status) => {
            if (status?.phase === "reading") clearNotice();
            setSyllabusStatus(status);
          }}
          plan={state}
          cycle={cycle}
          pendingNames={pendingNames.length}
          previous={() => {
            selectStep(1);
            if (pendingNames.length) revealIssue("wizard-course-names");
          }}
          chooseSaved={(course, pointId, goalId) => onSaveReview([{course, pointId, goalId}])}
          busy={busy}
          locked={nameLocked}
          save={async (items) => {
            const ok = await onSaveSyllabi(items);
            if (ok) {
              resetReportFeedback();
            }
            return ok;
          }}
          next={() => selectStep(3)}
        />
      </div>
      {step === 3 && (
        <div key="step-3" className="wizard-panel-enter space-y-4">
          <section className={card + " space-y-4"}>
            <CourseReportUpload
              total={totalCourses}
              submitted={reportCount}
              hasReports={hasReports}
              missing={coverage.canFill ? coverage.missing.size : 0}
              manualOnly={manualOnly}
              locked={nameLocked}
              busy={uploadBusy}
              preloaded={isApplicationFormSource}
              retry={reportStatus?.phase==="failed"}
              reading={batchParsing ? {percent:batchPercent, detail:batchStageText} : undefined}
              onUpload={(files,mode)=>void processBatchReportFiles(files,mode)}
              cancel={()=>batchAbortRef.current?.abort()}
              manual={entryCourses.length ? () => {
                openCourse(entryCourses[0].name);
                setManualPicker(true);
              } : undefined}
            >
            <ReportFeedback
              problems={reportIssues}
              items={importedReports}
              missing={coverage.canFill ? coverage.missing.size : 0}
              rawCount={rawReports.filter(row=>!row.localId.startsWith("manual-")).length}
              plan={state}
              cycle={cycle}
              status={saveError && reportStatus?.phase==="failed" ? null : reportStatus}
            >
              {!batchParsing && !reviewLocked && !!reportChecks.length &&
                <span id="wizard-report-problems"><IssueList issues={reportChecks} plan={state} onLocate={jumpTo} title="课程质量报告核对问题" disabled={uploadBusy||nameLocked}/></span>}
              {!reviewLocked && waitingSource>0 && !sourceProblems.length && <button type="button" className={btn}
                disabled={uploadBusy} onClick={()=>onNavigate("courses",{fromStep:3})}>核对 {waitingSource} 门待同步课程</button>}
            </ReportFeedback>
            </CourseReportUpload>

            {batchError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {batchError}
                {!reportIssues.length && <button type="button" className="ml-2 font-semibold underline"
                  onClick={()=>jumpTo({step:3,field:"upload",message:batchError})}>定位到上传区</button>}
              </div>
            )}

            {!batchParsing && changedCount > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <details>
                  <summary className="cursor-pointer font-semibold">
                    查看 OBJ 达成值与编号变化（{changedCount} 门）
                  </summary>
                  <div className="mt-2 max-h-64 overflow-auto text-xs leading-6">
                    {conflicts.map((item) => (
                      <p key={item.localId}>
                        <b>
                          {item.matchedCourse}{" "}
                          {goalsChanged(item) ? "（目标变更）" : ""}
                        </b>
                        　
                        {Array.from(
                          new Set([
                            ...Object.keys(
                              cycle.scores[item.matchedCourse] ?? {},
                            ),
                            ...item.objectives.map((o) => o.id),
                          ]),
                        )
                          .map(
                            (id) =>
                              id +
                              "：" +
                              (cycle.scores[item.matchedCourse]?.[id] ?? "无") +
                              " → " +
                              (item.objectives.find((o) => o.id === id)
                                ?.score ?? "移除"),
                          )
                          .join("　")}
                      </p>
                    ))}
                  </div>
                </details>
                <p className="text-xs">
                  保存后更新课程成绩并重新计算达成度。课程目标变更时将按大纲重新匹配。
                </p>
              </div>
            )}
            {!batchParsing && hasReports && (
              <ReportReviewBoard
                plan={state}
                cycle={cycle}
                drafts={batchItems}
                enteredOnly={selection.filter !== "missing" && (manualOnly || (!savedCount && !coverage.matched))}
                selection={selection}
                select={setSelection}
                locked={nameLocked}
                busy={uploadBusy}
                saving={savingBatch}
                source={() => onNavigate("courses", { fromStep: 3 })}
                onEdit={(row, goalId) => {
                  openCourse(row.name, goalId ? {goalId, back:3} : undefined, row.draft);
                  if (goalId) revealIssue("course-score-"+goalId, "input");
                }}
                match={(item, matchedCourse) => {
                  setBatchError("");
                  setRawReports(prev => prev.map(r => r.localId===item.localId ? {...r,matchedCourse} : r));
                  setSelection(prev=>({...prev,filter:"all",key:reportKey(matchedCourse,item),query:""}));
                }}
                discard={items => void discardReports(items)}
                save={item=>void (item ? saveSingleBatchItem(item) : saveAllBatchItems())}
              />
            )}
          </section>

          {selectedCourseObj && !nameLocked && !cycle.bindings?.[activeCourse] && (
            <AdminModal
              open
              size={selectedCourseObj.goals.length || activeDraft ? "md" : "xl"}
              busy={uploadBusy || confirming}
              title={
                manualPicker ? "手动录入 OBJ 达成值" : activeCourse +
                (cycle.submitted[activeCourse] || activeDraft ? " · 编辑 OBJ 达成值" : " · 补录 OBJ 达成值")
              }
              description={returnAfterEdit ? "保存后重新计算并返回原步骤。" : "确认后列为待保存，可单独保存或批量提交。"}
              onClose={async () => {
                if (editDirty.current) {
                  setConfirming(true);
                  const discard = await adminConfirm({
                    title: "放弃本次修改？",
                    message: "本次修改还没有保存，关闭后会保留原成绩。",
                    confirmLabel: "放弃修改",
                    cancelLabel: "继续编辑",
                    tone: "warning",
                  });
                  setConfirming(false);
                  if (!discard) return;
                }
                setActiveCourse("");
              }}
            >
              {manualPicker && (
                <label className="mb-4 flex flex-wrap items-center gap-3 text-sm font-semibold text-slate-800">
                  选择课程
                  <select
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-normal"
                    value={activeCourse}
                    disabled={uploadBusy || confirming}
                    onChange={async event => {
                      const next = event.currentTarget.value;
                      if (editDirty.current) {
                        setConfirming(true);
                        const discard = await adminConfirm({
                          title: "切换录入课程？",
                          message: "切换后将放弃当前课程尚未确认的修改。",
                          confirmLabel: "放弃并切换", cancelLabel: "继续录入", tone: "warning",
                        });
                        setConfirming(false);
                        if (!discard) return;
                      }
                      editDirty.current = false;
                      setEditError("");
                      setActiveCourse(next);
                    }}
                  >
                    {entryCourses.map(c=><option key={c.name} value={c.name}>{c.name}</option>)}
                  </select>
                </label>
              )}
              {(editError || saveError) && (
                <p
                  role="alert"
                  className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
                >
                  {saveError || editError}
                </p>
              )}
              <div
                onChangeCapture={() => {
                  editDirty.current = true;
                  setEditError("");
                }}
              >
                <CourseReportObjPanel
                  key={activeCourse + cycle.id}
                  course={selectedCourseObj}
                  state={state}
                  cycle={cycle}
                  disabled={nameLocked}
                  busy={uploadBusy}
                  compact
                  staging={!returnAfterEdit}
                  initialObjectives={reviewObjectives(selectedCourseObj,cycle,activeDraft)}
                  onSaveCourseObj={async (name, rows, reason) => {
                    if (!returnAfterEdit) {
                      const id=activeDraft?.localId ?? "manual-"+(crypto.randomUUID?.() ?? Date.now());
                      if (!hasReports) setManualSession(true);
                      setRawReports(prev=>stageAttainments(prev,activeDraft,name,rows,id,reason));
                      setSelection(prev=>({...prev,query:manualPicker?"":prev.query,filter:prev.filter==="pending"?"pending":"all",key:"draft:"+id}));
                      setActiveCourse("");
                      setScoreLocation(undefined);
                      setBatchError("");
                      clearNotice();
                      setReportStatus(null);
                      return true;
                    }
                    const ok = await onSaveCourseObj(name, rows, reason);
                    if (ok) {
                      setActiveCourse("");
                      setSelection(prev=>({...prev,filter:"all",key:reportKey(name)}));
                      reportSaved(1, pending);
                      if(scoreLocation && scoreLocation.back!==3) selectStep(scoreLocation.back);
                      setScoreLocation(undefined);
                    } else
                      setEditError(
                        "未能保存，请核对目标编号、成绩及报告状态。",
                      );
                    return ok;
                  }}
                />
              </div>
            </AdminModal>
          )}

          {hasReports && !batchParsing && <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              顶部 01–05 步骤卡片支持随时返回核对前序步骤
            </span>
            <button
              type="button"
              className={primaryBtn}
              disabled={uploadBusy}
              onClick={() => selectStep(4)}
            >
              下一步 · 评价数据核对 →
            </button>
          </div>}
        </div>
      )}

      {step === 4 && (
        <section
          key="step-4"
          id="wizard-upload-4"
          className={card + " wizard-panel-enter space-y-4"}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                评价数据核对（{state.version}）
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                {reviewLocked
                  ? "当前评价只读，可查看指标点得分与课程贡献。"
                  : "核对每个指标点的课程目标与支撑权重。各项权重合计应为 100%，可实时试算。"}
                达标阈值 {state.threshold}。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {extraTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExtraTargets((v) => !v)}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  大纲差异 ({extraTargets.length}){" "}
                  {showExtraTargets ? "▲" : "▼"}
                </button>
              )}
              <button
                type="button"
                className={btn}
                disabled={reviewDirty || busy}
                onClick={() =>
                  onNavigate("plan", { fromStep: 4, subTab: "syllabus" })
                }
              >
                <BookOpen className="size-3.5" />
                管理教学大纲
              </button>
              <button
                type="button"
                className={btn}
                disabled={reviewDirty || busy}
                onClick={() => onNavigate("points", { fromStep: 4 })}
              >
                完整指标点管理
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          {showExtraTargets && extraTargets.length > 0 && (
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              {extraTargets.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
          )}

          <PointReviewTable
            renderNotice={renderNotice}
            pendingCourses={namesInReview}
            plan={state}
            cycle={cycle}
            report={report}
            busy={busy}
            locked={reviewLocked}
            selection={reviewSelection}
            onSelection={setReviewSelection}
            onDirty={onReviewDirty}
            onSave={onSaveReview}
          />

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              className={primaryBtn}
              disabled={busy || reviewDirty}
              onClick={() => selectStep(5)}
            >
              {progress.pending
                ? "查看送审结果 →"
                : "下一步 · " + resultTitle + " →"}
            </button>
          </div>
        </section>
      )}
      {step === 5 && (
        <section id="wizard-upload-5" key="step-5" aria-label={resultTitle} className="wizard-panel-enter space-y-4">
          {!workspaceId && renderApproval(progress.canSubmit && !uploadBusy, locateIssue)}
          {renderNotice()}
          <div className={card + " space-y-4"}>
            <EvaluationResults
              state={state}
              cycle={cycle}
              report={report}
              submittedCount={reportCount}
              published={flow.published}
            />
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" className={btn} onClick={()=>onNavigate("courses",{fromStep:5})}>课程目标达成数据</button>
              <button type="button" className={btn} onClick={()=>onNavigate("improvement",{fromStep:5})}>历届对比与持续改进</button>
              <button type="button" className={btn} onClick={()=>onNavigate("overview",{fromStep:5})}>毕业要求达成度 <ArrowRight className="size-3.5" /></button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
