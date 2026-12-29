"use client";
import { previewMinimum, courseProgress } from "@/services/accreditation/helpers";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  FileCheck2,
  FileText,
  FileUp,
  Info,
  LocateFixed,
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
import { matchCourseName as matchNormalizedCourse } from "@/services/accreditation/helpers";
import { GoalReview, type SaveMappings } from "./goal-review";
import { RequirementComparison, type RestoreReference } from "./requirement-comparison";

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

function matchCourseName(
  detected: string,
  fileName: string,
  courseNames: string[],
): string {
  const clean = (s: string) =>
    s
      .replace(/\.(pdf|docx?|xlsx|xls|csv)$/iu, "")
      .replace(/[《》\s_\-（）()]/gu, "")
      .toLowerCase();
  const cDetected = clean(detected);
  const cFile = clean(fileName);
  const exact = matchNormalizedCourse(detected,courseNames).matched;
  if (exact) return exact;
  if(courseNames.filter(n=>clean(n)===cDetected).length>1)return "";
  const partial = courseNames.find((n) => {
    const cn = clean(n);
    return (
      cn.length >= 2 &&
      ((cDetected && (cDetected.includes(cn) || cn.includes(cDetected))) ||
        (cFile && (cFile.includes(cn) || cn.includes(cFile))))
    );
  });
  // 未匹配时不强行映射到第一门课，避免多门未匹配课程冲突报错，改为显式提示人工选择
  return partial ?? "";
}

export function AiEvaluationWizard({
  state,
  cycle,
  report,
  initialStep = 1,
  busy,
  onApplyParsedPlan,
  onSaveMappings,
  onRefreshComparison,
  onRestoreReference,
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
  initialStep?: 1 | 2 | 3 | 4;
  busy: boolean;
  onRefreshComparison?: (signal: AbortSignal) => Promise<void>;
  onRestoreReference?: RestoreReference;
  onSaveMappings: SaveMappings;
  onApplyParsedPlan: (parsed: {
    referenceReport?: Plan["referenceReport"];
    source: string;
    name?: string;
    version?: string;
    threshold?: number;
    requirements: string[];
    points: Plan["points"];
    courses: Plan["courses"];
  }) => Promise<boolean>;
  onBatchEqualizeZeroWeights?: (reason: string) => Promise<boolean>;
  onFinalizePlan: (mode: "lock" | "unlock", reason: string) => Promise<boolean>;
  onSavePoint: (
    pointId: string,
    supports: Array<{ course: string; weight: number }>,
    reason: string,
  ) => Promise<boolean>;
  onSaveCourseObj: (
    courseName: string,
    objectives: Array<{ id: string; name: string; alpha: number; score: number }>,
    reason: string,
  ) => Promise<boolean>;
  onSaveCourseObjBatch: (
    items: Array<{
      targetCourse: string;
      objectives: Array<{ id: string; name: string; alpha: number; score: number }>;
    }>,
    reason: string,
  ) => Promise<boolean>;
  onNavigate: (
    section: string,
    options?: { fromStep?: 1 | 2 | 3 | 4; subTab?: string },
  ) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialStep);
  const [guideCollapsed, setGuideCollapsed] = useState(false);
  const [completionBanner, setCompletionBanner] = useState<{
    title: string;
    description: string;
    nextStep?: 1 | 2 | 3 | 4;
    nextLabel?: string;
  } | null>(null);

  useEffect(() => {
    setStep(initialStep);
  }, [initialStep]);

  function selectStep(next: 1 | 2 | 3 | 4) {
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
  const [uploadedPlanFile, setUploadedPlanFile] = useState<{
    name: string;
    sizeLabel: string;
    at: string;
    usedAI: boolean;
  } | null>(null);
  const [parsedAnomalies, setParsedAnomalies] = useState<
    Array<{ pointId?: string; message: string }>
  >([]);
  const [planDiagnosticNote, setPlanDiagnosticNote] = useState("");
  const [documentMode, setDocumentMode] = useState<
    "plan" | "application_weighted" | "application_unweighted"
  >(() => (/认证申请书|申请书/u.test(state.source) ? "application_weighted" : "plan"));
  const [preloadedScoreCount, setPreloadedScoreCount] = useState(0);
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
  const [batchSearch, setBatchSearch] = useState("");
  const [savingBatch, setSavingBatch] = useState(false);
  const [activeCourse, setActiveCourse] = useState(state.courses[0]?.name ?? "");
  const [singleEditorOpen, setSingleEditorOpen] = useState(false);
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const batchAbortRef = useRef<AbortController | null>(null);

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
  const {received: submittedCount, waitingSource, complete: allSubmitted} = courseProgress(state, cycle);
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
    if (isPlanPending) {
      const confirmed = await adminConfirm({
        title: "当前培养方案正在院级审核中",
        message:
          "替换并重新上传培养方案将自动撤回当前院级待审核状态，恢复为草稿以便重新核对。确认继续替换？",
        confirmLabel: "确认撤回并替换",
        tone: "warning",
      });
      if (!confirmed) return;
    }

    setParsingPlan(true);
    setPlanError("");
    setParsedAnomalies([]);
    setPlanDiagnosticNote("");
    setPreloadedScoreCount(0);
    setPlanProgress(4);
    setPlanStageText(`正在上传《${file.name}》…`);

    const abortController = new AbortController();
    planAbortRef.current = abortController;
    const safetyTimer = window.setTimeout(() => abortController.abort(), 120_000);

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
        documentMode?: "plan" | "application_weighted" | "application_unweighted";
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

      if (state.referenceReport?.length && !(await adminConfirm({
        title: "替换当前方案的原文档？",
        message: finalData.referenceReport?.length
          ? "将改用新文档的表 6 进行核对。原记录保留在历史快照中。"
          : "新文档未识别到表 6，替换后当前方案将不再显示原对比。原记录保留在历史快照中。",
        confirmLabel: "确认替换",
        tone: "warning",
      }))) return;
      finished = true;
      setPlanProgress(100);
      setPlanStageText(
        `${finalData.usedAI ? "AI 解析与初审完成" : "结构提取完成"}：提取 ${finalData.requirements.length} 条毕业要求、${finalData.points.length} 个观测点、${finalData.courses.length} 门支撑课程。`,
      );
      setUploadedPlanFile({
        name: file.name,
        sizeLabel:
          file.size >= 1024 * 1024
            ? `${(file.size / 1024 / 1024).toFixed(2)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`,
        at: new Date().toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        usedAI: finalData.usedAI,
      });
      setPlanDiagnosticNote(finalData.diagnosticNote ?? "");
      setDocumentMode(finalData.documentMode ?? "plan");
      setParsedAnomalies(
        finalData.anomalies.map((msg) => {
          const m = msg.match(/(\d+-\d+)/);
          return { pointId: m?.[1], message: msg };
        }),
      );
      const savedOk = await onApplyParsedPlan(finalData);
      if (savedOk) {
        // 若文档为《工程教育认证申请书（表 4 / 表 5）》，同步将提取出的课程 OBJ 达成度预载到步骤 3
        const preloaded = finalData.extractedCourseScores ?? [];
        if (preloaded.length > 0) {
          const newCourseNames = finalData.courses.map((c) => c.name);
          setBatchItems(
            mergeReports(preloaded.map((c, ci) => ({
              localId: `appform-${Date.now()}-${ci}`,
              fileName: file.name,
              detectedCourseName: c.courseName,
              usedAI: c.usedAI,
              matchedCourse:
                matchCourseName(c.courseName, file.name, newCourseNames) ||
                c.courseName,
              summary: c.summary,
              saved: false,
              objectives: c.objectives,
            }))),
          );
          setPreloadedScoreCount(preloaded.length);
        }
        setCompletionBanner({
          title:
            preloaded.length > 0
              ? `步骤 01 已完成：申请书结构已入草稿，并同步预载 ${preloaded.length} 门课程 OBJ 分值至步骤 3`
              : "步骤 01 已完成：培养方案已解析并写入草稿",
          description: `共提取 ${finalData.requirements.length} 项毕业要求、${finalData.points.length} 个观测点、${finalData.courses.length} 门支撑课程${
            finalData.threshold
              ? `，同步识别达标阈值 ${finalData.threshold.toFixed(2)}`
              : ""
          }。`,
          nextStep: finalData.anomalies.length === 0 && preloaded.length > 0 ? 3 : 2,
          nextLabel:
            finalData.anomalies.length === 0 && preloaded.length > 0
              ? "直接进入步骤 03 一键保存预载课程 OBJ →"
              : "进入步骤 02 核对权重并定版 →",
        });
        if (finalData.anomalies.length === 0 && !finalData.diagnosticNote) {
          selectStep(2);
        }
      } else {
        setPlanError(
          "文档已解析完成，但写入培养方案失败（请检查顶部报错，常见原因：本批次已有正式成绩绑定或已进入院级终审）。",
        );
      }
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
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

  function locatePointInStep2(pointId: string) {
    setFocusedPointId(pointId);
    setStep2Filter("ALL");
    setStep2Req(Number(pointId.split("-")[0]) || "ALL");
    setStep2Search("");
    setStep(2);
  }

  // 步骤 3：支持 1 份汇总文件直接识别全部 54 门课程，也支持一次多选多份文件；支持「替换重传」与取消防卡死
  async function processBatchReportFiles(
    files: FileList | File[],
    mode: "replace" | "merge" = "merge",
  ) {
    const list = Array.from(files).filter((f) =>
      /\.(pdf|docx?|xlsx|xls|csv)$/iu.test(f.name),
    );
    if (!list.length) {
      setBatchError(
        "请选择 PDF、Word（.doc/.docx）或 Excel/CSV 格式的课程教学质量报告。",
      );
      return;
    }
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
    const safetyTimer = window.setTimeout(() => abortController.abort(), 150_000);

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
                const line = frame.split("\n").find((l) => l.startsWith("data:"));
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
                      fileBasePct + Math.round((evt.percent / 100) * fileSpanPct),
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
                matchedCourse: matchCourseName(
                  c.courseName,
                  file.name,
                  courseNames,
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

      if (results.length > 0) {
        const unique=mergeReports(results);
        setBatchItems(prev=>mode==="replace"?unique:mergeReports([...unique,...prev]));
        finished = true;
        setBatchPercent(100);
        const unmatchedCnt = results.filter((r) => !r.matchedCourse).length;
        setBatchStageText(
          `解析完成！识别 ${results.length} 条记录，自动合并 ${results.length-unique.length} 条重复记录，保留 ${unique.length} 条${
            unmatchedCnt > 0 ? `（其中 ${unmatchedCnt} 门需手动选择对应支撑课程）` : ""
          }，请在下方核对审核后一键保存。`,
        );
        if (errors.length === 0) {
          setOverrideModalOpen(false);
        }
      } else {
        setBatchPercent(0);
      }
      if (errors.length > 0) {
        setBatchError(errors.join("；"));
      }
    } finally {
      window.clearTimeout(safetyTimer);
      window.clearInterval(smoothTimer);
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
      void processBatchReportFiles(event.dataTransfer.files, "merge");
    }
  }

  function fixBatchItemAlphaSum(localId: string) {
    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.localId !== localId || item.objectives.length === 0) return item;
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

  function differsFromSaved(item:BatchReportItem){
    const scores=cycle.scores[item.matchedCourse];
    return scores && Object.keys(scores).length>0 && (Object.keys(scores).length!==item.objectives.length || item.objectives.some(o=>scores[o.id]!==o.score));
  }
  async function saveSingleBatchItem(item: BatchReportItem) {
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
    if(batchItems.some(x=>!x.saved&&x.localId!==item.localId&&x.matchedCourse===item.matchedCourse)){
      setBatchError("同一课程有多份结果，请先选择要保留的记录。");
      return false;
    }
    if(differsFromSaved(item)&&!await adminConfirm({
      title:"确认更新《"+item.matchedCourse+"》的已存成绩？",
      message:item.objectives.map(o=>o.id+"："+(cycle.scores[item.matchedCourse][o.id]??"无")+" → "+o.score).join("，"),
      confirmLabel:"确认更新",tone:"warning"
    }))return false;
    const ok = await onSaveCourseObj(
      item.matchedCourse,
      item.objectives,
      `批量上传核对《${item.fileName}》并保存 OBJ 达成度`,
    );
    if (ok) {
      setBatchItems((prev) =>
        prev.map((x) =>
          x.localId === item.localId ? { ...x, saved: true } : x,
        ),
      );
    } else {
      setBatchError(
        `保存《${item.matchedCourse}》未通过校验（请查看页面顶部红色提示，常见原因：该课程已绑定平台正式成绩，或目标编号与课程大纲不一致）。`,
      );
    }
    return ok;
  }

  async function saveAllBatchItems() {
    setBatchError("");
    const unsaved = batchItems.filter((item) => !item.saved);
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
    const changed=unsaved.filter(differsFromSaved);
    if(changed.length)blockingReasons.push(`${changed.length} 门课程与已存成绩不同，请逐门审核更新，或移除新记录保留原成绩`);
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
      setBatchError("无法一键保存，请先处理以下定位问题：" + blockingReasons.join("；") + "。");
      return;
    }

    setSavingBatch(true);
    try {
      const ok = await onSaveCourseObjBatch(
        unsaved.map((item) => ({
          targetCourse: item.matchedCourse,
          objectives: item.objectives,
        })),
        `AI 评价向导一次性合并保存 ${unsaved.length} 门课程 OBJ 达成度`,
      );
      if (ok) {
        const savedIds = new Set(unsaved.map((i) => i.localId));
        setBatchItems((prev) =>
          prev.map((x) => (savedIds.has(x.localId) ? { ...x, saved: true } : x)),
        );
        setCompletionBanner({
          title: `步骤 03 批量入库成功：已一次性保存 ${unsaved.length} 门课程 OBJ`,
          description: "全部受影响观测点与 11 项毕业要求达成度已实时重算完成。",
          nextStep: 4,
          nextLabel: "前往步骤 04 查看实时达成预览 →",
        });
      } else {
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

  const mappings = useMemo(()=>inspectMappings(state),[state]);
  const unmapped=mappings.filter(row=>!row.valid);
  const needReview=unmapped.length;
  const equalCount=mappings.filter(row=>row.support.equalObjFallback && row.valid).length;
  const rawCompletionPct = Math.round(
    ((state.points.length > 0 ? 25 : 0) +
      (state.points.length === 0 ? 0 : anomalousPointsCount === 0 && !needReview ? 25 : 10) +
      (state.courses.length > 0
        ? (submittedCount / state.courses.length) * 35
        : 0) +
      (report.points.length > 0
        ? (readyPointsCount / report.points.length) * 15
        : 0)),
  );

  const isApplicationFormSource =
    documentMode !== "plan" ||
    preloadedScoreCount > 0 ||
    /认证申请书|申请书/u.test(state.source);

  type WizardStepState = "complete" | "recommended" | "attention" | "blocked" | "pending";
  const step1State: WizardStepState = state.points.length > 0 ? "complete" : "recommended";
  const step2State: WizardStepState =
    anomalousPointsCount > 0 || needReview > 0
      ? "attention"
      : state.points.length > 0
        ? "complete"
        : "blocked";
  const step3State: WizardStepState =
    allSubmitted
      ? "complete"
      : anomalousPointsCount > 0
        ? "blocked"
        : "recommended";
  const step4State: WizardStepState =
    minimum !== null && report.points.length > 0 && readyPointsCount === report.points.length
      ? "complete"
      : submittedCount > 0
        ? "recommended"
        : "blocked";

  const completionPct = step4State === "complete" && allSubmitted && !anomalousPointsCount ? rawCompletionPct : Math.min(99, rawCompletionPct);
  const steps: Array<{
    num: 1 | 2 | 3 | 4;
    code: string;
    title: string;
    desc: string;
    status: WizardStepState;
    badgeLabel: string;
  }> = [
    {
      num: 1,
      code: "01",
      title: "上传方案 / 申请书",
      desc: uploadedPlanFile
        ? `已上传：${uploadedPlanFile.name}`
        : state.points.length > 0
          ? "已加载方案 · 支持重新上传替换"
          : "无弹窗直写草稿 · AI 自动识别",
      status: step1State,
      badgeLabel: step1State === "complete" ? "已加载·可替换" : "当前推荐",
    },
    {
      num: 2,
      code: "02",
      title: "核对权重与观测点",
      desc:
        anomalousPointsCount > 0
          ? `${anomalousPointsCount} 个观测点异常（${unresolvedSupportCount} 处待核对）`
          : needReview ? `权重通过 · ${needReview} 条目标映射待核对` : equalCount ? `${mappings.length} 条支撑 · ${equalCount} 条 OBJ 等权` : `权重及 ${mappings.length} 条目标映射通过 ✓`,
      status: step2State,
      badgeLabel:
        step2State === "complete"
          ? "全部通过 ✓"
          : step2State === "attention"
            ? "需处理"
            : "待上传方案",
    },
    {
      num: 3,
      code: "03",
      title: isApplicationFormSource ? "核对已提取 OBJ" : "上传课程质量报告",
      desc:
        waitingSource ? `已入库 ${submittedCount}/${state.courses.length} 门 · ${waitingSource} 门待同步` : !state.courses.length ? "尚未配置支撑课程" : allSubmitted
          ? isApplicationFormSource
            ? `全部 ${state.courses.length} 门已入库 · 无需上传`
            : `全部 ${state.courses.length} 门已入库`
          : isApplicationFormSource && batchItems.some((i) => !i.saved)
            ? `${batchItems.filter((i) => !i.saved).length} 门已提取 · 待核对入库`
            : `已入库 ${submittedCount}/${state.courses.length} 门 · 缺 ${missingCourses.length} 门`,
      status: step3State,
      badgeLabel:
        step3State === "complete"
          ? "已完成"
          : isApplicationFormSource
            ? "免重传·待入库"
            : step3State === "blocked"
              ? "先修权重"
              : "当前推荐",
    },
    {
      num: 4,
      code: "04",
      title: "达成预览与报告",
      desc: `已算出 ${readyPointsCount}/${report.points.length} 观测点`,
      status: step4State,
      badgeLabel:
        step4State === "complete"
          ? "已出全部分值"
          : step4State === "recommended"
            ? "可查看预览"
            : "待导入课程",
    },
  ];

  const completedStepsCount = steps.filter((s) => s.status === "complete").length;
  const recommendedGuide = useMemo(() => {
    if (state.points.length === 0) {
      return {
        stepNum: 1 as const,
        title: "上传培养方案或工程教育认证申请书（PDF / Word）",
        detail: "拖入文档后，系统自动识别文档类型并提取毕业要求、观测点权重与支撑课程，直接落入步骤 2 核对。",
        cta: "进入步骤 1：上传文档 →",
        action: () => selectStep(1),
      };
    }
    if (anomalousPointsCount > 0) {
      return {
        stepNum: 2 as const,
        title: `修正 ${anomalousPointsCount} 个观测点权重/支撑异常`,
        detail:
          zeroWeightPoints.length >= Math.ceil(state.points.length * 0.5)
            ? `检测到 ${zeroWeightPoints.length} 个观测点权重为 0%（常见于上传无权重表 4），可在步骤 2 一键均分初值或逐项微调。`
            : `检测到 ${auditIssues[0]?.pointId ?? "部分观测点"} 存在权重或待核对异常，请前往步骤 2 弹窗微调并保存。`,
        cta: "进入步骤 2：定位并修正异常 →",
        action: () => locatePointInStep2(auditIssues[0]?.pointId ?? state.points[0]!.id),
      };
    }
    if (step === 1) {
      return {
        stepNum: 2 as const,
        title: "查看并核对全部观测点权重",
        detail: isApplicationFormSource
          ? `已精准提取 ${state.points.length} 个观测点权重（阈值 ${state.threshold.toFixed(2)}），并同步提取课程 OBJ 得分，请先进入步骤 2 复核权重。`
          : `全部 ${state.points.length} 个观测点权重校验通过（和 = 1.00），请进入步骤 2 查看并核对明细。`,
        cta: "进入步骤 2：查看并核对全部观测点 →",
        action: () => selectStep(2),
      };
    }
    if (waitingSource) return {
      stepNum: 3 as const, title: `${waitingSource} 门已绑定课程尚无有效结果`,
      detail: "请核对正式成绩发布版本及 OBJ 映射，无需重复上传。", cta: "核对成绩来源 →", action: () => onNavigate("courses")
    };
    if (missingCourses.length > 0 || batchItems.some((i) => !i.saved)) {
      return isApplicationFormSource
        ? {
            stepNum: 3 as const,
            title: "核对申请书已提取的课程 OBJ 得分（无需重复上传）",
            detail:
              "当前来源文档已自带课程目标得分与观测点映射，进入步骤 3 核对后点击「一键批量入库」即可直接出图。",
            cta: "进入步骤 3：核对已提取 OBJ →",
            action: () => selectStep(3),
          }
        : {
            stepNum: 3 as const,
            title: `批量上传课程质量报告（还差 ${missingCourses.length} 门支撑课程）`,
            detail:
              "支持拖入 1 份全专业汇总表（Excel/CSV/PDF/Word）单次原子入库，或点击缺失课程雷达单课补录。",
            cta: "进入步骤 3：上传课程质量报告 →",
            action: () => selectStep(3),
          };
    }
    if (needReview) return {
      stepNum: 2 as const, title: `还有 ${needReview} 条课程目标映射待核对`,
      detail: "课程成绩已保留。按教学大纲确认每个观测点使用哪些课程目标，无需重新上传成绩。", cta: "核对目标映射 →", action: () => selectStep(2)
    };
    if (minimum === null) return {
      stepNum: 4 as const, title: "毕业要求尚未全部出分",
      detail: "请核对观测点与支撑课程的权重及 OBJ 映射。", cta: "核对指标点 →", action: () => onNavigate("points")
    };
    if (step < 4) {
      return {
        stepNum: 4 as const,
        title: `全部 ${state.courses.length} 门课程已入库，可查看实时达成度预览`,
        detail: `已算出 ${readyPointsCount}/${report.points.length} 个观测点，点击右侧立即预览各项毕业要求达成情况。`,
        cta: "进入步骤 4：查看达成度预览 →",
        action: () => selectStep(4),
      };
    }
    return {
      stepNum: 4 as const,
      title: "全部毕业要求已出分，可查看完整图表",
      detail: isFinalized ? "方案已定版，可查看课程复核与报告进度。" : isPlanPending ? "方案已送审，当前展示试算值。" : "方案未定版，当前展示试算值。",
      cta: "打开「毕业要求达成度」完整图表 →",
      action: () => onNavigate("overview", { fromStep: 4 }),
    };
  }, [
    step,
    state.points,
    state.courses.length,
    state.threshold,
    anomalousPointsCount,
    needReview,
    zeroWeightPoints.length,
    auditIssues,
    isApplicationFormSource,
    waitingSource, minimum, isFinalized, isPlanPending,
    missingCourses.length,
    batchItems,
    readyPointsCount,
    report.points.length,
    onNavigate,
  ]);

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
        onNavigate={(section) => onNavigate(section)}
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
                  (isFinalized
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800")
                }
              >
                {isFinalized ? "✓ 方案已定版生效" : state.approval?.status??"草稿（待送审）"}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-600">
              来源文档：<strong className="text-slate-800">{uploadedPlanFile?.name ?? state.source}</strong>
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[11px] font-semibold text-slate-500">
                当前流程完成度
              </div>
              <div className="text-2xl font-extrabold text-indigo-700 tabular-nums">
                {completionPct}%
              </div>
            </div>
            <div className="w-32">
              <div className="h-2.5 overflow-hidden rounded-full bg-white/90 ring-1 ring-indigo-100">
                <div
                  className="ai-progress-shimmer h-full rounded-full transition-all duration-500"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
              <div className="mt-1 flex justify-between text-[10.5px] text-slate-500 tabular-nums">
                <span>课程 {submittedCount}/{state.courses.length}</span>
                <span>观测点 {readyPointsCount}/{report.points.length}</span>
              </div>
            </div>
          </div>
        </div>

        {/* 借鉴课程建设 CourseSetupChecklist：01–04 五态步骤卡片 */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
                      <span className="truncate text-sm font-bold text-slate-900">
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
                  className="truncate text-xs text-slate-500"
                  title={s.desc}
                >
                  {s.desc}
                </div>
              </button>
            );
          })}
        </div>

        {/* 借鉴 CourseSetupNextStepPopover：下一步智能引导卡 */}
        {guideCollapsed ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/85 px-3.5 py-2 text-xs">
            <span className="text-slate-600">
              已完成 <strong className="text-slate-900">{completedStepsCount} / 4</strong> 步 · 下一步：
              <strong className="text-sky-800">{recommendedGuide.title}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGuideCollapsed(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                <Info className="size-3.5 text-sky-700" />
                展开引导
              </button>
              <button
                type="button"
                onClick={recommendedGuide.action}
                className={primaryBtn + " !px-3 !py-1.5"}
              >
                {recommendedGuide.cta}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3.5 rounded-xl border border-sky-200/90 bg-white/95 p-3.5 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-800 tabular-nums">
                    第 {recommendedGuide.stepNum} / 4 步 · 已完成 {completedStepsCount}/4
                  </span>
                  <span className="text-xs font-extrabold text-slate-900">
                    下一步：{recommendedGuide.title}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {recommendedGuide.detail}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={recommendedGuide.action}
                  className={primaryBtn}
                >
                  {recommendedGuide.cta}
                </button>
                <button
                  type="button"
                  aria-label="收起步骤引导"
                  onClick={() => setGuideCollapsed(true)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 借鉴 CourseSetupCompletionToast：步骤完成轻反馈条 */}
        {completionBanner && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900">
            <div>
              <strong className="font-bold">✓ {completionBanner.title}</strong>
              <span className="ml-2 text-emerald-800/90">
                {completionBanner.description}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {completionBanner.nextStep && completionBanner.nextLabel && (
                <button
                  type="button"
                  onClick={() => {
                    const target = completionBanner.nextStep!;
                    setCompletionBanner(null);
                    selectStep(target);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700"
                >
                  {completionBanner.nextLabel}
                </button>
              )}
              <button
                type="button"
                aria-label="关闭完成提示"
                onClick={() => setCompletionBanner(null)}
                className="rounded-lg p-1 text-emerald-700/70 hover:bg-emerald-100 hover:text-emerald-900"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ==================== 步骤 1：拖拽上传培养方案 + AI 解析 + 异常定位 ==================== */}
      {step === 1 && (
        <section key="step-1" className={card + " wizard-panel-enter space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                步骤 1：拖拽上传人才培养方案（PDF / Word），AI 自动解析与合规初审
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                支持直接拖入文件或点击选择；AI 解析后自动识别文件名、提取附表 1 权重并执行合规审查，异常项支持一键定位至步骤 2 修改。
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Sparkles className="size-3.5" />
              支持拖拽 · 自动初审
            </span>
          </div>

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
            <p className="mt-1 text-xs text-slate-500">
              当前已加载方案：{state.name} · {state.version}（{state.points.length} 个观测点，{state.courses.length} 门支撑课程）；解析完成后直接落入步骤 2 核对，无需弹出旧版大表单。
            </p>
            <div className="mt-2.5 flex flex-wrap justify-center gap-2">
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                培养方案 (PDF / Word)
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                工程教育认证申请书 表4 / 表5 (DOCX 一站式识别)
              </span>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                ≤ 20 MB · 自动匹配阈值与 OBJ 映射
              </span>
            </div>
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
                {state.points.length > 0 ? (
                  <RefreshCw className="size-4" />
                ) : (
                  <FileUp className="size-4" />
                )}
                {parsingPlan
                  ? "AI 正在解析并审核…"
                  : state.points.length > 0
                    ? "重新上传 / 替换培养方案并 AI 识别"
                    : "选择 / 拖拽培养方案并 AI 解析"}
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

            {planProgress > 0 && (
              <div className="mx-auto mt-5 max-w-xl text-left">
                <div className="flex items-center justify-between gap-3 text-xs font-semibold text-indigo-800">
                  <span className="min-w-0 flex-1 truncate" title={planStageText}>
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

          {/* 上传完成后的文件身份卡 */}
          {uploadedPlanFile && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="size-5 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-bold text-emerald-950">
                    已解析文件：{uploadedPlanFile.name}
                  </div>
                  <div className="text-emerald-800/80">
                    大小 {uploadedPlanFile.sizeLabel} · 解析于{" "}
                    {uploadedPlanFile.at} ·{" "}
                    {uploadedPlanFile.usedAI ? "大模型 AI 提取" : "表格结构化提取"}
                  </div>
                </div>
              </div>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                ✓ 已写入草稿
              </span>
            </div>
          )}

          {planError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {planError}
            </div>
          )}

          {/* 申请书同步预载课程 OBJ 提示条 */}
          {preloadedScoreCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/80 px-4 py-3 text-xs text-indigo-950">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 shrink-0 text-indigo-600" />
                <span>
                  已同步从申请书评价依据表提取{" "}
                  <strong>{preloadedScoreCount} 门</strong>课程的 OBJ 达成度分值并自动预载至步骤 3，核对权重后可直接一键批量入库出图（无需重复上传）。
                </span>
              </div>
              <button
                type="button"
                className={btn}
                onClick={() => selectStep(3)}
              >
                查看步骤 3 预载课程 →
              </button>
            </div>
          )}

          {/* 0 权重文档 / 申请书解析诊断提示 */}
          {(planDiagnosticNote ||
            (state.points.length > 0 &&
              zeroWeightPoints.length >= Math.ceil(state.points.length * 0.5))) && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-amber-900">
                    <Info className="size-4 shrink-0 text-amber-600" />
                    <span>文档解析诊断说明</span>
                    {auditIssues.length === 0 && parsedAnomalies.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        <CheckCircle2 className="size-3" />
                        原文权重偏差已全部修订
                      </span>
                    )}
                  </div>
                  <p className="leading-5 text-amber-900/90">
                    {planDiagnosticNote ||
                      `当前共有 ${zeroWeightPoints.length}/${state.points.length} 个观测点支撑课程权重合计为 0.00。通常是因为上传了《工程教育认证申请书》（表 4 仅列出课程考核占比与达成评价值，未给出课程对指标点的支撑权重 W）。系统严格遵守「绝不编造权重」原则保留为 0%。`}
                  </p>
                </div>
                <button
                  type="button"
                  className={btn}
                  onClick={() => selectStep(2)}
                >
                  {auditIssues.length === 0
                    ? "查看步骤 2 权重明细 →"
                    : "去步骤 2 核对与补齐 →"}
                </button>
              </div>
            </div>
          )}

          {/* AI 审核结果与异常一键定位（实时同步步骤 2 修订结果） */}
          {liveStep1Issues.length > 0 ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="size-4 text-rose-600" />
                  AI 初审发现{" "}
                  {anomalousPointsCount || liveStep1Issues.length} 个观测点异常
                  {unresolvedSupportCount > 0
                    ? `（共涉及 ${unresolvedSupportCount} 处支撑待核对，点击右侧立即定位）`
                    : "（点击右侧可立即定位修改）"}
                </span>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {liveStep1Issues.map((item, idx) => (
                  <div
                    key={`${item.pointId ?? "note"}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200/80 bg-white px-3 py-2 text-xs text-rose-900"
                  >
                    <span>• {item.message}</span>
                    {item.pointId && (
                      <button
                        type="button"
                        onClick={() => locatePointInStep2(item.pointId!)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                      >
                        <LocateFixed className="size-3" />
                        定位观测点 {item.pointId}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-3 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
              <span>
                AI 合规初审通过：当前版本全部 {state.points.length} 个观测点权重和均为 1.00，未检测到阻断异常。
                {parsedAnomalies.length > 0 &&
                  `（初审检出的 ${parsedAnomalies.length} 处原文偏差均已在步骤 2 修订完成）`}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-400">
              顶部 01–04 步骤卡片支持随时切换
            </span>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => selectStep(2)}
            >
              进入步骤 2：查看并核对全部观测点 →
            </button>
          </div>
        </section>
      )}

      {/* ==================== 步骤 2：保留版本 + 全部观测点可视核对与行内编辑审核 ==================== */}
      {step === 2 && (
        <section key="step-2" className={card + " wizard-panel-enter space-y-4"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                步骤 2：方案版本保留与全部观测点核对编辑（{state.version}）
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                专注核对每个观测点的支撑课程权重条并进行局部微调；如需正式送审院级，可在完成全部试算后前往「培养方案与大纲」提交。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btn}
                onClick={() =>
                  onNavigate("plan", { fromStep: 2, subTab: "syllabus" })
                }
              >
                <BookOpen className="size-3.5" />
                顺手关联教学大纲
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => onNavigate("points", { fromStep: 2 })}
              >
                完整指标点管理
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          {needReview>0 && !locked && !state.confirmed && <GoalReview rows={unmapped} scores={cycle.scores} busy={busy} save={onSaveMappings}/>}
          {!needReview && mappings.length>0 && <p role="status" className="text-sm text-emerald-800">{mappings.length} 条支撑已配置，其中 {equalCount} 条按课程内全部 OBJ 等权计算。<button type="button" className="underline" onClick={()=>selectStep(4)}>查看两版对比 →</button></p>}
          {needReview>0 && (locked || state.confirmed) && <p>仍有 {needReview} 条目标映射待核对，请在可编辑的方案草稿中处理。</p>}
          {/* 步骤 2：0 权重专项诊断说明 + 一键均分初值 */}
          {state.points.length > 0 && zeroWeightPoints.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/85 px-4 py-3 text-xs text-amber-950">
              <div className="min-w-0 flex-1">
                <strong className="font-bold">
                  提示：共有 {zeroWeightPoints.length} 个观测点权重和为 0.00（原文档缺少附表 1 课程支撑权重 W）
                </strong>
                <p className="mt-0.5 text-amber-900/90">
                  若您要直接基于本申请书表 4 开展测算，可点击右侧「一键均分初值」按支撑课程数均分至 1.00（原始 0% 记录保留于追溯审计），完成后仍可逐项微调核心课权重。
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
                        `原文档（表 4）未注明定量支撑权重，在步骤 2 人工确认按支撑课程数均分 ${zeroWeightPoints.length} 个观测点初值`,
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
                const sum = pt.supports.reduce((acc, s) => acc + s.weight, 0);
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

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-400">
              如需替换源文档，可直接点击顶部「01 上传方案 / 申请书」卡片
            </span>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => selectStep(3)}
            >
              {needReview ? "进入步骤 3：查看课程目标与成绩 →" : isApplicationFormSource
                ? "核对无误，进入步骤 3：核对已提取 OBJ 得分 →"
                : "核对无误，进入步骤 3：批量上传课程质量报告 →"}
            </button>
          </div>
        </section>
      )}

      {/* ==================== 步骤 3：自适应视图（申请书免重传核对 vs 培养方案批量上传） ==================== */}
      {step === 3 && (
        <div key="step-3" className="wizard-panel-enter space-y-4">
          <section className={card + " space-y-4"}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isApplicationFormSource
                    ? "步骤 3：核对申请书已提取的课程 OBJ 得分（无需重复上传）"
                    : "步骤 3：一次性批量上传课程教学质量报告 · AI 批量识别 OBJ 分数并核对审核"}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {isApplicationFormSource
                    ? "当前步骤 1 上传的《工程教育认证申请书》已自带各课程目标达成评价值与精确观测点映射，直接核对并一键入库即可出图；仅在需要单独覆盖部分课程时才需补传报告。"
                    : "支持一次选中或拖拽全部课程的 PDF/Word/Excel 质量报告批量上传，AI 自动匹配支撑课程并提取各 OBJ 达成度分值，核对无误后一键入库。"}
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

            {isApplicationFormSource && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 via-sky-50/60 to-white px-5 py-4 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-emerald-900">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                    {allSubmitted &&
                    batchItems.every((i) => i.saved)
                      ? `全部 ${state.courses.length} 门课程 OBJ 得分已随申请书提取并入库，无需再次上传`
                      : batchItems.some((i) => !i.saved)
                        ? `已从申请书自动提取 ${batchItems.filter((i) => !i.saved).length} 门课程 OBJ 得分并预载就绪，无需重复上传质量报告`
                        : "当前方案源自《工程教育认证申请书》，无需重复上传质量报告"}
                  </div>
                  <p className="text-emerald-800/90">
                    表 5 中的定量评价已自动反算为原始目标达成度 A（= 定量评价 ÷ 权重），且观测点与课程目标映射已同步就绪。
                  </p>
                  <p className="text-[11.5px] text-slate-600">
                    说明：若需用单独的课程质量报告或新版汇总表替换某几门课的得分，点击右侧{" "}
                    <strong className="text-emerald-800">「覆盖 / 补传报告」</strong>{" "}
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
                  {batchItems.some((i) => !i.saved) && (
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
                    支持单份汇总报告或多份单课报告，系统自动匹配并覆盖对应课程的 OBJ 得分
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
                      {batchParsing
                        ? "正在识别覆盖报告…"
                        : "选择报告覆盖 / 补充提取"}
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
                  {batchPercent > 0 && (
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
                  系统自动拆分并匹配培养方案全部支撑课程，提取各 OBJ 分值供核对审核，支持单次原子合并保存。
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
                        : "上传新报告并将同名课程自动更新到下方核对区"
                    }
                  >
                    <FileUp className="size-4" />
                    {batchParsing
                      ? "AI 正在实时识别课程 OBJ…"
                      : batchItems.length > 0
                        ? "继续上传 / 覆盖更新课程报告"
                        : "上传汇总报告 / 批量选择课程质量报告"}
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                      hidden
                      disabled={locked || batchParsing || busy}
                      onChange={(e) => handleBatchInputChange(e, "merge")}
                    />
                  </label>
                  {batchItems.length > 0 && !batchParsing && (
                    <label
                      className={
                        btn +
                        (locked || busy
                          ? " cursor-not-allowed opacity-40"
                          : " cursor-pointer")
                      }
                      title="清空下方现有识别列表并用新文件重新识别"
                    >
                      <RefreshCw className="size-3.5" />
                      替换重传（清空旧识别）
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                        hidden
                        disabled={locked || batchParsing || busy}
                        onChange={(e) => handleBatchInputChange(e, "replace")}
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
                {batchPercent > 0 && (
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

            {batchError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {batchError}
              </div>
            )}

            {/* 批量解析结果核对与审核区 */}
            {batchItems.length > 0 && (
              <div className="space-y-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      汇总解析结果核对与审核（共识别 {batchItems.length} 门课程 · 已保存{" "}
                      {batchItems.filter((i) => i.saved).length} 门）
                    </h3>
                    <p className="text-xs text-slate-500">
                      可搜索筛选课程、核对匹配的支撑课程、微调各 OBJ 达成度分值与 α 比例，支持逐门保存或一键批量保存。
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
                        setBatchError("");
                        setBatchPercent(0);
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
                        (
                          it.matchedCourse +
                          it.detectedCourseName +
                          it.fileName
                        )
                          .toLowerCase()
                          .includes(batchSearch.trim().toLowerCase()),
                    )
                    .map((item) => {
                    const alphaSum = item.objectives.reduce(
                      (s, o) => s + o.alpha,
                      0,
                    );
                    const alphaOk = alphaSum===0||Math.abs(alphaSum - 1) <= 1e-6;
                    const courseTotal = item.objectives.reduce(
                      (s, o) => s + o.alpha * o.score,
                      0,
                    );
                    const duplicateCount = item.matchedCourse
                      ? batchItems.filter(
                          (x) =>
                            !x.saved && x.matchedCourse === item.matchedCourse,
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
                                      ? { ...x, matchedCourse: e.target.value }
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
                            {isDuplicate && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                                结果不一致，请核对
                              </span>
                            )}
                            {isDuplicate && <button type="button" disabled={busy||savingBatch} className={btn} onClick={()=>{setBatchItems(prev=>prev.filter(x=>x.saved||x.localId===item.localId||x.matchedCourse!==item.matchedCourse));setBatchError("");}}>保留这条</button>}
                            {!item.saved && differsFromSaved(item) && <span className="text-xs font-bold text-amber-800">与已存成绩不同，请单独审核</span>}
                            {item.saved && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                                ✓ 已保存入库
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sky-800 tabular-nums">
                              {alphaSum===0?"未提供比例": "报告参考值 "+courseTotal.toFixed(4)} · 仅保存得分，指标权重另行核定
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
                              onClick={() =>
                                setBatchItems((prev) =>
                                  prev.filter(
                                    (x) => x.localId !== item.localId,
                                  ),
                                )
                              }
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
            {waitingSource > 0 && <p className="text-sm text-amber-800">已绑定的 {waitingSource} 门课程待同步正式成绩，请核对数据来源。</p>}
            {/* 缺失课程雷达 */}
            {missingCourses.length > 0 ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <AlertTriangle className="size-4 text-amber-600" />
                    缺失课程雷达：还差 {missingCourses.length} 门支撑课程未报送（点击课程名直接展开单课补录）
                  </span>
                  <span className="text-[11px] font-semibold text-amber-800">
                    本院 {missingCourses.filter((c) => c.category !== "PUBLIC").length} 门 · 外院公共课{" "}
                    {missingCourses.filter((c) => c.category === "PUBLIC").length} 门
                  </span>
                </div>
                <div className="mt-2.5 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                  {missingCourses.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        setActiveCourse(c.name);
                        setSingleEditorOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-800"
                    >
                      <span
                        className={
                          "rounded px-1 py-0.2 text-[10px] font-bold " +
                          (c.category === "PUBLIC"
                            ? "bg-slate-100 text-slate-600"
                            : "bg-sky-100 text-sky-800")
                        }
                      >
                        {c.category === "PUBLIC" ? "外院" : "本院"}
                      </span>
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : allSubmitted && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="size-4 text-emerald-600" />
                全部 {state.courses.length} 门支撑课程均已报送入库，可直接前往步骤 4 查看实时毕业要求达成度！
              </div>
            )}
          </section>

          {/* 单课精细补充入口 */}
          <details
            open={singleEditorOpen}
            onToggle={(e) => setSingleEditorOpen(e.currentTarget.open)}
            className={card + " !py-4"}
          >
            <summary className="cursor-pointer text-xs font-bold text-slate-700">
              单门课程精细编辑 / 单独补充（展开选择单门课程）
            </summary>
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500">
                  选择单门支撑课程进行增量微调：
                </span>
                <select
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
                  value={selectedCourseObj?.name ?? ""}
                  onChange={(e) => setActiveCourse(e.target.value)}
                >
                  {state.courses.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                      {cycle.submitted[c.name] ? "（已报送）" : cycle.bindings?.[c.name] ? "（待同步）" : "（待上传）"}
                    </option>
                  ))}
                </select>
              </div>
              {selectedCourseObj && (
                <CourseReportObjPanel
                  key={selectedCourseObj.name + cycle.id}
                  course={selectedCourseObj}
                  state={state}
                  cycle={cycle}
                  disabled={locked}
                  busy={busy}
                  onSaveCourseObj={onSaveCourseObj}
                />
              )}
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              顶部 01–04 步骤卡片支持随时返回核对前序步骤
            </span>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => selectStep(4)}
            >
              进入步骤 4：查看观测点加权计算与可视化 →
            </button>
          </div>
        </div>
      )}

      {/* ==================== 步骤 4：实时达成预览与原表对比 ==================== */}
      {step === 4 && (
        <section key="step-4" className={card + " wizard-panel-enter space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                步骤 4：{report.requirements.length} 项毕业要求达成度{state.referenceReport?.length ? "对比" : "预览"}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                系统进度条蓝色表示达标，橙色表示低于 {state.threshold.toFixed(2)}。{isTrial && "方案尚未定版，当前为试算结果。"}
              </p>
            </div>
            <span
              className={
                "rounded-full px-3 py-1 text-xs font-bold " +
                (readyPointsCount > 0 && readyPointsCount === report.points.length
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800")
              }
            >
              {readyPointsCount > 0 && readyPointsCount === report.points.length
                ? `全部 ${report.points.length} 观测点已出分`
                : `${readyPointsCount} / ${report.points.length} 观测点已出分`}
            </span>
          </div>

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
                方案定版状态
              </div>
              <div
                className={
                  "mt-1 text-xl font-extrabold " +
                  (isFinalized ? "text-emerald-700" : "text-amber-700")
                }
              >
                {isFinalized ? "已定版生效" : state.approval?.status??"草稿（待送审）"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs font-semibold text-slate-500">
                最低毕业要求达成度{isTrial && <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-sky-800">试算</span>}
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
                {minimum !== null ? minimum.toFixed(4) : missingCourses.length
                  ? "待补报 " + missingCourses.length + " 门课程"
                  : "待核对观测点"}
              </div>
            </div>
          </div>

          {needReview>0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4 text-xs text-amber-900">
            <span>课程目标映射已完成 {mappings.length-needReview} / {mappings.length} 条，剩余 {needReview} 条待核对。原表缺值不影响系统计算。</span>
            <button type="button" className={btn} onClick={()=>selectStep(2)}>核对目标映射 →</button>
          </div>}
          {equalCount>0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sky-50 p-4 text-xs text-sky-900">
            <span>共 {mappings.length} 条支撑，其中 {equalCount} 条未指定目标映射，按课程内全部 OBJ 的平均分计算。课程对观测点的支撑权重保持不变。</span>
            <button type="button" className={btn} onClick={()=>onNavigate("points",{fromStep:4})}>查看目标权重 →</button>
          </div>}
          <RequirementComparison
            report={report}
            referenceReport={state.referenceReport}
            threshold={state.threshold}
            missingCourses={missingCourses}
            busy={busy}
            onRefresh={locked ? undefined : onRefreshComparison}
            onRestore={locked ? undefined : onRestoreReference}
            onFillCourse={(name) => {
              setActiveCourse(name);
              setSingleEditorOpen(true);
              selectStep(3);
            }}
          />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              className={btn}
              onClick={() => onNavigate("plan", { fromStep: 4 })}
            >
              前往「培养方案与大纲」送审
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => onNavigate("courses", { fromStep: 4 })}
            >
              前往「课程目标达成数据」
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => onNavigate("improvement", { fromStep: 4 })}
            >
              前往「毕业要求评价报告」
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => onNavigate("overview", { fromStep: 4 })}
            >
              打开「毕业要求达成度」完整图表 →
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
