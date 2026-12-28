import type { BatchDetail } from "@/components/questions/ai-question-workspace";
import { isAiBatchTerminalStatus } from "@/services/ai-question-generation/presenters";

export interface ExamGenerationRun {
  key: string;
  ids: string[];
  planned: number;
  requested: number;
}

type BatchProgress = Pick<
  BatchDetail,
  "status" | "requestedCount" | "generatedCount" | "job"
>;

export function examGenerationProgress(
  run: ExamGenerationRun,
  batches: Record<string, BatchProgress>,
  submitting: boolean,
) {
  let generated = 0;
  let weighted = 0;
  let finished = 0;
  let running = false;
  let successful = run.ids.length === run.planned;
  for (const id of run.ids) {
    const batch = batches[id];
    if (!batch) continue;
    generated += batch.generatedCount;
    if (isAiBatchTerminalStatus(batch.status)) {
      finished++;
      if (batch.status !== "READY" && batch.status !== "COMPLETED")
        successful = false;
    }
    if (batch.status === "RUNNING") running = true;
    // 每批的题量可能不同。未提交或仍在读取的批次也计入总题量。
    weighted += Math.max(
      batch.generatedCount * 100,
      (batch.job?.progress ?? 0) * batch.requestedCount,
    );
  }
  const ended = !submitting && finished === run.ids.length;
  if (ended && (!successful || generated < run.requested)) return null;
  const phase = submitting
    ? "submitting"
    : ended
      ? "succeeded"
      : running || generated > 0
        ? "running"
        : "queued";
  return {
    phase,
    generated,
    reported: Math.floor(weighted / run.requested),
  } as const;
}
