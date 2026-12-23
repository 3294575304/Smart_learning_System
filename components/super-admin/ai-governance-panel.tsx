"use client";

import { Cpu, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { requestAdminApi } from "@/components/admin/request-api";
import type { AIGovernanceMetrics } from "@/services/ai/governance-metrics";

const QUOTA_MODE_LABELS: Record<AIGovernanceMetrics["quotaMode"], string> = {
  shadow: "SHADOW（观察统计）",
  enforce: "ENFORCE（强制限流）",
  off: "OFF（已关闭配额）",
};

function formatTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function AIGovernancePanel({ refreshKey }: { refreshKey: string }) {
  const [days, setDays] = useState<7 | 30>(7);
  const [data, setData] = useState<AIGovernanceMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void requestAdminApi<AIGovernanceMetrics>(
      `/api/super-admin/ai-governance?days=${days}`,
      { cache: "no-store", signal: controller.signal },
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.success) {
        setData(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => controller.abort();
  }, [days, refreshKey, tick]);

  return (
    <section
      aria-labelledby="ai-governance-heading"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu aria-hidden="true" className="size-4 text-violet-700" />
            <h2
              id="ai-governance-heading"
              className="text-base font-semibold text-slate-900"
            >
              AI 成本与配额治理看板
            </h2>
            {data ? (
              <>
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                  配额模式：{QUOTA_MODE_LABELS[data.quotaMode]}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    data.externalCallsDisabled
                      ? "bg-rose-50 text-rose-700"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {data.externalCallsDisabled
                    ? "外部调用：已熔断暂停"
                    : "外部调用：正常启用"}
                </span>
              </>
            ) : null}
          </div>
          <p className="text-xs text-slate-600">
            基于真实模型调用日志汇总，监控各校用量、Token 估算成本与配额触发记录
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {([7, 30] as const).map((windowDays) => (
              <button
                key={windowDays}
                type="button"
                onClick={() => {
                  if (days !== windowDays) {
                    setLoading(true);
                    setDays(windowDays);
                  }
                }}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  days === windowDays
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                近 {windowDays} 天
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setTick((n) => n + 1);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-60"
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-3.5 ${loading ? "animate-spin" : ""}`}
            />
            {loading ? "加载中…" : "刷新统计"}
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-xs text-rose-700">
          {error}
        </p>
      ) : !data ? (
        <p className="mt-4 text-xs text-slate-500">正在加载 AI 治理统计…</p>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <p className="text-xs text-slate-600">总调用次数 / 成功率</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {data.totals.calls.toLocaleString()}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-emerald-700 tabular-nums">
                {data.totals.successRate !== null
                  ? `成功率 ${data.totals.successRate}%`
                  : "近窗口暂无调用"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <p className="text-xs text-slate-600">Token 消耗 / 估算成本</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {formatTokens(data.totals.totalTokens)}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                约 ¥{data.totals.estimatedCostCny.toFixed(2)}（¥
                {data.costPerMillionTokensCny}/百万 Token）
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <p className="text-xs text-slate-600">平均响应耗时</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {data.totals.avgLatencyMs} ms
              </p>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                失败 {data.totals.failedCalls} · 拒流{" "}
                {data.totals.rejectedCalls}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <p className="text-xs text-slate-600">触达配额阈值</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  data.totals.quotaThresholdHits > 0
                    ? "text-amber-700"
                    : "text-slate-900"
                }`}
              >
                {data.totals.quotaThresholdHits} 次
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                enforce 模式下自动限流
              </p>
            </div>
          </div>

          {data.totals.calls === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center text-xs text-slate-600">
              近 {data.days} 天暂无 AI 调用日志记录。启用大纲解析、AI
              出题或学情分析后将自动汇总。
            </p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                <h3 className="text-xs font-bold text-slate-900">
                  按 AI 业务能力分布
                </h3>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-600">
                        <th className="pb-2 font-medium">能力模块</th>
                        <th className="pb-2 text-right font-medium">调用</th>
                        <th className="pb-2 text-right font-medium">成功率</th>
                        <th className="pb-2 text-right font-medium">Token</th>
                        <th className="pb-2 text-right font-medium">均耗</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 tabular-nums">
                      {data.byCapability.map((row) => (
                        <tr key={row.capability}>
                          <td className="py-2 font-medium text-slate-900">
                            {row.label}
                          </td>
                          <td className="py-2 text-right text-slate-700">
                            {row.calls}
                          </td>
                          <td className="py-2 text-right font-semibold text-emerald-700">
                            {row.successRate !== null
                              ? `${row.successRate}%`
                              : "—"}
                          </td>
                          <td className="py-2 text-right text-slate-700">
                            {formatTokens(row.totalTokens)}
                          </td>
                          <td className="py-2 text-right text-slate-600">
                            {row.avgLatencyMs}ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                <h3 className="text-xs font-bold text-slate-900">
                  按合作高校用量分布
                </h3>
                {data.bySchool.map((school) => (
                  <div
                    key={school.schoolId ?? "__PLATFORM__"}
                    className="rounded-xl border border-slate-200/80 bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-semibold text-slate-900">
                      <span className="truncate">{school.schoolName}</span>
                      <span className="shrink-0 tabular-nums">
                        {school.calls} 次
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600 tabular-nums">
                      Token {formatTokens(school.totalTokens)} · 触达配额阈值{" "}
                      {school.quotaThresholdHits} 次
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
