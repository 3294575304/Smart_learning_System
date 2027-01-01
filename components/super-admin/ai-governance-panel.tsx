"use client";

import Link from "next/link";
import { Activity, ArrowRight, MapPinned } from "lucide-react";
import { useEffect, useState } from "react";
import { requestAdminApi } from "@/components/admin/request-api";
import type { GovernanceStatus } from "@/services/ai/governance-metrics";

const modeLabels = {
  shadow: "观察模式",
  enforce: "按配额限流",
  off: "日志采集已关闭",
};

export function AIGovernancePanel({ refreshKey }: { refreshKey: string }) {
  const [tick, setTick] = useState(0);
  return (
    <section
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white px-5 py-3 text-sm"
      aria-label="平台服务与使用提醒"
    >
      <Summary
        key={refreshKey + ":" + tick}
        retry={() => setTick((n) => n + 1)}
      />
      <div className="flex flex-wrap items-center gap-5 text-[13px] font-semibold text-sky-700">
        <Link
          className="inline-flex items-center gap-1.5 hover:underline"
          href="/super-admin/showcase?from=workbench"
        >
          <MapPinned size={15} />
          系统应用情况
        </Link>
        <Link
          className="inline-flex items-center gap-1.5 hover:underline"
          href="/super-admin/usage?from=workbench"
        >
          使用与 AI 统计
          <ArrowRight size={15} />
        </Link>
      </div>
    </section>
  );
}

function Summary({ retry }: { retry: () => void }) {
  const [status, setStatus] = useState<GovernanceStatus | string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void requestAdminApi<GovernanceStatus>(
      "/api/super-admin/ai-governance?days=7&view=status",
      { cache: "no-store", signal: controller.signal },
    ).then((r) => {
      if (!controller.signal.aborted)
        setStatus(r.success ? r.data : r.error || "无法读取 AI 状态");
    });
    return () => controller.abort();
  }, []);
  if (!status) return <p role="status">正在读取 AI 状态…</p>;
  if (typeof status === "string")
    return (
      <p role="alert">
        {status}{" "}
        <button
          onClick={retry}
          type="button"
          className="text-sky-700 underline"
        >
          重试
        </button>
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={
          "inline-flex items-center gap-1.5 font-semibold " +
          (status.externalCallsDisabled ? "text-amber-700" : "text-sky-800")
        }
      >
        <Activity size={17} />
        AI 外部调用{status.externalCallsDisabled ? "已暂停" : "已启用"}
      </span>
      <span className="text-xs text-slate-500">
        {modeLabels[status.quotaMode]}
      </span>
      <Link
        href="/super-admin/usage?tab=cost&from=workbench"
        className={
          "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold hover:underline " +
          (status.issueCount
            ? "bg-amber-50 text-amber-800"
            : "bg-slate-50 text-slate-600")
        }
      >
        近 7 天使用提醒 {status.issueCount} 项 <ArrowRight size={13} />
      </Link>
    </div>
  );
}
