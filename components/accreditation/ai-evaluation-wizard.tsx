"use client";

import { useEffect, useMemo, useState, type ChangeEvent, type DragEvent } from "react";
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
  Lock,
  Save,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  UploadCloud,
  X,
} from "lucide-react";
import { adminConfirm } from "@/components/ui/admin-dialog";
import type { Report } from "@/services/accreditation/calculation.mjs";
import type { Cycle, Plan, State } from "@/services/accreditation/schemas";
import {
  CourseReportObjPanel,
  IncrementalPointEditor,
} from "./incremental-editors";
import { inferCourseCategory } from "./plan-version-hub";

const card = "rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm";
const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40";

interface BatchReportItem {
  localId: string;
  fileName: string;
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
      .replace(/\.(pdf|docx?)$/iu, "")
      .replace(/[《》\s_-]/gu, "")
      .toLowerCase();
  const cDetected = clean(detected);
  const cFile = clean(fileName);
  const exact = courseNames.find((n) => clean(n) === cDetected);
  if (exact) return exact;
  const partial = courseNames.find((n) => {
    const cn = clean(n);
    return (
      (cDetected && (cDetected.includes(cn) || cn.includes(cDetected))) ||
      (cFile && (cFile.includes(cn) || cn.includes(cFile)))
    );
  });
  return partial ?? courseNames[0] ?? "";
}

export function AiEvaluationWizard({
  state,
  cycle,
  report,
  initialStep = 1,
  busy,
  onApplyParsedPlan,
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
  onApplyParsedPlan: (parsed: {
    source: string;
    name?: string;
    version?: string;
    requirements: string[];
    points: Plan["points"];
    courses: Plan["courses"];
  }) => Promise<boolean>;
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

  const isFinalized = state.confirmed && state.approval?.status === "已通过";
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
  const submittedCount = Object.values(cycle.submitted).filter(Boolean).length;
  const badPoints = useMemo(
    () => report.points.filter((p) => Math.abs(p.sum - 1) > 1e-6),
    [report.points],
  );
  const readyPointsCount = useMemo(
    () => report.points.filter((p) => p.value !== null).length,
    [report.points],
  );

  // 合并实时的方案结构异常 + 最近上传识别异常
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

  async function processPlanFile(file: File) {
    setParsingPlan(true);
    setPlanError("");
    setParsedAnomalies([]);
    setPlanProgress(4);
    setPlanStageText(`正在上传《${file.name}》…`);

    let targetPercent = 12;
    let finished = false;
    // 平滑插值定时器：向服务端真实进度平滑靠近，绝不突跳或长时间卡死在某一数字
    const smoothTimer = window.setInterval(() => {
      setPlanProgress((curr) => {
        if (finished) return 100;
        if (curr < targetPercent) {
          const stepDelta = Math.max(0.4, (targetPercent - curr) * 0.22);
          return Number(Math.min(targetPercent, curr + stepDelta).toFixed(1));
        }
        // 服务端等待下一批流式 token 时保持极轻缓微动，避免僵死感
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
      });

      type ParsedPlanPayload = {
        usedAI: boolean;
        source: string;
        name?: string;
        version?: string;
        requirements: string[];
        points: Plan["points"];
        courses: Plan["courses"];
        anomalies: string[];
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
        throw new Error("未收到解析结果，请重试");
      }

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
      setParsedAnomalies(
        finalData.anomalies.map((msg) => {
          const m = msg.match(/(\d+-\d+)/);
          return { pointId: m?.[1], message: msg };
        }),
      );
      const savedOk = await onApplyParsedPlan(finalData);
      if (savedOk) {
        setCompletionBanner({
          title: "步骤 01 已完成：培养方案已解析并写入草稿",
          description: `共提取 ${finalData.requirements.length} 项毕业要求、${finalData.points.length} 个观测点、${finalData.courses.length} 门支撑课程。`,
          nextStep: 2,
          nextLabel: "进入步骤 02 核对权重并定版 →",
        });
        if (finalData.anomalies.length === 0) {
          selectStep(2);
        }
      }
    } catch (e) {
      setPlanError(e instanceof Error ? e.message : "解析失败，请核对文件格式");
      setPlanProgress(0);
    } finally {
      window.clearInterval(smoothTimer);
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

  // 步骤 3：支持 1 份汇总文件直接识别全部 54 门课程，也支持一次多选多份文件
  async function processBatchReportFiles(files: FileList | File[]) {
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
          }
        } catch (e) {
          errors.push(
            `《${file.name}》：${e instanceof Error ? e.message : "解析失败"}`,
          );
        }
      }

      if (results.length > 0) {
        setBatchItems((prev) => [...results, ...prev]);
        finished = true;
        setBatchPercent(100);
        setBatchStageText(
          `解析完成！共识别出 ${results.length} 门课程的 OBJ 达成度，请在下方核对审核后一键保存。`,
        );
      } else {
        setBatchPercent(0);
      }
      if (errors.length > 0) {
        setBatchError(errors.join("；"));
      }
    } finally {
      window.clearInterval(smoothTimer);
      setBatchParsing(false);
    }
  }

  function handleBatchInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files?.length) {
      void processBatchReportFiles(event.target.files);
    }
    event.target.value = "";
  }

  function handleBatchDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingReports(false);
    if (locked || batchParsing || busy) return;
    if (event.dataTransfer.files?.length) {
      void processBatchReportFiles(event.dataTransfer.files);
    }
  }

  async function saveSingleBatchItem(item: BatchReportItem) {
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
    }
    return ok;
  }

  async function saveAllBatchItems() {
    const validItems = batchItems.filter((item) => {
      if (item.saved || !item.matchedCourse) return false;
      const alphaSum = item.objectives.reduce((s, o) => s + o.alpha, 0);
      return alphaSum===0||Math.abs(alphaSum - 1) <= 1e-6;
    });
    if (validItems.length === 0) return;

    setSavingBatch(true);
    try {
      const ok = await onSaveCourseObjBatch(
        validItems.map((item) => ({
          targetCourse: item.matchedCourse,
          objectives: item.objectives,
        })),
        `AI 评价向导一次性合并保存 ${validItems.length} 门课程 OBJ 达成度`,
      );
      if (ok) {
        const savedIds = new Set(validItems.map((i) => i.localId));
        setBatchItems((prev) =>
          prev.map((x) => (savedIds.has(x.localId) ? { ...x, saved: true } : x)),
        );
        setCompletionBanner({
          title: `步骤 03 批量入库成功：已一次性保存 ${validItems.length} 门课程 OBJ`,
          description: "全部受影响观测点与 11 项毕业要求达成度已实时重算完成。",
          nextStep: 4,
          nextLabel: "前往步骤 04 查看 11 项实时达成预览 →",
        });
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

  const completionPct = Math.round(
    ((state.points.length > 0 ? 25 : 0) +
      (badPoints.length === 0 ? 25 : 10) +
      (state.courses.length > 0
        ? (submittedCount / state.courses.length) * 35
        : 0) +
      (report.points.length > 0
        ? (readyPointsCount / report.points.length) * 15
        : 0)),
  );

  type WizardStepState = "complete" | "recommended" | "attention" | "blocked" | "pending";
  const step1State: WizardStepState = state.points.length > 0 ? "complete" : "recommended";
  const step2State: WizardStepState =
    auditIssues.length > 0
      ? "attention"
      : isFinalized
        ? "complete"
        : state.points.length > 0
          ? "recommended"
          : "blocked";
  const step3State: WizardStepState =
    submittedCount > 0 && missingCourses.length === 0
      ? "complete"
      : !isFinalized
        ? "blocked"
        : "recommended";
  const step4State: WizardStepState = report.ready
    ? "complete"
    : submittedCount > 0
      ? "recommended"
      : "blocked";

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
      title: "上传培养方案",
      desc: uploadedPlanFile
        ? `已上传：${uploadedPlanFile.name}`
        : "无弹窗直写草稿 · AI 合规初审",
      status: step1State,
      badgeLabel: step1State === "complete" ? "已完成" : "当前推荐",
    },
    {
      num: 2,
      code: "02",
      title: "核对权重并定版",
      desc:
        auditIssues.length > 0
          ? `${auditIssues.length} 项异常待定位`
          : isFinalized
            ? `${state.points.length}/${state.points.length} 通过 · 已定版生效`
            : `${state.points.length}/${state.points.length} 通过 · 待送审`,
      status: step2State,
      badgeLabel:
        step2State === "complete"
          ? "已完成"
          : step2State === "attention"
            ? "需处理"
            : step2State === "recommended"
              ? "当前推荐"
              : "待上传方案",
    },
    {
      num: 3,
      code: "03",
      title: "导入课程 OBJ",
      desc:
        missingCourses.length === 0
          ? `全部 ${state.courses.length} 门已入库`
          : `已入库 ${submittedCount}/${state.courses.length} 门 · 缺 ${missingCourses.length} 门`,
      status: step3State,
      badgeLabel:
        step3State === "complete"
          ? "已完成"
          : step3State === "blocked"
            ? "建议先定版"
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
          ? "已完成"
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
        title: "上传 2026 版人才培养方案（PDF / Word）",
        detail: "拖入培养方案后，AI 将流式提取 11 项毕业要求、观测点权重与支撑课程，直接落入步骤 02 核对。",
        cta: "前往步骤 01 上传",
        action: () => selectStep(1),
      };
    }
    if (auditIssues.length > 0) {
      return {
        stepNum: 2 as const,
        title: `修正 ${auditIssues.length} 处权重/支撑异常后再定版`,
        detail: `检测到 ${auditIssues[0]?.pointId ?? "部分观测点"} 存在权重异常，请前往步骤 02 弹窗微调并保存。`,
        cta: "定位并修正异常",
        action: () => locatePointInStep2(auditIssues[0]?.pointId ?? state.points[0]!.id),
      };
    }
    if (!isFinalized && state.approval?.status!=="待审核") {
      return {
        stepNum: 2 as const,
        title: "核对观测点和 OBJ 权重后提交院级审核",
        detail: "请先在课程目标达成数据中逐指标核定 OBJ 比例，再提交审核。",
        cta: "提交当前方案审核",
        action: () => {
          void (async () => {
            const confirmed = await adminConfirm({
              title: "提交院级审核",
              message: `确认将「${state.name} · ${state.version}」（${state.points.length}/${state.points.length} 观测点权重已通过校验）提交院级审核？`,
              confirmLabel: "确认送审",
              tone: "primary",
            });
            if (!confirmed) return;
            const ok = await onFinalizePlan(
              "lock",
              `在 AI 评价向导中提交审核：${cycle.name} 培养方案`,
            );
            if (ok) {
              setCompletionBanner({
                title: `步骤 02 已完成：「${state.name} · ${state.version}」已提交审核`,
                description: "院级审核通过后生效。",
                nextStep: 3,
                nextLabel: "立即进入步骤 03：批量导入课程 OBJ →",
              });
            }
          })();
        },
      };
    }
    if (missingCourses.length > 0) {
      return {
        stepNum: 3 as const,
        title: `批量导入课程质量报告（还差 ${missingCourses.length} 门支撑课程）`,
        detail: "支持拖入 1 份全专业汇总表（Excel/CSV/PDF/Word）单次原子入库，或点击缺失课程雷达单课补录。",
        cta: "前往步骤 03 导入",
        action: () => selectStep(3),
      };
    }
    return {
      stepNum: 4 as const,
      title: "全部数据已齐备，可查看 11 项达成图表与毕业要求评价报告",
      detail: "从向导跳转至正式图表或评价报告页后，顶部均保留一键返回条，可随时回到本步骤。",
      cta: "打开「毕业要求达成度」",
      action: () => onNavigate("overview", { fromStep: 4 }),
    };
  }, [
    state.points,
    state.name,
    state.version,
    auditIssues,
    isFinalized,state.approval?.status,
    missingCourses.length,
    cycle.name,
    onFinalizePlan,
    onNavigate,
  ]);

  const selectedCourseObj =
    state.courses.find((c) => c.name === activeCourse) ?? state.courses[0];

  return (
    <div className="space-y-5">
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
                  <ArrowRight className="size-3.5" />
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
                文本型 PDF (.pdf)
              </span>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                Word 文档 (.doc / .docx)
              </span>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                ≤ 20 MB · SSE 实时流式进度
              </span>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              <label className={primaryBtn + " cursor-pointer"}>
                <FileUp className="size-4" />
                {parsingPlan ? "AI 正在解析并审核…" : "选择 / 拖拽培养方案并 AI 解析"}
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  hidden
                  disabled={locked || parsingPlan || busy}
                  onChange={handlePlanInputChange}
                />
              </label>
              <button
                type="button"
                className={btn}
                onClick={() => setStep(2)}
              >
                保留当前版本，进入步骤 2 核对编辑
                <ArrowRight className="size-3.5" />
              </button>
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
                    {uploadedPlanFile.usedAI ? "大模型 AI 提取" : "文本结构提取"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className={primaryBtn}
                onClick={() => setStep(2)}
              >
                前往步骤 2 逐项核对 →
              </button>
            </div>
          )}

          {planError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {planError}
            </div>
          )}

          {/* AI 审核结果与异常一键定位 */}
          {auditIssues.length > 0 || parsedAnomalies.length > 0 ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="size-4 text-rose-600" />
                  AI 初审发现{" "}
                  {Math.max(auditIssues.length, parsedAnomalies.length)}{" "}
                  处异常项（点击右侧可立即定位修改）
                </span>
              </div>
              <div className="space-y-2">
                {(auditIssues.length > 0 ? auditIssues : parsedAnomalies).map(
                  (item, idx) => (
                    <div
                      key={idx}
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
                  ),
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-4 py-3 text-xs text-emerald-800">
              <span className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="size-4 text-emerald-600" />
                AI 合规初审通过：当前版本全部 {state.points.length} 个观测点权重和均为 1.00，未检测到阻断异常。
              </span>
              <button
                type="button"
                className={btn}
                onClick={() => setStep(2)}
              >
                查看并核对全部观测点 →
              </button>
            </div>
          )}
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
                当前版本数据已持久保留，可在此按毕业要求筛选、直接核对每个观测点的支撑课程权重条，并进行行内局部微调与单独保存。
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
              {!isFinalized && state.approval?.status!=="待审核" ? (
                <button
                  type="button"
                  disabled={busy || locked || badPoints.length > 0}
                  onClick={async () => {
                    const confirmed = await adminConfirm({
                      title: "提交院级审核",
                      message: `确认将「${state.name} · ${state.version}」（${state.points.length}/${state.points.length} 观测点权重已通过校验）提交院级审核？`,
                      confirmLabel: "确认送审",
                      tone: "primary",
                    });
                    if (!confirmed) return;
                    const ok = await onFinalizePlan(
                      "lock",
                      `在 AI 评价向导中提交审核：${cycle.name} 培养方案`,
                    );
                    if (ok) {
                      setCompletionBanner({
                        title: `步骤 02 已完成：「${state.name} · ${state.version}」已提交审核`,
                        description:
                          "现在可以批量导入课程质量报告或顺手关联教学大纲。",
                        nextStep: 3,
                        nextLabel: "立即进入步骤 03：批量导入课程 OBJ →",
                      });
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Lock className="size-3.5" />
                  提交院级审核
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || locked}
                  onClick={async () => {
                    const confirmed = await adminConfirm({
                      title: "解除方案定版",
                      message:
                        "解除定版后方案将回到「草稿」状态，可重新调整权重后再定版。确认解除？",
                      confirmLabel: "确认解除",
                      tone: "warning",
                    });
                    if (confirmed) {
                      void onFinalizePlan("unlock", "在 AI 评价向导中解除定版以修订");
                    }
                  }}
                  className={btn}
                >
                  <Unlock className="size-3.5" />
                  撤回到草稿
                </button>
              )}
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
              >
                仅看异常 ({auditIssues.length})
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
            <button type="button" className={btn} onClick={() => setStep(1)}>
              ← 返回步骤 1
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setStep(3)}
            >
              核对无误，进入步骤 3：批量上传课程质量报告 →
            </button>
          </div>
        </section>
      )}

      {/* ==================== 步骤 3：一次性批量上传全部课程质量报告 + 批量核对编辑 ==================== */}
      {step === 3 && (
        <div key="step-3" className="wizard-panel-enter space-y-4">
          <section className={card + " space-y-4"}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  步骤 3：一次性批量上传课程教学质量报告 · AI 批量识别 OBJ 分数并核对审核
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  支持一次选中或拖拽全部课程的 PDF/Word 质量报告批量上传，AI 自动匹配支撑课程并提取各 OBJ 达成度与分配比例 α，全部可先编辑审核再一键保存。
                </p>
              </div>
              <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">
                已报送 {submittedCount} / {state.courses.length} 门
              </span>
            </div>

            {/* 多文件拖拽批量上传区 */}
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
                  : "拖入 1 份汇总课程报告（含全部 54 门课程），或一次性多选多份单课报告"}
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
              <div className="mt-3 flex justify-center">
                <label className={primaryBtn + " cursor-pointer"}>
                  <FileUp className="size-4" />
                  {batchParsing
                    ? "AI 正在实时识别课程 OBJ…"
                    : "上传汇总报告 / 批量选择课程质量报告"}
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xlsx,.xls,.csv"
                    hidden
                    disabled={locked || batchParsing || busy}
                    onChange={handleBatchInputChange}
                  />
                </label>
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
                      className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500"
                    />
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
                  </div>
                </div>

                <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
                  {batchItems
                    .filter(
                      (it) =>
                        !batchSearch.trim() ||
                        (it.matchedCourse + it.fileName)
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
                    return (
                      <div
                        key={item.localId}
                        className={
                          "rounded-xl border bg-white p-3.5 text-xs " +
                          (item.saved
                            ? "border-emerald-200 bg-emerald-50/30"
                            : "border-slate-200")
                        }
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <FileText className="size-4 text-indigo-600" />
                            <strong className="text-slate-900">
                              {item.fileName}
                            </strong>
                            <span className="text-slate-400">→ 匹配课程：</span>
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
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800"
                            >
                              {state.courses.map((c) => (
                                <option key={c.name} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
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
                                disabled={!alphaOk || busy || savingBatch}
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
                            <span className="font-semibold text-rose-600">
                              α 合计 {alphaSum.toFixed(7)} ≠ 1.00
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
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
            ) : (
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
                      {cycle.submitted[c.name] ? "（已报送）" : "（待上传）"}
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

          <div className="flex justify-between">
            <button type="button" className={btn} onClick={() => setStep(2)}>
              ← 返回步骤 2
            </button>
            <button
              type="button"
              className={primaryBtn}
              onClick={() => setStep(4)}
            >
              下一步：查看观测点加权计算与可视化 →
            </button>
          </div>
        </div>
      )}

      {/* ==================== 步骤 4：11 项实时达成预览与缺口直达 ==================== */}
      {step === 4 && (
        <section key="step-4" className={card + " wizard-panel-enter space-y-5"}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                步骤 4：11 项毕业要求实时达成预览与缺口直达
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                按培养方案权重实时试算每项毕业要求达成度；蓝色为达标，橙色为低于 {state.threshold.toFixed(2)} 阈值预警，虚线卡片点击可一键回到步骤 3 补录缺课。
              </p>
            </div>
            <span
              className={
                "rounded-full px-3 py-1 text-xs font-bold " +
                (report.ready
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-amber-100 text-amber-800")
              }
            >
              {report.ready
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
                最低毕业要求达成度
              </div>
              <div
                className={
                  "mt-1 text-2xl font-extrabold tabular-nums " +
                  (report.minimum == null
                    ? "text-slate-400"
                    : report.minimum >= state.threshold
                      ? "text-emerald-700"
                      : "text-orange-600")
                }
              >
                {report.minimum != null ? report.minimum.toFixed(4) : "待补齐缺课"}
              </div>
            </div>
          </div>

          {/* 11 项毕业要求实时进度条网格 */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {report.requirements.map((req) => {
              const reqPoints = report.points.filter(
                (p) => Number(p.id.split("-")[0]) === req.id,
              );
              const missingInReq = Array.from(
                new Set(
                  reqPoints.flatMap((p) =>
                    p.details
                      .filter((d) => d.value === null)
                      .map((d) => d.course),
                  ),
                ),
              );
              const warn = req.value !== null && req.value < state.threshold;
              return (
                <div
                  key={req.id}
                  className={
                    "rounded-xl border p-3.5 transition " +
                    (req.value === null
                      ? "border-dashed border-slate-300 bg-slate-50/70"
                      : warn
                        ? "border-orange-300 bg-orange-50/60"
                        : "border-slate-200 bg-white")
                  }
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="truncate text-slate-900">
                      {req.id}. {req.name.split(/[：:]/)[0]}
                    </span>
                    <span
                      className={
                        "shrink-0 tabular-nums " +
                        (req.value === null
                          ? "text-slate-400"
                          : warn
                            ? "text-orange-600"
                            : "text-sky-700")
                      }
                    >
                      {req.value !== null
                        ? `${req.value.toFixed(4)}${warn ? " ⚠" : ""}`
                        : `缺 ${missingInReq.length} 课`}
                    </span>
                  </div>
                  {req.value !== null ? (
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={
                          "h-full rounded-full transition-all " +
                          (warn ? "bg-orange-500" : "bg-sky-600")
                        }
                        style={{
                          width: `${Math.min(100, Math.round(req.value * 100))}%`,
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (missingInReq[0]) {
                          setActiveCourse(missingInReq[0]);
                          setSingleEditorOpen(true);
                        }
                        setStep(3);
                      }}
                      className="mt-2 block truncate text-left text-[11px] font-semibold text-amber-700 underline underline-offset-2 hover:text-indigo-700"
                      title={missingInReq.join("、")}
                    >
                      缺《{missingInReq[0] ?? "支撑课程"}》
                      {missingInReq.length > 1
                        ? ` 等 ${missingInReq.length} 门`
                        : ""}{" "}
                      → 点此补录
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <button type="button" className={btn} onClick={() => setStep(3)}>
              ← 返回步骤 3 补齐缺课
            </button>
            <div className="flex flex-wrap gap-2">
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
          </div>
        </section>
      )}
    </div>
  );
}
