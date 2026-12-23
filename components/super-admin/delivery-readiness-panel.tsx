"use client";

import { Download, RefreshCw, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { requestAdminApi } from "@/components/admin/request-api";
import type {
  DeliveryCheckStatus,
  DeliveryReadinessReport,
} from "@/services/system-health/delivery-check";

const OVERALL_STYLES: Record<
  DeliveryReadinessReport["overallStatus"],
  { label: string; className: string }
> = {
  READY: {
    label: "READY · 满足校级交付标准",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  WARNING: {
    label: "WARNING · 有建议上线前处理项",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  BLOCKED: {
    label: "BLOCKED · 存在阻断项",
    className: "border-rose-200 bg-rose-50 text-rose-700",
  },
};

const ITEM_STYLES: Record<
  DeliveryCheckStatus,
  { badge: string; card: string; label: string }
> = {
  PASS: {
    label: "通过",
    badge: "bg-emerald-50 text-emerald-700",
    card: "border-slate-200/80 bg-slate-50/60",
  },
  WARN: {
    label: "告警",
    badge: "bg-amber-100 text-amber-800",
    card: "border-amber-200 bg-amber-50/40",
  },
  BLOCK: {
    label: "阻断",
    badge: "bg-rose-100 text-rose-700",
    card: "border-rose-200 bg-rose-50/40",
  },
};

export function DeliveryReadinessPanel({ refreshKey }: { refreshKey: string }) {
  const [report, setReport] = useState<DeliveryReadinessReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void requestAdminApi<DeliveryReadinessReport>(
      "/api/super-admin/delivery-readiness",
      { cache: "no-store", signal: controller.signal },
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.success) {
        setReport(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
      setLoading(false);
    });
    return () => controller.abort();
  }, [refreshKey, tick]);

  const overall = report ? OVERALL_STYLES[report.overallStatus] : null;

  return (
    <section
      aria-labelledby="delivery-readiness-heading"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck
              aria-hidden="true"
              className="size-4 text-sky-700"
            />
            <h2
              id="delivery-readiness-heading"
              className="text-base font-semibold text-slate-900"
            >
              校级交付体检报告
            </h2>
            {overall ? (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${overall.className}`}
              >
                {overall.label}
              </span>
            ) : null}
          </div>
          {report ? (
            <p className="text-xs text-slate-600 tabular-nums">
              最近体检：{new Date(report.checkedAt).toLocaleString("zh-CN")} ·
              通过 {report.summary.passed}/{report.summary.total} 项 · 告警{" "}
              {report.summary.warnings} 项 · 阻断 {report.summary.blocked} 项
            </p>
          ) : (
            <p className="text-xs text-slate-500">
              自动核验数据库迁移、AI、沙箱、队列、多校隔离与备份基线
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            {loading ? "体检中…" : "重新体检"}
          </button>
          <a
            href="/api/super-admin/delivery-readiness?format=markdown"
            download
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Download aria-hidden="true" className="size-3.5" />
            导出验收报告 (.md)
          </a>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 text-xs text-rose-700">
          {error}
        </p>
      ) : !report ? (
        <p className="mt-4 text-xs text-slate-500">正在加载交付体检结果…</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {report.checks.map((item) => {
            const style = ITEM_STYLES[item.status];
            return (
              <div
                key={item.id}
                className={`rounded-xl border p-3.5 ${style.card}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {item.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${style.badge}`}
                  >
                    {style.label}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-slate-600">
                  {item.detail}
                </p>
                {item.remediation ? (
                  <p className="mt-1 text-xs font-medium text-amber-800">
                    建议：{item.remediation}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
