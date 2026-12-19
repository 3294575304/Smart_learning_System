import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
export type DraftSummary = {
  id: string;
  title: string;
  sourceFileName: string;
  status: string;
  updatedAt: Date;
  _count: { questions: number };
  job: { progress: number; status: string } | null;
};

const draftLabels: Record<string, string> = {
  PENDING: "等待解析",
  READY: "待审核",
  FAILED: "解析失败",
  PUBLISHED: "已发布",
};

export function PaperDraftList({ drafts }: { drafts: DraftSummary[] }) {
  return (
    <section className="border-border bg-card space-y-3 rounded-xl border p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">试卷草稿</h2>
        <span className="text-muted-foreground text-xs">
          {drafts.length} 份
        </span>
      </div>
      {drafts.length ? (
        <ul className="divide-border divide-y">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <Link
                className="hover:bg-muted focus-visible:outline-brand flex min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-3 focus-visible:outline-2 focus-visible:outline-offset-2"
                href={`/teacher/exams/drafts/${draft.id}`}
              >
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {draft.title || draft.sourceFileName}
                  </p>
                  <p className="text-muted-foreground mt-1 text-sm">
                    {draft.status === "PENDING" &&
                    draft.job?.status === "RUNNING"
                      ? `解析中 ${draft.job.progress}%`
                      : (draftLabels[draft.status] ?? "待处理")}{" "}
                    · {draft._count.questions} 题 ·{" "}
                    {new Date(draft.updatedAt).toLocaleString("zh-CN")}
                  </p>
                  {draft.status === "FAILED" && (
                    <p className="mt-1 text-xs font-medium text-red-700">
                      解析失败：点开查看原因并重试解析
                    </p>
                  )}
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="text-muted-foreground size-4 shrink-0"
                />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bg-muted/60 text-muted-foreground rounded-lg p-4 text-sm leading-6">
          暂无试卷草稿。上传后在这里查看解析进度，解析完成即可审核发布。
        </p>
      )}
    </section>
  );
}
