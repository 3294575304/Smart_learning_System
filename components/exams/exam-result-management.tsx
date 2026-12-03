"use client";

import { RefreshFeedback } from "@/components/ui/refresh-feedback";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { personalWorkHref } from "@/services/assignments/personal-work-navigation";
import { Eye, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { requestAssignmentApi } from "@/components/assignments/request-api";
import { PublishResultsButton } from "@/components/assignment-results/publish-results-button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { getExamResultManagement } from "@/services/exams/result-management";

type Management = Awaited<ReturnType<typeof getExamResultManagement>>;
const modes = {
  MANUAL: "手动公布",
  SCHEDULED: "定时公布",
  WHEN_READY: "批改完成后自动公布",
} as const;
type Mode = keyof typeof modes;
const localDateTime = (value: Date | null | undefined) =>
  value
    ? new Date(value.getTime() - value.getTimezoneOffset() * 60_000)
        .toISOString()
        .slice(0, 16)
    : "";
const chinaTime = (value: Date) =>
  value.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });

export function ExamResultManagement({
  examId,
  assignmentId,
  endpoint,
  data,
  canConfigure,
  monitorHref,
}: {
  examId: string;
  assignmentId: string;
  endpoint: string;
  data: Management;
  canConfigure: boolean;
  monitorHref: string;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const { publication, policy, reviews } = data;
  const [mode, setMode] = useState<Mode>(policy?.mode ?? "MANUAL");
  const [scheduledAt, setScheduledAt] = useState(
    localDateTime(policy?.scheduledAt),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ error: false, text: "" });
  const [reply, setReply] = useState<{ id: string; text: string } | null>(null);
  const autoPending = Boolean(policy && !policy.completedAt);
  useEffect(() => {
    if (!autoPending) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [autoPending, router]);

  async function update(body: object, success: string) {
    if (busy) return;
    setBusy(true);
    setMessage({ error: false, text: "" });
    const result = await requestAssignmentApi(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    setMessage({
      error: !result.success,
      text: result.success ? success : result.error,
    });
    if (result.success) {
      setReply(null);
      router.refresh();
    }
  }

  return (
    <section className="bg-card space-y-5 rounded-xl border border-slate-200 p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            成绩公布与复核
          </h2>
          <dl className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-slate-500">待批改</dt>
              <dd
                className={`font-semibold tabular-nums ${
                  publication.pendingCount > 0
                    ? "rounded-md bg-amber-100/80 px-1.5 py-0.5 text-amber-800"
                    : "text-slate-900"
                }`}
              >
                {publication.pendingCount} 份
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-slate-500">已批改待公布</dt>
              <dd className="font-semibold text-sky-800 tabular-nums">
                {publication.gradedCount} 份
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-slate-500">已公布</dt>
              <dd className="font-semibold text-emerald-700 tabular-nums">
                {publication.publishedCount} 份
              </dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <RefreshFeedback active={refreshing} />
          <button
            type="button"
            className="tt-btn-line"
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => startRefresh(() => router.refresh())}
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            刷新成绩与复核
          </button>
        </div>
      </header>
      {publication.blockedReason && (
        <p className="text-xs leading-5 text-slate-500">
          {publication.blockedReason}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-slate-200/85 bg-slate-50/75 p-4">
        <div className="space-y-1.5 text-sm text-slate-700">
          <p className="tabular-nums">
            当前方式{" "}
            <strong className="font-semibold text-slate-900">
              {modes[policy?.mode ?? "MANUAL"]}
            </strong>
            {policy?.scheduledAt && ` · ${chinaTime(policy.scheduledAt)}`}
          </p>
          {policy?.completedAt && (
            <p className="text-xs text-slate-600 tabular-nums">
              已于 {chinaTime(policy.completedAt)} 公布
            </p>
          )}
          {autoPending && (
            <p className="text-xs text-slate-500">
              考试结束、收卷及批改全部完成后，系统才会按所选方式公布。
            </p>
          )}
        </div>
        {!autoPending && publication.canPublish && (
          <PublishResultsButton
            assignmentId={assignmentId}
            publication={publication}
          />
        )}
      </div>
      {canConfigure && !publication.publishedCount && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const date = new Date(scheduledAt);
            if (mode === "SCHEDULED" && !Number.isFinite(date.getTime())) {
              setMessage({ error: true, text: "请选择有效的公布时间。" });
              return;
            }
            void update(
              {
                action: "POLICY",
                policy:
                  mode === "SCHEDULED"
                    ? { mode, scheduledAt: date.toISOString() }
                    : { mode },
              },
              "已保存本班公布方式。",
            );
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="grid gap-1 text-xs font-medium text-slate-600">
            <span>
              公布方式
              <FieldRequirement />
            </span>
            <select
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              value={mode}
              onChange={(event) => setMode(event.target.value as Mode)}
            >
              {(Object.keys(modes) as Mode[]).map((item) => (
                <option key={item} value={item}>
                  {modes[item]}
                </option>
              ))}
            </select>
          </label>
          {mode === "SCHEDULED" && (
            <label className="grid gap-1 text-xs font-medium text-slate-600">
              <span>
                公布时间
                <FieldRequirement />
              </span>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
                required
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              />
            </label>
          )}
          <button
            type="submit"
            disabled={busy}
            className="tt-btn-line disabled:opacity-50"
          >
            保存公布方式
          </button>
          {mode !== "MANUAL" && (
            <p className="basis-full text-xs text-slate-500">
              保存后，系统满足条件时会向本班学生公布成绩、答案和反馈。
            </p>
          )}
        </form>
      )}
      {message.text && (
        <p
          role={message.error ? "alert" : "status"}
          className={
            message.error ? "text-sm text-rose-700" : "text-sm text-emerald-700"
          }
        >
          {message.text}
        </p>
      )}
      <section className="space-y-3 border-t border-slate-100 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">复核申请</h3>
          <span className="text-xs text-slate-500 tabular-nums">
            待回复 {reviews.filter((item) => !item.resolvedAt).length} 条
          </span>
        </div>
        {reviews.length === 0 ? (
          <p className="text-sm text-slate-500">暂无复核申请。</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {reviews.map((review) => (
              <li
                key={review.id}
                id={`review-${review.id}`}
                className="scroll-mt-24 space-y-2.5 py-3.5 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <strong className="font-semibold text-slate-900">
                      {review.submission.student.profile?.displayName || "学生"}
                    </strong>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {review.submission.student.profile?.studentNo}
                    </span>
                    <StatusBadge
                      tone={review.resolvedAt ? "success" : "warning"}
                    >
                      {review.resolvedAt ? "已回复" : "待回复"}
                    </StatusBadge>
                  </div>
                  <Link
                    className="tt-btn-line"
                    href={personalWorkHref(
                      assignmentId,
                      review.submission.id,
                      `${monitorHref}#review-${review.id}`,
                      "ALL",
                      examId,
                    )}
                  >
                    <Eye aria-hidden="true" className="size-4" />
                    核对原答卷
                  </Link>
                </div>
                <p className="leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap text-slate-700">
                  {review.reason}
                </p>
                {review.response && (
                  <p className="rounded-lg border border-slate-200/80 bg-slate-50/75 p-3 leading-6 [overflow-wrap:anywhere] whitespace-pre-wrap text-slate-700">
                    回复 · {review.response}
                  </p>
                )}
                {!review.resolvedAt &&
                  (reply?.id === review.id ? (
                    <form
                      className="space-y-2.5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void update(
                          {
                            action: "RESOLVE_REVIEW",
                            reviewId: review.id,
                            response: reply.text,
                          },
                          "已回复复核申请。",
                        );
                      }}
                    >
                      <label className="grid gap-1 text-xs font-medium text-slate-600">
                        <span>
                          复核结论
                          <FieldRequirement />
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          required
                          minLength={2}
                          className="rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-900"
                          value={reply.text}
                          onChange={(event) =>
                            setReply({
                              id: review.id,
                              text: event.target.value,
                            })
                          }
                        />
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          className="tt-btn disabled:opacity-50"
                          disabled={busy || reply.text.trim().length < 2}
                        >
                          发送回复
                        </button>
                        <button
                          type="button"
                          className="tt-btn-line disabled:opacity-50"
                          disabled={busy}
                          onClick={() => setReply(null)}
                        >
                          取消
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="tt-btn-line"
                      onClick={() => setReply({ id: review.id, text: "" })}
                    >
                      填写复核结论
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
