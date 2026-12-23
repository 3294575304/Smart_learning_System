"use client";

import React from "react";

import type { Candidate } from "./candidate-review";

export function candidateWarningFlags(
  candidate: Pick<Candidate, "qualityFlags">,
): string[] {
  return candidate.qualityFlags.filter(
    (flag) => flag !== "PROGRAMMING_VERIFIED",
  );
}

export function candidateNeedsAttention(
  candidate: Pick<Candidate, "sourceRefs" | "qualityFlags">,
): boolean {
  return (
    candidate.sourceRefs.length === 0 ||
    candidateWarningFlags(candidate).length > 0
  );
}

export function BatchTrustSummary({
  candidates,
  onlyAttention,
  onToggleAttention,
}: {
  candidates: Array<Pick<Candidate, "sourceRefs" | "qualityFlags">>;
  onlyAttention: boolean;
  onToggleAttention: (next: boolean) => void;
}) {
  if (!candidates.length) return null;

  const total = candidates.length;
  const withRefs = candidates.filter((c) => c.sourceRefs.length > 0).length;
  const attentionCount = candidates.filter(candidateNeedsAttention).length;
  const cleanCount = total - attentionCount;
  const sandboxVerifiedCount = candidates.filter((c) =>
    c.qualityFlags.includes("PROGRAMMING_VERIFIED"),
  ).length;

  return (
    <section
      aria-label="AI 生成可信度与审核摘要"
      className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold text-slate-900">
            AI 生成可信度与审核摘要
          </h3>
          <p className="mt-0.5 text-xs text-slate-600">
            基于课程大纲引用匹配、已有题库查重与代码沙箱验证自动汇总
          </p>
        </div>
        {attentionCount > 0 ? (
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onToggleAttention(false)}
              className={`rounded-md px-2.5 py-1 font-semibold transition ${
                !onlyAttention
                  ? "bg-slate-900 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              全部 ({total})
            </button>
            <button
              type="button"
              onClick={() => onToggleAttention(true)}
              className={`rounded-md px-2.5 py-1 font-semibold transition ${
                onlyAttention
                  ? "bg-amber-600 text-white"
                  : "text-amber-800 hover:bg-amber-50"
              }`}
            >
              仅看需重点复核 ({attentionCount})
            </button>
          </div>
        ) : (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            全部引用完整 · 无风险提醒
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
          <p className="text-xs text-slate-600">已附课程引用</p>
          <p className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
            {withRefs} / {total} 题
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
          <p className="text-xs text-slate-600">自动核验无异常</p>
          <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
            {cleanCount} / {total} 题
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
          <p className="text-xs text-slate-600">需重点人工复核</p>
          <p
            className={`mt-0.5 text-base font-bold tabular-nums ${
              attentionCount > 0 ? "text-amber-700" : "text-slate-900"
            }`}
          >
            {attentionCount} 题
          </p>
        </div>
        <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
          <p className="text-xs text-slate-600">编程沙箱已验证</p>
          <p className="mt-0.5 text-base font-bold text-sky-700 tabular-nums">
            {sandboxVerifiedCount} 题
          </p>
        </div>
      </div>
    </section>
  );
}
