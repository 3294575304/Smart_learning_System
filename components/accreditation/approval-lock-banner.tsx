"use client";

import {
  Archive,
  ArrowRight,
  Clock,
  Lock,
} from "lucide-react";
import type { Cycle } from "@/services/accreditation/schemas";

interface ApprovalLockBannerProps {
  cycle: Cycle;
  roleView?: "major" | "college" | "school";
  onNavigate?: (section: string, options?: { step?: string }) => void;
}

export function ApprovalLockBanner({
  cycle,
  roleView = "major",
  onNavigate,
}: ApprovalLockBannerProps) {
  const isArchived = Boolean(cycle.locked);
  const isPublished = cycle.phase === "已发布";
  const isReportInReview = cycle.phase === "院级审核";

  // 1. 最高优先级：当前届次已归档冻结
  if (isArchived) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-700 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Archive className="mt-0.5 size-4 shrink-0 text-slate-600" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-800">
                当前定位 · 届次已归档冻结
              </span>
              <strong className="text-slate-900">
                「{cycle.name}」评价档案已归档只读，上传替换与编辑按钮已自动锁定
              </strong>
            </div>
            <p className="mt-1 text-slate-600">
              归档届次仅供查阅和对比。{roleView === "major" && "如需开始下一届，请在「毕业要求达成度评价」中选择「新建评价」。"}
            </p>
          </div>
        </div>
        {onNavigate && roleView === "major" && (
          <button
            type="button"
            onClick={() => onNavigate("wizard")}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-800 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
          >
            前往毕业要求达成度评价
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // 2. 当前届次报告已正式发布（只读锁定）
  if (isPublished) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-950 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Lock className="mt-0.5 size-4 shrink-0 text-emerald-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-200/80 px-2 py-0.5 text-[10.5px] font-bold text-emerald-900">
                当前定位 · 已正式发布锁定
              </span>
              <strong>
                「{cycle.name}
                」毕业要求达成度报告已正式发布，当前页面处于只读保护状态
              </strong>
            </div>
            <p className="mt-1 text-emerald-800/90">
              本届结果已发布，可继续查看和导出报告。{roleView === "major" && "如需修改，请联系院级管理员在「毕业要求达成度审核」中撤销发布。"}
            </p>
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() =>
              onNavigate(
                roleView === "college" ? "approval" : "overview",
                roleView === "college" ? { step: "4" } : undefined,
              )
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 transition hover:bg-emerald-100"
          >
            {roleView === "college"
              ? "前往归档与持续改进"
              : "查看正式达成度报告"}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // 3. 报告已提交院级终审（全部写操作锁定）
  if (isReportInReview) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 shadow-xs"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <Clock className="mt-0.5 size-4 shrink-0 text-amber-700" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-950">
                学院复核中
              </span>
              <strong>
                「{cycle.name}」毕业要求达成度已送审，材料与成绩已锁定
              </strong>
            </div>
            <p className="mt-1 text-amber-900/90">
              {roleView === "college"
                ? "请进入「毕业要求达成度审核」审定并正式发布，或退回专业补正。"
                : roleView === "major" &&
                    cycle.attainment &&
                    !cycle.attainment.acceptedAt
                  ? "提交人可在学院受理前撤回送审。"
                  : "如需调整材料，请联系学院退回补正。"}
            </p>
          </div>
        </div>
        {onNavigate && roleView !== "school" && (
          <button
            type="button"
            onClick={() =>
              roleView === "major"
                ? onNavigate("wizard", { step: "5" })
                : onNavigate("approval")
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sky-700 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-800"
          >
            {roleView === "major" ? "查看送审进度" : "前往达成度审核"}
            <ArrowRight className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  return null;
}
