"use client";
import { readCreationDraft, writeCreationDraft } from "@/lib/creation-draft";

import { QuestionType } from "@prisma/client";
import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  examGenerationProgress,
  type ExamGenerationRun,
} from "@/components/exams/exam-generation-progress";
import {
  CandidateReview,
  readableFailure,
  type BatchDetail,
} from "@/components/questions/ai-question-workspace";
import { requestQuestionApi } from "@/components/questions/request-api";
import { AiJobProgress } from "@/components/ui/ai-job-progress";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { planExamGenerationBatches } from "@/services/exams/ai-generation-plan";
import {
  isAiBatchTerminalStatus,
  presentAiBatchStatus,
} from "@/services/ai-question-generation/presenters";
import { QUESTION_TYPE_LABELS } from "@/services/questions/constants";

export function ExamAIGeneration({
  memoryKey,
  courseId,
  conceptIds,
  counts,
  shortages,
  graphNodes,
  onConfirmed,
  onPendingChange,
}: {
  memoryKey?: string | null;
  courseId: string;
  conceptIds: string[];
  counts: Record<QuestionType, number>;
  shortages: Array<{ type: QuestionType; requested: number; found: number }>;
  graphNodes: Array<{
    id: string;
    conceptId: string;
    code: string;
    name: string;
  }>;
  onConfirmed: (question: {
    id: string;
    title: string;
    type: QuestionType;
  }) => void;
  onPendingChange: (count: number) => void;
}) {
  const storageKey = memoryKey ? memoryKey + ":ai:" + courseId : null;
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [batches, setBatches] = useState<Record<string, BatchDetail>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAllOpen, setConfirmAllOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  const [run, setRun] = useState<ExamGenerationRun | null>(null);
  const submitted = run?.ids.length ?? 0;
  const planned = run?.planned ?? 0;
  const progress = run && examGenerationProgress(run, batches, busy);
  const [conceptSelections, setConceptSelections] = useState<
    Record<string, string>
  >({});
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const requestKeys = useRef<string[]>([]);
  const reads = useRef(new Map<string, AbortController>());

  const loadBatch = useCallback(async (id: string) => {
    reads.current.get(id)?.abort();
    const controller = new AbortController();
    reads.current.set(id, controller);
    const result = await requestQuestionApi<BatchDetail>(
      `/api/teacher/ai-question-batches/${id}`,
      { signal: controller.signal },
    );
    if (controller.signal.aborted) return;
    reads.current.delete(id);
    if (result.success) setBatches((old) => ({ ...old, [id]: result.data }));
    else setError(result.error);
  }, []);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = JSON.parse(readCreationDraft(storageKey) ?? "[]");
      if (Array.isArray(saved) && saved.every((id) => typeof id === "string")) {
        setBatchIds(saved);
        for (const id of saved) void loadBatch(id);
      }
    } catch {
      setError("无法读取本机 AI 出题记录。");
    }
  }, [storageKey, loadBatch]);
  useEffect(() => {
    if (!storageKey || !batchIds.length) return;
    try {
      writeCreationDraft(storageKey, JSON.stringify(batchIds));
    } catch {
      setError("无法保存本机 AI 出题记录。");
    }
  }, [storageKey, batchIds]);
  useEffect(() => {
    const activeIds = batchIds.filter(
      (id) => !isAiBatchTerminalStatus(batches[id]?.status),
    );
    if (!activeIds.length) return;
    const timer = window.setInterval(() => {
      for (const id of activeIds) {
        if (!reads.current.has(id)) void loadBatch(id);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [batchIds, batches, loadBatch]);

  useEffect(() => {
    if (run || !batchIds.length || batchIds.some((id) => !batches[id])) return;
    const ids = batchIds.filter(
      (id) => !isAiBatchTerminalStatus(batches[id].status),
    );
    if (ids.length) {
      setRun({
        key: "restored",
        ids,
        planned: ids.length,
        requested: ids.reduce((sum, id) => sum + batches[id].requestedCount, 0),
      });
    }
  }, [batchIds, batches, run]);

  const pendingCount = batchIds.reduce((sum, id) => {
    const batch = batches[id];
    if (!batch) return sum + 1;
    return (
      sum +
      batch.candidates.filter(
        (candidate) =>
          candidate.status !== "CONFIRMED" && candidate.status !== "DISCARDED",
      ).length +
      (isAiBatchTerminalStatus(batch.status) ? 0 : 1)
    );
  }, 0);
  const reviewCount = batchIds.reduce(
    (sum, id) =>
      sum +
      (batches[id]?.candidates.filter(
        (candidate) => candidate.status === "REVIEW",
      ).length ?? 0),
    0,
  );
  const canConfirmAll =
    reviewCount > 0 &&
    !Object.values(editingIds).some(Boolean) &&
    batchIds.every((id) => {
      const batch = batches[id];
      return batch && ["READY", "PARTIAL"].includes(batch.status);
    });
  useEffect(
    () => onPendingChange(pendingCount),
    [onPendingChange, pendingCount],
  );

  const requestedCounts = { ...counts };
  if (shortages.length) {
    for (const type of Object.values(QuestionType)) requestedCounts[type] = 0;
    for (const item of shortages)
      requestedCounts[item.type] = Math.max(0, item.requested - item.found);
  }
  const total = Object.values(requestedCounts).reduce(
    (sum, count) => sum + count,
    0,
  );

  async function generate() {
    if (!conceptIds.length || total < 1 || total > 200) {
      setError("请选择知识点，并设置 1–200 道待生成题目");
      return;
    }
    const plan = planExamGenerationBatches(requestedCounts);
    if (!requestKeys.current.length)
      requestKeys.current = plan.map(() => crypto.randomUUID());
    setBusy(true);
    setError("");
    setRun({
      key: requestKeys.current[0],
      ids: [],
      planned: plan.length,
      requested: total,
    });
    for (const [index, batchCounts] of plan.entries()) {
      const form = new FormData();
      form.set(
        "request",
        JSON.stringify({
          courseId,
          mode: "RANGE",
          chapterCode: null,
          conceptIds,
          balancedConcepts: true,
          sourceQuestionId: null,
          counts: batchCounts,
          singleChoiceOptions: 4,
          multipleChoiceOptions: 4,
          idempotencyKey: requestKeys.current[index],
        }),
      );
      const result = await requestQuestionApi<{ id: string }>(
        "/api/teacher/ai-question-batches",
        { method: "POST", body: form },
      );
      if (!result.success) {
        setError(
          `第 ${index + 1} 批提交失败：${result.error}。已提交的批次仍可在下方审核。`,
        );
        break;
      }
      setBatchIds((old) =>
        old.includes(result.data.id) ? old : [...old, result.data.id],
      );
      setRun(
        (previous) =>
          previous && { ...previous, ids: [...previous.ids, result.data.id] },
      );
      void loadBatch(result.data.id);
    }
    requestKeys.current = [];
    setBusy(false);
  }

  async function retry(id: string) {
    setBusy(true);
    setError("");
    setRun({
      key: crypto.randomUUID(),
      ids: [id],
      planned: 1,
      requested: batches[id].requestedCount,
    });
    const result = await requestQuestionApi(
      `/api/teacher/ai-question-batches/${id}/retry`,
      { method: "POST" },
    );
    setBusy(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setBatches((old) => ({
      ...old,
      [id]: {
        ...old[id],
        status: "PENDING",
        job: null,
        failureDetails: [],
        failedCount: 0,
      },
    }));
    void loadBatch(id);
  }

  async function confirmAll() {
    setConfirmAllOpen(false);
    if (Object.values(editingIds).some(Boolean)) {
      setError("请先保存或取消正在修改的题目，再批量核对组卷");
      return;
    }
    setConfirming(true);
    setError("");
    setNotice("");
    let added = 0;
    const failures: string[] = [];
    for (const [index, id] of batchIds.entries()) {
      const batch = batches[id];
      if (!batch) continue;
      const pending = batch.candidates.filter(
        (candidate) => candidate.status === "REVIEW",
      );
      if (pending.length) {
        const result = await requestQuestionApi<{
          confirmedCount: number;
          failed: Array<{ id: string; reason: string }>;
        }>(`/api/teacher/ai-question-batches/${id}/confirm-all`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            candidates: pending.map((candidate) => ({
              id: candidate.id,
              expectedRevision: candidate.revision,
              primaryConceptId:
                conceptSelections[candidate.id] === undefined
                  ? candidate.primaryConceptId
                  : conceptSelections[candidate.id] || null,
            })),
          }),
        });
        if (!result.success)
          failures.push(`第 ${index + 1} 批：${result.error}`);
        else {
          added += result.data.confirmedCount;
          for (const failure of result.data.failed) {
            const ordinal = pending.find(
              (candidate) => candidate.id === failure.id,
            )?.ordinal;
            failures.push(
              `第 ${index + 1} 批第 ${ordinal ?? "?"} 题：${failure.reason}`,
            );
          }
        }
      }
      const refreshed = await requestQuestionApi<BatchDetail>(
        `/api/teacher/ai-question-batches/${id}`,
      );
      if (!refreshed.success) {
        failures.push(`第 ${index + 1} 批：${refreshed.error}`);
        continue;
      }
      setBatches((old) => ({ ...old, [id]: refreshed.data }));
      for (const candidate of refreshed.data.candidates) {
        if (candidate.status === "CONFIRMED" && candidate.confirmedQuestionId)
          onConfirmed({
            id: candidate.confirmedQuestionId,
            title: candidate.questionJson.title,
            type: candidate.questionJson.type,
          });
      }
    }
    setNotice(`已核对入库 ${added} 道题，并将已入库题目加入本次试卷。`);
    if (failures.length) setError(failures.join("；"));
    setConfirming(false);
  }

  if (total === 0 && batchIds.length === 0) return null;

  return (
    <div
      id="exam-ai-review"
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3.5 text-xs font-semibold text-violet-700 transition-colors hover:border-violet-300 hover:bg-violet-100/80 disabled:opacity-50"
          disabled={busy || total === 0}
          onClick={() => void generate()}
        >
          <Sparkles aria-hidden="true" className="size-3.5" />
          {busy
            ? submitted === planned
              ? "正在提交重试…"
              : `正在提交 ${submitted}/${planned} 批…`
            : shortages.length
              ? `AI 补齐缺口（${total} 题）`
              : `AI 生成候选题（${total} 题）`}
        </button>
        {reviewCount > 0 ? (
          <button
            type="button"
            className="tt-btn h-9 px-3.5 text-xs disabled:opacity-50"
            disabled={!canConfirmAll || busy || confirming}
            onClick={() => setConfirmAllOpen(true)}
          >
            {confirming
              ? "正在核对并组卷…"
              : `一键全部核对并组卷（${reviewCount} 题）`}
          </button>
        ) : null}
      </div>
      {run && progress && (
        <AiJobProgress
          key={run.key}
          title="AI 生成候选题"
          phase={progress.phase}
          reported={progress.reported}
          runningLabel="正在生成并校验题目"
          successLabel="候选题生成完成"
          subtitle={`已生成 ${progress.generated} / ${run.requested} 道题 · ${progress.phase === "succeeded" ? "请在下方审核候选题" : "进度自动更新"}`}
        />
      )}
      {reviewCount > 0 && !canConfirmAll && (
        <p className="text-xs text-slate-600">
          {Object.values(editingIds).some(Boolean)
            ? "请先保存或取消正在修改的题目，再批量核对。"
            : "请等待所有生成批次完成后再批量核对。"}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      )}
      {planned > 1 && (
        <p role="status" className="text-sm">
          已提交 {submitted}/{planned} 批；每批最多 20 道、每题型最多 10 道。
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {batchIds.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold">
            本次组卷待审核题目（{reviewCount} 道）
          </h3>
          {batchIds.map((id, index) => {
            const batch = batches[id];
            return (
              <div key={id} className="space-y-3 border-t pt-3">
                <p className="text-sm">
                  第 {index + 1} 批 ·{" "}
                  {batch
                    ? `${presentAiBatchStatus(batch.status).label} · 已生成 ${batch.generatedCount}/${batch.requestedCount} · 失败 ${batch.failedCount}`
                    : "正在读取任务…"}
                </p>
                {batch &&
                  !isAiBatchTerminalStatus(batch.status) &&
                  (batchIds.length > 1 || !progress) && (
                    <progress
                      className="h-1.5 w-full accent-violet-600"
                      aria-label={`第 ${index + 1} 批后台进度`}
                      max={100}
                      value={Math.min(99, batch.job?.progress ?? 0)}
                    />
                  )}
                {batch?.failureDetails.length ? (
                  <ul className="text-sm text-amber-800">
                    {batch.failureDetails.map((item) => (
                      <li key={item.ordinal}>
                        第 {item.ordinal} 题 · {QUESTION_TYPE_LABELS[item.type]}
                        ：{readableFailure(item.code)}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {batch &&
                  (batch.status === "FAILED" ||
                    (batch.status === "PARTIAL" && batch.failedCount > 0)) && (
                    <button
                      type="button"
                      className="rounded border px-3 py-2 text-sm"
                      disabled={busy}
                      onClick={() => void retry(id)}
                    >
                      重试未完成题目
                    </button>
                  )}
                {batch?.candidates.map((candidate) => (
                  <div key={`${candidate.id}:${candidate.revision}`}>
                    <CandidateReview
                      candidate={candidate}
                      batchId={batch.id}
                      graphNodes={graphNodes}
                      objectives={batch.objectives}
                      hasSyllabus={batch.hasSyllabus}
                      onChange={() => void loadBatch(id)}
                      onError={setError}
                      selectedConceptId={
                        conceptSelections[candidate.id] ??
                        candidate.primaryConceptId ??
                        ""
                      }
                      onConceptChange={(value) =>
                        setConceptSelections((old) => ({
                          ...old,
                          [candidate.id]: value,
                        }))
                      }
                      onEditingChange={(editing) =>
                        setEditingIds((old) => ({
                          ...old,
                          [candidate.id]: editing,
                        }))
                      }
                      onConfirmed={(questionId, title, type) =>
                        onConfirmed({ id: questionId, title, type })
                      }
                    />
                    {candidate.status === "CONFIRMED" &&
                      candidate.confirmedQuestionId && (
                        <button
                          type="button"
                          className="mt-1 text-sm text-sky-700 underline"
                          onClick={() => {
                            if (candidate.confirmedQuestionId)
                              onConfirmed({
                                id: candidate.confirmedQuestionId,
                                title: candidate.questionJson.title,
                                type: candidate.questionJson.type,
                              });
                          }}
                        >
                          加入本次试卷
                        </button>
                      )}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={confirmAllOpen}
        title="核对全部候选题并组卷？"
        busy={confirming}
        confirmLabel={`确认入库并组卷（${reviewCount} 题）`}
        onCancel={() => setConfirmAllOpen(false)}
        onConfirm={() => void confirmAll()}
      >
        <p>
          将按当前题目内容、答案和主知识点确认入库，并加入本次试卷。请先检查候选题；失败的题目会保留在审核区，考试不会自动发布。
        </p>
      </ConfirmDialog>
    </div>
  );
}
