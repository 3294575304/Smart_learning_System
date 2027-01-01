"use client";
import {correctionStats,correctionLink} from "@/services/accreditation/corrections";

import { useEffect, useState, type ReactNode } from "react";
import { Check, Clock3, History, ArrowRight } from "lucide-react";
import { EvaluationBadge } from "./evaluation-status";
import type { Cycle, State } from "@/services/accreditation/schemas";
import type { approvalFlow } from "@/services/accreditation/approval-flow";
import { resumeEvaluationStep } from "@/services/accreditation/evaluation-cycles";

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const secs = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  return (
    <>
      {secs >= 3600 ? Math.floor(secs / 3600) + " 小时 " : ""}
      {secs >= 60 ? Math.floor((secs % 3600) / 60) + " 分钟" : secs + " 秒"}
    </>
  );
}

type Flow = ReturnType<typeof approvalFlow>;
type ReviewProps = {
  cycle: Cycle;
  flow: Flow;
  connected: boolean;
  onReview: () => void;
};

export function ReviewProgress({
  cycle,
  flow,
  connected,
  onReview,
  hint,
  children,
}: ReviewProps & { hint: string; children?: ReactNode }) {
  const review = cycle.attainment;
  const accepted = flow.submitted && review?.acceptedAt;
  return (
    <section
      aria-label="达成度审核进度"
      className="rounded-xl border border-slate-200 bg-white text-sm text-slate-700"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-4 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold text-slate-900">
            达成度报告{review && " V" + review.version}
          </h2>
          <span role="status">
            <EvaluationBadge status={flow.stage} />
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs">
          {connected && (
            <span className="hidden text-slate-500 sm:inline">实时同步</span>
          )}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onReview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-semibold text-sky-800 hover:bg-sky-50"
          >
            <History size={14} aria-hidden /> 审核记录
          </button>
        </div>
      </div>
      <ol className="mx-2 my-5 flex justify-between sm:mx-5">
        {["专业提交", "学院复核", "审核发布", "手动归档"].map((name, i) => {
          const complete = i < flow.completed,
            active = i === flow.completed;
          return (
            <li
              key={name}
              aria-current={active ? "step" : undefined}
              className={
                "relative flex min-w-0 flex-1 flex-col items-center gap-2 text-xs font-medium sm:flex-row sm:text-sm sm:last:flex-none " +
                (complete
                  ? "text-emerald-700"
                  : active
                    ? "font-bold text-sky-800"
                    : "text-slate-600")
              }
            >
              <span
                className={
                  "grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold " +
                  (complete
                    ? "bg-emerald-50"
                    : active
                      ? "bg-sky-700 text-white ring-4 ring-sky-50"
                      : "bg-slate-100 text-slate-600")
                }
              >
                {complete ? (
                  <>
                    <Check size={15} aria-hidden />
                    <span className="sr-only">已完成</span>
                  </>
                ) : (
                  i + 1
                )}
              </span>
              {name}
              {i < 3 && (
                <span
                  aria-hidden
                  className={
                    "absolute top-3 left-[calc(50%+18px)] h-0.5 w-[calc(100%-36px)] sm:static sm:mr-3 sm:ml-1 sm:w-auto sm:flex-1 " +
                    (complete ? "bg-emerald-200" : "bg-slate-200")
                  }
                />
              )}
            </li>
          );
        })}
      </ol>
      <div
        className={
          "flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-slate-100 px-3 py-3 sm:px-5 " +
          (flow.reportReturned ? "bg-rose-50 text-rose-900" : "bg-slate-50")
        }
      >
        <div className="min-w-0 flex-1 basis-64 text-sm leading-6 wrap-anywhere">
          <strong
            className={
              "mr-2 " + (flow.reportReturned ? "text-rose-800" : "text-sky-800")
            }
          >
            {flow.reportReturned
                ? review?.returnIssues?.length
                  ? "补正进度"
                  : "退回意见" + (review?.returnPoint ? " · 指标点 " + review.returnPoint : "")
              : flow.archived
                ? "归档结果"
                : "下一步"}
          </strong>
          <span className="whitespace-pre-wrap">{hint}</span>
          {accepted && !flow.reviewDone && (
            <span className="ml-2 inline-flex items-center gap-1 text-xs text-slate-600">
              <Clock3 size={13} />
              受理至今 <Elapsed since={accepted} />
            </span>
          )}
        </div>
        {children}
      </div>
    </section>
  );
}

export function MajorHomeProgress({
  state,
  open,
  busy,
  ...props
}: ReviewProps & {
  state: State;
  busy: boolean;
  open: (section: string, step?: number) => void;
}) {
  const { flow, cycle } = props;
  const corrections=correctionStats(cycle);
  const step = flow.reportReturned
    ? Number(correctionLink(cycle).step)
    : flow.submitted || flow.canSubmit
      ? 5
      : resumeEvaluationStep(state, cycle);
  const [hint, action] = flow.published
    ? [
        flow.archived
          ? "正式结果和支撑材料已归档，可随时查阅。"
          : "正式结果已发布，可查看报告及改进建议。",
        "查看正式报告",
      ]
    : flow.reportReturned
      ? corrections.total
        ? ["已处理 "+corrections.done+" / "+corrections.total+" 项"+
          (corrections.next?"，下一项为"+[corrections.next.issue.course,corrections.next.issue.pointId&&"指标点 "+corrections.next.issue.pointId,corrections.next.issue.reason].filter(Boolean).join(" · "):"，请核对并重新提交。"),
          corrections.next?"前往补正":"前往重新送审"]
        : [cycle.reportReturnReason || "请按学院意见补正后重新提交。", "前往补正"]
      : flow.submitted
        ? [
            flow.reviewDone
              ? "复核已完成，等待学院发布。"
              : cycle.attainment?.acceptedAt
                ? "学院已确认 " +
                  flow.reviewCount +
                  " / " +
                  state.requirements.length +
                  " 项毕业要求。"
                : "等待学院受理。受理前，提交人可在评价页撤回送审。",
            "查看送审稿",
          ]
        : flow.canSubmit
          ? [
              cycle.attainment?.withdrawn
                ? "核对试算结果后，可重新提交学院复核。"
                : "核对试算结果后，提交学院复核。",
              "核对并送审",
            ]
          : [flow.issues[0] || "请核对本批次评价资料。", "继续评价"];
  return (
    <ReviewProgress {...props} hint={hint}>
      <button
        type="button"
        disabled={busy}
        onClick={() => open("wizard", flow.published ? 5 : step)}
        className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
      >
        {action}
        <ArrowRight size={15} aria-hidden />
      </button>
    </ReviewProgress>
  );
}
