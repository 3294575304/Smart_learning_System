"use client";

import { KnowledgeGraphNodeType, QuestionType } from "@prisma/client";
import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  BatchTrustSummary,
  candidateNeedsAttention,
} from "@/components/questions/ai/batch-trust-summary";
import {
  CandidateReview,
  type Candidate,
} from "@/components/questions/ai/candidate-review";
import { AIObjectivePicker } from "@/components/questions/ai-objective-picker";
import { requestQuestionApi } from "@/components/questions/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { AiTaskProgressCard } from "@/components/ui/ai-task-progress-card";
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
      ? `有部分题目内容不够完整（${detail}），系统已自动为您拦截`
      : "这道题的解析或参考答案不够完整，系统已自动为您拦截，建议稍后重试";
  }
  if (code.startsWith("PROVIDER:"))
    return "AI 出题服务暂时繁忙，请稍等片刻后重新点击生成";
  if (code === "REVIEW_REJECTED")
    return "AI 复核发现题干表述或参考答案不够严谨，已为您自动过滤";
  if (code === "PROGRAMMING_TEST_FAILED")
    return "AI 编写的参考代码未能跑通全部测试用例，为避免误导学生已为您自动过滤，建议微调知识点后重试";
  if (code === "SANDBOX_UNAVAILABLE")
    return "编程题自动验证环境正在维护中，您可先生成客观题或简答题，稍后再试编程题";
  const messages: Record<string, string> = {
    题目数量与请求不一致: "本批实际生成的题量与设置略有偏差，可再补生成几道",
    题型与请求不一致: "生成的题型与您选择的题型不一致，已自动拦截",
    选项数量与请求不一致: "选项数量与设置不符，已自动拦截",
    编程判题配置缺失或多余: "编程题测试用例配置不完整，已自动拦截",
    "编程题测试用例超过 10 个": "编程题测试用例过多，已自动拦截",
    引用了不存在的证据: "题目引用的课程资料片段未能匹配，已自动拦截",
    生成题与现有题重复: "这道题与题库里已有题目高度重复，已帮您自动去重",
    题干包含来源提示: "题干中出现了不适合学生阅读的资料出处提示，已自动过滤",
    主知识点不在正式图谱范围内: "题目未命中当前课程正式知识点，已自动拦截",
    主知识点不符合本题分配的知识点: "题目偏离了您勾选的知识点，已自动拦截",
  };
  return (
    messages[code] ?? "这道题未通过教学质量核验，系统已自动过滤，建议稍后重试"
  );
}

const QUESTION_TYPE_LIMITS: Record<QuestionType, number> = {
  SINGLE_CHOICE: 20,
  MULTIPLE_CHOICE: 20,
  TRUE_FALSE: 20,
  FILL_BLANK: 15,
  SHORT_ANSWER: 10,
  PYTHON_PROGRAMMING: 5,
};

function initialCounts(): Record<QuestionType, number> {
  return Object.fromEntries(
    TYPES.map((type) => [type, type === QuestionType.SINGLE_CHOICE ? 1 : 0]),
  ) as Record<QuestionType, number>;
}

type CandidateFilter =
  "ALL" | "ATTENTION" | "REVIEW" | "CONFIRMED" | "DISCARDED";

export function AIQuestionWorkspace({
  options,
  initialBatches,
  initialCourseId,
  initialConceptIds = [],
  initialObjectiveCodes = [],
  initialBatchId = "",
  stage = "requirements",
  analyticsContext,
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
  initialConceptIds?: string[];
  initialObjectiveCodes?: string[];
  initialBatchId?: string;
  stage?: "requirements" | "review";
  analyticsContext?: {
    courseId: string;
    from?: string;
    classroomId?: string;
    section?: string;
  };
}) {
  const router = useRouter();
  const inReviewStep = stage === "review";
  const [courseId, setCourseId] = useState(
    initialCourseId ?? options.courses[0]?.id ?? "",
  );
  const [mode, setMode] = useState<"RANGE" | "ANALOGY" | "FILE">("RANGE");
  const [chapterCode, setChapterCode] = useState("");
  const [conceptIds, setConceptIds] = useState<string[]>(
    () => initialConceptIds,
  );
  const [sourceQuestionId, setSourceQuestionId] = useState("");
  const [sourceSearch, setSourceSearch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [objectiveCodes, setObjectiveCodes] = useState<string[]>(
    () => initialObjectiveCodes,
  );
  const [conceptSearch, setConceptSearch] = useState("");
  const [counts, setCounts] = useState(initialCounts);
  const [activeTypes, setActiveTypes] = useState<QuestionType[]>([
    QuestionType.SINGLE_CHOICE,
  ]);
  const [typeToAdd, setTypeToAdd] = useState<QuestionType>(
    QuestionType.MULTIPLE_CHOICE,
  );
  const [singleChoiceOptions, setSingleChoiceOptions] = useState(4);
  const [multipleChoiceOptions, setMultipleChoiceOptions] = useState(4);

  const [batches, setBatches] = useState(initialBatches);
  const [batchId, setBatchId] = useState(initialBatchId);
  const [batch, setBatch] = useState<BatchDetail | null>(null);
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
  const requirementsParams = new URLSearchParams();
  if (courseId) requirementsParams.set("courseId", courseId);
  if (analyticsContext?.courseId === courseId) {
    const { from, classroomId, section } = analyticsContext;
    if (from) requirementsParams.set("from", from);
    if (classroomId) requirementsParams.set("classroomId", classroomId);
    if (section) requirementsParams.set("section", section);
    if (initialObjectiveCodes[0]) {
      requirementsParams.set("objectiveCode", initialObjectiveCodes[0]);
    }
    if (initialConceptIds.length) {
      requirementsParams.set("conceptIds", initialConceptIds.join(","));
    }
  }
  const requirementsHref = `/teacher/questions/ai${requirementsParams.size ? `?${requirementsParams}` : ""}`;
  const reviewHref = (id = batchId) => {
    const params = new URLSearchParams(requirementsParams);
    if (id) params.set("batchId", id);
    return `/teacher/questions/ai/review${params.size ? `?${params}` : ""}`;
  };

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
        setError("");
        setBatch(result.data);
        if (inReviewStep) setCourseId(result.data.courseId);
        if (isAiBatchTerminalStatus(result.data.status)) {
          void refreshBatches();
        }
      } else {
        setError(result.error);
      }
    },
    [refreshBatches, inReviewStep],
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
    if (!batchId || error) return;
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
  }, [batchId, batch, error, loadBatch]);

  async function generate() {
    setError("");
    setNotice("");
    if (!courseId) {
      setError("请先选择一门课程");
      return;
    }
    if (total < 1 || total > 90) {
      setError("请至少设置 1 道题目（单次总题数上限 90 道）");
      return;
    }
    for (const type of TYPES) {
      const limit = QUESTION_TYPE_LIMITS[type];
      if ((counts[type] ?? 0) > limit) {
        setError(
          type === QuestionType.PYTHON_PROGRAMMING
            ? "Python 编程题需运行沙箱验证，单次最多生成 5 道（建议 1–3 道）"
            : `${QUESTION_TYPE_LABELS[type]}单次最多生成 ${limit} 道`,
        );
        return;
      }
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
    router.push(reviewHref(result.data.id));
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
      setError("");
      router.replace(reviewHref(""));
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

  const attentionCount =
    batch?.candidates.filter(candidateNeedsAttention).length ?? 0;

  const filteredCandidates = useMemo(() => {
    if (!batch) return [];
    if (candidateFilter === "ALL") return batch.candidates;
    if (candidateFilter === "ATTENTION") {
      return batch.candidates.filter(candidateNeedsAttention);
    }
    return batch.candidates.filter((item) => item.status === candidateFilter);
  }, [batch, candidateFilter]);

  const batchStatusMeta = batch ? presentAiBatchStatus(batch.status) : null;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(260px,0.45fr)]">
      <div className="space-y-4">
        <nav
          aria-label="AI 出题步骤"
          className="flex flex-wrap items-center gap-2.5 rounded-[6px] border border-slate-200 bg-white px-4 py-2.5 text-xs"
        >
          {(
            [
              [requirementsHref, "1 · 出题要求", !inReviewStep],
              [reviewHref(), "2 · 候选题审核与入库", inReviewStep],
            ] as const
          ).map(([href, label, active]) => (
            <Link
              key={href}
              href={href}
              aria-current={active ? "step" : undefined}
              className={`rounded-[4px] border px-3 py-1.5 font-medium ${active ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {!inReviewStep ? (
          <div className="space-y-5 rounded-[6px] border border-slate-200 bg-white p-5">
            <h2 className="border-b border-slate-100 pb-3 text-sm font-semibold text-slate-900">
              出题要求
            </h2>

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
                考查知识点
                <FieldRequirement optional />
              </legend>
              {analyticsContext?.courseId === courseId &&
                initialConceptIds.length > 0 &&
                mode === "RANGE" && (
                  <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm leading-6 text-sky-900">
                    从学情分析带入 {initialConceptIds.length} 个知识点。
                    {selectedPoints.length
                      ? "当前选中：" +
                        selectedPoints
                          .slice(0, 3)
                          .map((point) => point.name)
                          .join("、") +
                        (selectedPoints.length > 3
                          ? "等 " + selectedPoints.length + " 项"
                          : "") +
                        "。"
                      : "尚未选中知识点，请核对出题范围。"}
                    生成后请审核题干、答案与引用资料。
                  </p>
                )}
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
                  已选 {conceptIds.length} / {points.length} 个知识点
                </span>
                {points.length > 0 && conceptIds.length < points.length ? (
                  <button
                    type="button"
                    className="inline-flex items-center rounded-[5px] border border-[#1b56e8]/30 bg-[#eef4ff] px-2.5 py-1 text-xs font-medium text-[#1b56e8] transition hover:border-[#1b56e8]/50 hover:bg-[#e0ebff]"
                    onClick={() =>
                      setConceptIds(
                        points
                          .slice(0, maxGenerationConcepts)
                          .map((point) => point.conceptId),
                      )
                    }
                  >
                    全选全部知识点
                  </button>
                ) : null}
                {conceptIds.length ? (
                  <button
                    type="button"
                    className="inline-flex items-center rounded-[5px] border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                    onClick={() => setConceptIds([])}
                  >
                    清空知识点
                  </button>
                ) : null}
              </div>
              <div className="max-h-56 space-y-2.5 overflow-y-auto rounded-[4px] border border-slate-200 p-3">
                {visibleGroups.map(({ chapter, points: groupPoints }) => {
                  const groupConceptIds = groupPoints.map(
                    (point) => point.conceptId,
                  );
                  const allGroupSelected =
                    groupConceptIds.length > 0 &&
                    groupConceptIds.every((id) => conceptIds.includes(id));
                  const selectedInGroup = groupConceptIds.filter((id) =>
                    conceptIds.includes(id),
                  ).length;
                  return (
                    <fieldset key={chapter?.id ?? "ungrouped"}>
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                        <legend className="text-xs font-semibold text-slate-700">
                          {chapter
                            ? `${chapter.code} · ${chapter.name}`
                            : "未归入章节"}
                          <span className="ml-1.5 font-normal text-slate-400">
                            ({selectedInGroup}/{groupConceptIds.length})
                          </span>
                        </legend>
                        <button
                          type="button"
                          className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-[11px] font-medium transition ${
                            allGroupSelected
                              ? "border-[#1b56e8]/30 bg-[#eef4ff] text-[#1b56e8] hover:bg-[#e0ebff]"
                              : "border-slate-200 bg-white text-slate-600 hover:border-[#1b56e8]/40 hover:bg-[#eef4ff] hover:text-[#1b56e8]"
                          }`}
                          onClick={() => {
                            if (allGroupSelected) {
                              setConceptIds((prev) =>
                                prev.filter(
                                  (id) => !groupConceptIds.includes(id),
                                ),
                              );
                            } else {
                              setConceptIds((prev) =>
                                Array.from(
                                  new Set([...prev, ...groupConceptIds]),
                                ).slice(0, maxGenerationConcepts),
                              );
                            }
                          }}
                        >
                          {allGroupSelected ? "取消本章" : "全选本章"}
                        </button>
                      </div>
                      <div className="grid gap-1 sm:grid-cols-2">
                        {groupPoints.map((item) => {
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
                  );
                })}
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

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  您想生成哪些题型？
                </h3>
                <span className="text-xs text-slate-500">
                  已选 {activeTypes.length} 种题型 · 共 {total}{" "}
                  题（各题型按独立上限累加，总计最多 90 题）
                </span>
              </div>
              <div className="space-y-2">
                {activeTypes.map((type) => {
                  const maxForType = QUESTION_TYPE_LIMITS[type];
                  const isProgramming =
                    type === QuestionType.PYTHON_PROGRAMMING;
                  return (
                    <div
                      key={type}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-800">
                          {QUESTION_TYPE_LABELS[type]}
                        </span>
                        {isProgramming ? (
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800">
                            单次上限 {maxForType} 题（建议 1–3 题）
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            上限 {maxForType} 题
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`减少${QUESTION_TYPE_LABELS[type]}数量`}
                          className="h-7 w-7 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          onClick={() =>
                            setCounts((prev) => ({
                              ...prev,
                              [type]: Math.max(1, (prev[type] ?? 1) - 1),
                            }))
                          }
                        >
                          −
                        </button>
                        <input
                          aria-label={`${QUESTION_TYPE_LABELS[type]}数量`}
                          className="w-14 rounded-[3px] border border-slate-300 bg-white px-1.5 py-1 text-center text-xs tabular-nums"
                          type="number"
                          min={1}
                          max={maxForType}
                          value={counts[type]}
                          onChange={(event) => {
                            const nextVal = Math.max(
                              1,
                              Math.min(
                                maxForType,
                                Number(event.target.value) || 1,
                              ),
                            );
                            setCounts((prev) => ({
                              ...prev,
                              [type]: nextVal,
                            }));
                          }}
                        />
                        <button
                          type="button"
                          aria-label={`增加${QUESTION_TYPE_LABELS[type]}数量`}
                          className="h-7 w-7 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          onClick={() =>
                            setCounts((prev) => ({
                              ...prev,
                              [type]: Math.min(
                                maxForType,
                                (prev[type] ?? 0) + 1,
                              ),
                            }))
                          }
                        >
                          +
                        </button>
                        {activeTypes.length > 1 ? (
                          <button
                            type="button"
                            className="ml-1 text-rose-600 hover:underline"
                            onClick={() => {
                              setActiveTypes((prev) =>
                                prev.filter((item) => item !== type),
                              );
                              setCounts((prev) => ({ ...prev, [type]: 0 }));
                            }}
                          >
                            移除
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {TYPES.some((t) => !activeTypes.includes(t)) ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="选择要添加的题型"
                    className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-[#1b56e8]"
                    value={
                      activeTypes.includes(typeToAdd)
                        ? (TYPES.find((t) => !activeTypes.includes(t)) ??
                          typeToAdd)
                        : typeToAdd
                    }
                    onChange={(event) =>
                      setTypeToAdd(event.target.value as QuestionType)
                    }
                  >
                    {TYPES.filter((t) => !activeTypes.includes(t)).map((t) => (
                      <option key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                        {t === QuestionType.PYTHON_PROGRAMMING
                          ? "（单次上限 5 题，建议 1–3 题）"
                          : `（上限 ${QUESTION_TYPE_LIMITS[t]} 题）`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-[4px] border border-[#1b56e8] bg-[#eef4ff] px-3 py-1.5 text-xs font-medium text-[#1b56e8] hover:bg-[#e0ebff]"
                    onClick={() => {
                      const nextType = activeTypes.includes(typeToAdd)
                        ? TYPES.find((t) => !activeTypes.includes(t))
                        : typeToAdd;
                      if (!nextType) return;
                      setActiveTypes((prev) => [...prev, nextType]);
                      setCounts((prev) => ({
                        ...prev,
                        [nextType]:
                          nextType === QuestionType.PYTHON_PROGRAMMING ? 2 : 3,
                      }));
                    }}
                  >
                    + 添加题型
                  </button>
                </div>
              ) : null}

              <div className="rounded-[6px] border border-sky-200/80 bg-sky-50/70 px-3 py-2.5 text-xs leading-5 text-slate-700">
                <p className="font-medium text-sky-900">💡 贴心提示</p>
                {activeTypes.includes(QuestionType.PYTHON_PROGRAMMING) ? (
                  <p className="mt-0.5">
                    您已添加 <strong>Python 编程题</strong>
                    ：系统会自动编写参考代码并在隔离沙箱中运行测试用例，算力消耗与耗时较高，因此单独限制每次最多生成{" "}
                    <strong>5 道</strong>（建议 1–3
                    道），确保每道题都能直接用于课堂教学。
                  </p>
                ) : (
                  <p className="mt-0.5">
                    常规客观题单次最多可生成 20
                    道，方便您快速凑齐随堂测验；如需生成{" "}
                    <strong>Python 编程题</strong>，点击上方「+
                    添加题型」即可（编程题单次上限 5 道，自动运行沙箱校验）。
                  </p>
                )}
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
        ) : null}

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

        {inReviewStep && !batch ? (
          <div className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">
              候选题审核与入库
            </h2>
            <p role="status" className="text-sm text-slate-600">
              {error
                ? "任务加载失败，请重试或选择其他任务。"
                : batchId
                  ? "正在加载出题任务…"
                  : "请选择最近的出题任务，或先填写出题要求生成候选题。"}
            </p>
            {batchId ? (
              <button
                type="button"
                className="text-sm text-blue-700"
                onClick={() => {
                  setError("");
                  void loadBatch(batchId);
                }}
              >
                重新加载
              </button>
            ) : null}
            <Link
              className="inline-block text-sm text-blue-700"
              href={requirementsHref}
            >
              前往出题要求
            </Link>
          </div>
        ) : null}

        {inReviewStep && batch && batchStatusMeta ? (
          <div className="space-y-4 rounded-[6px] border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">
                    候选题审核与入库
                  </h2>
                  <span
                    className={`rounded-[3px] border px-2 py-0.5 text-xs font-medium ${TONE_CLASS[batchStatusMeta.tone]}`}
                  >
                    {batchStatusMeta.label}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  已生成{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {batch.generatedCount}
                  </strong>{" "}
                  / {batch.requestedCount} 题
                  {batch.failedCount > 0 ? (
                    <> · 未通过 {batch.failedCount} 题</>
                  ) : null}
                  {batch.status === "PENDING" || batch.status === "RUNNING" ? (
                    <span className="ml-2 font-medium text-[#1b56e8]">
                      当前进度 {batch.job?.progress ?? 0}%
                    </span>
                  ) : null}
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

            {batch.status === "PENDING" || batch.status === "RUNNING" ? (
              <AiTaskProgressCard
                title={`AI 正在为「${course?.name ?? "当前课程"}」批量生成题目`}
                progress={Math.max(8, batch.job?.progress ?? 8)}
                stages={[
                  "解析选中知识点",
                  "均衡分配课程目标",
                  "AI 生成题干与解析",
                  "自动核验与绑定图谱",
                ]}
                subtitle={`已生成 ${batch.generatedCount} / ${batch.requestedCount} 道题${batch.failedCount > 0 ? `，${batch.failedCount} 道未通过校验` : ""} · 完成后可逐题审核或一键入库`}
              />
            ) : (
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="ui-job-progress h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${batch.job?.progress ?? 100}%` }}
                />
              </div>
            )}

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

            {batch.failureDetails.length
              ? (() => {
                  const groupedFailures = Array.from(
                    batch.failureDetails.reduce((map, item) => {
                      const reason = readableFailure(item.code);
                      const list = map.get(reason) ?? [];
                      list.push(item);
                      map.set(reason, list);
                      return map;
                    }, new Map<string, Array<{ ordinal: number; type: QuestionType; code: string }>>()),
                  );
                  return (
                    <details className="rounded-[6px] border border-amber-200 bg-amber-50/70 p-3 text-xs">
                      <summary className="cursor-pointer font-medium text-amber-900">
                        查看未完成题目原因（共 {batch.failureDetails.length}{" "}
                        题，归类为 {groupedFailures.length} 类原因）
                      </summary>
                      <ul className="mt-2.5 max-h-44 space-y-2 overflow-y-auto pr-1 text-amber-900">
                        {groupedFailures.map(([reason, items]) => {
                          const ordinals = items
                            .map((item) => `第${item.ordinal}题`)
                            .join("、");
                          return (
                            <li
                              key={reason}
                              className="rounded border border-amber-200/80 bg-white/80 px-2.5 py-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                                <span>{reason}</span>
                                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-900">
                                  {items.length} 题
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] leading-5 text-amber-800/90">
                                涉及题号：{ordinals}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  );
                })()
              : null}

            {/* AI 生成可信度与审核摘要 */}
            {batch.candidates.length > 0 ? (
              <BatchTrustSummary
                candidates={batch.candidates}
                onlyAttention={candidateFilter === "ATTENTION"}
                onToggleAttention={(next) =>
                  setCandidateFilter(next ? "ATTENTION" : "ALL")
                }
              />
            ) : null}

            {/* 候选题状态筛选胶囊 */}
            {batch.candidates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-3">
                {(
                  [
                    ["ALL", `全部 (${batch.candidates.length})`],
                    ...(attentionCount > 0
                      ? ([
                          ["ATTENTION", `需重点复核 (${attentionCount})`],
                        ] as const)
                      : []),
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
                      router.push(reviewHref(item.id));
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
