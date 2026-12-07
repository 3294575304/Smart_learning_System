"use client";

import { KnowledgeGraphNodeType, QuestionType } from "@prisma/client";
import { Check, ChevronDown, ChevronUp, Search, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  CandidateReview,
  type Candidate,
} from "@/components/questions/ai/candidate-review";
import { AIObjectivePicker } from "@/components/questions/ai-objective-picker";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { FileDropzone } from "@/components/ui/file-dropzone";
import {
  isAiBatchTerminalStatus,
  presentAiBatchStatus,
} from "@/services/ai-question-generation/presenters";
import {
  genericGenerationObjectives,
  groupGenerationConcepts,
  maxGenerationConcepts,
} from "@/services/ai-question-generation/selection";
import { mappedObjectiveCodes } from "@/services/question-objectives/mapping-scope";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

export { CandidateReview, type Candidate };

interface CourseOption {
  id: string;
  name: string;
  term: string;
  questionCategoryId: string;
  objectives: Array<{ code: string; title: string }>;
  currentPublishedKnowledgeGraphVersion: {
    id: string;
    nodes: Array<{
      id: string;
      conceptId: string;
      code: string;
      name: string;
      nodeType: KnowledgeGraphNodeType;
      sortOrder: number;
      chapterIds: string[];
      objectiveCodes: string[];
    }>;
  } | null;
}

interface BatchSummary {
  id: string;
  mode: string;
  status: string;
  requestedCount: number;
  generatedCount: number;
  failedCount: number;
  createdAt: Date | string;
  course: { name: string };
}

export interface BatchDetail {
  id: string;
  courseId: string;
  mode: string;
  status: string;
  requestedCount: number;
  generatedCount: number;
  failedCount: number;
  errorCode: string | null;
  failureDetails: Array<{ ordinal: number; type: QuestionType; code: string }>;
  candidates: Candidate[];
  objectives: Array<{ code: string; title: string }>;
  hasSyllabus: boolean;
  job: { status: string; progress: number; errorCode: string | null } | null;
}

const TYPES = Object.values(QuestionType);
const MODES = [
  ["RANGE", "按范围生成"],
  ["ANALOGY", "举一反三"],
  ["FILE", "按文件生成"],
] as const;

const TONE_CLASS = {
  neutral: "border-slate-200 bg-slate-100 text-slate-600",
  info: "border-[#1b56e8]/25 bg-[#eef4ff] text-[#1b56e8]",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
} as const;

const INPUT_CLASS =
  "w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 outline-none transition focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15";

export function readableFailure(code: string): string {
  if (code.startsWith("SCHEMA:")) {
    const detail = code.split(":").slice(2).join(":");
    return detail && detail !== "custom"
      ? `AI 返回的题目未通过校验：${detail}`
      : "AI 返回的题目字段不完整或格式无效";
  }
  if (code.startsWith("PROVIDER:"))
    return "AI 服务请求失败，请检查服务状态后重试";
  if (code === "REVIEW_REJECTED") return "AI 复核发现事实、答案或表述问题";
  if (code === "PROGRAMMING_TEST_FAILED")
    return "参考代码或测试用例未通过沙箱验证，已阻止进入审核区";
  if (code === "SANDBOX_UNAVAILABLE")
    return "隔离沙箱暂不可用，恢复后可重试生成";
  const messages: Record<string, string> = {
    题目数量与请求不一致: "AI 返回的题目数量不符",
    题型与请求不一致: "题型不符合设置",
    选项数量与请求不一致: "选项数量不符合设置",
    编程判题配置缺失或多余: "编程题判题配置无效",
    "编程题测试用例超过 10 个": "编程题测试用例过多",
    引用了不存在的证据: "题目引用的来源不存在",
    生成题与现有题重复: "题干与本批或题库已有题目重复",
    题干包含来源提示: "题干包含不适合学生阅读的来源提示",
    主知识点不在正式图谱范围内: "主知识点不属于本次正式图谱范围",
    主知识点不符合本题分配的知识点: "主知识点与本题分配的知识点不一致",
  };
  return messages[code] ?? "生成结果未通过校验，请重试";
}

function initialCounts(): Record<QuestionType, number> {
  return Object.fromEntries(
    TYPES.map((type) => [type, type === QuestionType.SINGLE_CHOICE ? 1 : 0]),
  ) as Record<QuestionType, number>;
}

type CandidateFilter = "ALL" | "REVIEW" | "CONFIRMED" | "DISCARDED";

export function AIQuestionWorkspace({
  options,
  initialBatches,
  initialCourseId,
}: {
  options: {
    courses: CourseOption[];
    sourceQuestions: Array<{
      id: string;
      questionCategoryId: string | null;
      title: string;
      type: QuestionType;
    }>;
  };
  initialBatches: BatchSummary[];
  initialCourseId?: string;
}) {
  const [courseId, setCourseId] = useState(
    initialCourseId ?? options.courses[0]?.id ?? "",
  );
  const [mode, setMode] = useState<"RANGE" | "ANALOGY" | "FILE">("RANGE");
  const [chapterCode, setChapterCode] = useState("");
  const [conceptIds, setConceptIds] = useState<string[]>([]);
  const [sourceQuestionId, setSourceQuestionId] = useState("");
  const [sourceSearch, setSourceSearch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [objectiveCodes, setObjectiveCodes] = useState<string[]>([]);
  const [conceptSearch, setConceptSearch] = useState("");
  const [counts, setCounts] = useState(initialCounts);
  const [singleChoiceOptions, setSingleChoiceOptions] = useState(4);
  const [multipleChoiceOptions, setMultipleChoiceOptions] = useState(4);

  const [batches, setBatches] = useState(initialBatches);
  const [batchId, setBatchId] = useState("");
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [configCollapsed, setConfigCollapsed] = useState(false);
  const [candidateFilter, setCandidateFilter] =
    useState<CandidateFilter>("ALL");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deletingBatchId, setDeletingBatchId] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [pendingDeleteBatch, setPendingDeleteBatch] =
    useState<BatchSummary | null>(null);
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);

  const [conceptSelections, setConceptSelections] = useState<
    Record<string, string>
  >({});
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const reviewSectionRef = useRef<HTMLDivElement>(null);

  const course = options.courses.find((item) => item.id === courseId);
  const { chapters, groups } = groupGenerationConcepts(
    course?.currentPublishedKnowledgeGraphVersion?.nodes ?? [],
    mode === "RANGE" ? chapterCode : "",
  );
  const points = groups.flatMap((group) => group.points);
  const selectedPoints = points.filter((point) =>
    conceptIds.includes(point.conceptId),
  );
  const mappedCodes = mappedObjectiveCodes(
    selectedPoints.length ? selectedPoints : points,
  );
  const officialOptions = course?.objectives ?? [];
  const scopedOptions = officialOptions.filter(({ code }) =>
    mappedCodes.includes(code),
  );
  const objectiveOptions = officialOptions.length
    ? scopedOptions.length
      ? scopedOptions
      : officialOptions
    : genericGenerationObjectives;
  const selectedObjectiveCodes = objectiveCodes.filter((code) =>
    objectiveOptions.some((option) => option.code === code),
  );
  const search = conceptSearch.trim().normalize("NFKC").toLowerCase();
  const visibleGroups = groups
    .map(({ chapter, points }) => ({
      chapter,
      points: points.filter((item) =>
        `${item.code} ${item.name}`
          .normalize("NFKC")
          .toLowerCase()
          .includes(search),
      ),
    }))
    .filter(({ points }) => points.length > 0);

  const sourceQuestions = useMemo(() => {
    const kw = sourceSearch.trim().toLowerCase();
    return options.sourceQuestions.filter((item) => {
      if (item.questionCategoryId !== course?.questionCategoryId) return false;
      if (!kw) return true;
      return `${QUESTION_TYPE_LABELS[item.type]} ${item.title}`
        .toLowerCase()
        .includes(kw);
    });
  }, [options.sourceQuestions, course?.questionCategoryId, sourceSearch]);

  const total = useMemo(
    () => Object.values(counts).reduce((sum, count) => sum + count, 0),
    [counts],
  );

  const refreshBatches = useCallback(async () => {
    const refreshed = await requestQuestionApi<BatchSummary[]>(
      "/api/teacher/ai-question-batches",
      { cache: "no-store" },
    );
    if (refreshed.success) setBatches(refreshed.data);
  }, []);

  const loadBatch = useCallback(
    async (id: string) => {
      const result = await requestQuestionApi<BatchDetail>(
        `/api/teacher/ai-question-batches/${id}`,
        { cache: "no-store" },
      );
      if (result.success) {
        setBatch(result.data);
        if (isAiBatchTerminalStatus(result.data.status)) {
          void refreshBatches();
        }
      } else {
        setError(result.error);
      }
    },
    [refreshBatches],
  );

  // 切换批次时加载详情
  useEffect(() => {
    if (!batchId) return;
    setEditingIds({});
    setConceptSelections({});
    setCandidateFilter("ALL");
    void loadBatch(batchId);
  }, [batchId, loadBatch]);

  // 条件轮询：仅在 PENDING / RUNNING 状态每 3 秒拉取，进入终态立即停止
  useEffect(() => {
    if (!batchId) return;
    if (
      batch &&
      batch.id === batchId &&
      isAiBatchTerminalStatus(batch.status)
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      void loadBatch(batchId);
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [batchId, batch, loadBatch]);

  async function generate() {
    setError("");
    setNotice("");
    if (!courseId || total < 1 || total > 20) {
      setError("请选择课程，并设置 1–20 道题");
      return;
    }
    if (mode === "RANGE" && !course?.currentPublishedKnowledgeGraphVersion) {
      setError("该课程尚未发布正式知识图谱");
      return;
    }
    if (mode === "ANALOGY" && !sourceQuestionId) {
      setError("请选择原题");
      return;
    }
    if (mode === "FILE" && !file) {
      setError("请选择出题文件");
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set(
      "request",
      JSON.stringify({
        courseId,
        mode,
        chapterCode: mode === "RANGE" ? chapterCode || null : null,
        conceptIds: groups.flatMap(({ points }) =>
          points
            .filter(({ conceptId }) => conceptIds.includes(conceptId))
            .map(({ conceptId }) => conceptId),
        ),
        sourceQuestionId: mode === "ANALOGY" ? sourceQuestionId : null,
        objectiveCodes: selectedObjectiveCodes,
        counts,
        singleChoiceOptions,
        multipleChoiceOptions,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    if (mode === "FILE" && file) form.set("file", file);
    const result = await requestQuestionApi<{ id: string }>(
      "/api/teacher/ai-question-batches",
      { method: "POST", body: form },
    );
    setBusy(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setBatchId(result.data.id);
    setConfigCollapsed(true);
    setNotice("任务已入队，下方审核区会自动更新生成进度。");
    await refreshBatches();
    requestAnimationFrame(() =>
      reviewSectionRef.current?.scrollIntoView({ behavior: "smooth" }),
    );
  }

  async function retry() {
    if (!batchId) return;
    setBusy(true);
    setError("");
    const result = await requestQuestionApi<{ id: string }>(
      `/api/teacher/ai-question-batches/${batchId}/retry`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setNotice("已重新入队，只补齐尚未生成的题目。");
    await loadBatch(batchId);
  }

  async function executeDeleteBatch(item: BatchSummary) {
    setDeletingBatchId(item.id);
    setDeleteError("");
    const result = await requestQuestionApi<{ deleted: boolean }>(
      `/api/teacher/ai-question-batches/${item.id}`,
      { method: "DELETE" },
    );
    setDeletingBatchId("");
    setPendingDeleteBatch(null);
    if (!result.success) {
      setDeleteError(result.error);
      return;
    }
    await refreshBatches();
    if (batchId === item.id) {
      setBatchId("");
      setBatch(null);
      setConfigCollapsed(false);
      setError("");
    }
    setNotice("任务已从最近列表移除，已入库题目保留。");
  }

  async function executeConfirmAll() {
    if (!batch) return;
    setConfirmAllOpen(false);
    if (Object.values(editingIds).some(Boolean)) {
      setError("请先保存或取消正在修改的题目，再批量入库");
      return;
    }
    const pending = batch.candidates.filter((item) => item.status === "REVIEW");
    if (!pending.length) return;

    setBusy(true);
    setError("");
    const result = await requestQuestionApi<{
      confirmedCount: number;
      failed: Array<{ id: string; reason: string }>;
    }>(`/api/teacher/ai-question-batches/${batch.id}/confirm-all`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        candidates: pending.map((item) => ({
          id: item.id,
          expectedRevision: item.revision,
          primaryConceptId:
            conceptSelections[item.id] === undefined
              ? item.primaryConceptId
              : conceptSelections[item.id] || null,
        })),
      }),
    });
    setBusy(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setNotice(
      `已入库 ${result.data.confirmedCount} 道题${result.data.failed.length ? `，${result.data.failed.length} 道未入库，请检查后重试` : ""}。`,
    );
    if (result.data.failed.length) {
      setError(
        result.data.failed
          .map(
            (item) =>
              `第 ${batch.candidates.find((candidate) => candidate.id === item.id)?.ordinal ?? "?"} 题：${item.reason}`,
          )
          .join("；"),
      );
    }
    await loadBatch(batch.id);
  }

  const pendingReviewCount =
    batch?.candidates.filter((item) => item.status === "REVIEW").length ?? 0;
  const confirmedCount =
    batch?.candidates.filter((item) => item.status === "CONFIRMED").length ?? 0;
  const discardedCount =
    batch?.candidates.filter((item) => item.status === "DISCARDED").length ?? 0;

  const filteredCandidates = useMemo(() => {
    if (!batch) return [];
    if (candidateFilter === "ALL") return batch.candidates;
    return batch.candidates.filter((item) => item.status === candidateFilter);
  }, [batch, candidateFilter]);

  const batchStatusMeta = batch ? presentAiBatchStatus(batch.status) : null;
  const inReviewStep = Boolean(batch);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(260px,0.45fr)]">
      <div className="space-y-4">
        {/* 真实动态步骤条 */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-[6px] border border-slate-200 bg-white px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setConfigCollapsed(false)}
            className={`inline-flex items-center gap-2 rounded-[4px] border px-3 py-1.5 font-medium transition ${
              inReviewStep
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70"
                : "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
            }`}
          >
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-semibold ${
                inReviewStep
                  ? "bg-emerald-600 text-white"
                  : "bg-[#1b56e8] text-white"
              }`}
            >
              {inReviewStep ? <Check className="h-3 w-3" /> : "1"}
            </span>
            <span>出题要求</span>
          </button>
          <span className="h-px w-8 bg-slate-200" aria-hidden="true" />
          <span
            className={`inline-flex items-center gap-2 rounded-[4px] border px-3 py-1.5 font-medium ${
              inReviewStep
                ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
                : "border-slate-200 bg-slate-50 text-slate-500"
            }`}
          >
            <span
              className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-semibold ${
                inReviewStep
                  ? "bg-[#1b56e8] text-white"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              2
            </span>
            <span>候选题审核与入库</span>
          </span>
        </div>

        {/* 配置折叠摘要条（审核态自动收起，点击可展开修改） */}
        {configCollapsed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-1.5 py-0.5 font-medium text-[#1b56e8]">
                {MODES.find(([v]) => v === mode)?.[1] ?? mode}
              </span>
              <span className="font-semibold text-slate-900">
                {course?.name ?? "未选课程"}
              </span>
              <span className="text-slate-600">共设置 {total} 道题</span>
            </div>
            <button
              type="button"
              onClick={() => setConfigCollapsed(false)}
              className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              展开修改配置
            </button>
          </div>
        ) : (
          <div className="space-y-5 rounded-[6px] border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">出题配置</h2>
              {batch ? (
                <button
                  type="button"
                  onClick={() => setConfigCollapsed(true)}
                  className="inline-flex items-center gap-1 rounded-[4px] border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                  收起配置
                </button>
              ) : null}
            </div>

            {!options.courses.length ? (
              <p className="rounded-[4px] border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                当前没有可用的本人课程，请先创建课程并确认课程分类可用。
              </p>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-slate-700">
                <span>
                  课程
                  <FieldRequirement />
                </span>
                <select
                  className={INPUT_CLASS}
                  value={courseId}
                  onChange={(event) => {
                    setCourseId(event.target.value);
                    setObjectiveCodes([]);
                    setConceptSearch("");
                    setChapterCode("");
                    setConceptIds([]);
                    setSourceQuestionId("");
                    setSourceSearch("");
                  }}
                >
                  {options.courses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.term}
                    </option>
                  ))}
                </select>
              </label>

              {mode === "RANGE" ? (
                <label className="space-y-1 text-xs font-semibold text-slate-700">
                  <span>章节范围</span>
                  <select
                    className={INPUT_CLASS}
                    value={chapterCode}
                    onChange={(event) => {
                      setChapterCode(event.target.value);
                      setConceptSearch("");
                      const available = groupGenerationConcepts(
                        course?.currentPublishedKnowledgeGraphVersion?.nodes ??
                          [],
                        event.target.value,
                      ).groups.flatMap(({ points }) =>
                        points.map(({ conceptId }) => conceptId),
                      );
                      setConceptIds((previous) =>
                        previous.filter((id) => available.includes(id)),
                      );
                    }}
                  >
                    <option value="">整门课程范围</option>
                    {chapters.map((item) => (
                      <option key={item.id} value={item.code}>
                        {item.code} · {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold text-slate-700">
                出题模式
              </span>
              <div
                className="flex flex-wrap gap-2"
                role="radiogroup"
                aria-label="出题模式"
              >
                {MODES.map(([value, label]) => (
                  <label
                    className={`cursor-pointer rounded-[4px] border px-3 py-1.5 text-xs font-medium transition ${
                      mode === value
                        ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                    key={value}
                  >
                    <input
                      className="mr-1.5 accent-[#1b56e8]"
                      type="radio"
                      name="mode"
                      checked={mode === value}
                      onChange={() => setMode(value)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {mode === "ANALOGY" ? (
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  选择当前课程分类的原题
                  <FieldRequirement />
                </span>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={sourceSearch}
                    onChange={(event) => setSourceSearch(event.target.value)}
                    placeholder="输入关键词快速筛选原题标题或题型…"
                    className="w-full rounded-[4px] border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#1b56e8]"
                  />
                </div>
                <select
                  className={INPUT_CLASS}
                  value={sourceQuestionId}
                  onChange={(event) => setSourceQuestionId(event.target.value)}
                >
                  <option value="">
                    请选择原题（共匹配 {sourceQuestions.length} 题）
                  </option>
                  {sourceQuestions.map((item) => (
                    <option key={item.id} value={item.id}>
                      {QUESTION_TYPE_LABELS[item.type]} · {item.title}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {mode === "FILE" ? (
              <div className="space-y-1.5 text-xs">
                <span className="font-semibold text-slate-700">
                  上传课程资料（PDF、DOCX、DOC、TXT，最多 20 MB）
                </span>
                <FileDropzone
                  requirement="required"
                  accept=".pdf,.docx,.doc,.txt"
                  ariaLabel="上传课程资料"
                  buttonLabel="选择课程资料"
                  compact
                  description="仅本次任务使用；原文件私有保存，结束 30 天后清理。"
                  onFilesSelected={(files) => setFile(files[0] ?? null)}
                  selectedSummary={file?.name ?? null}
                  title="将课程资料拖拽到此处，或点击选择文件"
                />
              </div>
            ) : null}

            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-700">
                考察知识点
                <FieldRequirement optional />
              </legend>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  aria-label="搜索知识点"
                  placeholder="搜索知识点名称或编号"
                  className="min-w-0 flex-1 rounded-[4px] border border-slate-300 px-2.5 py-1.5 text-xs outline-none focus:border-[#1b56e8]"
                  value={conceptSearch}
                  onChange={(event) => setConceptSearch(event.target.value)}
                  disabled={!groups.length}
                />
                <span className="text-xs text-slate-500" role="status">
                  已选 {conceptIds.length} / {maxGenerationConcepts}
                </span>
                {conceptIds.length ? (
                  <button
                    type="button"
                    className="text-xs text-[#1b56e8] underline underline-offset-2"
                    onClick={() => setConceptIds([])}
                  >
                    清空知识点
                  </button>
                ) : null}
              </div>
              <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-[4px] border border-slate-200 p-3">
                {visibleGroups.map(({ chapter, points }) => (
                  <fieldset key={chapter?.id ?? "ungrouped"}>
                    <legend className="pb-1 text-xs font-semibold text-slate-700">
                      {chapter
                        ? `${chapter.code} · ${chapter.name}`
                        : "未归入章节"}
                    </legend>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {points.map((item) => {
                        const checked = conceptIds.includes(item.conceptId);
                        return (
                          <label
                            key={item.id}
                            className="flex items-start gap-2 rounded-[3px] px-2 py-1 text-xs hover:bg-slate-50"
                          >
                            <input
                              className="mt-0.5 shrink-0 accent-[#1b56e8]"
                              type="checkbox"
                              checked={checked}
                              disabled={
                                !checked &&
                                conceptIds.length >= maxGenerationConcepts
                              }
                              onChange={() =>
                                setConceptIds((previous) =>
                                  checked
                                    ? previous.filter(
                                        (id) => id !== item.conceptId,
                                      )
                                    : [...previous, item.conceptId],
                                )
                              }
                            />
                            <span className="min-w-0 wrap-anywhere text-slate-700">
                              {item.code} · {item.name}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                ))}
                {visibleGroups.length === 0 ? (
                  <p className="text-xs text-slate-500" role="status">
                    {search
                      ? "没有匹配的知识点，请换个关键词。"
                      : "当前范围没有正式知识点。可切换章节，或按文件、原题生成。"}
                  </p>
                ) : null}
              </div>
            </fieldset>

            <AIObjectivePicker
              options={objectiveOptions}
              value={selectedObjectiveCodes}
              hint={
                scopedOptions.length
                  ? "按当前知识点的已确认绑定筛选。留空时，AI 从这里选择。"
                  : "当前范围暂无已确认目标绑定，可从正式大纲选择。"
              }
              hasSyllabus={Boolean(course?.objectives.length)}
              onChange={setObjectiveCodes}
            />

            <div>
              <h3 className="text-xs font-semibold text-slate-700">
                题目数量{" "}
                <span className="font-normal text-slate-500">
                  （合计 {total}/20）
                </span>
              </h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {TYPES.map((type) => (
                  <label
                    key={type}
                    className="flex items-center justify-between gap-2 rounded-[4px] border border-slate-200 px-2.5 py-1.5 text-xs"
                  >
                    <span className="text-slate-700">
                      {QUESTION_TYPE_LABELS[type]}
                    </span>
                    <input
                      aria-label={`${QUESTION_TYPE_LABELS[type]}数量`}
                      className="w-16 rounded-[3px] border border-slate-300 px-1.5 py-0.5 text-center text-xs"
                      type="number"
                      min={0}
                      max={10}
                      value={counts[type]}
                      onChange={(event) =>
                        setCounts({
                          ...counts,
                          [type]: Number(event.target.value),
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>

            {counts.SINGLE_CHOICE > 0 || counts.MULTIPLE_CHOICE > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {counts.SINGLE_CHOICE > 0 ? (
                  <label className="text-xs font-medium text-slate-700">
                    单选题选项数
                    <input
                      className={`${INPUT_CLASS} mt-1`}
                      type="number"
                      min={2}
                      max={6}
                      value={singleChoiceOptions}
                      onChange={(event) =>
                        setSingleChoiceOptions(Number(event.target.value))
                      }
                    />
                  </label>
                ) : null}
                {counts.MULTIPLE_CHOICE > 0 ? (
                  <label className="text-xs font-medium text-slate-700">
                    多选题选项数
                    <input
                      className={`${INPUT_CLASS} mt-1`}
                      type="number"
                      min={2}
                      max={6}
                      value={multipleChoiceOptions}
                      onChange={(event) =>
                        setMultipleChoiceOptions(Number(event.target.value))
                      }
                    />
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="pt-1">
              <button
                className="rounded-[4px] bg-[#1b56e8] px-5 py-2 text-sm font-medium text-white transition hover:bg-[#1546c4] disabled:opacity-50"
                type="button"
                disabled={busy || !courseId}
                onClick={() => void generate()}
              >
                {busy ? "提交中…" : "生成候选题"}
              </button>
            </div>
          </div>
        )}

        {error ? (
          <p
            role="alert"
            className="rounded-[6px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
          >
            {error}
          </p>
        ) : null}

        {notice ? (
          <p
            role="status"
            className="rounded-[6px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700"
          >
            {notice}
          </p>
        ) : null}

        {batch && batchStatusMeta ? (
          <div
            ref={reviewSectionRef}
            className="space-y-4 rounded-[6px] border border-slate-200 bg-white p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    候选题审核
                  </h2>
                  <span
                    className={`rounded-[3px] border px-2 py-0.5 text-xs font-medium ${TONE_CLASS[batchStatusMeta.tone]}`}
                  >
                    {batchStatusMeta.label}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  已生成 {batch.generatedCount}/{batch.requestedCount} · 失败{" "}
                  {batch.failedCount}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {batch.status === "FAILED" || batch.status === "PARTIAL" ? (
                  <button
                    type="button"
                    className="rounded-[4px] border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void retry()}
                  >
                    重试未完成题目
                  </button>
                ) : null}

                {(batch.status === "READY" || batch.status === "PARTIAL") &&
                pendingReviewCount > 0 ? (
                  <button
                    type="button"
                    className="rounded-[4px] bg-[#1b56e8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1546c4] disabled:opacity-50"
                    disabled={busy || Object.values(editingIds).some(Boolean)}
                    onClick={() => setConfirmAllOpen(true)}
                  >
                    审核后全部入库（{pendingReviewCount}）
                  </button>
                ) : null}

                {confirmedCount > 0 ? (
                  <Link
                    className="inline-flex items-center rounded-[4px] border border-[#1b56e8]/30 bg-[#eef4ff] px-3 py-1.5 text-xs font-medium text-[#1b56e8] hover:bg-[#e1ecff]"
                    href={`/teacher/courses/${batch.courseId}/question-mapping`}
                  >
                    前往题目关联
                  </Link>
                ) : null}
              </div>
            </div>

            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="ui-job-progress h-full bg-[#1b56e8]"
                style={{ width: `${batch.job?.progress ?? 0}%` }}
              />
            </div>

            {batch.errorCode ? (
              <p
                role="alert"
                className="rounded-[4px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
              >
                {batch.errorCode === "SOME_QUESTIONS_FAILED"
                  ? `${batch.failedCount} 道题未通过生成或校验，已生成的题可继续审核；点击“重试未完成题目”补齐。`
                  : `生成异常（${batch.errorCode}），请核对设置或重试。`}
              </p>
            ) : null}

            {batch.failureDetails.length ? (
              <details className="rounded-[4px] border border-amber-200 bg-amber-50/70 p-3 text-xs">
                <summary className="cursor-pointer font-medium text-amber-900">
                  查看未完成题目原因（{batch.failureDetails.length}）
                </summary>
                <ul className="mt-2 space-y-1 text-amber-800">
                  {batch.failureDetails.map((item) => (
                    <li key={item.ordinal}>
                      第 {item.ordinal} 题 · {QUESTION_TYPE_LABELS[item.type]}：
                      {readableFailure(item.code)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            {/* 候选题状态筛选胶囊 */}
            {batch.candidates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
                {(
                  [
                    ["ALL", `全部 (${batch.candidates.length})`],
                    ["REVIEW", `待审核 (${pendingReviewCount})`],
                    ["CONFIRMED", `已入库 (${confirmedCount})`],
                    ["DISCARDED", `已丢弃 (${discardedCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setCandidateFilter(key)}
                    className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium transition ${
                      candidateFilter === key
                        ? "border-[#1b56e8] bg-[#1b56e8] text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            {!batch.candidates.length ? (
              <p className="rounded-[4px] border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                {batch.status === "PENDING" || batch.status === "RUNNING"
                  ? "任务处理中，完成后会自动显示候选题。"
                  : "暂无可审核的候选题。"}
              </p>
            ) : filteredCandidates.length === 0 ? (
              <p className="rounded-[4px] border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                当前状态下暂无候选题。
              </p>
            ) : (
              <div key={candidateFilter} className="space-y-3">
                {filteredCandidates.map((item) => (
                  <CandidateReview
                    key={`${item.id}:${item.revision}`}
                    candidate={item}
                    batchId={batch.id}
                    graphNodes={
                      options.courses
                        .find((entry) => entry.id === batch.courseId)
                        ?.currentPublishedKnowledgeGraphVersion?.nodes.filter(
                          (node) => node.nodeType === "KNOWLEDGE_POINT",
                        ) ?? []
                    }
                    objectives={batch.objectives}
                    hasSyllabus={batch.hasSyllabus}
                    onChange={() => void loadBatch(batch.id)}
                    onError={setError}
                    selectedConceptId={
                      conceptSelections[item.id] === undefined
                        ? (item.primaryConceptId ?? "")
                        : conceptSelections[item.id]
                    }
                    onConceptChange={(value) =>
                      setConceptSelections((current) => ({
                        ...current,
                        [item.id]: value,
                      }))
                    }
                    onEditingChange={(editing) =>
                      setEditingIds((current) => ({
                        ...current,
                        [item.id]: editing,
                      }))
                    }
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* 右侧：最近出题任务栏 */}
      <aside className="self-start rounded-[6px] border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">最近的出题任务</h2>
        {deleteError ? (
          <p role="alert" className="mt-2 text-xs text-rose-700">
            {deleteError}
          </p>
        ) : null}
        <div className="mt-3 space-y-2">
          {batches.length ? (
            batches.map((item) => {
              const statusMeta = presentAiBatchStatus(item.status);
              const selected = batchId === item.id;
              return (
                <div key={item.id} className="relative">
                  <button
                    type="button"
                    disabled={deletingBatchId === item.id}
                    onClick={() => {
                      setBatchId(item.id);
                      setConfigCollapsed(true);
                      setError("");
                    }}
                    className={`block w-full rounded-[4px] border p-2.5 pr-9 text-left transition ${
                      selected
                        ? "border-[#1b56e8] bg-[#eef4ff]/60"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {item.course.name}
                      </span>
                      <span className="shrink-0 rounded-[3px] border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] text-slate-600">
                        {MODES.find(([value]) => value === item.mode)?.[1] ??
                          item.mode}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span
                        className={`rounded-[3px] border px-1.5 py-0.5 text-[10px] font-medium ${TONE_CLASS[statusMeta.tone]}`}
                      >
                        {statusMeta.label}
                      </span>
                      <span>
                        {item.generatedCount}/{item.requestedCount} 题
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {new Date(item.createdAt).toLocaleString("zh-CN")}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`删除${item.course.name}的出题任务`}
                    title="移除任务记录"
                    disabled={Boolean(deletingBatchId)}
                    onClick={() => setPendingDeleteBatch(item)}
                    className="absolute top-2 right-2 rounded-[3px] p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              );
            })
          ) : (
            <p className="text-xs text-slate-500">还没有 AI 出题任务。</p>
          )}
        </div>
      </aside>

      {/* 二次确认：删除历史任务 */}
      <ConfirmDialog
        open={Boolean(pendingDeleteBatch)}
        title="移除出题任务记录？"
        busy={Boolean(deletingBatchId)}
        tone="warning"
        confirmLabel="确认移除"
        onCancel={() => setPendingDeleteBatch(null)}
        onConfirm={() => {
          if (pendingDeleteBatch) void executeDeleteBatch(pendingDeleteBatch);
        }}
      >
        <p className="text-sm text-slate-600">
          确定从最近出题任务列表中移除「{pendingDeleteBatch?.course.name}
          」的这条记录吗？已入库的题目不会被删除。
        </p>
      </ConfirmDialog>

      {/* 二次确认：批量入库 */}
      <ConfirmDialog
        open={confirmAllOpen}
        title="确认批量入库候选题？"
        busy={busy}
        tone="info"
        confirmLabel={`确认入库 (${pendingReviewCount} 题)`}
        onCancel={() => setConfirmAllOpen(false)}
        onConfirm={() => void executeConfirmAll()}
      >
        <p className="text-sm text-slate-600">
          即将把当前批次中 <strong>{pendingReviewCount}</strong>{" "}
          道待审核候选题写入课程题库，并按已选主知识点完成绑定。确定继续吗？
        </p>
      </ConfirmDialog>
    </div>
  );
}
