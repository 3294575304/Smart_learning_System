"use client";

import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  DownloadCloud,
  FileText,
  GitBranch,
  LoaderCircle,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type {
  SharedAssessmentSummary,
  SharedKnowledgeGraphSummary,
  SharedSyllabusSummary,
} from "@/services/courses/shared-baseline-types";

type SharedAssetBannerProps =
  | {
      courseId: string;
      assetType: "syllabus";
      asset: SharedSyllabusSummary;
      hasExistingLocalContent?: boolean;
      blockedReason?: string | null;
      variant?: "banner" | "inline";
      onImported?: () => void | Promise<void>;
    }
  | {
      courseId: string;
      assetType: "assessment";
      asset: SharedAssessmentSummary;
      hasExistingLocalContent?: boolean;
      blockedReason?: string | null;
      variant?: "banner" | "inline";
      onImported?: () => void | Promise<void>;
    }
  | {
      courseId: string;
      assetType: "graph";
      asset: SharedKnowledgeGraphSummary;
      hasExistingLocalContent?: boolean;
      blockedReason?: string | null;
      variant?: "banner" | "inline";
      onImported?: () => void | Promise<void>;
    };

export function SharedCourseAssetBanner(props: SharedAssetBannerProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isBlocked = Boolean(props.blockedReason);
  const isInline = props.variant === "inline";

  const meta =
    props.assetType === "syllabus"
      ? {
          icon: FileText,
          badge: "同校共享大纲",
          title: `${props.asset.teacherName}（${props.asset.sourceTerm}）已发布正式教学大纲 v${props.asset.versionNumber}`,
          detail: `原文件：${props.asset.originalFileName} · 含 ${props.asset.objectiveCount} 项课程目标、${props.asset.chapterCount} 个教学章节、${props.asset.assessmentCount} 项考核方式。载入后自动复制大纲原文并进入对照审核，需由您核对后确认发布；您也可继续自行上传 PDF。`,
          buttonLabel: props.hasExistingLocalContent
            ? "重新载入共享大纲草稿"
            : "载入共享大纲并进入审核",
          endpoint: `/api/teacher/courses/${props.courseId}/syllabus/import-shared`,
          confirmTitle: "确认载入同校共享教学大纲？",
          confirmDescription:
            "将复制同校最新正式大纲原文件与结构化结果作为本课的新草稿（不会自动发布，也不覆盖已发布的历史正式版本）。",
          successText:
            "已载入同校共享教学大纲草稿，请在下方核对原文与提取结果后点击「发布正式版」。",
        }
      : props.assetType === "assessment"
        ? {
            icon: ClipboardCheck,
            badge: "同校共享考核方案",
            title: `${props.asset.teacherName}（${props.asset.sourceTerm}）已发布正式考核方案 v${props.asset.versionNumber}`,
            detail: `当前构成：${props.asset.componentSummary}。载入后可直接在草稿中核对或按本班需要调整权重（合计 100%）再发布，互不影响其他教师课程。`,
            buttonLabel: props.hasExistingLocalContent
              ? "载入共享方案覆盖草稿"
              : "载入共享考核方案为草稿",
            endpoint: `/api/teacher/courses/${props.courseId}/assessment-scheme/import-shared`,
            confirmTitle: "确认载入同校共享考核方案？",
            confirmDescription:
              "将以同校最新正式考核方案覆盖当前草稿内容（不影响已发布正式版），载入后您仍可自由调整考核项目与权重再发布。",
            successText:
              "已载入同校共享考核方案为草稿，请核对或微调权重后点击「发布正式版」。",
          }
        : {
            icon: GitBranch,
            badge: "同校共享知识图谱",
            title: `${props.asset.teacherName}（${props.asset.sourceTerm}）已发布正式知识图谱 v${props.asset.versionNumber}`,
            detail: `含 ${props.asset.chapterCount} 个章节、${props.asset.knowledgePointCount} 个知识点、${props.asset.edgeCount} 条关系${props.asset.confirmedBindingCount > 0 ? `；确认发布后将按知识点稳定标识自动同步复用 ${props.asset.confirmedBindingCount} 条同校题库绑题关系` : ""}。无需重新等待 AI 生成，载入后可核对微调再发布。`,
            buttonLabel: props.hasExistingLocalContent
              ? "重新载入共享图谱草稿"
              : "载入共享知识图谱为草稿",
            endpoint: `/api/teacher/courses/${props.courseId}/knowledge-graph/import-shared`,
            confirmTitle: "确认载入同校共享知识图谱？",
            confirmDescription:
              "将以同校最新正式知识图谱载入为本课待审核草稿（不自动发布，不影响已发布历史版本），确认发布后将自动复用题库知识点绑定。",
            successText:
              "已载入同校共享知识图谱为草稿，请在下方可视化画布核对后点击「发布正式版」。",
          };

  const Icon = meta.icon;

  async function executeImport() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await requestApi<unknown>(meta.endpoint, {
      method: "POST",
    });
    setBusy(false);
    setConfirmOpen(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setSuccess(meta.successText);
    if (props.assetType === "syllabus") {
      window.dispatchEvent(new CustomEvent("course-syllabus-updated"));
    }
    if (props.onImported) {
      await props.onImported();
    }
    router.refresh();
  }

  function handleActionClick() {
    if (isBlocked || busy) return;
    if (props.hasExistingLocalContent) {
      setConfirmOpen(true);
      return;
    }
    void executeImport();
  }

  if (isInline) {
    const inlineButtonLabel = props.hasExistingLocalContent
      ? `同步 v${props.asset.versionNumber} 草稿`
      : meta.buttonLabel;
    const inlineSummary = props.hasExistingLocalContent
      ? `同校共享${props.assetType === "syllabus" ? "大纲" : props.assetType === "assessment" ? "考核方案" : "知识图谱"}已更新至 v${props.asset.versionNumber}（${props.asset.teacherName} · ${props.asset.sourceTerm}），可按需同步新版草稿。`
      : `${meta.title}，可一键载入为本课待审核草稿。`;

    return (
      <div
        aria-label={meta.badge}
        className="mt-3 space-y-2 rounded-[8px] border border-amber-200/90 bg-amber-50/75 px-3 py-2.5 text-xs text-amber-950"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Icon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-amber-700"
            />
            <span className="leading-5">{inlineSummary}</span>
          </div>
          <button
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[7px] border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={busy || isBlocked}
            onClick={handleActionClick}
            type="button"
          >
            {busy ? (
              <LoaderCircle className="size-3.5 animate-spin" />
            ) : (
              <DownloadCloud className="size-3.5" />
            )}
            {busy ? "载入中..." : inlineButtonLabel}
          </button>
        </div>

        {error ? (
          <div
            className="flex items-start gap-2 rounded-[6px] border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {success ? (
          <div
            className="flex items-start gap-2 rounded-[6px] border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800"
            role="status"
          >
            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
            <span>{success}</span>
          </div>
        ) : null}

        <ConfirmDialog
          busy={busy}
          busyLabel="载入中..."
          confirmLabel="确认载入草稿"
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => void executeImport()}
          open={confirmOpen}
          title={meta.confirmTitle}
        >
          <p>{meta.confirmDescription}</p>
        </ConfirmDialog>
      </div>
    );
  }

  return (
    <section
      aria-label={meta.badge}
      className="rounded-[6px] border border-sky-200/90 bg-sky-50/55 px-4 py-3.5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[4px] border border-sky-200 bg-white text-sky-700"
          >
            <Icon className="size-4" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-[3px] border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-sky-800">
                {meta.badge}
              </span>
              <h3 className="text-sm font-semibold text-slate-900">
                {meta.title}
              </h3>
            </div>
            <p className="text-xs leading-5 text-slate-600">{meta.detail}</p>
            {props.blockedReason ? (
              <p className="text-xs font-medium text-amber-800">
                {props.blockedReason}
              </p>
            ) : null}
          </div>
        </div>

        <button
          className="tt-btn shrink-0 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy || isBlocked}
          onClick={handleActionClick}
          type="button"
        >
          {busy ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <DownloadCloud className="size-3.5" />
          )}
          {busy ? "载入中..." : meta.buttonLabel}
        </button>
      </div>

      {error ? (
        <div
          className="mt-3 flex items-start gap-2 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          role="alert"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {success ? (
        <div
          className="mt-3 flex items-start gap-2 rounded-[4px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
          role="status"
        >
          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" />
          <span>{success}</span>
        </div>
      ) : null}

      <ConfirmDialog
        busy={busy}
        busyLabel="载入中..."
        confirmLabel="确认载入草稿"
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void executeImport()}
        open={confirmOpen}
        title={meta.confirmTitle}
      >
        <p>{meta.confirmDescription}</p>
      </ConfirmDialog>
    </section>
  );
}
