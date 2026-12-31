import { AlertCircle, CheckCircle2, Loader2, FileText } from "lucide-react";

export type UploadStatus = {
  phase: "reading" | "review" | "saving" | "saved" | "failed" | "cancelled";
  repeat: boolean;
  detail: string;
};
export function uploadLabel({ phase, repeat }: UploadStatus) {
  const name = repeat ? "重新上传" : "上传";
  switch (phase) {
    case "reading":
      return name + "中";
    case "review":
      return repeat ? "重传已识别，待保存" : "已识别，待保存";
    case "saving":
      return repeat ? "重传保存中" : "保存中";
    case "saved":
      return name + "完成";
    case "failed":
      return name + "未完成";
    case "cancelled":
      return "已取消" + name;
  }
}

export function UploadFeedback({
  status,
  children,
}: {
  status: UploadStatus | null;
  children?: React.ReactNode;
}) {
  if (!status) return null;
  const success = status.phase === "saved";
  const problem = status.phase === "failed" || status.phase === "cancelled";
  const Icon = success
    ? CheckCircle2
    : problem
      ? AlertCircle
      : status.phase === "review"
        ? FileText
        : Loader2;
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        "flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-xs " +
        (success
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : problem
            ? "border-amber-200 bg-amber-50 text-amber-900"
            : "border-sky-200 bg-sky-50 text-sky-800")
      }
    >
      <Icon
        aria-hidden
        className={
          "size-4 shrink-0 " + (Icon === Loader2 ? "animate-spin" : "")
        }
      />
      <strong>{uploadLabel(status)}</strong>
      <span className="min-w-0 flex-1 basis-48 break-words">
        {status.detail}
      </span>
      {children}
    </div>
  );
}
