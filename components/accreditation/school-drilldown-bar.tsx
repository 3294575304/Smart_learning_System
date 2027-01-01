"use client";
import { EvaluationBadge } from "@/components/accreditation/evaluation-status";

import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Clock,
  Lock,
  ScrollText,
  ShieldAlert,
  Unlock,
} from "lucide-react";
import { adminConfirm, adminPrompt } from "@/components/ui/admin-dialog";
import type { State } from "@/services/accreditation/schemas";

interface SchoolDrilldownBarProps {
  workspaceId: string;
  state: State | null;
  currentUserId: string;
  fromSource: string | null;
  busy: boolean;
  onToggleEmergency: (
    mode: "unlock" | "lock",
    reason: string,
  ) => Promise<boolean>;
}

/**
 * P2 轻量化校级单专业穿透核查壳层：
 * 1) 依据后端 emergencyGrant 实时展示 30 分钟应急窗口倒计时与只读保护状态；
 * 2) 解锁应急干预强制填写依据并落入不可篡改审计表；
 * 3) 根据来源路由 (?from=compliance / ?from=audit) 提供一键原路返回，并直连全校「评价追溯与审计」。
 */
export function SchoolDrilldownBar({
  workspaceId,
  state,
  currentUserId,
  fromSource,
  busy,
  onToggleEmergency,
}: SchoolDrilldownBarProps) {
  const grant = state?.emergencyGrant;
  const remainingMs =
    grant && grant.by === currentUserId
      ? Date.parse(grant.until) - Date.now()
      : 0;
  const emergencyActive = remainingMs > 0;
  const remainingMin = Math.max(1, Math.ceil(remainingMs / 60_000));

  const backHref =
    fromSource === "compliance"
      ? "/admin/governance/compliance"
      : fromSource === "audit"
        ? "/admin/audit-logs"
        : "/admin";
  const backLabel =
    fromSource === "compliance"
      ? "返回培养方案合规审查"
      : fromSource === "audit"
        ? "返回评价追溯与审计"
        : "返回校级驾驶舱";

  return (
    <div
      className={
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs shadow-xs " +
        (emergencyActive
          ? "border-amber-300 bg-amber-50/90 text-amber-950"
          : "border-sky-200/80 bg-sky-50/70 text-sky-900")
      }
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {emergencyActive ? (
          <ShieldAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-amber-700"
          />
        ) : (
          <Building2
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-sky-700"
          />
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <strong>
              {emergencyActive ? (
                "校级应急干预模式已开启（服务端 30 分钟时效窗口）"
              ) : (
                <>
                  <EvaluationBadge status="只读">校级只读</EvaluationBadge>{" "}
                  仅查看本专业的评价数据
                </>
              )}
            </strong>
            {emergencyActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-200/80 px-2 py-0.5 text-[10.5px] font-bold text-amber-950 tabular-nums">
                <Clock className="size-3" />
                剩余约 {remainingMin} 分钟
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px] opacity-90">
            {emergencyActive
              ? `本次应急依据：${grant?.reason} · 窗口内所有写操作将自动打标 [校级应急干预] 并记入全校审计日志。`
              : "如需应急修改，请填写依据。授权限时 30 分钟，操作将记入审计日志。"}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
        >
          <ArrowLeft aria-hidden="true" className="size-3" />
          {backLabel}
        </Link>

        {workspaceId && (
          <Link
            href={`/admin/audit-logs?workspaceId=${encodeURIComponent(workspaceId)}`}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 font-semibold text-sky-800 transition hover:bg-sky-100"
          >
            <ScrollText aria-hidden="true" className="size-3" />
            本专业全校审计留痕
            <ArrowUpRight aria-hidden="true" className="size-3" />
          </Link>
        )}

        <button
          type="button"
          disabled={busy || !state}
          onClick={async () => {
            if (!emergencyActive) {
              const reason = await adminPrompt({
                title: "开启校级应急干预（30 分钟限时窗口）",
                label: "应急干预原因（必填，将写入不可篡改全校审计日志）",
                inputType: "textarea",
                placeholder:
                  "例如：因专业管理员出差/离职，经教务处授权应急修正 2026 级培养方案权重异常",
                confirmLabel: "验证并开启 30 分钟窗口",
              });
              if (!reason) return;
              await onToggleEmergency("unlock", reason);
            } else {
              const confirmed = await adminConfirm({
                title: "立即结束校级应急干预",
                message:
                  "确认立即关闭本次校级应急干预窗口，恢复为服务端只读核查模式？",
                confirmLabel: "恢复只读保护",
                tone: "primary",
              });
              if (!confirmed) return;
              await onToggleEmergency("lock", "校级管理员主动结束应急干预并恢复只读");
            }
          }}
          className={
            "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition disabled:opacity-40 " +
            (emergencyActive
              ? "border-amber-400 bg-amber-200/80 text-amber-950 hover:bg-amber-200"
              : "border-sky-300 bg-white text-sky-800 hover:bg-sky-100")
          }
        >
          {emergencyActive ? (
            <>
              <Lock aria-hidden="true" className="size-3" />
              立即恢复只读
            </>
          ) : (
            <>
              <Unlock aria-hidden="true" className="size-3" />
              解锁应急干预
            </>
          )}
        </button>
      </div>
    </div>
  );
}
