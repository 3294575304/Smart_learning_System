"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, FileCheck2 } from "lucide-react";
import { AdminModal } from "@/components/ui/admin-modal";
import type { UploadStatus } from "./upload-feedback";
import type { SyllabusEntry } from "@/services/accreditation/schemas";

export type MergeOrigin = {
  id: string;
  name: string;
  targets: (SyllabusEntry["targets"][number] & { score?: number })[];
};

export function MergeDetails({
  origins,
  report = false,
  saved = false,
}: {
  origins: MergeOrigin[];
  report?: boolean;
  saved?: boolean;
}) {
  const columns = report
    ? "sm:grid-cols-[minmax(0,1fr)_10rem_6rem_5rem]"
    : "sm:grid-cols-[minmax(0,1fr)_11rem_9rem]";
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-0.5 rounded leading-5 font-semibold text-sky-700 hover:underline"
      >
        查看合并明细 <ChevronRight aria-hidden size={14} />
      </button>
      <AdminModal
        open={open}
        title={report ? "成绩合并明细" : "大纲合并明细"}
        description={
          report
            ? saved
              ? "按已保存的大纲来源展示当前批次的 OBJ 成绩。"
              : "按第一步确认的课名和第二步保存的目标编号归并，成绩逐项对应。"
            : "按第一步确认的课名归并。原编号来自教学大纲，当前编号用于核对指标点。"
        }

        onClose={close}
        size="xl"
        footer={
          <button
            type="button"
            autoFocus
            onClick={close}
            className="rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
          >
            关闭
          </button>
        }
      >
        <div className="space-y-4 text-xs leading-5 break-words text-slate-700">
          {origins.map((row) => (
            <section key={row.id}>
              <h4 className="mb-2 text-sm font-bold text-slate-900">
                {row.name}
              </h4>
              <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200">
                <div
                  className={
                    "hidden gap-3 bg-slate-50 px-3 py-2 font-semibold sm:grid " +
                    columns
                  }
                >
                  <span>{report ? "原课程名" : "原大纲课程名"}</span>
                  <span>原编号 → 当前编号</span>
                  <span>{report ? "指标点" : "大纲标注指标点"}</span>
                  {report && <span>达成度</span>}
                </div>
                {row.targets.map((target) => (
                  <div
                    key={target.id}
                    className={"grid gap-1 px-3 py-3 sm:gap-3 " + columns}
                  >
                    <span>
                      <span className="mr-2 text-slate-500 sm:hidden">
                        原课名
                      </span>
                      {target.originalCourse ?? row.name}
                    </span>
                    <span className="break-all">
                      <span className="mr-2 text-slate-500 sm:hidden">
                        编号
                      </span>
                      {target.originalId ?? target.id} →{" "}
                      <b className="text-sky-700">{target.id}</b>
                    </span>
                    <span>
                      <span className="mr-2 text-slate-500 sm:hidden">
                        指标点
                      </span>
                      {target.points.join("、") || "未标注"}
                    </span>
                    {report && (
                      <span className="font-semibold text-sky-800 tabular-nums">
                        <span className="mr-2 text-slate-500 sm:hidden">
                          达成度
                        </span>
                        {Number.isFinite(target.score)
                          ? target.score?.toFixed(4)
                          : "待核对"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </AdminModal>
    </>
  );
}

export function RecognitionFeedback({
  success = false,
  status,
  matched,
  summary,
  details,
  children,
}: {
  success?: boolean;
  status: UploadStatus;
  matched: number;
  summary: string;
  details?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={
        "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-4 py-3 text-xs " +
        (success
          ? "border-emerald-200 bg-emerald-50 text-emerald-900"
          : "border-sky-200 bg-sky-50 text-sky-900")
      }
    >
      <div className="flex min-w-0 flex-1 basis-96 items-start gap-2">
        <FileCheck2
          aria-hidden
          size={18}
          className={
            "mt-0.5 shrink-0 " + (success ? "text-emerald-700" : "text-sky-700")
          }
        />
        <div className="flex min-w-0 flex-wrap items-end gap-x-2">
          <div role="status" aria-live="polite" aria-atomic="true">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">
                {status.repeat ? "重传识别完成" : "识别完成"}，共匹配 {matched}{" "}
                门课程
              </strong>
              <span className="rounded bg-white/90 px-1.5 py-0.5 font-semibold text-sky-700">
                {matched ? "待保存" : "待处理"}
              </span>
            </div>
            <p className="mt-1 leading-5">
              {summary}。{status.detail}
            </p>
          </div>
          {details}
        </div>
      </div>
      {children}
    </div>
  );
}
