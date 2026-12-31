"use client";
import { useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  History,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { ReviewComparison } from "./review-comparison";
import { AdminModal } from "@/components/ui/admin-modal";
import type { Cycle } from "@/services/accreditation/schemas";
import type { BatchReview } from "@/services/accreditation/batch-review";
import type { ApprovalEntry } from "@/services/accreditation/approval-flow";
import { pendingPlanHint } from "@/services/accreditation/wizard-progress";

const tones = {
  DRAFT: "bg-slate-100 text-slate-600",
  PENDING: "bg-sky-50 text-sky-800",
  RETURNED: "bg-amber-50 text-amber-900",
  APPROVED: "bg-emerald-50 text-emerald-800",
  LOCKED: "bg-slate-100 text-slate-600",
};
const button =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-sky-50 disabled:opacity-50";

export function ReviewBadge({
  review,
  onOpen,
  compact = false,
}: {
  review: BatchReview;
  onOpen?: () => void;
  compact?: boolean;
}) {
  const Icon =
    review.key === "PENDING"
      ? Clock3
      : review.key === "RETURNED"
        ? RotateCcw
        : null;
  const content = (
    <>
      {Icon && <Icon size={13} />}
      {!compact || review.report ? review.subject + " · " : ""}
      {review.label}
    </>
  );
  const cls =
    "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold " +
    tones[review.key];
  return onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      title={review.identity + " · 查看审核详情"}
      className={cls + " hover:ring-1 hover:ring-current"}
    >
      {content}
      <ChevronRight size={13} />
    </button>
  ) : (
    <span className={cls}>{content}</span>
  );
}

function description(review: BatchReview, cycle: Cycle, major: boolean) {
  if (review.key === "RETURNED")
    return review.reason || "请核对本批次材料，修改后重新提交。";
  if (review.key === "LOCKED" || (review.report && review.key === "APPROVED"))
    return "本批次已只读，您可以查阅评价报告和审核记录。";
  if (review.key === "PENDING") {
    if (review.report)
      return cycle.attainment?.acceptedAt
        ? "学院已受理，已确认 " +
            cycle.attainment.confirmed.length +
            " / " +
            review.plan.requirements.length +
            " 项毕业要求。材料已锁定。"
        : "达成度报告已提交，等待学院受理。送审期间材料已锁定。";
    return (
      "等待院级管理员审核培养方案。" +
      (major ? pendingPlanHint(review.plan, cycle).message : "")
    );
  }
  if (review.key === "APPROVED") return "本批次的培养方案已经院级审核通过。";
  return review.label === "待上传"
    ? "请先上传本批次的培养方案。"
    : "本批次尚未送审，核对材料后可提交达成度审核。";
}

export function BatchReviewDialog({
  review,
  cycle,
  majorName,
  major,
  busy,
  onClose,
  onUnlock,
  onResubmit,
  workspaceId,
  currentEntries,
  onContinue,
  readEntries,
  teachers,
}: {
  review: BatchReview;
  cycle: Cycle;
  majorName: string;
  major: boolean;
  busy: boolean;
  onClose: () => void;
  workspaceId: string;
  currentEntries?: ApprovalEntry[];
  onResubmit?: (reason: string) => Promise<boolean>;
  onUnlock?: () => Promise<boolean>;
  onContinue?: (target: "report" | "wizard" | "points") => void;
  readEntries: () => Promise<ApprovalEntry[]>;
  teachers: { id: string; name: string }[];
}) {
  const [entries, setEntries] = useState<ApprovalEntry[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<"unlock" | "submit" | null>(
    null,
  );
  const [note, setNote] = useState("");
  const { key, label, subject, plan, report, identity } = review;
  const point =
    report && key === "RETURNED" ? cycle.attainment?.returnPoint : undefined;
  const done = key === "APPROVED" || key === "LOCKED";
  const returned = key === "RETURNED";
  const draft = key === "DRAFT";
  const unlockLabel = key === "PENDING" ? "撤回送审" : "撤回修订";
  const nodes = report
    ? ["专业提交达成度报告", "学院复核", "审核发布"]
    : ["专业提交培养方案", "院级审核", "培养方案定版"];
  async function history() {
    setLoading(true);
    setError("");
    try {
      setEntries(await readEntries());
    } catch {
      setError("读取本批次审核记录失败，请重试。");
    } finally {
      setLoading(false);
    }
  }
  return (
    <AdminModal
      open
      busy={busy}
      size="lg"
      onClose={onClose}
      title={
        confirming === "submit"
          ? "重新提交培养方案"
          : confirming
            ? "确认" + unlockLabel + "？"
            : subject + "审核详情"
      }
      badge={<ReviewBadge review={review} />}
      footer={
        confirming ? (
          <>
            <button
              type="button"
              disabled={busy}
              className={button}
              onClick={() => setConfirming(null)}
            >
              取消
            </button>
            <button
              type="button"
              disabled={busy || (confirming === "submit" && !note.trim())}
              className={
                button +
                (confirming === "submit" ? " !bg-sky-700" : " !bg-amber-700") +
                " !text-white"
              }
              onClick={async () => {
                const ok =
                  confirming === "submit"
                    ? await onResubmit?.(note.trim())
                    : await onUnlock?.();
                if (ok) onClose();
                else {
                  setConfirming(null);
                  setError("操作未完成，请关闭弹窗查看提示，刷新后再试。");
                }
              }}
            >
              {busy
                ? "处理中…"
                : confirming === "submit"
                  ? "确认重新送审"
                  : "确认撤回"}
            </button>
          </>
        ) : (
          <>
            {onUnlock && review.canUnlock && (
              <button
                type="button"
                className={button + " mr-auto !text-amber-800"}
                disabled={busy}
                onClick={() => setConfirming("unlock")}
              >
                <Undo2 size={14} />
                {unlockLabel}
              </button>
            )}
            <button
              className={button}
              type="button"
              onClick={onClose}
              disabled={busy}
            >
              关闭
            </button>
            {onResubmit && (
              <button
                type="button"
                className={button + " !text-sky-800"}
                disabled={busy}
                onClick={() => setConfirming("submit")}
              >
                重新提交培养方案
              </button>
            )}
            {onContinue && (
              <button
                type="button"
                className={button + " !border-sky-700 !bg-sky-700 !text-white"}
                disabled={busy}
                onClick={() =>
                  onContinue(
                    report && done
                      ? "report"
                      : returned && point
                        ? "points"
                        : "wizard",
                  )
                }
              >
                {report && done
                  ? "查看评价报告"
                  : returned && point
                    ? "核对指标点 " + point
                    : returned
                      ? "去核对数据"
                      : draft
                        ? "继续评价"
                        : "查看评价进度"}
                <ArrowRight size={14} />
              </button>
            )}
          </>
        )
      }
    >
      <div className="space-y-4 text-xs leading-5 text-slate-600">
        <dl className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 sm:grid-cols-3">
          {[
            ["评价批次", cycle.name],
            ["专业", majorName],
            ["培养方案版本", plan.version],
          ].map(([t, v], i) => (
            <div
              key={t}
              className="flex flex-wrap justify-between gap-x-2 sm:block"
            >
              <dt>{t}</dt>
              <dd
                className={
                  "text-sm font-bold break-words " +
                  (i ? "text-slate-900" : "text-sky-700")
                }
              >
                {v}
              </dd>
            </div>
          ))}
        </dl>
        {confirming === "submit" ? (
          <label className="block rounded-xl bg-sky-50 p-4 text-sky-900">
            <b>方案退回意见</b>
            <p className="my-2 whitespace-pre-wrap">{review.reason}</p>
            修订说明
            <textarea
              className="mt-2 w-full rounded-lg border border-slate-200 bg-white p-3"
              rows={4}
              required
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="请说明本次修改的内容，重新送审后可对比两次材料。"
            />
          </label>
        ) : confirming ? (
          <div className="rounded-xl bg-amber-50 p-4 text-amber-900">
            <b>仅撤回「{identity}」</b>
            <p>
              撤回后此方案恢复为草稿，修改后需重新送审。成绩、支撑关系和原审批记录保留，其他批次不受影响。
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap justify-between gap-2 font-semibold text-slate-800">
              <span>培养方案 · {review.planLabel}</span>
              <span>
                达成度报告
                {cycle.attainment ? " V" + cycle.attainment.version : ""} ·{" "}
                {review.reportLabel}
              </span>
            </div>
            <div className={"rounded-xl p-3.5 " + tones[key]}>
              <b>
                {returned && review.label === "已退回"
                  ? "退回意见"
                  : subject + " · " + label}
                {point ? " · 指标点 " + point : ""}
              </b>
              <p className="mt-1 break-words whitespace-pre-wrap">
                {description(review, cycle, major)}
              </p>
            </div>
            {key !== "LOCKED" && (
              <ol aria-label={subject + "审核进度"} className="space-y-3">
                {nodes.map((t, i) => {
                  const step =
                    draft || returned ? 0 : label === "待发布" ? 2 : 1;
                  const complete = done || i < step;
                  const current = !done && i === step;
                  return (
                    <li key={t} className="flex items-center gap-2">
                      <span
                        className={
                          "grid size-5 shrink-0 place-items-center rounded-full font-semibold " +
                          (complete
                            ? "bg-emerald-600 text-white"
                            : current
                              ? tones[key]
                              : "bg-slate-100 text-slate-500")
                        }
                      >
                        {complete ? (
                          <Check size={13} />
                        ) : current && returned ? (
                          <RotateCcw size={13} />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <b className="text-slate-800">{t}</b>
                      <span className="ml-auto">
                        {complete ? "已完成" : current ? label : "未开始"}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
            {error && (
              <p role="alert" className="text-rose-700">
                {error}
              </p>
            )}
            {(entries || currentEntries) && (
              <ReviewComparison
                stacked
                entries={entries ?? currentEntries ?? []}
                workspaceId={workspaceId}
                cycleId={cycle.id}
                identity={identity}
              />
            )}
            {!entries && !currentEntries && (
              <p>展开本批次审核记录，可对比同类材料的历次送审版本。</p>
            )}
            {entries ? (
              <section className="space-y-3 border-t border-slate-100 pt-3">
                <b className="text-slate-800">
                  本批次审核记录 · {entries.length}
                </b>
                {!entries.length && <p>该批次暂无审核记录。</p>}
                {entries.map((e) => (
                  <article
                    className="border-l-2 border-sky-100 pl-3"
                    key={e.id}
                  >
                    <div className="flex flex-wrap justify-between gap-1">
                      <b className="text-slate-800">
                        {e.label}
                        {e.version ? " · V" + e.version : ""}
                      </b>
                      <time>
                        {new Date(e.createdAt).toLocaleString("zh-CN", {
                          hour12: false,
                        })}
                      </time>
                    </div>
                    <p>
                      {teachers.find((t) => t.id === e.actorId)?.name ||
                        e.role ||
                        "未设置姓名"}
                    </p>
                    <p className="break-words whitespace-pre-line">
                      {e.reason}
                    </p>
                    {!!e.courses?.length && <p>{e.courses.join("、")}</p>}
                  </article>
                ))}
              </section>
            ) : (
              <button
                type="button"
                disabled={loading}
                className={button + " w-full !text-sky-700"}
                onClick={history}
              >
                <History size={14} />
                {loading
                  ? "读取中…"
                  : error
                    ? "重试读取审核记录"
                    : "查看本批次审核记录"}
              </button>
            )}
          </>
        )}
      </div>
    </AdminModal>
  );
}
