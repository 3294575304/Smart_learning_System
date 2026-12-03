"use client";

import type { QuestionType } from "@prisma/client";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { requestAssignmentApi } from "@/components/assignments/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  SECTION_TABS_LIST,
  sectionTabClass,
} from "@/components/ui/section-tabs";
import { StatusBadge } from "@/components/ui/status-badge";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

interface QuestionItem {
  id: string;
  title: string;
  type: string;
  isBound: boolean;
  bindingQuestionId: string;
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
  initialBatch = null,
}: {
  courseId: string;
  totalQuestions: number;
  questionLimit: number;
  catalog: QuestionItem[];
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
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [showBound, setShowBound] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);

  const availableTypes = useMemo(() => {
    const types = new Set(catalog.map((item) => item.type));
    return [...types];
  }, [catalog]);

  const scoped = useMemo(() => {
    const q = keyword.trim().toLocaleLowerCase();
    return catalog.filter((item) => {
      if (typeFilter && item.type !== typeFilter) return false;
      if (q && !item.title.toLocaleLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalog, keyword, typeFilter]);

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
    <div className="space-y-6">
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

        <div data-guide-target="mapping-filter" className="tt-fbar mt-4">
          <div className="tt-search min-w-[14rem] flex-1">
            <Search
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400"
            />
            <input
              aria-label="搜索关联题目"
              placeholder="搜索题目名称"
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
          <select
            aria-label="按题型筛选"
            className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-900"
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

        {showBound ? (
          <div className="mt-4 space-y-2">
            {pageQuestions.map((question) => (
              <div
                key={question.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <strong className="text-slate-900">{question.title}</strong>
                  <p className="mt-1 text-xs text-slate-500">
                    {QUESTION_TYPE_LABELS[question.type as QuestionType] ??
                      question.type}
                  </p>
                </div>
                <Link
                  className="tt-btn-line shrink-0"
                  href={`/teacher/questions/${question.bindingQuestionId}?courseId=${courseId}`}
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
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                data-guide-target="mapping-generate"
                className="tt-btn disabled:opacity-50"
                disabled={
                  pending !== null || batchIsActive || !selectedQuestions.length
                }
                onClick={() => void generate()}
                type="button"
              >
                {pending === "generate"
                  ? "正在生成…"
                  : `生成全章节 AI 候选（${selectedQuestions.length} 道）`}
              </button>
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
          <div className="mt-5 space-y-4">
            {grouped.map((candidates) => (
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
                    return (
                      <div
                        className="flex flex-wrap items-center gap-3 rounded-lg bg-sky-50/60 p-3 text-sm"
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
                        <StatusBadge tone="info">
                          置信度 {Math.round(candidate.confidence * 100)}%
                        </StatusBadge>
                        <span className="text-muted-foreground text-xs">
                          {candidate.reason}
                        </span>
                        {selected ? (
                          <select
                            aria-label="主次知识点类型"
                            className="ml-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                            onChange={(event) =>
                              setSelectedCandidates((current) => ({
                                ...current,
                                [candidate.id]: event.target.value as
                                  "PRIMARY" | "SECONDARY",
                              }))
                            }
                            value={selected}
                          >
                            <option value="PRIMARY">主知识点</option>
                            <option value="SECONDARY">次知识点</option>
                          </select>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
              disabled={
                pending !== null ||
                batch.status !== "READY" ||
                Object.keys(selectedCandidates).length === 0
              }
              onClick={() => void confirm()}
              type="button"
            >
              {pending === "confirm"
                ? "正在确认…"
                : `确认绑定所选知识点（${Object.keys(selectedCandidates).length} 项）`}
            </button>
            {batch.status === "READY" ? (
              <button
                className="tt-btn-line disabled:opacity-50"
                disabled={pending !== null}
                onClick={() => setDismissConfirmOpen(true)}
                type="button"
              >
                放弃本次批次
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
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
