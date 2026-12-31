"use client";
import { ObjectiveLink } from "./objective-detail";
import { previewMinimum, courseProgress } from "@/services/accreditation/helpers";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarRange,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  History,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import { evaluate } from "@/services/accreditation/calculation.mjs";
import {
  formatAttainment,
  resolveCyclePlan,
  summarizeCoursePointMappings,
} from "@/services/accreditation/helpers";
import { planSchema, type Plan, type State } from "@/services/accreditation/schemas";

interface ParsedCyclePlan {
  referenceReport?: Plan["referenceReport"];
  usedAI: boolean;
  source: string;
  name?: string;
  version?: string;
  requirements: string[];
  points: Plan["points"];
  courses: Plan["courses"];
  anomalies: string[];
  diagnosticNote?: string;
}

const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-40";
const primaryBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-800 disabled:opacity-40";

export function InstancesBoard({
  state,
  activeCycleId,
  busy,
  onSelectCycle,
  onNavigateCourses,
  onNavigateOverview,
  onCreateCycle,
  onImportHistoricalCycle,
}: {
  state: State;
  activeCycleId: string;
  busy: boolean;
  onSelectCycle: (cycleId: string) => void;
  onNavigateCourses: (cycleId: string) => void;
  onNavigateOverview: (cycleId: string) => void;
  onCreateCycle: (
    name: string,
    reason: string,
    options?: {
      planVersion?: string;
      copyFromCycleId?: string;
      plan?: Plan;
    },
  ) => Promise<boolean>;
  onImportHistoricalCycle?: (payload: {
    name: string;
    planVersion?: string;
    sourceDocument?: string;
    archivedDate?: string;
    requirements: Array<{ id: number; name: string; value: number }>;
    reason: string;
  }) => Promise<boolean>;
}) {
  const [focusedId, setFocusedId] = useState(
    activeCycleId || state.cycles[0]?.id || "",
  );
  const [viewMode, setViewMode] = useState<"recent3" | "all">("recent3");
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPlanVersion, setNewPlanVersion] = useState("");
  const [planSourceMode, setPlanSourceMode] = useState<"upload" | "copy">("upload");
  const [copyFromCycleId, setCopyFromCycleId] = useState("");
  const [newReason, setNewReason] = useState("");
  const [draggingNewPlan, setDraggingNewPlan] = useState(false);
  const [parsingNewPlan, setParsingNewPlan] = useState(false);
  const [newPlanProgress, setNewPlanProgress] = useState(0);
  const [newPlanStage, setNewPlanStage] = useState("");
  const [newPlanError, setNewPlanError] = useState("");
  const [parsedNewPlan, setParsedNewPlan] = useState<ParsedCyclePlan | null>(null);
  const [uploadedPlanMeta, setUploadedPlanMeta] = useState<{
    name: string;
    sizeLabel: string;
  } | null>(null);
  const newPlanAbortRef = useRef<AbortController | null>(null);
  const newPlanInputRef = useRef<HTMLInputElement | null>(null);

  function resetNewCycleForm() {
    newPlanAbortRef.current?.abort();
    newPlanAbortRef.current = null;
    setNewName("");
    setNewPlanVersion("");
    setCopyFromCycleId("");
    setNewReason("");
    setParsingNewPlan(false);
    setNewPlanProgress(0);
    setNewPlanStage("");
    setNewPlanError("");
    setParsedNewPlan(null);
    setUploadedPlanMeta(null);
  }

  async function handleParseNewCyclePlan(file: File) {
    if (!/\.(pdf|docx?)$/iu.test(file.name)) {
      setNewPlanError("请选择 PDF 或 Word（.doc/.docx）格式的培养方案文件");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setNewPlanError("文件大小超过 20 MB，请压缩后重新上传");
      return;
    }

    newPlanAbortRef.current?.abort();
    const abortController = new AbortController();
    newPlanAbortRef.current = abortController;

    setParsingNewPlan(true);
    setNewPlanError("");
    setParsedNewPlan(null);
    setNewPlanProgress(6);
    setNewPlanStage(`正在上传《${file.name}》…`);

    const safetyTimer = window.setTimeout(() => abortController.abort(), 120_000);
    let targetPercent = 12;
    let finished = false;
    const smoothTimer = window.setInterval(() => {
      setNewPlanProgress((curr) => {
        if (finished) return 100;
        if (curr < targetPercent) {
          const delta = Math.max(0.4, (targetPercent - curr) * 0.22);
          return Number(Math.min(targetPercent, curr + delta).toFixed(1));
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

      let finalData: ParsedCyclePlan | null = null;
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
              data?: ParsedCyclePlan;
              error?: string;
            };
            if (evt.type === "progress") {
              if (typeof evt.percent === "number") {
                targetPercent = Math.max(targetPercent, evt.percent);
              }
              if (evt.stage) setNewPlanStage(evt.stage);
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
          data?: ParsedCyclePlan;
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
      setNewPlanProgress(100);
      setNewPlanStage(
        `${finalData.usedAI ? "AI 识别完成" : "结构提取完成"}：${finalData.requirements.length} 条毕业要求 · ${finalData.points.length} 个观测点 · ${finalData.courses.length} 门支撑课程`,
      );
      setParsedNewPlan(finalData);
      setUploadedPlanMeta({
        name: file.name,
        sizeLabel:
          file.size >= 1024 * 1024
            ? `${(file.size / 1024 / 1024).toFixed(2)} MB`
            : `${Math.max(1, Math.round(file.size / 1024))} KB`,
      });

      const detectedYear =
        finalData.version?.match(/(20\d{2})/)?.[1] ??
        file.name.match(/(20\d{2})/)?.[1];
      if (!newPlanVersion.trim()) {
        setNewPlanVersion(
          finalData.version?.trim() || (detectedYear ? `${detectedYear}版` : ""),
        );
      }
      if (!newName.trim() && detectedYear) {
        setNewName(`${detectedYear}级`);
      }
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
      setNewPlanError(
        aborted
          ? "已取消本次解析或等待超时，可重新上传培养方案文件。"
          : e instanceof Error
            ? e.message
            : "培养方案解析失败，请检查文件格式",
      );
      setNewPlanProgress(0);
    } finally {
      window.clearInterval(smoothTimer);
      window.clearTimeout(safetyTimer);
      if (newPlanAbortRef.current === abortController) {
        newPlanAbortRef.current = null;
      }
      setParsingNewPlan(false);
    }
  }

  function handleDropNewPlan(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDraggingNewPlan(false);
    if (parsingNewPlan) return;
    const file = event.dataTransfer.files?.[0];
    if (file) void handleParseNewCyclePlan(file);
  }
  const [histOpen, setHistOpen] = useState(false);
  const [histName, setHistName] = useState("2023级");
  const [histVersion, setHistVersion] = useState("2023版");
  const [histDate, setHistDate] = useState("2023-07-15");
  const [histSourceDoc, setHistSourceDoc] = useState("");
  const [histError, setHistError] = useState("");
  const [histValues, setHistValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(state.requirements.map((_, i) => [i + 1, "0.6800"])),
  );

  function handleDownloadHistTemplate() {
    const rows = [
      ["毕业要求编号", "毕业要求名称", "当年达成度(0~1)"],
      ...state.requirements.map((req, idx) => [
        String(idx + 1),
        req.split(/[：:]/)[0],
        "0.6800",
      ]),
    ];
    const csv = rows
      .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${state.name}-历史届次达成度补录模板.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleHistCsvUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setHistSourceDoc(file.name);
    setHistError("");
    if (/\.csv$/i.test(file.name)) {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const nextVals: Record<number, string> = { ...histValues };
      let matched = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i]
          .split(",")
          .map((c) => c.trim().replace(/^"|"$/g, ""));
        const idNum = Number(cols[0]?.replace(/[^\d]/g, ""));
        const rawScore = cols[2] ?? cols[1] ?? "";
        const num = Number(rawScore.replace("%", ""));
        if (idNum >= 1 && idNum <= state.requirements.length && Number.isFinite(num)) {
          const normalized = num > 1 ? num / 100 : num;
          if (normalized >= 0 && normalized <= 1) {
            nextVals[idNum] = normalized.toFixed(4);
            matched++;
          }
        }
      }
      setHistValues(nextVals);
      if (matched === 0) {
        setHistError("未在 CSV 中识别到有效达成度列，可直接在下方手动核对填写。");
      }
    }
  }

  useEffect(() => { if (activeCycleId) setFocusedId(activeCycleId); }, [activeCycleId]);
  const summaries = useMemo(() => {
    return state.cycles.map((c) => {
      const cyclePlan = c.plan ?? state;
      const submittedCount = courseProgress(cyclePlan, c).received;
      const pct = cyclePlan.courses.length
        ? Math.round((submittedCount / cyclePlan.courses.length) * 100)
        : 0;
      let rep = c.archivedReport;
      if (!rep) {
        try {
          rep = evaluate(state as unknown as Plan, c.id);
        } catch {
          rep = undefined;
        }
      }
      const passReqs = rep
        ? rep.requirements.filter(
            (r) => r.value !== null && r.value >= cyclePlan.threshold,
          ).length
        : 0;
      const minVal = rep ? previewMinimum(rep) : null;
      const boundVersion =
        c.plan?.version ||
        c.planVersion ||
        (c.sourceVersions &&
        typeof c.sourceVersions === "object" &&
        "planVersion" in c.sourceVersions &&
        typeof (c.sourceVersions as { planVersion?: unknown }).planVersion ===
          "string"
          ? (c.sourceVersions as { planVersion: string }).planVersion
          : state.version);
      return {
        cycle: c,
        submittedCount,
        totalCourses: cyclePlan.courses.length,
        totalReqs: rep?.requirements.length ?? cyclePlan.requirements.length,
        boundVersion,
        isIndependentPlan: Boolean(c.plan),
        pct,
        rep,
        passReqs,
        minVal,
      };
    });
  }, [state]);

  const focused =
    summaries.find((s) => s.cycle.id === focusedId) ?? summaries[0];
  // 默认只展示最近 3 届实例卡片，避免多年份后卡片多行堆叠；更多历史届次在「历年全部」表中纵览
  const recentSummaries = useMemo(() => {
    const base = summaries.slice(0, 3);
    if (
      focused &&
      !base.some((item) => item.cycle.id === focused.cycle.id)
    ) {
      return [focused, ...base.slice(0, 2)];
    }
    return base;
  }, [summaries, focused]);

  const focusedCourseRows = useMemo(() => {
    if (!focused) return [];
    const c = focused.cycle;
    const cyclePlan = resolveCyclePlan(state, c);
    return cyclePlan.courses
      .map((course) => {
        const scores = c.scores[course.name] ?? {};
        const mapping = summarizeCoursePointMappings(
          cyclePlan,
          course.name,
          scores,
        );
        const objList = course.goals.map((g) => {
          const score = scores[g.id];
          return {
            id: g.id,
            score: typeof score === "number" ? score : null,
          };
        });
        const scoredValues = objList
          .map((o) => o.score)
          .filter((v): v is number => v !== null);
        const minObj =
          scoredValues.length > 0 ? Math.min(...scoredValues) : null;
        const cohortEntries = (c.cohort ?? []).filter(
          (co) => co.course === course.name,
        );
        const participants =
          cohortEntries.length > 0
            ? cohortEntries.reduce((sum, item) => sum + item.count, 0)
            : null;
        return {
          name: course.name,
          submitted: Boolean(c.submitted[course.name]),
          objList,
          minObj,
          mapping,
          participants,
        };
      })
      .sort((a, b) => Number(b.submitted) - Number(a.submitted));
  }, [focused, state]);

  return (
    <div className="space-y-5">
      {/* 顶部轻量标题与最近三年 / 历年全部切换（去掉冗余白卡外框） */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <CalendarRange className="size-4 text-sky-700" />
            历届评价档案看板（共 {state.cycles.length} 届）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            默认聚焦展示最近 3 届评价档案实景卡片，更早的历史届次可一键切至「历年全部」检索查阅。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode("recent3")}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (viewMode === "recent3"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              最近三年实景
            </button>
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={
                "rounded-lg px-3 py-1.5 text-xs font-bold transition " +
                (viewMode === "all"
                  ? "bg-white text-sky-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900")
              }
            >
              历年全部 ({state.cycles.length} 届)
            </button>
          </div>
          {onImportHistoricalCycle && (
            <button
              type="button"
              className={btn}
              onClick={() => {
                setHistError("");
                setHistOpen(true);
              }}
            >
              <History className="size-3.5 text-sky-700" />
              补录历史归档届次
            </button>
          )}
          <button
            type="button"
            className={primaryBtn}
            onClick={() => setShowNew((v) => !v)}
          >
            <Plus className="size-3.5" />
            {showNew ? "收起新建" : "新建届次档案"}
          </button>
        </div>
      </div>

      {showNew && (
        <div className="space-y-4 rounded-2xl border border-sky-200 bg-sky-50/50 p-4">
          {/* 第一行：培养方案来源切换 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-sky-200/80 bg-white p-1">
              <button
                type="button"
                onClick={() => setPlanSourceMode("upload")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (planSourceMode === "upload"
                    ? "bg-sky-700 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900")
                }
              >
                <Sparkles className="size-3.5" />
                上传培养方案 AI 识别
              </button>
              <button
                type="button"
                onClick={() => setPlanSourceMode("copy")}
                className={
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition " +
                  (planSourceMode === "copy"
                    ? "bg-sky-700 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900")
                }
              >
                <Copy className="size-3.5" />
                从已有届次 / 基准复制
              </button>
            </div>
            <span className="text-[11px] text-slate-500">
              {planSourceMode === "upload"
                ? "适合新建历史届次或新版方案：直接上传该届 PDF/Word 培养方案，自动识别毕业要求、观测点与支撑课程。"
                : "适合沿用已有培养方案结构的届次：复制独立副本后仍可单独修订权重与课程目标。"}
            </span>
          </div>

          {/* 方案来源区域 */}
          {planSourceMode === "upload" ? (
            <div className="space-y-2.5">
              <input
                ref={newPlanInputRef}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void handleParseNewCyclePlan(file);
                }}
              />
              {parsingNewPlan ? (
                <div className="rounded-xl border border-indigo-200 bg-white p-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
                      <Loader2 className="size-4 animate-spin" />
                      <span>{newPlanStage || "正在识别培养方案…"}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-indigo-700 tabular-nums">
                        {Math.round(newPlanProgress)}%
                      </span>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                        onClick={() => newPlanAbortRef.current?.abort()}
                      >
                        <X className="size-3" />
                        取消
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-sky-500 transition-[width] duration-200"
                      style={{ width: `${Math.min(100, Math.max(4, newPlanProgress))}%` }}
                    />
                  </div>
                </div>
              ) : parsedNewPlan && uploadedPlanMeta ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-slate-900">
                          {uploadedPlanMeta.name}
                        </span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          {parsedNewPlan.usedAI ? "AI 识别成功" : "结构提取成功"} ·{" "}
                          {uploadedPlanMeta.sizeLabel}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        已识别 {parsedNewPlan.requirements.length} 条毕业要求 ·{" "}
                        {parsedNewPlan.points.length} 个观测点 ·{" "}
                        {parsedNewPlan.courses.length} 门支撑课程
                        {parsedNewPlan.anomalies.length > 0 && (
                          <span className="ml-2 inline-flex items-center gap-0.5 font-medium text-amber-700">
                            <AlertTriangle className="size-3" />
                            {parsedNewPlan.anomalies.length} 处权重/支撑项待创建后核对
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className={btn}
                      onClick={() => newPlanInputRef.current?.click()}
                    >
                      <FileText className="size-3.5 text-sky-700" />
                      重新上传
                    </button>
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-600"
                      title="清除已识别方案"
                      onClick={() => {
                        setParsedNewPlan(null);
                        setUploadedPlanMeta(null);
                        setNewPlanError("");
                      }}
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDraggingNewPlan(true);
                  }}
                  onDragLeave={() => setDraggingNewPlan(false)}
                  onDrop={handleDropNewPlan}
                  onClick={() => newPlanInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      newPlanInputRef.current?.click();
                    }
                  }}
                  className={
                    "flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 transition " +
                    (draggingNewPlan
                      ? "border-sky-500 bg-sky-100/60"
                      : "border-sky-300 bg-white/90 hover:border-sky-400 hover:bg-white")
                  }
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 ring-1 ring-sky-200/80">
                      <UploadCloud className="size-4" />
                    </span>
                    <div className="text-xs">
                      <p className="font-semibold text-slate-800">
                        点击或拖拽上传该届培养方案（PDF / Word）
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        与「培养方案 AI 解析」同源引擎，自动提取毕业要求、观测点权重矩阵与支撑课程（≤ 20 MB）
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-200">
                    <Upload className="size-3.5" />
                    选择培养方案文件
                  </span>
                </div>
              )}

              {newPlanError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {newPlanError}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">复制来源：</span>
              <select
                className="min-w-64 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none focus:border-sky-500"
                value={copyFromCycleId}
                onChange={(e) => setCopyFromCycleId(e.target.value)}
              >
                <option value="">默认从当前专业基准复制独立方案</option>
                {state.cycles
                  .filter((c) => c.phase !== "历史补录")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      基于「{c.name}（{c.plan?.version || c.planVersion || state.version}）」复制独立方案
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* 第二行：届次基础信息与提交按钮 */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              className="w-40 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500"
              placeholder="届次年级（如 2022级）"
              value={newName}
              onChange={(e) => {
                const v = e.target.value;
                setNewName(v);
                if (!newPlanVersion && /^\d{4}级$/.test(v.trim())) {
                  setNewPlanVersion(v.trim().replace("级", "版"));
                }
              }}
            />
            <input
              type="text"
              className="w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500"
              placeholder="绑定培养方案版本（如 2022版）"
              value={newPlanVersion}
              onChange={(e) => setNewPlanVersion(e.target.value)}
            />
            <input
              type="text"
              className="min-w-56 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-sky-500"
              placeholder="创建依据（选填，留空自动生成审计说明）"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
            />
            <button
              type="button"
              disabled={
                busy ||
                parsingNewPlan ||
                !newName.trim() ||
                (planSourceMode === "upload" && !parsedNewPlan)
              }
              className={primaryBtn}
              onClick={async () => {
                const trimmedName = newName.trim();
                const resolvedVersion =
                  newPlanVersion.trim() ||
                  (planSourceMode === "upload"
                    ? parsedNewPlan?.version?.trim()
                    : undefined) ||
                  (trimmedName.endsWith("级")
                    ? trimmedName.replace(/级$/u, "版")
                    : state.version);
                const resolvedReason =
                  newReason.trim() ||
                  (planSourceMode === "upload" && parsedNewPlan
                    ? `上传《${parsedNewPlan.source}》识别并创建 ${trimmedName}（${resolvedVersion}）独立培养方案`
                    : `启动 ${trimmedName}（${resolvedVersion}）独立培养方案与毕业要求评价`);

                let planPayload: Plan | undefined;
                if (planSourceMode === "upload" && parsedNewPlan) {
                  try {
                    planPayload = planSchema.parse({
                      threshold: state.threshold,
                      source: parsedNewPlan.source,
                      referenceReport: parsedNewPlan.referenceReport,
                      requirements: parsedNewPlan.requirements,
                      points: parsedNewPlan.points,
                      courses: parsedNewPlan.courses,
                      name: state.name,
                      version: resolvedVersion,
                      confirmed: false,
                    });
                  } catch (err) {
                    setNewPlanError(
                      err instanceof Error
                        ? `识别结果校验未通过：${err.message}`
                        : "识别结果校验未通过，请重新上传",
                    );
                    return;
                  }
                }

                const ok = await onCreateCycle(trimmedName, resolvedReason, {
                  planVersion: resolvedVersion,
                  copyFromCycleId:
                    planSourceMode === "copy"
                      ? copyFromCycleId || undefined
                      : undefined,
                  plan: planPayload,
                });
                if (ok) {
                  resetNewCycleForm();
                  setShowNew(false);
                }
              }}
            >
              {planSourceMode === "upload"
                ? "确认创建并绑定识别方案"
                : "确认创建独立届次"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            每个新建届次均持有独立的培养方案版本副本，互不影响历史或现行届次；创建后可直接切入该届次核对权重与导入课程成绩。
          </p>
        </div>
      )}

      {viewMode === "all" ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              历年全部专业实例总览表（{summaries.length} 届）
            </h3>
            <span className="text-xs text-slate-500">
              点击任意届次即可查看其年度实景快照
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">年级批次</th>
                  <th className="px-3 py-2.5 font-semibold">绑定方案</th>
                  <th className="px-3 py-2.5 font-semibold">状态</th>
                  <th className="px-3 py-2.5 font-semibold">课程归集</th>
                  <th className="px-3 py-2.5 font-semibold">最低达成度</th>
                  <th className="px-3 py-2.5 font-semibold">达标项</th>
                  <th className="px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summaries.map(
                  ({
                    cycle,
                    submittedCount,
                    totalCourses,
                    totalReqs,
                    boundVersion,
                    isIndependentPlan,
                    pct,
                    passReqs,
                    rep, minVal,
                  }) => (
                    <tr key={cycle.id} className="hover:bg-slate-50/60">
                      <td className="px-3 py-3 font-bold text-slate-900">
                        {cycle.name} · {state.name}
                      </td>
                      <td className="px-3 py-3 text-slate-600">
                        <span>{boundVersion}</span>
                        {isIndependentPlan && (
                          <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                            独立方案
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={
                            "rounded-full px-2 py-0.5 font-bold " +
                            (cycle.locked
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-sky-100 text-sky-800")
                          }
                        >
                          {cycle.phase === "历史补录" ? "历史补录" : cycle.locked ? "已归档" : cycle.phase ?? "评价中"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-slate-600 tabular-nums">
                        {cycle.phase === "历史补录" ? "仅汇总" : `${submittedCount}/${totalCourses}（${pct}%）`}
                      </td>
                      <td className="px-3 py-3 font-bold tabular-nums">
                        {minVal !== null ? minVal.toFixed(4) + (rep?.minimum == null ? "（试算）" : "") : "待完成"}
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {passReqs} / {totalReqs}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedId(cycle.id);
                            onSelectCycle(cycle.id);
                            setViewMode("recent3");
                          }}
                          className="font-semibold text-sky-700 hover:underline"
                        >
                          查看实景快照
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* 最近三年实景卡片网格（固定最多 3 列，清爽不溢出） */
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {recentSummaries.map(
            ({
              cycle,
              submittedCount,
              totalCourses,
              totalReqs,
              boundVersion,
              isIndependentPlan,
              pct,
              passReqs,
              rep, minVal,
            }) => {
              const active = focused?.cycle.id === cycle.id;
              return (
                <button
                  key={cycle.id}
                  type="button"
                  onClick={() => {
                    setFocusedId(cycle.id);
                    onSelectCycle(cycle.id);
                  }}
                  className={
                    "rounded-2xl border-[1.5px] p-5 text-left transition-all " +
                    (active
                      ? "border-sky-600 bg-gradient-to-b from-sky-50/70 to-white shadow-md"
                      : "border-slate-200/90 bg-white hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-xs")
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={
                        "rounded-full px-2.5 py-0.5 text-[11px] font-bold " +
                        (cycle.locked
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-sky-100 text-sky-800")
                      }
                    >
                      {cycle.phase === "历史补录" ? "历史补录" : cycle.locked ? "已归档快照" : cycle.phase ?? "评价中"}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      绑定：{boundVersion}
                      {isIndependentPlan ? " · 独立版" : ""}
                    </span>
                  </div>
                  <div className="mt-2.5 text-base font-extrabold text-slate-900">
                    {cycle.name} · {state.name}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      最低达成度：
                      <strong
                        className={
                          "ml-1 tabular-nums " +
                          (minVal === null
                            ? "text-slate-400"
                            : minVal >= (cycle.plan ?? state).threshold
                              ? "text-emerald-700"
                              : "text-rose-700")
                        }
                      >
                        {minVal !== null ? minVal.toFixed(4) + (rep?.minimum == null ? "（试算）" : "") : "待完成"}
                      </strong>
                    </span>
                    <span className="tabular-nums">
                      达标{" "}
                      <strong>
                        {passReqs} / {totalReqs}
                      </strong>
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-600 to-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between text-[11px] text-slate-500 tabular-nums">
                    <span>课程目标达成数据归集</span>
                    <span>
                      {cycle.phase === "历史补录" ? "仅汇总" : `${submittedCount} / ${totalCourses} 门（${pct}%）`}
                    </span>
                  </div>
                </button>
              );
            },
          )}
        </div>
      )}

      {/* 选中年度的实景快照明细 */}
      {focused && focused.cycle.phase !== "历史补录" && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {focused.cycle.name} · {state.name} 年度实景快照
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                展示该届支撑课程关联的课程目标（OBJ）占比、参评人数与当年课程达成度。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primaryBtn}
                onClick={() => onNavigateCourses(focused.cycle.id)}
              >
                进入课程目标达成数据
                <ArrowRight className="size-3.5" />
              </button>
              <button
                type="button"
                className={btn}
                onClick={() => onNavigateOverview(focused.cycle.id)}
              >
                查看该届毕业要求达成度
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">支撑课程</th>
                  <th className="px-3 py-2.5 font-semibold">
                    课程目标（OBJ）达成度
                  </th>
                  <th className="px-3 py-2.5 font-semibold">指标点映射</th>
                  <th className="px-3 py-2.5 font-semibold">有效参评人数</th>
                  <th className="px-3 py-2.5 text-right font-semibold">
                    最低 OBJ 值
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {focusedCourseRows.slice(0, 20).map((row) => (
                  <tr key={row.name} className="hover:bg-slate-50/50">
                    <td className="px-3 py-2.5 font-semibold text-slate-800">
                      {row.name}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.objList.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {row.objList.map((o) => (
                            <ObjectiveLink course={row.name} goal={o.id} cycleId={focused?.cycle.id}
                              key={o.id}
                              className={
                                "rounded-md px-2 py-0.5 font-medium tabular-nums " +
                                (o.score !== null && o.score < (focused?.cycle.plan ?? state).threshold
                                  ? "bg-rose-50 text-rose-800"
                                  : "bg-indigo-50 text-indigo-800")
                              }
                            >
                              {o.id} ·{" "}
                              {o.score !== null
                                ? formatAttainment(o.score, 4, "—")
                                : "—"}
                            </ObjectiveLink>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">尚未配置 OBJ</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {row.mapping.totalPoints > 0 ? (
                        <span
                          className={
                            row.mapping.allConfigured
                              ? "font-semibold text-emerald-700"
                              : "font-semibold text-amber-700"
                          }
                        >
                          {row.mapping.configuredPoints}/{row.mapping.totalPoints}{" "}
                          指标已核定 OBJ
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums">
                      {row.participants !== null ? `${row.participants} 人` : "—"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                      {row.minObj !== null ? (
                        <span
                          className={
                            row.minObj >= (focused?.cycle.plan ?? state).threshold
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }
                        >
                          {formatAttainment(row.minObj, 4)}
                        </span>
                      ) : (
                        <span className="text-slate-400">待报送</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {focusedCourseRows.length > 20 && (
            <p className="mt-2 text-right text-[11px] text-slate-400">
              仅展示前 20 门课程预览，完整 {focusedCourseRows.length} 门课程请点击右上角「进入课程目标达成数据」。
            </p>
          )}
        </section>
      )}

      {/* 补录历史归档届次弹窗（统一 AdminModal） */}
      <AdminModal
        open={histOpen}
        onClose={() => setHistOpen(false)}
        busy={busy}
        size="xl"
        badge={
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
            <History className="size-3" />
            历史归档快照直录
          </span>
        }
        title={`补录「${state.name}」历史归档届次`}
        description="上传往年培养方案/达成度 CSV（或直接填写当年 11 项毕业要求达成度），保存后即冻结为历史归档快照，立即用于「毕业要求评价报告」同期对比，无需重走当前学期审批流。"
        footer={
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setHistOpen(false)}
              className={btn}
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy || !histName.trim()}
              onClick={async () => {
                if (!onImportHistoricalCycle) return;
                setHistError("");
                const reqs: Array<{ id: number; name: string; value: number }> = [];
                for (let i = 0; i < state.requirements.length; i++) {
                  const id = i + 1;
                  const raw = Number(histValues[id]);
                  if (!Number.isFinite(raw) || raw < 0 || raw > 1) {
                    setHistError(`毕业要求 GR${id} 的达成度须在 0.0000 至 1.0000 之间`);
                    return;
                  }
                  reqs.push({
                    id,
                    name: state.requirements[i],
                    value: Number(raw.toFixed(4)),
                  });
                }
                const ok = await onImportHistoricalCycle({
                  name: histName.trim(),
                  planVersion: histVersion.trim() || undefined,
                  sourceDocument: histSourceDoc.trim() || undefined,
                  archivedDate: histDate || undefined,
                  requirements: reqs,
                  reason: `补录历史归档届次：${histName.trim()}（${histVersion.trim() || "往年版本"}）`,
                });
                if (ok) setHistOpen(false);
              }}
              className={primaryBtn}
            >
              {busy ? "正在保存…" : "保存并冻结为历史归档"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {histError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {histError}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                历史届次名称
              </label>
              <input
                type="text"
                value={histName}
                onChange={(e) => setHistName(e.target.value)}
                placeholder="例如：2023级"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                对应培养方案版本
              </label>
              <input
                type="text"
                value={histVersion}
                onChange={(e) => setHistVersion(e.target.value)}
                placeholder="例如：2023版"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                历史归档日期
              </label>
              <input
                type="date"
                value={histDate}
                onChange={(e) => setHistDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-sky-200 bg-sky-50/50 px-4 py-3 text-xs">
            <div className="text-slate-600">
              <strong className="text-slate-800">可选上传往年文件：</strong>
              上传 CSV 可自动回填下方 11 项数值，或上传往年 PDF/Word 方案作为归档来源凭证。
              {histSourceDoc && (
                <span className="ml-2 font-semibold text-emerald-700">
                  已选：{histSourceDoc}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadHistTemplate}
                className={btn}
              >
                <Download className="size-3.5" />
                下载 CSV 模板
              </button>
              <label className={btn + " cursor-pointer"}>
                <Upload className="size-3.5" />
                上传往年 CSV / 方案
                <input
                  type="file"
                  accept=".csv,.pdf,.doc,.docx"
                  hidden
                  onChange={(e) => void handleHistCsvUpload(e)}
                />
              </label>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-700">
                当年 {state.requirements.length} 项毕业要求达成度快照（0.0000 ~ 1.0000）
              </span>
              <span className="text-slate-400">
                达标阈值 {state.threshold.toFixed(2)}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {state.requirements.map((req, idx) => {
                const id = idx + 1;
                const valNum = Number(histValues[id]);
                const warn = Number.isFinite(valNum) && valNum < state.threshold;
                return (
                  <div
                    key={id}
                    className={
                      "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs " +
                      (warn
                        ? "border-orange-200 bg-orange-50/40"
                        : "border-slate-200 bg-white")
                    }
                  >
                    <span className="truncate font-semibold text-slate-800" title={req}>
                      GR{id}. {req.split(/[：:]/)[0]}
                    </span>
                    <input
                      type="number"
                      step="0.0001"
                      min="0"
                      max="1"
                      value={histValues[id] ?? ""}
                      onChange={(e) =>
                        setHistValues((prev) => ({
                          ...prev,
                          [id]: e.target.value,
                        }))
                      }
                      className="w-24 shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-mono font-bold text-slate-900 outline-none focus:border-sky-500"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
