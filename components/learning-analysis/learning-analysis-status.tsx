import { TaskProgressStrip } from "@/components/ui/task-progress-strip";

interface Props {
  status: "generating" | "pending";
  onRetry?: () => void;
}

export function LearningAnalysisStatus({ status, onRetry }: Props) {
  const pending = status === "pending";
  return (
    <div
      aria-live="polite"
      className="space-y-4 rounded-xl border bg-white p-6"
      role="status"
    >
      <div>
        <h2 className="text-lg font-semibold">学情分析</h2>
        <p className="mt-1 text-sm text-gray-600">
          {pending
            ? "分析正在处理中，成绩内容不受影响。"
            : "正在生成分析，成绩内容可继续查看。"}
        </p>
      </div>
      <TaskProgressStrip
        hint="分析完成后将自动呈现薄弱知识点与学习改进建议，期间可正常浏览成绩。"
        label={
          pending
            ? "学情诊断任务排队处理中…"
            : "AI 正在生成个性化学习诊断报告…"
        }
        tone="ai"
      />
      {pending && onRetry ? (
        <button
          className="rounded-md border px-4 py-2 text-sm hover:bg-sky-50/70"
          onClick={onRetry}
          type="button"
        >
          重新查询分析
        </button>
      ) : null}
    </div>
  );
}
