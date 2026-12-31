"use client";
import {
  UploadFeedback,
  uploadLabel,
  type UploadStatus,
} from "./upload-feedback";
import { SyllabusStep } from "./syllabus-step";
import { IndicatorResults } from "./indicator-results";
import type { SyllabusEntry } from "@/services/accreditation/schemas";
import {
  previewMinimum,
  needsPlanReplacement,
  courseProgress,
} from "@/services/accreditation/helpers";
import { planBadgeClass } from "./plan-status-style";
import { planStatusLabel } from "@/services/accreditation/plan-status";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  FileText,
  FileUp,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";
import { ApprovalLockBanner } from "./approval-lock-banner";
import {
  CourseReportObjPanel,
  IncrementalPointEditor,
} from "./incremental-editors";
import { inferCourseCategory } from "./plan-version-hub";
import { inspectMappings } from "@/services/accreditation/goal-matching";
import { mergeReports } from "@/services/accreditation/course-merge";
import { matchImportedCourseName } from "@/services/accreditation/helpers";
import { GoalReview, type SaveMappings } from "./goal-review";
import { RequirementResults } from "./requirement-results";
import type { Flow } from "./approval-tracker";
import { preparation } from "@/services/accreditation/approval-flow";
import { wizardProgress } from "@/services/accreditation/wizard-progress";

const card = "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-indigo-600 to-sky-600 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";

interface BatchReportItem {
  localId: string;
  fileName: string;
  detectedCourseName: string;
  usedAI: boolean;
  matchedCourse: string;
  summary: string;
  saved: boolean;
  objectives: Array<{ id: string; name: string; alpha: number; score: number }>;
}

export function AiEvaluationWizard({
  state,
  cycle,
  report,
  flow,
  renderApproval,
  initialStep = 1,
  sourceProblems = [],
  busy,
  clearNotice,
  onSaveSyllabi,
  onApplyParsedPlan,
  onSaveMappings,
  onRefreshResults,
  onBatchEqualizeZeroWeights,
  onFinalizePlan,
  onSavePoint,
  onSaveCourseObj,
  onSaveCourseObjBatch,
  onNavigate,
}: {
  state: State;
  cycle: Cycle;
  report: Report;
  flow: Flow;
  renderApproval: (allowSubmit:boolean)=>React.ReactNode;
  initialStep?: 1 | 2 | 3 | 4 | 5;
  sourceProblems?: string[];
  busy: boolean;
  onRefreshResults?: (signal: AbortSignal) => Promise<void>;
  clearNotice: () => void;
  onSaveSyllabi: (entries: SyllabusEntry[]) => Promise<boolean>;
  onSaveMappings: SaveMappings;
  onApplyParsedPlan: (
    parsed: {
      referenceReport?: Plan["referenceReport"];
      source: string;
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
  onFinalizePlan: (mode: "lock" | "unlock", reason: string) => Promise<boolean>;
  onSavePoint: (
    pointId: string,
    supports: Array<{ course: string; weight: number }>,
    reason: string,
  ) => Promise<boolean>;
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
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(initialStep);
  const [planStatus, setPlanStatus] = useState<UploadStatus | null>(null);
  const [syllabusStatus, setSyllabusStatus] = useState<UploadStatus | null>(
    null,
  );
  const [reportStatus, setReportStatus] = useState<UploadStatus | null>(null);
  const [planRevision, setPlanRevision] = useState(0);
  const hasPlanFile = /\.(pdf|docx?)($|[（(])/iu.test(state.source);

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);

  function selectStep(next: 1 | 2 | 3 | 4 | 5) {
    if (uploadBusy) return;
    clearNotice();
    setStep(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("step", String(next));
      window.history.replaceState(null, "", url);
    }
  }
  // Step 1 状态
  const [draggingPlan, setDraggingPlan] = useState(false);
  const [parsingPlan, setParsingPlan] = useState(false);
  const [planProgress, setPlanProgress] = useState(0);
  const [planStageText, setPlanStageText] = useState("");
  const [planError, setPlanError] = useState("");

  const [parsedAnomalies, setParsedAnomalies] = useState<
    Array<{ pointId?: string; message: string }>
  >([]);
  const [planDiagnosticNote, setPlanDiagnosticNote] = useState("");
  const planAbortRef = useRef<AbortController | null>(null);

  // Step 2 状态
  const [focusedPointId, setFocusedPointId] = useState<string | null>(null);
  const [step2Filter, setStep2Filter] = useState<"ALL" | "ISSUE">("ALL");
  const [step2Req, setStep2Req] = useState<number | "ALL">("ALL");
  const [step2Search, setStep2Search] = useState("");

  // Step 3 批量/汇总报告上传状态
  const [draggingReports, setDraggingReports] = useState(false);
  const [batchParsing, setBatchParsing] = useState(false);
  const [batchPercent, setBatchPercent] = useState(0);
  const [batchStageText, setBatchStageText] = useState("");
  const [batchError, setBatchError] = useState("");
  const [batchItems, setBatchItems] = useState<BatchReportItem[]>([]);
  const [fileIssues, setFileIssues] = useState("");
  const [batchSearch, setBatchSearch] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const [activeCourse, setActiveCourse] = useState(
    state.courses[0]?.name ?? "",
  );
  const [step3CourseFilter, setStep3CourseFilter] = useState<
    "all" | "missing" | "done"
  >("all");
  const [step3CourseSearch, setStep3CourseSearch] = useState("");
  const [step4Tab, setStep4Tab] = useState<"indicator" | "mapping" | "weight">(
    "indicator",
  );
  const [showExtraTargets, setShowExtraTargets] = useState(false);
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const batchAbortRef = useRef<AbortController | null>(null);

  const statusLabel = planStatusLabel(state.approval?.status, cycle.locked);
  const isFinalized = state.confirmed && state.approval?.status === "已通过";
  const isPlanPending = state.approval?.status === "待审核";
  const missingCourses = useMemo(
    () =>
      state.courses
        .filter((c) => !cycle.submitted[c.name] && !cycle.bindings?.[c.name])
        .map((c) => ({
          name: c.name,
          category: inferCourseCategory(c.name, c.category),
        })),
    [state.courses, cycle.submitted, cycle.bindings],
  );

  const locked =
    cycle.locked || cycle.phase === "已发布" || cycle.phase === "院级审核";
  const {
    complete: allSubmitted,
    received: submittedCount,
    waitingSource,
  } = courseProgress(state, cycle);
  const replacePlan =
    needsPlanReplacement(state, cycle) ||
    batchItems.length > 0 ||
    syllabusStatus?.phase === "review" ||
    planStatus?.phase === "saved";
  const keepResults = cycle.retainedResults !== undefined;
  const planRepeat = replacePlan || !!planStatus;
  const minimum = previewMinimum(report);
  const isTrial = minimum !== null && report.minimum == null;
  const zeroWeightPoints = useMemo(
    () =>
      state.points.filter(
        (pt) => pt.supports.reduce((acc, s) => acc + s.weight, 0) <= 1e-6,
      ),
    [state.points],
  );
  const readyPointsCount = useMemo(
    () => report.points.filter((p) => p.value !== null).length,
    [report.points],
  );

  // 合并实时的方案结构异常：按观测点去重计数，避免 30 指标点 + 107 待核对叠成令人困惑的 137
  const auditIssues = useMemo(() => {
    const list: Array<{ pointId: string; message: string }> = [];
    for (const pt of state.points) {
      const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
      if (Math.abs(sum - 1) > 1e-6) {
        list.push({
          pointId: pt.id,
          message: `观测点 ${pt.id} 课程权重合计为 ${sum.toFixed(2)}（≠ 1.00），请核对并补齐。`,
        });
      }
      for (const s of pt.supports) {
        if (s.level === "待核对") {
          list.push({
            pointId: pt.id,
            message: `观测点 ${pt.id} 支撑课程「${s.course}」附表支撑等级标记为“待核对”。`,
          });
        }
      }
    }
    return list;
  }, [state.points]);

  const liveStep1Issues = useMemo(() => {
    const nonPointAnomalies = parsedAnomalies.filter((item) => !item.pointId);
    return [...auditIssues, ...nonPointAnomalies];
  }, [auditIssues, parsedAnomalies]);

  const anomalousPointsCount = useMemo(
    () => new Set(auditIssues.map((i) => i.pointId)).size,
    [auditIssues],
  );
  const unresolvedSupportCount = useMemo(
    () =>
      state.points.reduce(
        (acc, pt) =>
          acc + pt.supports.filter((s) => s.level === "待核对").length,
        0,
      ),
    [state.points],
  );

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
            ? "保留已保存的课程成绩。能唯一匹配且目标编号兼容的成绩继续使用，其余单独保留，不参与计算。旧大纲映射和复核结果将重置，未保存的上传内容会被清除。"
            : "保存成功后，将清除本批次的教学大纲映射（已关联 " +
              syllabusCount +
              " 门）、课程质量报告（已报送 " +
              submittedCount +
              " 门）及未保存的上传内容，重置审核和达成结果。",
          isPlanPending ? "当前待复核申请将撤回，替换后需重新报送。" : "",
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
    setPlanError("");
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
      setSyllabusStatus(null);
      resetReportFeedback();
      setStep2Filter("ALL");
      setStep2Req("ALL");
      setStep4Tab("indicator");
      setShowExtraTargets(false);
      setStep2Search("");
      setFocusedPointId(null);
      setActiveCourse(finalData.courses[0]?.name ?? "");
      setOverrideModalOpen(false);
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
        setBatchItems(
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
      } else setBatchItems([]);
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
      setPlanStatus({
        phase: aborted ? "cancelled" : "failed",
        repeat: planRepeat,
        detail: file.name,
      });
      setPlanError(
        aborted
          ? "本次解析已取消或超出 120 秒等待时间，可点击上方按钮重新上传识别。"
          : e instanceof Error
            ? e.message
            : "解析失败，请核对文件格式",
      );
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

  function handlePlanInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void processPlanFile(file);
    event.target.value = "";
  }

  function handlePlanDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingPlan(false);
    if (locked || parsingPlan || busy) return;
    const file = event.dataTransfer.files?.[0];
    if (file) void processPlanFile(file);
  }

  function resetReportFeedback() {
    setBatchPercent(0);
    setBatchStageText("");
    setBatchSearch("");
    setBatchError("");
    setReportStatus(null);
    setFileIssues("");
    setStep3CourseFilter("all");
    setStep3CourseSearch("");
  }
  const hasReports =
    submittedCount > 0 || batchItems.length > 0 || !!reportStatus;
  const uploadBusy =
    busy ||
    parsingPlan ||
    batchParsing ||
    savingBatch ||
    syllabusStatus?.phase === "reading" ||
    syllabusStatus?.phase === "saving";
  function reportSaved(count: number, remaining: number) {
    setBatchPercent(0);
    setBatchStageText("");
    setReportStatus({
      phase: remaining ? "review" : fileIssues ? "failed" : "saved",
      repeat: reportStatus?.repeat ?? false,
      detail:
        "已保存 " +
        count +
        " 门课程报告。" +
        (remaining
          ? remaining + " 门待保存。"
          : fileIssues
            ? "部分文件未识别，请补传。"
            : "已按指标点更新计算结果。"),
    });
  }

  async function processBatchReportFiles(
    files: FileList | File[],
    mode: "replace" | "merge" = "merge",
  ) {
    if (uploadBusy || locked || !files.length) return;
    const repeat = hasReports;
    clearNotice();
    resetReportFeedback();
    const selectedFiles = Array.from(files);
    const list = selectedFiles.filter((f) =>
      /\.(pdf|docx?|xlsx|xls|csv)$/iu.test(f.name),
    );
    setBatchItems((prev) => prev.filter((item) => !item.saved));
    if (!list.length) {
      setReportStatus({
        phase: "failed",
        repeat,
        detail: "未识别到支持的文件。",
      });
      setBatchError(
        "请选择 PDF、Word（.doc/.docx）或 Excel/CSV 格式的课程教学质量报告。",
      );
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

    const courseNames = state.courses.map((c) => c.name);
    const errors: string[] = [];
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
          form.append("courseNames", JSON.stringify(courseNames));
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
                localId: `${file.name}-${Date.now()}-${i}-${ci}`,
                fileName: file.name,
                detectedCourseName: c.courseName,
                usedAI: c.usedAI,
                matchedCourse:
                  matchImportedCourseName(
                    c.courseName,
                    courseNames,
                    multiData.courses.length === 1 ? file.name : "",
                  ).matched ?? "",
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
        const unique = mergeReports(results);
        setBatchItems((prev) =>
          mode === "replace"
            ? unique
            : mergeReports([...unique, ...prev.filter((i) => !i.saved)]),
        );
        finished = true;
        const skipped = selectedFiles.length - list.length;
        if (skipped) errors.push("已跳过 " + skipped + " 份不支持的文件。");
        setReportStatus({
          phase: "review",
          repeat,
          detail:
            "本次识别 " +
            unique.length +
            " 门课程，合并 " +
            (results.length - unique.length) +
            " 条重复记录。请核对后保存。",
        });
      } else {
        setReportStatus({
          phase: "failed",
          repeat,
          detail:
            "本次未读取到有效报告。" +
            (pending ? "上次待保存列表已保留。" : ""),
        });
      }
      setOverrideModalOpen(false);
      setFileIssues(errors.join("；"));
    } finally {
      window.clearTimeout(safetyTimer);
      window.clearInterval(smoothTimer);
      setBatchPercent(0);
      setBatchStageText("");
      batchAbortRef.current = null;
      setBatchParsing(false);
    }
  }

  function handleBatchInputChange(
    event: ChangeEvent<HTMLInputElement>,
    mode: "replace" | "merge" = "merge",
  ) {
    if (event.target.files?.length) {
      void processBatchReportFiles(event.target.files, mode);
    }
    event.target.value = "";
  }

  function handleBatchDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingReports(false);
    if (locked || batchParsing || busy) return;
    if (event.dataTransfer.files?.length) {
      void processBatchReportFiles(
        event.dataTransfer.files,
        pending ? "merge" : "replace",
      );
    }
  }

  function fixBatchItemAlphaSum(localId: string) {
    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.localId !== localId || item.objectives.length === 0)
          return item;
        const total = item.objectives.reduce((s, o) => s + o.alpha, 0);
        if (total <= 0) return item;
        const normalized = item.objectives.map((o) => ({
          ...o,
          alpha: Number((o.alpha / total).toFixed(2)),
        }));
        const diff = Number(
          (1 - normalized.reduce((s, o) => s + o.alpha, 0)).toFixed(2),
        );
        normalized[0] = {
          ...normalized[0],
          alpha: Number((normalized[0].alpha + diff).toFixed(2)),
        };
        return { ...item, objectives: normalized };
      }),
    );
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
    if (uploadBusy || locked) return;
    setBatchError("");
    if (!item.matchedCourse) {
      setBatchError(
        `《${item.detectedCourseName || item.fileName}》尚未选择对应的支撑课程，请在下拉框中手动匹配后再保存。`,
      );
      return false;
    }
    const alphaSum = item.objectives.reduce((s, o) => s + o.alpha, 0);
    if (alphaSum !== 0 && Math.abs(alphaSum - 1) > 1e-6) {
      setBatchError(
        `课程《${item.matchedCourse}》的 α 合计为 ${alphaSum.toFixed(4)}（须为 0 或 1.00），请点击「配平至 1.00」后再保存。`,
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
      `批量上传核对《${item.fileName}》并保存 OBJ 达成度`,
    );
    if (ok) {
      reportSaved(1, pending - 1);
      setBatchItems((prev) =>
        prev.map((x) =>
          x.localId === item.localId ? { ...x, saved: true } : x,
        ),
      );
    } else {
      setReportStatus({
        phase: "failed",
        repeat: reportStatus?.repeat ?? false,
        detail: "保存未成功，请核对后重试。",
      });
      setBatchError(
        `保存《${item.matchedCourse}》未通过校验（请查看页面顶部红色提示，常见原因：该课程已绑定平台正式成绩，或目标编号与课程大纲不一致）。`,
      );
    }
    return ok;
  }

  const conflicts = batchItems.filter((i) => !i.saved && differsFromSaved(i));
  function goalsChanged(item: BatchReportItem) {
    const course = state.courses.find((c) => c.name === item.matchedCourse);
    return (
      !!course?.goals.length &&
      (course.goals.length !== item.objectives.length ||
        item.objectives.some((o) => !course.goals.some((g) => g.id === o.id)))
    );
  }
  async function saveAllBatchItems(keepExisting = false) {
    if (uploadBusy || locked) return;
    setBatchError("");
    const unsaved = batchItems.filter(
      (item) =>
        !item.saved &&
        (!keepExisting ||
          (!cycle.submitted[item.matchedCourse] &&
            !cycle.scores[item.matchedCourse] &&
            !cycle.bindings?.[item.matchedCourse])),
    );
    if (unsaved.length === 0) return;

    const unmatched = unsaved.filter((item) => !item.matchedCourse);
    const badAlpha = unsaved.filter((item) => {
      const s = item.objectives.reduce((acc, o) => acc + o.alpha, 0);
      return s !== 0 && Math.abs(s - 1) > 1e-6;
    });
    const seen = new Map<string, number>();
    for (const item of unsaved) {
      if (item.matchedCourse) {
        seen.set(item.matchedCourse, (seen.get(item.matchedCourse) ?? 0) + 1);
      }
    }
    const duplicates = [...seen.entries()]
      .filter(([, cnt]) => cnt > 1)
      .map(([name]) => name);

    const blockingReasons: string[] = [];
    const changed = unsaved.filter(differsFromSaved);
    const replacements = changed.filter(goalsChanged);
    const blocked = replacements.filter((item) => {
      const course = state.courses.find((c) => c.name === item.matchedCourse);
      const targets = course?.syllabusTargets ?? [];
      return (
        state.confirmed ||
        course?.sourceCourseId ||
        targets.length !== item.objectives.length ||
        item.objectives.some((o) => !targets.some((t) => t.id === o.id))
      );
    });
    if (blocked.length)
      blockingReasons.push(
        "请先核对大纲目标或课程来源：" +
          blocked.map((i) => i.matchedCourse).join("、"),
      );
    if (unsaved.some((item) => cycle.bindings?.[item.matchedCourse]))
      blockingReasons.push(
        "包含已绑定正式成绩的课程，请先保留已有成绩或核对绑定",
      );
    if (unmatched.length > 0) {
      blockingReasons.push(
        `有 ${unmatched.length} 条记录尚未匹配到培养方案支撑课程（${unmatched
          .slice(0, 3)
          .map((u) => u.detectedCourseName || u.fileName)
          .join("、")}），请在下拉框手动选择或删除`,
      );
    }
    if (duplicates.length > 0) {
      blockingReasons.push(
        `同一课程有不同的目标、成绩或权重（${duplicates.slice(0, 4).join("、")}），请核对并选择要保留的记录`,
      );
    }
    if (badAlpha.length > 0) {
      blockingReasons.push(
        `有 ${badAlpha.length} 门课程 α 合计不为 1.00（${badAlpha
          .slice(0, 3)
          .map((b) => b.matchedCourse || b.detectedCourseName)
          .join("、")}），请点击条目上的「配平至 1.00」`,
      );
    }
    if (blockingReasons.length > 0) {
      setBatchError(
        "无法一键保存，请先处理以下定位问题：" +
          blockingReasons.join("；") +
          "。",
      );
      return;
    }

    if (
      changed.length &&
      !(await adminConfirm({
        title: "确认更新 " + changed.length + " 门已有成绩？",
        message:
          "将用本次报告覆盖 " +
          changed.length +
          " 门旧成绩，清除相应复核结果。其中 " +
          replacements.length +
          " 门将按新大纲重建目标映射，旧目标和相关比例将被替换。另保存 " +
          (unsaved.length - changed.length) +
          " 门。请确认批次和数据来源正确。",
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
        const savedIds = new Set(unsaved.map((i) => i.localId));
        setBatchItems((prev) =>
          prev
            .filter((x) => !keepExisting || x.saved || savedIds.has(x.localId))
            .map((x) => (savedIds.has(x.localId) ? { ...x, saved: true } : x)),
        );
        reportSaved(unsaved.length, 0);
      } else {
        setReportStatus({
          phase: "failed",
          repeat: reportStatus?.repeat ?? false,
          detail: "本次报告未保存，请核对后重试。",
        });
        setBatchError(
          "批量保存被服务端校验拦截（请查看页面顶部红色提示，常见原因：某门课程目标编号与既有大纲不一致，或已绑定平台正式成绩需先解绑）。",
        );
      }
    } finally {
      setSavingBatch(false);
    }
  }

  const filteredStep2Points = useMemo(() => {
    return state.points.filter((pt) => {
      const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
      const hasIssue =
        Math.abs(sum - 1) > 1e-6 ||
        pt.supports.some((s) => s.level === "待核对");
      if (step2Filter === "ISSUE" && !hasIssue) return false;
      if (step2Req !== "ALL" && Number(pt.id.split("-")[0]) !== step2Req) {
        return false;
      }
      if (step2Search.trim()) {
        const q = step2Search.trim().toLowerCase();
        const hay = (
          pt.id +
          pt.description +
          pt.supports.map((s) => s.course).join(" ")
        ).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.points, step2Filter, step2Req, step2Search]);

  const mappings = useMemo(() => inspectMappings(state), [state]);
  const unmapped = mappings.filter((row) => !row.valid);
  const needReview = unmapped.length;
  const equalCount = mappings.filter(
    (row) => row.support.equalObjFallback && row.valid,
  ).length;

  const syllabusCount = state.courses.filter(
    (c) => c.syllabusTargets?.length,
  ).length;
  const pending = batchItems.filter((i) => !i.saved).length;
  // 旧版本曾给带权重的培养方案追加申请书解析标记，按原文件名纠正。
  const sourceName = state.source.replace(/（认证申请书表格结构化解析）$/u, "");
  const isApplicationFormSource =
    /申请书/u.test(state.source) &&
    (!/培养方案/u.test(sourceName) || /申请书/u.test(sourceName)) &&
    (submittedCount > 0 ||
      batchItems.some((item) => item.localId.startsWith("appform-")));
  const descriptions = [
    state.requirements.length +
      " 项毕业要求 · " +
      state.points.length +
      " 个指标点",
    "已关联 " + syllabusCount + " / " + state.courses.length + " 门",
    pending
      ? pending + " 门待保存"
      : submittedCount + " / " + state.courses.length + " 门已报送",
    anomalousPointsCount + " 个权重异常 · " + needReview + " 条映射待核对",
    readyPointsCount + " / " + report.points.length + " 个指标点已计算",
  ];
  const prepared = preparation(state, cycle, needReview);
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
    unsaved: pending,
    weights: anomalousPointsCount,
    mapping: needReview,
    sources: sourceProblems.length,
  });
  const { done, issue } = progress;
  const steps = ([1, 2, 3, 4, 5] as const).map((num, i) => {
    const outcome = outcomes[i];
    const status: string = done[i]
      ? "complete"
      : num >= 4 && (issue || progress.returned)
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
        "集中审核",
        "达成预览与报告",
      ][i],
      code: "0" + num,
      status,
      desc:
        outcome?.phase === "reading" || outcome?.phase === "saving"
          ? outcome.detail
          : descriptions[i],
      badgeLabel:
        num === 4
          ? progress.reviewLabel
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
  async function submitForReview() {
    if (!progress.canSubmit || confirming || uploadBusy) return;
    setConfirming(true);
    try {
      if (
        await adminConfirm({
          title: progress.returned ? "重新提交培养方案审核" : "提交培养方案审核",
          message: `请确认「${state.name} · ${cycle.name} · ${state.version}」的大纲差异、课程权重、目标映射及达标阈值（${state.threshold}）均已核对。提交后由院级管理员审核，审核通过后方案生效。`,
          confirmLabel: "确认送审",
          cancelLabel: "继续核对",
          focusCancel: true,
        })
      )
        await onFinalizePlan(
          "lock",
          step === 5 ? "达成预览核对后提交培养方案" : "集中审核后提交培养方案",
        );
    } finally {
      setConfirming(false);
    }
  }
  function resolveIssue() {
    if (!issue) return;
    switch (issue.target) {
      case "reports":
        selectStep(3);
        break;
      case "source":
        onNavigate("courses", { fromStep: step });
        break;
      case "plan":
        selectStep(1);
        break;
      default:
        setStep4Tab(issue.target === "weights" ? "weight" : issue.target);
        selectStep(4);
    }
  }
  const statusTitle = step === 4 ? progress.reviewLabel : progress.resultLabel;
  const nextMessage = (progress.approved || progress.locked) && !issue
    ? flow.stage + "。支撑课程已复核 " + flow.fraction + " 门。"
    : progress.locked
    ? "当前批次已锁定，可查看报告和达成明细。"
    : issue
      ? issue.message
      : progress.pending
        ? "培养方案已提交，等待学院审核。审核通过后由学院复核课程，无需重复报送。"
        : progress.ready
          ? "请核对报告并在全部课程复核通过后提交终审。"
          : progress.returned
            ? "请根据退回意见完成修订，核对后重新提交院级审核。"
            : progress.canSubmit
              ? `${submittedCount} 门课程已报送，${readyPointsCount} 个指标点和 ${report.requirements.length} 项毕业要求已完成试算。请核对后提交院级审核。`
              : "请刷新数据，核对方案审批状态及正式成绩来源。";
  const reviewAction = (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-xs " +
        (issue || progress.returned
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : progress.ready
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : "border-sky-200 bg-sky-50 text-sky-900")
      }
    >
      <div role="status" className="min-w-0 flex-1 basis-64">
        <strong className="text-sm">{statusTitle}</strong>
        <p className="mt-1 leading-5">{nextMessage}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {progress.locked || (progress.ready && !issue) ? (
          <button
            type="button"
            className={btn}
            onClick={() => onNavigate("improvement", { fromStep: step })}
          >
            查看评价报告
          </button>
        ) : issue ? (
          <button
            type="button"
            className={btn}
            disabled={uploadBusy}
            onClick={resolveIssue}
          >
            {issue.label} →
          </button>
        ) : progress.canSubmit ? (
          <>
            {step === 5 && (
              <button
                type="button"
                className={btn}
                disabled={uploadBusy || confirming}
                onClick={() => selectStep(4)}
              >
                返回集中审核
              </button>
            )}
            <button
              type="button"
              className={primaryBtn}
              disabled={uploadBusy || confirming}
              onClick={() => void submitForReview()}
            >
              {progress.returned ? "重新提交培养方案审核" : "提交培养方案审核"}
            </button>
          </>
        ) : (
          <>
            {onRefreshResults && (
              <button
                type="button"
                className={btn}
                disabled={busy}
                onClick={() =>
                  void onRefreshResults(new AbortController().signal)
                }
              >
                <RefreshCw className="size-3.5" />
                刷新审核状态
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
  const selectedCourseObj =
    state.courses.find((c) => c.name === activeCourse) ?? state.courses[0];

  return (
    <div className="space-y-5">
      {/* 统一审核锁定与阻塞定位提示条（明确告知卡点与一键撤回/跳转） */}
      <ApprovalLockBanner
        state={state}
        cycle={cycle}
        roleView="major"
        busy={busy}
        onWithdrawPlan={() =>
          onFinalizePlan("unlock", "在 AI 评价向导中撤回送审以修订培养方案")
        }
        onNavigate={(section) =>
          section === "wizard" ? selectStep(4) : onNavigate(section)
        }
      />

      {/* 顶部可视化 AI 评价进度总览条 */}
      <div className="relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-sky-50/80 to-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                <Sparkles className="size-3" />
                AI 分布式评价流程
              </span>
              <span className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                {state.name} · {state.version} · {cycle.name}
              </span>
              <span
                className={
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                  planBadgeClass(statusLabel)
                }
              >
                {statusLabel}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              来源文档：
              <strong className="text-slate-800">{state.source}</strong>
            </p>
          </div>
          <div className="grid w-full gap-3 sm:grid-cols-2 xl:w-[460px]">
            {[
              {
                name: "数据准备",
                value: progress.dataPercent,
                detail: `已完成 ${progress.preparedCount}/3 项 · 课程 ${submittedCount}/${state.courses.length}`,
                color: "bg-sky-600",
              },
              {
                name: "审批流程",
                value: progress.approvalPercent,
                detail: `已完成 ${flow.completed}/4 项 · ${flow.stage}`,
                color: "bg-indigo-600",
              },
            ].map(({ name, value, detail, color }) => (
              <div
                key={name}
                className="min-w-0 rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700">
                  {name}
                  <strong className="text-lg tabular-nums">{value}%</strong>
                </div>
                <div
                  role="progressbar"
                  aria-label={name}
                  aria-valuenow={value}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="my-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100"
                >
                  <div
                    className={
                      color + " h-full rounded-full transition-[width]"
                    }
                    style={{ width: value + "%" }}
                  />
                </div>
                <div className="text-[11px] text-slate-500">{detail}</div>
              </div>
            ))}
          </div>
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
                disabled={uploadBusy}
                onClick={() => selectStep(s.num)}
                className={
                  "group flex flex-col gap-2 rounded-xl border-[1.5px] p-3.5 text-left transition-all duration-200 " +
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
                <div className="flex items-center gap-2.5">
                  <span
                    className={
                      "flex size-8 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold transition-transform group-hover:scale-105 " +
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
                      <span className="text-[11px] font-bold text-slate-400 tabular-nums">
                        {s.code}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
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
                <div className="truncate text-xs text-slate-500" title={s.desc}>
                  {s.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {keepResults && (step === 1 || step === 2 || step === 3) && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {cycle.name} ·
          重新上传培养方案或教学大纲会保留已保存的成绩，修改后需重新核对目标映射。
          {!!cycle.retainedResults?.length && (
            <details className="mt-2">
              <summary className="cursor-pointer font-medium">
                查看未关联的 {cycle.retainedResults.length}{" "}
                门原成绩（暂不参与计算）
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
          )}
        </div>
      )}
      {/* ==================== 步骤 1：拖拽上传培养方案 + AI 解析 + 异常定位 ==================== */}
      {step === 1 && (
        <section
          key="step-1"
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
              planStatus ??
              (hasPlanFile
                ? { phase: "saved", repeat: false, detail: state.source }
                : null)
            }
          />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!locked && !parsingPlan) setDraggingPlan(true);
            }}
            onDragLeave={() => setDraggingPlan(false)}
            onDrop={handlePlanDrop}
            className={
              "rounded-2xl border-2 border-dashed p-7 text-center transition-all duration-200 " +
              (draggingPlan
                ? "scale-[1.01] border-indigo-500 bg-indigo-50/70 shadow-inner"
                : "border-sky-200 bg-gradient-to-b from-sky-50/50 to-white hover:border-indigo-300")
            }
          >
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-100 to-sky-100 text-indigo-700 shadow-xs">
              <UploadCloud className="size-6" />
            </div>
            <p className="text-sm font-bold text-slate-900">
              {draggingPlan
                ? "松开鼠标即可开始 AI 解析人才培养方案"
                : "将人才培养方案（PDF / DOCX）拖放到此处，或点击下方按钮上传"}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <label
                className={
                  primaryBtn +
                  (locked || parsingPlan || busy
                    ? " cursor-not-allowed opacity-40"
                    : " cursor-pointer")
                }
                title={
                  locked
                    ? "当前批次已送审院级终审、发布或归档，已锁定只读"
                    : "上传或替换当前培养方案并重新执行 AI 解析"
                }
              >
                {planRepeat ? (
                  <RefreshCw className="size-4" />
                ) : (
                  <FileUp className="size-4" />
                )}
                {parsingPlan
                  ? planStatus?.phase === "saving"
                    ? "保存中…"
                    : planStatus?.repeat
                      ? "重新上传中…"
                      : "上传中…"
                  : planRepeat
                    ? "重新上传培养方案"
                    : "选择培养方案"}
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  hidden
                  disabled={locked || parsingPlan || busy}
                  onChange={handlePlanInputChange}
                />
              </label>
              {parsingPlan && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => planAbortRef.current?.abort()}
                >
                  <X className="size-3.5" />
                  取消本次识别
                </button>
              )}
            </div>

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
          </div>

          {planError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {planError}
            </div>
          )}

          {planDiagnosticNote && (
            <p className="text-xs text-amber-800">{planDiagnosticNote}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              达标阈值 {state.threshold}　·　
              {liveStep1Issues.length
                ? "异常项将在第四步集中审核"
                : "权重合计正常"}
            </span>
            <button
              className={primaryBtn}
              disabled={uploadBusy}
              onClick={() => selectStep(2)}
            >
              下一步 · 上传教学大纲 →
            </button>
          </div>
        </section>
      )}
      <div hidden={step !== 2}>
        <SyllabusStep
          key={state.source + ":" + planRevision}
          status={syllabusStatus}
          onStatus={(status) => {
            if (status?.phase === "reading") clearNotice();
            setSyllabusStatus(status);
          }}
          plan={state}
          busy={busy}
          locked={locked || state.confirmed || isPlanPending}
          save={async (items) => {
            const ok = await onSaveSyllabi(items);
            if (ok) {
              resetReportFeedback();
              setBatchItems((prev) => prev.filter((i) => !i.saved));
            }
            return ok;
          }}
          next={() => selectStep(3)}
        />
      </div>
      {step === 3 && (
        <div key="step-3" className="wizard-panel-enter space-y-4">
          <section className={card + " space-y-4"}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  上传课程质量报告
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  上传汇总表或多份报告，按毕业要求和指标点查看 OBJ 达成值。
                </p>
              </div>
              <span
                className={
                  "rounded-full px-3 py-1 text-xs font-semibold " +
                  (isApplicationFormSource
                    ? "bg-emerald-50 text-emerald-800"
                    : "bg-sky-50 text-sky-800")
                }
              >
                {isApplicationFormSource
                  ? `免重传模式 · 已入库 ${submittedCount} / ${state.courses.length} 门`
                  : `已报送 ${submittedCount} / ${state.courses.length} 门`}
              </span>
            </div>
            <UploadFeedback
              status={
                reportStatus ??
                (allSubmitted && !pending
                  ? {
                      phase: "saved",
                      repeat: false,
                      detail: "已保存 " + submittedCount + " 门课程报告。",
                    }
                  : null)
              }
            >
              {reportStatus?.phase === "saved" && (
                <button
                  type="button"
                  className={btn}
                  disabled={uploadBusy}
                  onClick={() => selectStep(4)}
                >
                  前往集中审核 →
                </button>
              )}
            </UploadFeedback>
            {isApplicationFormSource && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-sky-50/60 to-white px-5 py-4 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-900">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                    {pending
                      ? "已识别 " + pending + " 门课程，待核对并保存"
                      : "申请书已关联，已报送 " + submittedCount + " 门课程"}
                  </div>
                  <p className="text-emerald-800/90">
                    可重新上传需要更新的课程报告，核对后保存。
                  </p>
                  <p className="text-[11.5px] text-slate-600">
                    说明：若需用单独的课程质量报告或新版汇总表替换某几门课的得分，点击右侧{" "}
                    <strong className="text-emerald-800">
                      「覆盖 / 补传报告」
                    </strong>{" "}
                    即可按课覆盖，不影响其余已提取课程。
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={locked || busy}
                    onClick={() => setOverrideModalOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-800 transition hover:border-emerald-400 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <FileUp className="size-3.5" />
                    覆盖 / 补传报告
                  </button>
                  {!batchParsing && batchItems.some((i) => !i.saved) && (
                    <button
                      type="button"
                      disabled={locked || savingBatch || busy}
                      onClick={() => void saveAllBatchItems()}
                      className={primaryBtn}
                    >
                      <Save className="size-3.5" />
                      {savingBatch
                        ? "正在批量入库…"
                        : `一键入库全部 ${batchItems.filter((i) => !i.saved).length} 门课程`}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 多文件拖拽批量上传区：培养方案模式直接展示；申请书模式收口进「覆盖 / 补传报告」弹窗 */}
            {isApplicationFormSource ? (
              <AdminModal
                open={overrideModalOpen}
                onClose={() => {
                  if (!batchParsing) setOverrideModalOpen(false);
                }}
                title="覆盖 / 补传课程质量报告"
                description="仅覆盖上传文件中识别到的对应课程 OBJ 得分，其余已提取课程保持不变"
                size="lg"
                busy={batchParsing}
                footer={
                  <button
                    type="button"
                    disabled={batchParsing}
                    onClick={() => setOverrideModalOpen(false)}
                    className={btn}
                  >
                    取消
                  </button>
                }
              >
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!locked && !batchParsing) setDraggingReports(true);
                  }}
                  onDragLeave={() => setDraggingReports(false)}
                  onDrop={handleBatchDrop}
                  className={
                    "rounded-2xl border-2 border-dashed p-7 text-center transition-all duration-200 " +
                    (draggingReports
                      ? "scale-[1.01] border-indigo-500 bg-indigo-50/70"
                      : "border-sky-200 bg-gradient-to-b from-sky-50/50 to-white hover:border-indigo-300")
                  }
                >
                  <UploadCloud className="mx-auto mb-2 size-9 text-indigo-600" />
                  <p className="text-sm font-bold text-slate-900">
                    {draggingReports
                      ? "松开即可开始识别并按课覆盖"
                      : "拖入新课程质量报告或重新上传原申请书"}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    支持单份汇总报告或多份单课报告，系统自动匹配并覆盖对应课程的
                    OBJ 得分
                  </p>
                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                      Excel / CSV 汇总表
                    </span>
                    <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                      PDF / Word (.doc / .docx)
                    </span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                      按课程智能覆盖合并
                    </span>
                  </div>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <label
                      className={
                        primaryBtn +
                        (locked || batchParsing || busy
                          ? " cursor-not-allowed opacity-40"
                          : " cursor-pointer")
                      }
                    >
                      <FileUp className="size-3.5" />
                      {batchParsing ? "重新上传中…" : "重新上传课程质量报告"}
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                        hidden
                        disabled={locked || batchParsing || busy}
                        onChange={(e) => handleBatchInputChange(e, "merge")}
                      />
                    </label>
                    {batchParsing && (
                      <button
                        type="button"
                        className={btn}
                        onClick={() => batchAbortRef.current?.abort()}
                      >
                        <X className="size-3.5" />
                        取消识别
                      </button>
                    )}
                  </div>
                  {batchParsing && batchPercent > 0 && (
                    <div className="mx-auto mt-4 max-w-md text-left">
                      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-indigo-800">
                        <span className="min-w-0 flex-1 truncate">
                          {batchStageText}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {Math.round(batchPercent)}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="ai-progress-shimmer h-full rounded-full transition-[width] duration-150"
                          style={{ width: `${batchPercent}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </AdminModal>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!locked && !batchParsing) setDraggingReports(true);
                }}
                onDragLeave={() => setDraggingReports(false)}
                onDrop={handleBatchDrop}
                className={
                  "rounded-2xl border-2 border-dashed p-6 text-center transition-all duration-200 " +
                  (draggingReports
                    ? "scale-[1.01] border-indigo-500 bg-indigo-50/70"
                    : "border-sky-200 bg-gradient-to-b from-sky-50/40 to-white hover:border-indigo-300")
                }
              >
                <UploadCloud className="mx-auto mb-2 size-8 text-indigo-600" />
                <p className="text-sm font-bold text-slate-900">
                  {draggingReports
                    ? "松开即可开始 AI 实时识别汇总报告中的全部课程 OBJ"
                    : state.courses.length > 0
                      ? `拖入 1 份汇总课程报告（含全部 ${state.courses.length} 门课程），或一次性多选多份单课报告`
                      : "拖入 1 份汇总课程报告，或一次性多选多份单课报告"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  按教学大纲匹配 OBJ 得分，按毕业要求和指标点汇总。
                </p>
                <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                    Excel / CSV 汇总表
                  </span>
                  <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                    PDF / Word (.doc / .docx)
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    单次合并秒级入库
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap justify-center gap-2.5">
                  <label
                    className={
                      primaryBtn +
                      (locked || batchParsing || busy
                        ? " cursor-not-allowed opacity-40"
                        : " cursor-pointer")
                    }
                    title={
                      locked
                        ? "当前批次已送审、发布或归档，暂不可上传"
                        : pending
                          ? "替换待保存列表，已保存成绩不会自动改变"
                          : "选择报告，核对后保存"
                    }
                  >
                    <FileUp className="size-4" />
                    {batchParsing
                      ? reportStatus?.repeat
                        ? "重新上传中…"
                        : "上传中…"
                      : hasReports
                        ? "重新上传课程质量报告"
                        : "上传汇总报告 / 批量选择课程质量报告"}
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                      hidden
                      disabled={locked || batchParsing || busy}
                      onChange={(e) => handleBatchInputChange(e, "replace")}
                    />
                  </label>
                  {pending > 0 && !batchParsing && (
                    <label
                      className={
                        btn +
                        (locked || busy
                          ? " cursor-not-allowed opacity-40"
                          : " cursor-pointer")
                      }
                      title="保留待保存列表，合并其他报告"
                    >
                      <FileUp className="size-3.5" />
                      追加上传报告
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                        hidden
                        disabled={locked || batchParsing || busy}
                        onChange={(e) => handleBatchInputChange(e, "merge")}
                      />
                    </label>
                  )}
                  {batchParsing && (
                    <button
                      type="button"
                      className={btn}
                      onClick={() => batchAbortRef.current?.abort()}
                    >
                      <X className="size-3.5" />
                      取消本次识别
                    </button>
                  )}
                </div>
                {batchParsing && batchPercent > 0 && (
                  <div className="mx-auto mt-4 max-w-xl text-left">
                    <div className="flex items-center justify-between gap-3 text-xs font-semibold text-indigo-800">
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={batchStageText}
                      >
                        {batchStageText}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {Math.round(batchPercent)}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-slate-200/90">
                      <div
                        className="ai-progress-shimmer h-full rounded-full transition-[width] duration-150 ease-linear"
                        style={{ width: `${batchPercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {fileIssues && (
              <div
                role="alert"
                className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900"
              >
                {fileIssues}
              </div>
            )}
            {batchError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {batchError}
              </div>
            )}

            {!batchParsing && conflicts.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <details>
                  <summary className="cursor-pointer font-semibold">
                    {conflicts.length} 门已有成绩不同 · 查看新旧成绩与目标变化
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
                  保留旧成绩会跳过已有记录并移除对应的上传草稿。使用新报告需再次确认，目标变更时将按大纲重新匹配。
                </p>
                <button
                  className={btn}
                  disabled={
                    locked ||
                    busy ||
                    savingBatch ||
                    batchParsing ||
                    !batchItems.some(
                      (i) =>
                        !i.saved &&
                        !cycle.scores[i.matchedCourse] &&
                        !cycle.submitted[i.matchedCourse] &&
                        !cycle.bindings?.[i.matchedCourse],
                    )
                  }
                  onClick={() => void saveAllBatchItems(true)}
                >
                  保留已有成绩，仅补录缺失课程
                </button>
              </div>
            )}
            {!batchParsing && pending > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {pending} 门待保存 ·{" "}
                  {batchItems.filter((i) => !i.matchedCourse).length} 份未匹配
                </span>
                <button
                  className={primaryBtn}
                  disabled={locked || busy || savingBatch || batchParsing}
                  onClick={() => void saveAllBatchItems()}
                >
                  {savingBatch
                    ? "保存中…"
                    : conflicts.length
                      ? "使用新报告，核对并保存"
                      : "保存报告数据"}
                </button>
              </div>
            )}
            {/* 批量解析结果核对与审核区（直接展示，无冗余嵌套折叠） */}
            {!batchParsing && batchItems.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      汇总解析结果核对与审核（共识别 {batchItems.length} 门课程
                      · 已保存 {batchItems.filter((i) => i.saved).length} 门）
                    </h3>
                    <p className="text-xs text-slate-500">
                      可搜索筛选课程、核对匹配的支撑课程、微调各 OBJ
                      达成度分值与 α 比例，支持逐门保存或一键批量保存。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={batchSearch}
                      onChange={(e) => setBatchSearch(e.target.value)}
                      placeholder="搜索已识别课程…"
                      className="w-44 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={savingBatch || batchParsing}
                      onClick={() => {
                        setBatchItems([]);
                        resetReportFeedback();
                        clearNotice();
                      }}
                      className={btn}
                    >
                      <Trash2 className="size-3.5" />
                      清空列表
                    </button>
                    {!isApplicationFormSource && (
                      <button
                        type="button"
                        disabled={
                          locked ||
                          savingBatch ||
                          busy ||
                          batchItems.every((i) => i.saved)
                        }
                        onClick={() => void saveAllBatchItems()}
                        className={primaryBtn}
                      >
                        <Save className="size-3.5" />
                        {savingBatch
                          ? "正在批量保存…"
                          : "一键批量保存全部已核对课程"}
                      </button>
                    )}
                  </div>
                </div>

                <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
                  {batchItems
                    .filter(
                      (it) =>
                        !batchSearch.trim() ||
                        (it.matchedCourse + it.detectedCourseName + it.fileName)
                          .toLowerCase()
                          .includes(batchSearch.trim().toLowerCase()),
                    )
                    .map((item) => {
                      const alphaSum = item.objectives.reduce(
                        (s, o) => s + o.alpha,
                        0,
                      );
                      const alphaOk =
                        alphaSum === 0 || Math.abs(alphaSum - 1) <= 1e-6;
                      const courseTotal = item.objectives.reduce(
                        (s, o) => s + o.alpha * o.score,
                        0,
                      );
                      const duplicateCount = item.matchedCourse
                        ? batchItems.filter(
                            (x) =>
                              !x.saved &&
                              x.matchedCourse === item.matchedCourse,
                          ).length
                        : 0;
                      const isUnmatched = !item.matchedCourse;
                      const isDuplicate = !item.saved && duplicateCount > 1;
                      return (
                        <div
                          key={item.localId}
                          className={
                            "rounded-xl border bg-white p-3.5 text-xs " +
                            (item.saved
                              ? "border-emerald-200 bg-emerald-50/30"
                              : isUnmatched || isDuplicate || !alphaOk
                                ? "border-rose-300 bg-rose-50/20"
                                : "border-slate-200")
                          }
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <FileText className="size-4 text-indigo-600" />
                              <strong className="text-slate-900">
                                {item.detectedCourseName || item.fileName}
                              </strong>
                              <span className="text-[11px] text-slate-400">
                                （{item.fileName}）→ 匹配课程：
                              </span>
                              <select
                                disabled={item.saved}
                                value={item.matchedCourse}
                                onChange={(e) =>
                                  setBatchItems((prev) =>
                                    prev.map((x) =>
                                      x.localId === item.localId
                                        ? {
                                            ...x,
                                            matchedCourse: e.target.value,
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className={
                                  "rounded-lg border px-2 py-1 text-xs font-semibold " +
                                  (isUnmatched || isDuplicate
                                    ? "border-rose-300 bg-rose-50 text-rose-800"
                                    : "border-slate-200 bg-slate-50 text-slate-800")
                                }
                              >
                                <option value="">
                                  — 未自动匹配，请手动选择支撑课程 —
                                </option>
                                {state.courses.map((c) => (
                                  <option key={c.name} value={c.name}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              {item.matchedCourse &&
                                item.detectedCourseName &&
                                item.matchedCourse !==
                                  item.detectedCourseName && (
                                  <span className="text-xs text-slate-500">
                                    课程名称有差异，仅作提示
                                  </span>
                                )}
                              {isDuplicate && (
                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                                  结果不一致，请核对
                                </span>
                              )}
                              {isDuplicate && (
                                <button
                                  type="button"
                                  disabled={busy || savingBatch}
                                  className={btn}
                                  onClick={() => {
                                    setBatchItems((prev) =>
                                      prev.filter(
                                        (x) =>
                                          x.saved ||
                                          x.localId === item.localId ||
                                          x.matchedCourse !==
                                            item.matchedCourse,
                                      ),
                                    );
                                    setBatchError("");
                                  }}
                                >
                                  保留这条
                                </button>
                              )}
                              {!item.saved && differsFromSaved(item) && (
                                <span className="text-xs font-bold text-amber-800">
                                  与已存成绩不同，可在上方批量核对
                                </span>
                              )}
                              {item.saved && (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                                  ✓ 已保存入库
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sky-800 tabular-nums">
                                {alphaSum === 0
                                  ? "未提供比例"
                                  : "报告参考值 " + courseTotal.toFixed(4)}{" "}
                                · 仅保存得分，指标权重另行核定
                              </span>
                              {!item.saved && (
                                <button
                                  type="button"
                                  disabled={
                                    locked ||
                                    isUnmatched ||
                                    isDuplicate ||
                                    !alphaOk ||
                                    busy ||
                                    savingBatch
                                  }
                                  onClick={() => void saveSingleBatchItem(item)}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                                >
                                  审核并保存
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="移除该条"
                                disabled={uploadBusy}
                                onClick={() => {
                                  if (!item.saved && pending === 1)
                                    resetReportFeedback();
                                  setBatchItems((prev) =>
                                    prev.filter(
                                      (x) => x.localId !== item.localId,
                                    ),
                                  );
                                }}
                                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {item.objectives.map((obj, oi) => (
                              <div
                                key={oi}
                                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1"
                              >
                                <span className="font-mono font-bold text-indigo-700">
                                  {obj.id}
                                </span>
                                <span>α=</span>
                                <input
                                  type="number"
                                  step="0.05"
                                  min="0"
                                  max="1"
                                  disabled={item.saved}
                                  value={obj.alpha}
                                  onChange={(e) => {
                                    const v = Number(e.target.value) || 0;
                                    setBatchItems((prev) =>
                                      prev.map((x) =>
                                        x.localId === item.localId
                                          ? {
                                              ...x,
                                              objectives: x.objectives.map(
                                                (o, idx) =>
                                                  idx === oi
                                                    ? { ...o, alpha: v }
                                                    : o,
                                              ),
                                            }
                                          : x,
                                      ),
                                    );
                                  }}
                                  className="w-14 rounded border border-slate-200 bg-white px-1.5 py-0.5 tabular-nums"
                                />
                                <span>A=</span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="1"
                                  disabled={item.saved}
                                  value={obj.score}
                                  onChange={(e) => {
                                    const v = Number(e.target.value) || 0;
                                    setBatchItems((prev) =>
                                      prev.map((x) =>
                                        x.localId === item.localId
                                          ? {
                                              ...x,
                                              objectives: x.objectives.map(
                                                (o, idx) =>
                                                  idx === oi
                                                    ? { ...o, score: v }
                                                    : o,
                                              ),
                                            }
                                          : x,
                                      ),
                                    );
                                  }}
                                  className="w-16 rounded border border-slate-200 bg-white px-1.5 py-0.5 tabular-nums"
                                />
                              </div>
                            ))}
                            {!alphaOk && (
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-rose-600">
                                  α 合计 {Number(alphaSum.toFixed(4))} ≠ 1.00
                                </span>
                                {!item.saved && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      fixBatchItemAlphaSum(item.localId)
                                    }
                                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                  >
                                    配平至 1.00
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
            {waitingSource > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                已绑定的 {waitingSource} 门课程待同步正式成绩，请核对数据来源。
              </p>
            )}
            {allSubmitted && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="size-4 text-emerald-600" />
                全部 {state.courses.length}{" "}
                门支撑课程均已报送入库，可继续单课微调或前往第四步集中审核。
              </div>
            )}
          </section>

          {/* 方案 1：支撑课程报送与单课补录（左右分栏固定屏高，替代长折叠条与下拉选课） */}
          <section className={card + " space-y-3.5"}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  支撑课程报送清单与单课补录
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  左侧按状态筛选并点选课程，右侧直接录入或微调 OBJ
                  达成度（指标点复核统一在步骤 4 集中审核，不再重复展示）。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  {(
                    [
                      ["all", `全部 (${state.courses.length})`],
                      ["missing", `待补报 (${missingCourses.length})`],
                      ["done", `已报送 (${submittedCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStep3CourseFilter(key)}
                      className={
                        "rounded-md px-2.5 py-1 font-medium transition " +
                        (step3CourseFilter === key
                          ? "bg-white text-sky-700 shadow-sm"
                          : "text-slate-600 hover:text-slate-900")
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={step3CourseSearch}
                    onChange={(e) => setStep3CourseSearch(e.target.value)}
                    placeholder="搜索课程名…"
                    className="w-44 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-sky-500"
                  />
                </div>
              </div>
            </div>

            <div className="grid overflow-hidden rounded-xl border border-slate-200 bg-white md:h-[480px] md:grid-cols-[270px_1fr]">
              {/* 左侧固定高度可滚动课程清单 */}
              <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto border-b border-slate-200 bg-slate-50/60 md:max-h-none md:border-r md:border-b-0">
                {state.courses
                  .filter((c) => {
                    const isSubmitted = Boolean(cycle.submitted[c.name]);
                    const isBound = Boolean(cycle.bindings?.[c.name]);
                    if (step3CourseFilter === "missing")
                      return !isSubmitted && !isBound;
                    if (step3CourseFilter === "done") return isSubmitted;
                    return true;
                  })
                  .filter(
                    (c) =>
                      !step3CourseSearch.trim() ||
                      c.name
                        .toLowerCase()
                        .includes(step3CourseSearch.trim().toLowerCase()),
                  )
                  .map((c) => {
                    const isSubmitted = Boolean(cycle.submitted[c.name]);
                    const isBound = Boolean(cycle.bindings?.[c.name]);
                    const active = selectedCourseObj?.name === c.name;
                    const cat = inferCourseCategory(c.name, c.category);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setActiveCourse(c.name)}
                        className={
                          "flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition " +
                          (active
                            ? "bg-sky-50 font-semibold text-sky-900"
                            : "text-slate-700 hover:bg-white")
                        }
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={
                              "shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold " +
                              (cat === "PUBLIC"
                                ? "bg-slate-200/70 text-slate-600"
                                : "bg-sky-100/80 text-sky-800")
                            }
                          >
                            {cat === "PUBLIC" ? "外院" : "本院"}
                          </span>
                          <span className="truncate">{c.name}</span>
                        </div>
                        <span
                          className={
                            "shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium " +
                            (isSubmitted
                              ? "bg-emerald-50 text-emerald-700"
                              : isBound
                                ? "bg-sky-50 text-sky-700"
                                : "bg-amber-100/80 text-amber-800")
                          }
                        >
                          {isSubmitted ? "已报" : isBound ? "待同步" : "待补"}
                        </span>
                      </button>
                    );
                  })}
              </div>

              {/* 右侧独立滚动单课 OBJ 编辑器 */}
              <div className="overflow-y-auto p-4">
                {selectedCourseObj ? (
                  <CourseReportObjPanel
                    key={selectedCourseObj.name + cycle.id}
                    course={selectedCourseObj}
                    state={state}
                    cycle={cycle}
                    disabled={locked}
                    busy={busy}
                    onSaveCourseObj={onSaveCourseObj}
                  />
                ) : (
                  <div className="py-12 text-center text-xs text-slate-400">
                    请在左侧选择一门课程进行编辑
                  </div>
                )}
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              顶部 01–05 步骤卡片支持随时返回核对前序步骤
            </span>
            <button
              type="button"
              className={primaryBtn}
              disabled={uploadBusy}
              onClick={() => selectStep(4)}
            >
              下一步 · 集中审核 →
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <section
          key="step-4"
          className={card + " wizard-panel-enter space-y-4"}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                集中审核（{state.version}）
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                核对课程权重、目标映射与成绩。达标阈值 {state.threshold}
                ，同一指标点的课程权重合计应为 100%。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btn}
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
                onClick={() => onNavigate("points", { fromStep: 4 })}
              >
                完整指标点管理
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          {renderApproval(false)}
          {flow.approved && !issue ? (
            <button type="button" className={btn} onClick={()=>selectStep(5)}>
              {flow.canSubmit ? "核对报告并提交终审" : "查看报告与审批进度"} →
            </button>
          ) : reviewAction}
          {/* 方案 1：顶部三合一审核 Tab（彻底消除步骤 4 内多层折叠下拉条） */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
              {(
                [
                  [
                    "indicator",
                    "指标点得分复核",
                    `${readyPointsCount}/${report.points.length}`,
                  ],
                  [
                    "mapping",
                    "OBJ 映射核对",
                    needReview > 0 ? `${needReview} 待补` : "✓",
                  ],
                  [
                    "weight",
                    "课程权重审核",
                    anomalousPointsCount > 0
                      ? `${anomalousPointsCount} 异常`
                      : "✓",
                  ],
                ] as const
              ).map(([key, label, badge]) => {
                const active = step4Tab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStep4Tab(key)}
                    className={
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition " +
                      (active
                        ? "bg-sky-600 text-white shadow-sm"
                        : "text-slate-600 hover:bg-white hover:text-slate-900")
                    }
                  >
                    <span>{label}</span>
                    <span
                      className={
                        "rounded-full px-1.5 py-0.5 text-[11px] tabular-nums " +
                        (active
                          ? "bg-white/20 text-white"
                          : key === "mapping" && needReview > 0
                            ? "bg-amber-100 text-amber-800"
                            : key === "weight" && anomalousPointsCount > 0
                              ? "bg-rose-100 text-rose-700"
                              : "bg-slate-200/80 text-slate-600")
                      }
                    >
                      {badge}
                    </span>
                  </button>
                );
              })}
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
            </div>
          </div>

          {showExtraTargets && extraTargets.length > 0 && (
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              {extraTargets.map((x, i) => (
                <p key={i}>{x}</p>
              ))}
            </div>
          )}

          {/* Tab 1：指标点得分复核（方案 1 左右分栏固定屏高） */}
          {step4Tab === "indicator" && (
            <IndicatorResults
              plan={state}
              report={report}
              items={[]}
              cycle={cycle}
            />
          )}

          {/* Tab 2：OBJ 映射核对 */}
          {step4Tab === "mapping" && (
            <div className="space-y-3">
              {!locked && !state.confirmed && mappings.length > 0 && (
                <GoalReview
                  rows={[
                    ...unmapped.filter((r) => r.course?.goals.length),
                    ...unmapped.filter((r) => !r.course?.goals.length),
                    ...mappings.filter((r) => r.valid),
                  ]}
                  scores={cycle.scores}
                  busy={busy}
                  save={onSaveMappings}
                />
              )}
              {!needReview && mappings.length > 0 && (
                <p
                  role="status"
                  className="rounded-xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
                >
                  {mappings.length} 条支撑已配置，其中 {equalCount}{" "}
                  条按课程内全部 OBJ 等权计算。
                  <button
                    type="button"
                    className="ml-2 font-semibold underline"
                    onClick={() => selectStep(5)}
                  >
                    查看达成结果 →
                  </button>
                </p>
              )}
              {needReview > 0 && (locked || state.confirmed) && (
                <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  仍有 {needReview}{" "}
                  条目标映射待核对，请在可编辑的方案草稿中处理。
                </p>
              )}
            </div>
          )}

          {/* Tab 3：课程权重审核 */}
          {step4Tab === "weight" && (
            <div className="space-y-4">
              {/* 步骤 4：0 权重专项诊断说明 + 一键均分初值 */}
              {state.points.length > 0 && zeroWeightPoints.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/85 px-4 py-3 text-xs text-amber-950">
                  <div className="min-w-0 flex-1">
                    <strong className="font-bold">
                      {zeroWeightPoints.length} 个指标点缺少定量课程权重
                    </strong>
                    <p className="mt-0.5 text-amber-900/90">
                      请按培养方案逐项核定。也可先按支撑课程数均分，再调整各门课程的比例。
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {onBatchEqualizeZeroWeights && (
                      <button
                        type="button"
                        disabled={busy || locked}
                        className={primaryBtn}
                        onClick={async () => {
                          const confirmed = await adminConfirm({
                            title: "一键为全部 0 权重观测点均分初值",
                            message: `系统将为当前 ${zeroWeightPoints.length} 个权重和为 0 的观测点按支撑课程数均分初值（合计严格等于 1.00），并清除其「待核对」标记，原始 0% 仍保留在审计追溯中。确认执行？`,
                            confirmLabel: "确认均分初值",
                            tone: "primary",
                          });
                          if (!confirmed) return;
                          await onBatchEqualizeZeroWeights(
                            `原文档未注明定量支撑权重，在步骤 4 人工确认按支撑课程数均分 ${zeroWeightPoints.length} 个观测点初值`,
                          );
                        }}
                      >
                        <Sparkles className="size-3.5" />
                        一键均分全部 {zeroWeightPoints.length} 个 0 权重观测点
                      </button>
                    )}
                    <button
                      type="button"
                      className={btn}
                      onClick={() => selectStep(1)}
                    >
                      <RefreshCw className="size-3.5" />
                      回步骤 1 替换方案
                    </button>
                  </div>
                </div>
              )}

              {/* 筛选与搜索控制栏 */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStep2Filter("ALL");
                      setStep2Req("ALL");
                      setFocusedPointId(null);
                    }}
                    className={
                      "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
                      (step2Filter === "ALL" && step2Req === "ALL"
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-slate-600 hover:bg-indigo-50")
                    }
                  >
                    全部 ({state.points.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep2Filter("ISSUE");
                      setStep2Req("ALL");
                    }}
                    className={
                      "rounded-lg px-2.5 py-1 text-xs font-semibold transition " +
                      (step2Filter === "ISSUE"
                        ? "bg-rose-600 text-white"
                        : "bg-white text-rose-700 hover:bg-rose-50")
                    }
                    title={
                      unresolvedSupportCount > 0
                        ? `${anomalousPointsCount} 个观测点存在权重异常或待核对支撑（共 ${unresolvedSupportCount} 处支撑待核对）`
                        : `${anomalousPointsCount} 个异常观测点`
                    }
                  >
                    仅看异常 ({anomalousPointsCount})
                  </button>
                  {state.requirements.map((_, idx) => {
                    const reqNo = idx + 1;
                    return (
                      <button
                        key={reqNo}
                        type="button"
                        onClick={() => {
                          setStep2Filter("ALL");
                          setStep2Req(reqNo);
                        }}
                        className={
                          "rounded-lg px-2 py-1 text-xs font-semibold transition " +
                          (step2Req === reqNo
                            ? "bg-sky-700 text-white"
                            : "bg-white text-slate-600 hover:bg-sky-50")
                        }
                      >
                        GR{reqNo}
                      </button>
                    );
                  })}
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={step2Search}
                    onChange={(e) => setStep2Search(e.target.value)}
                    placeholder="搜索观测点或课程…"
                    className="w-48 rounded-lg border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* 观测点可视化核对与行内编辑列表 */}
              <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
                {filteredStep2Points.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    当前筛选条件下无观测点。
                  </p>
                ) : (
                  filteredStep2Points.map((pt) => {
                    const sum = pt.supports.reduce(
                      (acc, s) => acc + s.weight,
                      0,
                    );
                    const bad = Math.abs(sum - 1) > 1e-6;
                    const focused = focusedPointId === pt.id;
                    const reqTitle =
                      state.requirements[Number(pt.id.split("-")[0]) - 1] ?? "";
                    return (
                      <div
                        key={pt.id}
                        className={
                          "rounded-xl border p-3.5 transition " +
                          (focused
                            ? "border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200"
                            : bad
                              ? "border-rose-200 bg-rose-50/30"
                              : "border-slate-200/90 bg-white hover:border-sky-200")
                        }
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-sky-100 px-2 py-0.5 font-mono text-xs font-bold text-sky-900">
                                {pt.id}
                              </span>
                              <span className="truncate text-xs font-semibold text-slate-600">
                                {reqTitle.split(/[：:]/)[0]}
                              </span>
                              <span
                                className={
                                  "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums " +
                                  (bad
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-emerald-100 text-emerald-800")
                                }
                              >
                                权重和 {sum.toFixed(2)} {bad ? "⚠" : "✓"}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs leading-5 text-slate-600">
                              {pt.description}
                            </p>
                            {/* 可视化分段权重占比条 + 课程权重胶囊 */}
                            <div className="mt-2 flex h-2 max-w-sm overflow-hidden rounded-full bg-slate-100">
                              {pt.supports.map((s, idx) => (
                                <span
                                  key={s.course}
                                  style={{
                                    width: `${Math.min(100, Math.round(s.weight * 100))}%`,
                                  }}
                                  className={
                                    [
                                      "bg-sky-600",
                                      "bg-indigo-500",
                                      "bg-teal-500",
                                      "bg-amber-500",
                                      "bg-violet-500",
                                    ][idx % 5]
                                  }
                                  title={`${s.course} ${Math.round(s.weight * 100)}%`}
                                />
                              ))}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {pt.supports.map((s) => (
                                <span
                                  key={s.course}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                                >
                                  <span>{s.course}</span>
                                  <strong className="text-sky-700 tabular-nums">
                                    {Math.round(s.weight * 100)}%
                                  </strong>
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <IncrementalPointEditor
                              point={pt}
                              busy={busy}
                              disabled={locked}
                              onSavePoint={onSavePoint}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3">
            <button className={primaryBtn} onClick={() => selectStep(5)}>
              {progress.pending
                ? "查看试算结果 →"
                : "下一步 · 达成预览与报告 →"}
            </button>
          </div>
        </section>
      )}
      {step === 5 && (
        <section
          key="step-5"
          className={card + " wizard-panel-enter space-y-5"}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                达成预览与报告 · {report.requirements.length} 项毕业要求达成度
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                各项取所属观测点的最低分。蓝色表示达标，橙色表示低于达标线{" "}
                {state.threshold.toFixed(2)}。
                {isTrial && !isFinalized && "方案尚未定版，当前为试算结果。"}
              </p>
            </div>
            <span
              className={
                "rounded-full px-3 py-1 text-xs font-bold " +
                (readyPointsCount > 0 &&
                readyPointsCount === report.points.length
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800")
              }
            >
              {readyPointsCount > 0 && readyPointsCount === report.points.length
                ? `全部 ${report.points.length} 观测点已出分`
                : `${readyPointsCount} / ${report.points.length} 观测点已出分`}
            </span>
          </div>

          {renderApproval(!issue && !uploadBusy)}
          {(!flow.approved || issue || flow.historical) && reviewAction}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs font-semibold text-slate-500">
                已报送支撑课程
              </div>
              <div className="mt-1 text-2xl font-extrabold text-sky-700 tabular-nums">
                {submittedCount} / {state.courses.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs font-semibold text-slate-500">
                方案审核状态
              </div>
              <div
                className={
                  "mt-1 text-xl font-extrabold " +
                  planBadgeClass(statusLabel, true)
                }
              >
                {statusLabel}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs font-semibold text-slate-500">
                最低毕业要求达成度
                {isTrial && (
                  <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-sky-800">
                    试算
                  </span>
                )}
              </div>
              <div
                className={
                  "mt-1 text-2xl font-extrabold tabular-nums " +
                  (minimum == null
                    ? "text-slate-400"
                    : minimum >= state.threshold
                      ? "text-emerald-700"
                      : "text-orange-600")
                }
              >
                {minimum !== null
                  ? minimum.toFixed(4)
                  : missingCourses.length
                    ? "待补报 " + missingCourses.length + " 门课程"
                    : "待核对观测点"}
              </div>
            </div>
          </div>

          {needReview > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4 text-xs text-amber-900">
              <span>
                课程目标映射已完成 {mappings.length - needReview} /{" "}
                {mappings.length} 条，剩余 {needReview} 条待核对。
              </span>
              <button
                type="button"
                className={btn}
                onClick={() => selectStep(4)}
              >
                核对目标映射 →
              </button>
            </div>
          )}
          {equalCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-50 p-4 text-xs text-sky-900">
              <span>
                共 {mappings.length} 条支撑，其中 {equalCount}{" "}
                条未指定目标映射，按课程内全部 OBJ
                的平均分计算。课程对观测点的支撑权重保持不变。
              </span>
              <button
                type="button"
                className={btn}
                onClick={() =>
                  onNavigate("points", { fromStep: 5, subTab: "alpha" })
                }
              >
                查看目标权重 →
              </button>
            </div>
          )}
          <RequirementResults
            report={report}
            threshold={state.threshold}
            missingCourses={missingCourses}
            busy={busy}
            onFillCourse={(name) => {
              setActiveCourse(name);
              selectStep(3);
            }}
          />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              className={btn}
              onClick={() => onNavigate("courses", { fromStep: 5 })}
            >
              前往「课程目标达成数据」
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => onNavigate("improvement", { fromStep: 5 })}
            >
              前往「毕业要求评价报告」
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => onNavigate("overview", { fromStep: 5 })}
            >
              打开「毕业要求达成度」完整图表 →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
