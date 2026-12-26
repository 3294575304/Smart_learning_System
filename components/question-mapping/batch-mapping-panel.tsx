"use client";
import { moveTabFocus } from "@/components/ui/tab-list-keys";

import type { QuestionType } from "@prisma/client";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestAssignmentApi } from "@/components/assignments/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { StatusBadge } from "@/components/ui/status-badge";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

interface QuestionItem {
  id: string;
  title: string;
  type: string;
  origin?: string;
  tags?: string[];
  isBound: boolean;
  bindingQuestionId: string;
  boundConceptIds?: string[];
  boundChapterKeys?: string[];
  boundConceptNames?: string[];
}

interface ChapterOption {
  key: string;
  title: string;
}

interface ConceptOption {
  conceptId: string;
  name: string;
  chapterKey: string;
  chapterTitle: string;
}

interface CoverageSummary {
  totalConcepts: number;
  coveredConcepts: number;
  uncoveredConcepts: number;
  coverageRate: number;
  totalChapters: number;
  coveredChapters: number;
  coveredConceptIds: string[];
}

type ConfidenceTier = "all" | "high" | "mid" | "low";

const CONFIDENCE_TIER_HINTS: Record<ConfidenceTier, string> = {
  all: "展示本批全部 AI 推荐候选，支持按置信度分层审核",
  high: "高置信度（≥90%）支持一键批量勾选确认",
  mid: "建议复核（70%–89%）可结合匹配依据快速确认",
  low: "重点审核（＜70%）建议逐题核对或手动改绑",
};

const ORIGIN_LABELS: Record<string, string> = {
  AI_GENERATED: "AI 生成",
  MANUAL: "人工创建",
  IMPORTED: "批量导入",
};

function candidateTier(confidence: number): Exclude<ConfidenceTier, "all"> {
  if (confidence >= 0.9) return "high";
  if (confidence >= 0.7) return "mid";
  return "low";
}

interface Candidate {
  id: string;
  questionId: string;
  conceptId: string;
  publishedNodeId: string;
  confidence: number;
  reason: string;
  rank: number;
  question: { id: string; title: string; content: string; type: string };
  publishedNode: { id: string; code: string; name: string };
}

interface Batch {
  id: string;
  status: string;
  provider: string | null;
  model: string | null;
  promptVersion: string;
  ruleVersion: string;
  failureCode: string | null;
  failureSummary: string | null;
  candidates: Candidate[];
  backgroundJob: {
    status: string;
    progress: number;
    attemptCount: number;
    maxAttempts: number;
    errorCode: string | null;
  } | null;
}

function buildDefaultSelections(
  value: Batch | null,
  mode: "BEST" | "ALL",
): Record<string, "PRIMARY" | "SECONDARY"> {
  if (!value || value.status !== "READY") return {};
  const defaults: Record<string, "PRIMARY" | "SECONDARY"> = {};
  for (const candidate of value.candidates) {
    if (candidate.rank === 1) defaults[candidate.id] = "PRIMARY";
    else if (mode === "ALL") defaults[candidate.id] = "SECONDARY";
  }
  return defaults;
}

export function BatchMappingPanel({
  courseId,
  totalQuestions,
  questionLimit,
  catalog,
  chapters = [],
  concepts = [],
  coverageSummary,
  initialChapter = "",
  initialConceptId = "",
  initialShowBound = false,
  initialBatch = null,
}: {
  courseId: string;
  totalQuestions: number;
  questionLimit: number;
  catalog: QuestionItem[];
  chapters?: ChapterOption[];
  concepts?: ConceptOption[];
  coverageSummary?: CoverageSummary;
  initialChapter?: string;
  initialConceptId?: string;
  initialShowBound?: boolean;
  initialBatch?: Batch | null;
}) {
  const router = useRouter();
  const [selectedQuestions, setSelectedQuestions] = useState<string[]>([]);
  const [batch, setBatch] = useState<Batch | null>(initialBatch);
  const [restoredFromServer] = useState(Boolean(initialBatch));
  const [selectedCandidates, setSelectedCandidates] = useState<
    Record<string, "PRIMARY" | "SECONDARY">
  >(() => buildDefaultSelections(initialBatch, "BEST"));
  const [matchingMode, setMatchingMode] = useState<"BEST" | "ALL">("BEST");
  const [pending, setPending] = useState<
    "generate" | "confirm" | "dismiss" | null
  >(null);
  const [dismissConfirmOpen, setDismissConfirmOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showBound, setShowBound] = useState(
    () =>
      initialShowBound ||
      Boolean(initialChapter || initialConceptId) ||
      (totalQuestions === 0 && catalog.some((item) => item.isBound)),
  );
  const [typeFilter, setTypeFilter] = useState("");
  const [chapterFilter, setChapterFilter] = useState(initialChapter);
  const [conceptFilter, setConceptFilter] = useState(initialConceptId);
  const [originFilter, setOriginFilter] = useState("");
  const [moreFilterOpen, setMoreFilterOpen] = useState(false);
  const moreFilterRef = useRef<HTMLDivElement>(null);
  const [confidenceTier, setConfidenceTier] = useState<ConfidenceTier>("all");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!moreFilterOpen) return;
    function handleOutside(event: MouseEvent) {
      if (
        moreFilterRef.current &&
        !moreFilterRef.current.contains(event.target as Node)
      ) {
        setMoreFilterOpen(false);
      }
    }
    function handleEsc(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreFilterOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [moreFilterOpen]);

  const availableTypes = useMemo(() => {
    const types = new Set(catalog.map((item) => item.type));
    return [...types];
  }, [catalog]);

  const activeMoreFilterCount =
    (originFilter ? 1 : 0) + (conceptFilter ? 1 : 0);

  const scoped = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase();
    return catalog.filter((item) => {
      if (typeFilter && item.type !== typeFilter) return false;
      if (originFilter && (item.origin ?? "MANUAL") !== originFilter)
        return false;
      if (
        chapterFilter &&
        !(item.boundChapterKeys ?? []).includes(chapterFilter)
      )
        return false;
      if (
        conceptFilter &&
        !(item.boundConceptIds ?? []).includes(conceptFilter)
      )
        return false;
      if (q) {
        const titleHit = item.title.toLocaleLowerCase().includes(q);
        const conceptHit = (item.boundConceptNames ?? []).some((name) =>
          name.toLocaleLowerCase().includes(q),
        );
        if (!titleHit && !conceptHit) return false;
      }
      return true;
    });
  }, [
    catalog,
    chapterFilter,
    conceptFilter,
    keyword,
    originFilter,
    typeFilter,
  ]);

  const boundCount = useMemo(
    () => catalog.filter((item) => item.isBound).length,
    [catalog],
  );
  const unboundCount = catalog.length - boundCount;
  const boundRate =
    catalog.length > 0 ? Math.round((boundCount / catalog.length) * 100) : 0;

  const visible = useMemo(
    () => scoped.filter((q) => q.isBound === showBound),
    [scoped, showBound],
  );
  const totalPages = Math.max(1, Math.ceil(visible.length / 20));
  const pageQuestions = visible.slice((page - 1) * 20, page * 20);
  const batchIsActive =
    batch !== null && batch.status !== "FAILED" && batch.status !== "CONFIRMED";
  const effectiveSelectedCount =
    selectedQuestions.length ||
    new Set(batch?.candidates.map((item) => item.questionId) ?? []).size;
  const chunkCount = Math.max(1, Math.ceil(effectiveSelectedCount / 50));
  const completedChunks = batch?.backgroundJob
    ? Math.min(
        chunkCount,
        Math.floor((batch.backgroundJob.progress / 95) * chunkCount + 0.15),
      )
    : 0;
  const completedQuestionCount = Math.min(
    effectiveSelectedCount,
    completedChunks * 50,
  );
  const grouped = useMemo(() => {
    const map = new Map<string, Candidate[]>();
    for (const candidate of batch?.candidates ?? []) {
      const values = map.get(candidate.questionId) ?? [];
      values.push(candidate);
      map.set(candidate.questionId, values);
    }
    return [...map.values()];
  }, [batch]);

  const confidenceCounts = useMemo(() => {
    let high = 0;
    let mid = 0;
    let low = 0;
    for (const candidates of grouped) {
      const top = Math.max(...candidates.map((c) => c.confidence));
      const tier = candidateTier(top);
      if (tier === "high") high += 1;
      else if (tier === "mid") mid += 1;
      else low += 1;
    }
    return { all: grouped.length, high, mid, low };
  }, [grouped]);

  const filteredGrouped = useMemo(() => {
    if (confidenceTier === "all") return grouped;
    return grouped.filter((candidates) => {
      const top = Math.max(...candidates.map((c) => c.confidence));
      return candidateTier(top) === confidenceTier;
    });
  }, [confidenceTier, grouped]);

  const impactPreview = useMemo(() => {
    if (!batch) {
      return {
        questionCount: 0,
        primaryCount: 0,
        secondaryCount: 0,
        lowConfidenceCount: 0,
        newlyCoveredConcepts: 0,
        beforeRate: coverageSummary?.coverageRate ?? 0,
        afterRate: coverageSummary?.coverageRate ?? 0,
      };
    }
    const candidateById = new Map(batch.candidates.map((c) => [c.id, c]));
    const questionSet = new Set<string>();
    const existingCovered = new Set(coverageSummary?.coveredConceptIds ?? []);
    const newlyCovered = new Set<string>();
    let primaryCount = 0;
    let secondaryCount = 0;
    let lowConfidenceCount = 0;
    for (const [id, type] of Object.entries(selectedCandidates)) {
      const candidate = candidateById.get(id);
      if (!candidate) continue;
      questionSet.add(candidate.questionId);
      if (type === "PRIMARY") primaryCount += 1;
      else secondaryCount += 1;
      if (candidate.confidence < 0.7) lowConfidenceCount += 1;
      if (!existingCovered.has(candidate.conceptId)) {
        newlyCovered.add(candidate.conceptId);
      }
    }
    const totalConcepts = coverageSummary?.totalConcepts ?? 0;
    const beforeCovered = coverageSummary?.coveredConcepts ?? 0;
    const beforeRate =
      totalConcepts > 0
        ? Math.round((beforeCovered / totalConcepts) * 1000) / 10
        : 0;
    const afterRate =
      totalConcepts > 0
        ? Math.round(
            ((beforeCovered + newlyCovered.size) / totalConcepts) * 1000,
          ) / 10
        : 0;
    return {
      questionCount: questionSet.size,
      primaryCount,
      secondaryCount,
      lowConfidenceCount,
      newlyCoveredConcepts: newlyCovered.size,
      beforeRate,
      afterRate,
    };
  }, [batch, coverageSummary, selectedCandidates]);

  function selectAllHighConfidence() {
    if (!batch || batch.status !== "READY") return;
    setSelectedCandidates((current) => {
      const next = { ...current };
      for (const candidates of grouped) {
        const sorted = [...candidates].sort((a, b) => a.rank - b.rank);
        const top = sorted[0];
        if (top && top.confidence >= 0.9) {
          next[top.id] = "PRIMARY";
        }
      }
      return next;
    });
  }

  const selectDefaultCandidates = useCallback(
    (value: Batch, mode = matchingMode) => {
      setSelectedCandidates(buildDefaultSelections(value, mode));
    },
    [matchingMode],
  );

  useEffect(() => {
    if (!batch || !["PENDING", "PROCESSING"].includes(batch.status)) return;
    const timer = window.setInterval(async () => {
      const result = await requestAssignmentApi<Batch>(
        `/api/teacher/question-mapping-batches/${batch.id}`,
      );
      if (!result.success) {
        setError(result.error);
        return;
      }
      setBatch(result.data);
      if (result.data.status === "READY") selectDefaultCandidates(result.data);
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [batch, selectDefaultCandidates]);

  async function generate() {
    if (!selectedQuestions.length) {
      setError("请至少选择一道尚未人工绑定的题目");
      return;
    }
    setPending("generate");
    setError(null);
    setSuccessMessage(null);
    const result = await requestAssignmentApi<Batch>(
      `/api/teacher/courses/${courseId}/question-mapping-batches`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionIds: selectedQuestions,
          idempotencyKey: crypto.randomUUID(),
        }),
      },
    );
    setPending(null);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setBatch(result.data);
    if (result.data.status === "READY") selectDefaultCandidates(result.data);
  }

  async function confirm() {
    if (!batch) return;
    setPending("confirm");
    setError(null);
    setSuccessMessage(null);
    const candidateById = new Map(
      batch.candidates.map((item) => [item.id, item]),
    );
    const selections = Object.entries(selectedCandidates).map(([id, type]) => {
      const candidate = candidateById.get(id)!;
      return {
        questionId: candidate.questionId,
        conceptId: candidate.conceptId,
        publishedNodeId: candidate.publishedNodeId,
        type,
      };
    });
    const result = await requestAssignmentApi<{
      confirmedQuestionCount: number;
      skippedExistingQuestionCount: number;
    }>(`/api/teacher/question-mapping-batches/${batch.id}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selections }),
    });
    setPending(null);
    if (!result.success) {
      setError(result.error);
      return;
    }
    const { confirmedQuestionCount, skippedExistingQuestionCount } =
      result.data;
    setSuccessMessage(
      skippedExistingQuestionCount > 0
        ? `已完成绑定：本次新关联 ${confirmedQuestionCount} 道题目，保留 ${skippedExistingQuestionCount} 道已有人工绑定的题目。`
        : `已完成绑定：本次成功关联 ${confirmedQuestionCount} 道题目到正式知识图谱。`,
    );
    setBatch(null);
    setSelectedCandidates({});
    setSelectedQuestions([]);
    router.refresh();
  }

  async function dismissBatch() {
    if (!batch) return;
    setPending("dismiss");
    setError(null);
    const result = await requestAssignmentApi<{
      id: string;
      dismissed: boolean;
    }>(`/api/teacher/question-mapping-batches/${batch.id}`, {
      method: "DELETE",
    });
    setPending(null);
    setDismissConfirmOpen(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setBatch(null);
    setSelectedCandidates({});
    setSuccessMessage("已放弃当前待确认批次，现在可以重新选择题目生成新候选。");
  }

  return (
    <div className="space-y-5">
      {coverageSummary ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] px-4 py-3.5">
            <div className="text-xs font-medium text-slate-500">
              题库可关联题目
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {catalog.length}
              </strong>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                待关联 {unboundCount}
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              当前课程题库共享题目
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] px-4 py-3.5">
            <div className="text-xs font-medium text-slate-500">
              题目关联完成率
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {boundCount} / {catalog.length}
              </strong>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  boundRate >= 90
                    ? "bg-emerald-50 text-emerald-700"
                    : boundRate >= 50
                      ? "bg-amber-50 text-amber-700"
                      : "bg-slate-100 text-slate-600"
                }`}
              >
                {boundRate}%
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              {unboundCount === 0
                ? "全部题目已建立知识点绑定"
                : `还有 ${unboundCount} 道题目待关联`}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] px-4 py-3.5">
            <div className="text-xs font-medium text-slate-500">
              知识点覆盖率
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {coverageSummary.coveredConcepts} /{" "}
                {coverageSummary.totalConcepts}
              </strong>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                  coverageSummary.coverageRate >= 80
                    ? "bg-emerald-50 text-emerald-700"
                    : coverageSummary.coverageRate >= 40
                      ? "bg-amber-50 text-amber-700"
                      : "bg-rose-50 text-rose-700"
                }`}
              >
                {coverageSummary.coverageRate}%
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              已覆盖 {coverageSummary.coveredChapters} /{" "}
              {coverageSummary.totalChapters} 个章节
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-[#FAFBFD] px-4 py-3.5">
            <div className="text-xs font-medium text-slate-500">
              待补充知识点
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <strong className="text-2xl font-extrabold text-slate-900 tabular-nums">
                {coverageSummary.uncoveredConcepts}
              </strong>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  coverageSummary.uncoveredConcepts === 0
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {coverageSummary.uncoveredConcepts === 0 ? "已全覆盖" : "缺题提醒"}
              </span>
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500 tabular-nums">
              {coverageSummary.uncoveredConcepts === 0
                ? "所有正式知识点均已覆盖"
                : `占全部知识点 ${Math.round((coverageSummary.uncoveredConcepts / Math.max(1, coverageSummary.totalConcepts)) * 1000) / 10}%`}
            </p>
          </div>
        </div>
      ) : null}

      {coverageSummary && coverageSummary.uncoveredConcepts > 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950"
          role="note"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              aria-hidden="true"
              className="size-4 shrink-0 text-amber-600"
            />
            <span>
              <strong className="font-semibold">诊断提醒：</strong>
              {unboundCount === 0
                ? `当前 ${boundCount} 道题目已全部完成关联，但仍有 `
                : `当前已有 ${boundCount} 道题目完成关联，但仍有 `}
              <strong className="font-semibold">
                {coverageSummary.uncoveredConcepts} 个知识点（
                {Math.round(
                  (coverageSummary.uncoveredConcepts /
                    Math.max(1, coverageSummary.totalConcepts)) *
                    1000,
                ) / 10}
                %）
              </strong>{" "}
              缺少题目覆盖，建议前往内容覆盖检查定位缺题章节。
            </span>
          </div>
          <Link
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
            href={withTeacherReturnOrigin(
              `/teacher/courses/${courseId}/content-coverage?open=gaps`,
              {
                type: "course-subpage",
                courseId,
                subpage: "question-mapping",
              },
            )}
          >
            查看缺题知识点与定向补题
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      ) : null}

      {successMessage ? (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {successMessage}
        </p>
      ) : null}

      {restoredFromServer && batch && batchIsActive ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900"
        >
          <span>
            {batch.status === "READY"
              ? `已自动恢复上次待确认批次（共 ${grouped.length} 道题候选已就绪），可在下方核对后确认绑定。`
              : "已自动恢复正在后台运行的候选生成任务，进度将自动刷新。"}
          </span>
          <a
            className="font-medium text-sky-800 underline underline-offset-2"
            href="#mapping-batch-review"
          >
            跳转至审核区 ↓
          </a>
        </div>
      ) : null}

      <section
        data-guide-target="mapping-select"
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="font-semibold text-slate-900">1. 选择待关联题目</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          选择未绑定题目后，系统会匹配当前课程正式图谱中的知识点。你可以选择每题只绑定最合适的知识点，或绑定所有匹配项；确认前仍可逐项调整主、次知识点。
        </p>

        <div
          data-guide-target="mapping-filter"
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          <div className="tt-search min-w-[14rem] flex-1">
            <Search
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400"
            />
            <input
              aria-label="搜索关联题目"
              placeholder="搜索题目标题或已关联知识点…"
              value={keyword}
              disabled={pending !== null || batchIsActive}
              onChange={(event) => {
                setKeyword(event.target.value);
                setPage(1);
              }}
              type="search"
            />
            {keyword ? (
              <button
                aria-label="清除搜索关键词"
                className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                onClick={() => {
                  setKeyword("");
                  setPage(1);
                }}
                type="button"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>

          {chapters.length > 0 ? (
            <select
              aria-label="按章节筛选"
              className="h-9 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-slate-300"
              disabled={pending !== null || batchIsActive}
              onChange={(event) => {
                setChapterFilter(event.target.value);
                if (event.target.value && !showBound) setShowBound(true);
                setPage(1);
              }}
              value={chapterFilter}
            >
              <option value="">全部章节（{chapters.length}章）</option>
              {chapters.map((chapter) => (
                <option key={chapter.key} value={chapter.key}>
                  {chapter.title}
                </option>
              ))}
            </select>
          ) : null}

          <select
            aria-label="按题型筛选"
            className="h-9 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:border-slate-300"
            disabled={pending !== null || batchIsActive}
            onChange={(event) => {
              setTypeFilter(event.target.value);
              setPage(1);
            }}
            value={typeFilter}
          >
            <option value="">全部题型</option>
            {availableTypes.map((type) => (
              <option key={type} value={type}>
                {QUESTION_TYPE_LABELS[type as QuestionType] ?? type}
              </option>
            ))}
          </select>

          <div className="relative" ref={moreFilterRef}>
            <button
              aria-expanded={moreFilterOpen}
              className={`inline-flex h-9 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-semibold transition-colors ${
                activeMoreFilterCount > 0 || moreFilterOpen
                  ? "border-sky-300 bg-sky-50 text-sky-700"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
              disabled={pending !== null || batchIsActive}
              onClick={() => setMoreFilterOpen((open) => !open)}
              type="button"
            >
              <SlidersHorizontal aria-hidden="true" className="size-3.5" />
              更多筛选
              {activeMoreFilterCount > 0 ? (
                <span className="rounded-full bg-sky-600 px-1.5 text-[10px] font-bold text-white">
                  {activeMoreFilterCount}
                </span>
              ) : null}
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 text-slate-400 transition-transform ${moreFilterOpen ? "rotate-180" : ""}`}
              />
            </button>

            {moreFilterOpen ? (
              <div className="absolute top-[calc(100%+6px)] right-0 z-30 w-72 rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_16px_36px_-12px_rgba(15,23,42,0.2)]">
                <div className="space-y-3">
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold text-slate-500">
                      题目来源
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { value: "", label: "全部" },
                        { value: "AI_GENERATED", label: "AI 生成" },
                        { value: "MANUAL", label: "人工创建" },
                        { value: "IMPORTED", label: "批量导入" },
                      ].map((opt) => (
                        <button
                          key={opt.value || "all"}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                            originFilter === opt.value
                              ? "border-sky-300 bg-sky-50 font-semibold text-sky-700"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-white"
                          }`}
                          onClick={() => {
                            setOriginFilter(opt.value);
                            setPage(1);
                          }}
                          type="button"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {concepts.length > 0 ? (
                    <div>
                      <label
                        className="mb-1.5 block text-[11px] font-semibold text-slate-500"
                        htmlFor="mapping-concept-filter"
                      >
                        按已关联知识点定位
                      </label>
                      <select
                        id="mapping-concept-filter"
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
                        onChange={(event) => {
                          setConceptFilter(event.target.value);
                          if (event.target.value && !showBound)
                            setShowBound(true);
                          setPage(1);
                        }}
                        value={conceptFilter}
                      >
                        <option value="">
                          全部知识点（{concepts.length}个）
                        </option>
                        {concepts.map((concept) => (
                          <option
                            key={concept.conceptId}
                            value={concept.conceptId}
                          >
                            {concept.chapterTitle} · {concept.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  {activeMoreFilterCount > 0 || chapterFilter ? (
                    <div className="flex justify-end border-t border-slate-100 pt-2">
                      <button
                        className="text-xs font-medium text-sky-700 hover:underline"
                        onClick={() => {
                          setOriginFilter("");
                          setConceptFilter("");
                          setChapterFilter("");
                          setPage(1);
                        }}
                        type="button"
                      >
                        重置扩展筛选
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className={SECTION_TABS_LIST} role="group" aria-label="关联状态">
            {[false, true].map((bound) => (
              <button
                key={String(bound)}
                type="button"
                aria-pressed={showBound === bound}
                disabled={pending !== null || batchIsActive}
                className={sectionTabClass(showBound === bound)}
                onClick={() => {
                  setShowBound(bound);
                  setPage(1);
                }}
              >
                {bound ? "已关联" : "待关联"}{" "}
                <span className="ml-1 text-xs tabular-nums opacity-75">
                  {scoped.filter((q) => q.isBound === bound).length}
                </span>
              </button>
            ))}
          </div>
        </div>

        <p className="mt-2.5 text-xs text-slate-500">
          列表只显示本课程分类下的共享题目；已有绑定可切换“已关联”查看或调整。
        </p>

        {chapterFilter || typeFilter || originFilter || conceptFilter || keyword ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400">当前筛选：</span>
            {chapterFilter ? (
              <button
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setChapterFilter("");
                  setPage(1);
                }}
                type="button"
              >
                章节：
                {chapters.find((c) => c.key === chapterFilter)?.title ??
                  chapterFilter}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {typeFilter ? (
              <button
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setTypeFilter("");
                  setPage(1);
                }}
                type="button"
              >
                题型：
                {QUESTION_TYPE_LABELS[typeFilter as QuestionType] ?? typeFilter}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {originFilter ? (
              <button
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setOriginFilter("");
                  setPage(1);
                }}
                type="button"
              >
                来源：{ORIGIN_LABELS[originFilter] ?? originFilter}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {conceptFilter ? (
              <button
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setConceptFilter("");
                  setPage(1);
                }}
                type="button"
              >
                知识点：
                {concepts.find((c) => c.conceptId === conceptFilter)?.name ??
                  conceptFilter}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            {keyword ? (
              <button
                className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 hover:bg-sky-100"
                onClick={() => {
                  setKeyword("");
                  setPage(1);
                }}
                type="button"
              >
                关键词：{keyword}
                <X aria-hidden="true" className="size-3" />
              </button>
            ) : null}
            <button
              className="ml-1 font-medium text-slate-500 hover:text-sky-700 hover:underline"
              onClick={() => {
                setChapterFilter("");
                setTypeFilter("");
                setOriginFilter("");
                setConceptFilter("");
                setKeyword("");
                setPage(1);
              }}
              type="button"
            >
              清空全部
            </button>
          </div>
        ) : null}

        {showBound ? (
          <div className="mt-4 space-y-2">
            {pageQuestions.map((question) => (
              <div
                key={question.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <strong className="text-slate-900">{question.title}</strong>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span>
                      {QUESTION_TYPE_LABELS[question.type as QuestionType] ??
                        question.type}
                    </span>
                    {question.origin && ORIGIN_LABELS[question.origin] ? (
                      <span>· {ORIGIN_LABELS[question.origin]}</span>
                    ) : null}
                    {(question.boundConceptNames ?? [])
                      .slice(0, 3)
                      .map((name) => (
                        <span
                          key={name}
                          className="rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700"
                        >
                          {name}
                        </span>
                      ))}
                  </div>
                </div>
                <Link
                  className="tt-btn-line shrink-0"
                  href={withTeacherReturnOrigin(
                    `/teacher/questions/${question.bindingQuestionId}?courseId=${courseId}`,
                    {
                      type: "course-subpage",
                      courseId,
                      subpage: "question-mapping",
                    },
                  )}
                >
                  查看与修改关联
                </Link>
              </div>
            ))}
            {!visible.length ? (
              <p className="py-6 text-center text-sm text-slate-500">
                此筛选范围暂无已关联题目。
              </p>
            ) : null}
          </div>
        ) : visible.length === 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-5 text-sm">
            <div>
              <p className="font-semibold text-slate-800">
                {unboundCount === 0
                  ? "当前题库全部题目均已完成知识点关联"
                  : "当前筛选范围暂无待关联题目"}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {unboundCount === 0
                  ? "可切换至「已关联」查看或微调绑定，或前往内容覆盖检查为缺题章节补充新题。"
                  : "可调整筛选条件，或切换「已关联」查看已有绑定。"}
              </p>
            </div>
            {boundCount > 0 ? (
              <button
                className="inline-flex h-9 items-center rounded-[10px] border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                onClick={() => {
                  setShowBound(true);
                  setPage(1);
                }}
                type="button"
              >
                查看已关联题目（{boundCount}）
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <fieldset className="mt-4 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5">
              <legend className="px-1 text-sm font-semibold text-slate-900">
                每道题如何选择知识点
              </legend>
              <div className="mt-1 grid gap-2.5 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200/80 bg-white p-3 text-sm">
                  <input
                    checked={matchingMode === "BEST"}
                    className="mt-0.5 accent-sky-700"
                    name="matchingMode"
                    onChange={() => {
                      setMatchingMode("BEST");
                      if (batch?.status === "READY")
                        selectDefaultCandidates(batch, "BEST");
                    }}
                    type="radio"
                  />
                  <span>
                    <strong className="text-slate-900">仅关联最合适的</strong>
                    <span className="mt-1 block text-xs text-slate-600">
                      每题默认选择置信度最高的一个知识点，作为主知识点。
                    </span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200/80 bg-white p-3 text-sm">
                  <input
                    checked={matchingMode === "ALL"}
                    className="mt-0.5 accent-sky-700"
                    name="matchingMode"
                    onChange={() => {
                      setMatchingMode("ALL");
                      if (batch?.status === "READY")
                        selectDefaultCandidates(batch, "ALL");
                    }}
                    type="radio"
                  />
                  <span>
                    <strong className="text-slate-900">关联全部匹配候选</strong>
                    <span className="mt-1 block text-xs text-slate-600">
                      每题默认选中 AI 返回的候选（最多 3
                      个）；最高匹配为主知识点，其余为次知识点。
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
            {totalQuestions > questionLimit ? (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                该课程共有 {totalQuestions} 道未绑定题目；本次最多处理{" "}
                {questionLimit} 道，请先处理本批，再生成下一批。
              </p>
            ) : null}
            {visible.length ? (
              <div className="mt-4">
                <div className="mb-2.5 flex flex-wrap items-center gap-3 text-sm">
                  <span aria-live="polite" className="text-slate-700">
                    已选择{" "}
                    <strong className="text-sky-700 tabular-nums">
                      {selectedQuestions.length}
                    </strong>{" "}
                    道 · 当前范围{" "}
                    <span className="tabular-nums">{visible.length}</span> 道
                  </span>
                  <button
                    className="text-xs font-medium text-sky-700 hover:underline disabled:opacity-50"
                    disabled={pending !== null || batchIsActive}
                    onClick={() =>
                      setSelectedQuestions(
                        visible.slice(0, questionLimit).map((item) => item.id),
                      )
                    }
                    type="button"
                  >
                    选择当前范围待关联题目
                  </button>
                  <button
                    className="text-xs font-medium text-slate-600 hover:underline disabled:opacity-50"
                    disabled={
                      pending !== null ||
                      batchIsActive ||
                      !selectedQuestions.length
                    }
                    onClick={() => setSelectedQuestions([])}
                    type="button"
                  >
                    清除选择
                  </button>
                </div>
                <div className="space-y-2">
                  {pageQuestions.map((question) => (
                    <label
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 transition-colors hover:border-sky-200 hover:bg-sky-50/30"
                      key={question.id}
                    >
                      <span className="flex min-w-0 items-center gap-3 text-sm">
                        <input
                          checked={selectedQuestions.includes(question.id)}
                          className="size-4 shrink-0 accent-sky-700"
                          onChange={(event) =>
                            setSelectedQuestions((current) =>
                              event.target.checked
                                ? current.length >= questionLimit
                                  ? current
                                  : [...current, question.id]
                                : current.filter((id) => id !== question.id),
                            )
                          }
                          aria-label={`选择${question.title}`}
                          disabled={
                            pending !== null ||
                            batchIsActive ||
                            (!selectedQuestions.includes(question.id) &&
                              selectedQuestions.length >= questionLimit)
                          }
                          type="checkbox"
                        />
                        <strong className="truncate text-slate-900">
                          {question.title}
                        </strong>
                      </span>
                      <StatusBadge tone="neutral">
                        {QUESTION_TYPE_LABELS[question.type as QuestionType] ??
                          question.type}
                      </StatusBadge>
                    </label>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground mt-4 py-6 text-center text-sm">
                此范围暂无待关联题目，可切换“已关联”查看已有绑定，或调整题型与搜索条件。
              </p>
            )}
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  data-guide-target="mapping-generate"
                  className="tt-btn disabled:opacity-50"
                  disabled={
                    pending !== null ||
                    batchIsActive ||
                    !selectedQuestions.length
                  }
                  onClick={() => void generate()}
                  type="button"
                >
                  {pending === "generate"
                    ? "正在生成…"
                    : `生成全章节 AI 候选（${selectedQuestions.length} 道）`}
                </button>
              </div>
              {pending === "generate" ? (
                <TaskProgressStrip
                  hint="正在结合题干语义与正式知识图谱节点计算匹配置信度，请稍候。"
                  label={`正在为 ${selectedQuestions.length} 道题生成 AI 知识点候选…`}
                  tone="ai"
                />
              ) : null}
            </div>
          </>
        )}

        {totalPages > 1 ? (
          <nav
            aria-label="关联题目分页"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600"
          >
            <span className="tabular-nums">
              共 {visible.length} 题 · 第 {page} / {totalPages} 页
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
                上一页
              </button>
              {Array.from({ length: totalPages }, (_, index) => index + 1)
                .filter(
                  (num) =>
                    num === 1 ||
                    num === totalPages ||
                    Math.abs(num - page) <= 1,
                )
                .map((num, idx, arr) => (
                  <span className="contents" key={num}>
                    {idx > 0 && num - arr[idx - 1]! > 1 ? (
                      <span className="px-1 text-slate-400">…</span>
                    ) : null}
                    <button
                      aria-current={num === page ? "page" : undefined}
                      className={`inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border px-2 font-medium tabular-nums ${
                        num === page
                          ? "border-sky-700 bg-sky-700 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                      onClick={() => setPage(num)}
                      type="button"
                    >
                      {num}
                    </button>
                  </span>
                ))}
              <button
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                下一页
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          </nav>
        ) : null}
      </section>

      {batch ? (
        <section
          id="mapping-batch-review"
          className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-5"
        >
          <h2 className="font-semibold text-slate-900">
            2. 核对匹配结果并确认绑定
          </h2>
          <p className="text-muted-foreground mt-1 text-xs">
            提供方 {batch.provider ?? "—"} · 模型 {batch.model ?? "—"} ·
            提示词版本 {batch.promptVersion} · 规则版本 {batch.ruleVersion}
          </p>
          {["PENDING", "PROCESSING"].includes(batch.status) ? (
            <div className="mt-3 space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-sm text-sky-900">
              <p>
                候选已进入持久化后台队列，离开或刷新页面后会自动恢复进度。
                {batch.backgroundJob
                  ? `（第 ${batch.backgroundJob.attemptCount}/${batch.backgroundJob.maxAttempts} 次尝试）`
                  : null}
              </p>
              <div
                aria-label="题目知识点候选生成进度"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={batch.backgroundJob?.progress ?? 0}
                className="h-2 overflow-hidden rounded-full bg-sky-100"
                role="progressbar"
              >
                <div
                  className="ui-job-progress h-full rounded-full bg-sky-600"
                  style={{
                    width: `${batch.backgroundJob?.progress ?? 0}%`,
                  }}
                />
              </div>
              <p aria-live="polite" className="text-xs tabular-nums">
                {completedChunks === chunkCount && effectiveSelectedCount > 0
                  ? "AI 分批匹配已完成，正在保存候选…"
                  : effectiveSelectedCount > 0
                    ? `已完成 ${completedChunks}/${chunkCount} 批，约 ${completedQuestionCount}/${effectiveSelectedCount} 道；正在处理第 ${Math.min(completedChunks + 1, chunkCount)}/${chunkCount} 批。`
                    : "正在后台生成知识点候选…"}
                {` ${batch.backgroundJob?.progress ?? 0}%`}
              </p>
            </div>
          ) : batch.status === "FAILED" ? (
            <div className="mt-3 space-y-3">
              <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {batch.failureSummary ?? "候选生成失败，请重新发起。"}
              </p>
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={pending !== null}
                onClick={() => setBatch(null)}
                type="button"
              >
                关闭失败批次并重新生成
              </button>
            </div>
          ) : batch.failureSummary ? (
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {batch.failureSummary}（{batch.failureCode}）
            </p>
          ) : (
            <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              AI
              候选已通过严格结构与正式图谱范围校验；确认前可逐项调整主、次知识点。
            </p>
          )}
          {batch.status === "READY" && grouped.length > 0 ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="tablist" onKeyDown={moveTabFocus}
                aria-label="按 AI 置信度分层筛选"
              >
                {(
                  [
                    {
                      key: "all" as const,
                      label: "全部候选",
                      count: confidenceCounts.all,
                      dot: null,
                    },
                    {
                      key: "high" as const,
                      label: "高置信度 ≥90%",
                      count: confidenceCounts.high,
                      dot: "bg-emerald-500",
                    },
                    {
                      key: "mid" as const,
                      label: "建议复核 70–89%",
                      count: confidenceCounts.mid,
                      dot: "bg-amber-500",
                    },
                    {
                      key: "low" as const,
                      label: "重点审核 ＜70%",
                      count: confidenceCounts.low,
                      dot: "bg-rose-500",
                    },
                  ] as const
                ).map((tab) => {
                  const active = confidenceTier === tab.key;
                  return (
                    <button
                      key={tab.key}
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-all ${
                        active
                          ? "border-sky-200 bg-white text-sky-700 shadow-xs"
                          : "border-transparent bg-transparent text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900"
                      }`}
                      onClick={() => setConfidenceTier(tab.key)}
                      role="tab"
                      type="button"
                    >
                      {tab.dot ? (
                        <span
                          aria-hidden="true"
                          className={`size-[7px] shrink-0 rounded-full ${tab.dot}`}
                        />
                      ) : null}
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
                          active
                            ? "bg-sky-50 text-sky-700"
                            : "bg-slate-200/80 text-slate-600"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="text-xs text-slate-500">
                {CONFIDENCE_TIER_HINTS[confidenceTier]}
              </span>
            </div>
          ) : null}

          <div className="mt-4 space-y-3.5">
            {filteredGrouped.map((candidates) => (
              <article
                className="rounded-xl border border-slate-200 p-4"
                key={candidates[0]!.questionId}
              >
                <h3 className="font-semibold text-slate-900">
                  {candidates[0]!.question.title}
                </h3>
                <p className="text-muted-foreground mt-1 line-clamp-2 text-sm">
                  {candidates[0]!.question.content}
                </p>
                <div className="mt-3 space-y-2">
                  {candidates.map((candidate) => {
                    const selected = selectedCandidates[candidate.id];
                    const tier = candidateTier(candidate.confidence);
                    return (
                      <div
                        className="flex flex-wrap items-center gap-3 rounded-lg bg-sky-50/50 p-3 text-sm"
                        key={candidate.id}
                      >
                        <input
                          checked={Boolean(selected)}
                          className="size-4 shrink-0 accent-sky-700"
                          onChange={(event) =>
                            setSelectedCandidates((current) => {
                              const next = { ...current };
                              if (event.target.checked)
                                next[candidate.id] = "SECONDARY";
                              else delete next[candidate.id];
                              return next;
                            })
                          }
                          type="checkbox"
                        />
                        <span className="min-w-48 font-medium text-slate-900">
                          {candidate.publishedNode.code} ·{" "}
                          {candidate.publishedNode.name}
                        </span>
                        <StatusBadge
                          tone={
                            tier === "high"
                              ? "success"
                              : tier === "mid"
                                ? "warning"
                                : "danger"
                          }
                        >
                          置信度 {Math.round(candidate.confidence * 100)}%
                        </StatusBadge>
                        <span className="text-muted-foreground text-xs">
                          {candidate.reason}
                        </span>
                        {selected ? (
                          <div
                            aria-label="主次知识点类型"
                            className="ml-auto inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold"
                            role="group"
                          >
                            {(
                              [
                                { value: "PRIMARY" as const, label: "主" },
                                { value: "SECONDARY" as const, label: "次" },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.value}
                                aria-pressed={selected === opt.value}
                                className={`rounded-md px-2.5 py-0.5 transition-colors ${
                                  selected === opt.value
                                    ? "bg-sky-700 text-white"
                                    : "text-slate-600 hover:bg-slate-100"
                                }`}
                                onClick={() =>
                                  setSelectedCandidates((current) => ({
                                    ...current,
                                    [candidate.id]: opt.value,
                                  }))
                                }
                                type="button"
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
            {batch.status === "READY" &&
            grouped.length > 0 &&
            filteredGrouped.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                当前置信度分组暂无候选题目，可切换「全部候选」查看。
              </p>
            ) : null}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/90 px-4 py-3 text-sm text-slate-900">
            <span className="tabular-nums">
              已勾选{" "}
              <strong className="font-bold text-sky-700">
                {impactPreview.questionCount} 道题
              </strong>
              （共 {Object.keys(selectedCandidates).length} 条绑定：主{" "}
              {impactPreview.primaryCount} · 次 {impactPreview.secondaryCount}）
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {batch.status === "READY" && confidenceCounts.high > 0 ? (
                <button
                  className="inline-flex h-9 items-center rounded-[10px] border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700 disabled:opacity-50"
                  disabled={pending !== null}
                  onClick={selectAllHighConfidence}
                  type="button"
                >
                  一键勾选高置信度（{confidenceCounts.high}）
                </button>
              ) : null}
              {batch.status === "READY" ? (
                <button
                  className="inline-flex h-9 items-center rounded-[10px] border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"
                  disabled={pending !== null}
                  onClick={() => setDismissConfirmOpen(true)}
                  type="button"
                >
                  放弃本次批次
                </button>
              ) : null}
              <button
                className="inline-flex h-9 items-center justify-center rounded-[10px] bg-sky-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                disabled={
                  pending !== null ||
                  batch.status !== "READY" ||
                  Object.keys(selectedCandidates).length === 0
                }
                onClick={() => setPreviewOpen(true)}
                type="button"
              >
                {pending === "confirm"
                  ? "正在确认…"
                  : `预览影响并确认绑定（${Object.keys(selectedCandidates).length} 项）`}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <EditorDialog
        busy={pending === "confirm"}
        onClose={() => {
          if (pending !== "confirm") setPreviewOpen(false);
        }}
        open={previewOpen}
        showCloseButton
        title="确认本次题目关联"
      >
        <div className="mt-2 divide-y divide-slate-100 text-sm">
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">本次处理题目</span>
            <strong className="font-semibold text-slate-900 tabular-nums">
              {impactPreview.questionCount} 道
            </strong>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">新增主知识点关联</span>
            <strong className="font-semibold text-slate-900 tabular-nums">
              {impactPreview.primaryCount} 条
            </strong>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">新增次知识点关联</span>
            <strong className="font-semibold text-slate-900 tabular-nums">
              {impactPreview.secondaryCount} 条
            </strong>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">新增覆盖知识点</span>
            <strong className="font-semibold text-emerald-700 tabular-nums">
              +{impactPreview.newlyCoveredConcepts} 个
            </strong>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-slate-600">含低置信度候选（＜70%）</span>
            <strong
              className={`font-semibold tabular-nums ${
                impactPreview.lowConfidenceCount > 0
                  ? "text-amber-700"
                  : "text-slate-700"
              }`}
            >
              {impactPreview.lowConfidenceCount} 条
            </strong>
          </div>
        </div>

        {coverageSummary ? (
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-center">
            <div className="text-xs text-slate-600">
              预计课程知识点覆盖率变化
            </div>
            <div className="mt-1 text-lg font-extrabold text-sky-700 tabular-nums">
              {impactPreview.beforeRate}% &nbsp;→&nbsp; {impactPreview.afterRate}
              %
            </div>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2.5">
          <button
            className="inline-flex h-9 items-center rounded-[10px] border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            disabled={pending === "confirm"}
            onClick={() => setPreviewOpen(false)}
            type="button"
          >
            返回核对
          </button>
          <button
            className="inline-flex h-9 items-center rounded-[10px] bg-sky-700 px-4 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            disabled={pending === "confirm"}
            onClick={async () => {
              setPreviewOpen(false);
              await confirm();
            }}
            type="button"
          >
            {pending === "confirm" ? "正在写入…" : "确认写入正式绑定"}
          </button>
        </div>
      </EditorDialog>
      <ConfirmDialog
        busy={pending === "dismiss"}
        cancelLabel="继续核对"
        confirmLabel="确认放弃"
        onCancel={() => {
          if (pending !== "dismiss") setDismissConfirmOpen(false);
        }}
        onConfirm={() => void dismissBatch()}
        open={dismissConfirmOpen}
        title="放弃当前待确认批次"
        tone="warning"
      >
        <p>
          放弃后将关闭这批 AI
          候选结果（不会写入任何绑定），您可以立即重新选择题目发起新的知识点关联。
        </p>
      </ConfirmDialog>
      {error ? (
        <p
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
