"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Save,
  Send,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { evaluateAssessmentSchemeReadiness } from "@/components/courses/assessment-scheme-readiness";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import { SharedCourseAssetBanner } from "@/components/courses/shared-course-asset-banner";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { StatusBadge } from "@/components/ui/status-badge";
import type { AssessmentSchemeStructure } from "@/services/assessment-schemes/schemas";
import type { SharedAssessmentSummary } from "@/services/courses/shared-baseline-types";

interface Workspace {
  currentPublishedSyllabusStructureId: string | null;
  currentPublishedAssessmentSchemeId: string | null;
  draft: {
    id: string;
    revisionNumber: number;
    sourcePublishedSyllabusStructureId: string | null;
    structure: AssessmentSchemeStructure;
  } | null;
  reviews: Array<{
    id: string;
    revisionNumber: number;
    sourcePublishedSyllabusStructureId: string | null;
    createdAt: string;
  }>;
  current: {
    id: string;
    versionNumber: number;
    isSourceOutdated: boolean;
    publishedAt: string;
  } | null;
  history: Array<{
    id: string;
    versionNumber: number;
    isSourceOutdated: boolean;
    publishedAt: string;
  }>;
}

const SOURCE_OPTIONS = [
  ["PLATFORM_DATA", "平台数据"],
  ["PLATFORM_ASSIGNMENT", "平台作业"],
  ["MANUAL", "人工录入"],
] as const;

function numberOrNull(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function thresholdRatioToPercent(value: string): number | null {
  const ratio = numberOrNull(value);
  return ratio === null ? null : ratio * 100;
}

export function AssessmentSchemeWorkspace({
  courseId,
  sharedAssessment = null,
}: {
  courseId: string;
  sharedAssessment?: SharedAssessmentSummary | null;
}) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [structure, setStructure] = useState<AssessmentSchemeStructure | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [publishToastOpen, setPublishToastOpen] = useState(false);
  const [regenerateDialogOpen, setRegenerateDialogOpen] = useState(false);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await requestApi<Workspace>(
      `/api/teacher/courses/${courseId}/assessment-scheme`,
    );
    setLoading(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setWorkspace(result.data);
    const nextStructure = result.data.draft?.structure
      ? structuredClone(result.data.draft.structure)
      : null;
    let normalizedLegacySources = false;
    nextStructure?.components.forEach((component) => {
      if (
        (component.type === "REGULAR_PERFORMANCE" &&
          ["PLATFORM_ASSIGNMENT", "ATTENDANCE", "TEMPLATE_IMPORT"].includes(
            component.sourceType ?? "",
          )) ||
        (component.type !== "REGULAR_PERFORMANCE" &&
          ["PLATFORM_DATA", "ATTENDANCE", "TEMPLATE_IMPORT"].includes(
            component.sourceType ?? "",
          ))
      ) {
        component.sourceType = null;
        component.platformDataMode = null;
        component.assignmentAggregationConfirmed = false;
        normalizedLegacySources = true;
      }
      const requiresEqualWeightConfirmation =
        component.sourceType === "PLATFORM_ASSIGNMENT" &&
        ["COURSE_ASSIGNMENT", "COURSE_EXPERIMENT"].includes(component.type);
      if (
        component.assignmentAggregationConfirmed !==
        requiresEqualWeightConfirmation
      ) {
        component.assignmentAggregationConfirmed =
          requiresEqualWeightConfirmation;
        normalizedLegacySources = true;
      }
      if (
        (component.type !== "REGULAR_PERFORMANCE" ||
          component.sourceType !== "PLATFORM_DATA") &&
        component.platformDataMode != null
      ) {
        component.platformDataMode = null;
        normalizedLegacySources = true;
      }
    });
    setStructure(nextStructure);
    setDirty(normalizedLegacySources);
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);

  const mutateStructure = (
    updater: (draft: AssessmentSchemeStructure) => void,
  ) => {
    setStructure((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      updater(next);
      return next;
    });
    setDirty(true);
    setMessage(null);
    setError(null);
  };

  const readiness = useMemo(
    () => (structure ? evaluateAssessmentSchemeReadiness(structure) : null),
    [structure],
  );

  const [highlightedTargetId, setHighlightedTargetId] = useState<string | null>(
    null,
  );

  function jumpToTarget(targetId: string) {
    setPublishDialogOpen(false);
    setHighlightedTargetId(targetId);
    window.setTimeout(() => {
      const element = document.getElementById(targetId);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      const focusable = element.querySelector<HTMLElement>(
        "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
      );
      focusable?.focus({ preventScroll: true });
    }, 60);
    window.setTimeout(() => {
      setHighlightedTargetId((current) =>
        current === targetId ? null : current,
      );
    }, 2600);
  }

  async function executeGenerate() {
    if (!workspace) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    const result = await requestApi<unknown>(
      `/api/teacher/courses/${courseId}/assessment-scheme`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: Boolean(workspace.draft) }),
      },
    );
    setSubmitting(false);
    setRegenerateDialogOpen(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setMessage(
      workspace.draft
        ? "已从当前正式大纲重新生成草稿。"
        : "考核方案草稿已生成。",
    );
    await load();
    router.refresh();
  }

  function handleGenerateClick() {
    if (!workspace) return;
    if (workspace.draft) {
      setRegenerateDialogOpen(true);
      return;
    }
    void executeGenerate();
  }

  async function saveDraft(): Promise<string | null> {
    if (!workspace?.draft || !structure) return null;
    setSubmitting(true);
    setError(null);
    setMessage(null);
    const result = await requestApi<{ reviewRevisionId?: string }>(
      `/api/teacher/courses/${courseId}/assessment-scheme`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedRevisionNumber: workspace.draft.revisionNumber,
          structure,
        }),
      },
    );
    setSubmitting(false);
    if (!result.success) {
      setError(result.error);
      return null;
    }
    setMessage("考核方案审核草稿已保存。");
    await load();
    return result.data.reviewRevisionId ?? null;
  }

  async function executePublish() {
    if (!workspace?.draft || !structure || !readiness?.ready) return;
    if (
      workspace.draft.sourcePublishedSyllabusStructureId !==
      workspace.currentPublishedSyllabusStructureId
    ) {
      setPublishDialogOpen(false);
      setError(
        "当前考核草稿引用的是旧版教学大纲，不能发布。请先点击“从正式大纲重新生成”，核对新草稿后再发布。",
      );
      return;
    }
    const latestReview = workspace.reviews[0] ?? null;
    const needsSaveFirst = dirty || !latestReview;

    setSubmitting(true);
    setError(null);
    setMessage(null);

    let reviewRevisionId: string | null = latestReview?.id ?? null;
    if (needsSaveFirst) {
      const saved = await requestApi<{ reviewRevisionId?: string }>(
        `/api/teacher/courses/${courseId}/assessment-scheme`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedRevisionNumber: workspace.draft.revisionNumber,
            structure,
          }),
        },
      );
      if (!saved.success) {
        setSubmitting(false);
        setPublishDialogOpen(false);
        setError(saved.error);
        return;
      }
      reviewRevisionId = saved.data.reviewRevisionId ?? null;
    }

    if (!reviewRevisionId) {
      setSubmitting(false);
      setPublishDialogOpen(false);
      setError("未获取到审核修订版本，请先保存后重试。");
      return;
    }

    const published = await requestApi<unknown>(
      `/api/teacher/courses/${courseId}/assessment-scheme/publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewRevisionId }),
      },
    );
    setSubmitting(false);
    setPublishDialogOpen(false);
    if (!published.success) {
      await load();
      setError(published.error);
      return;
    }
    setMessage("正式考核方案已发布。");
    setPublishToastOpen(true);
    await load();
    router.refresh();
  }

  if (loading) {
    return (
      <div className="bg-card rounded-[10px] border border-slate-200/90 p-6 text-sm text-slate-500 shadow-[var(--shadow-card)]">
        <RefreshCw className="mr-2 inline size-4 animate-spin text-sky-600" />
        正在加载考核方案工作区…
      </div>
    );
  }
  if (!workspace) {
    return (
      <div className="rounded-[10px] border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <p className="flex items-center gap-2 font-medium">
          <AlertCircle className="size-4 shrink-0" />
          {error ?? "无法读取考核方案。"}
        </p>
        <button
          className="mt-3 rounded-[8px] border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50"
          onClick={() => void load()}
          type="button"
        >
          重新加载
        </button>
      </div>
    );
  }

  const latestReview = workspace.reviews[0] ?? null;
  const hasPublishedSyllabus = Boolean(
    workspace.currentPublishedSyllabusStructureId,
  );
  const draftSourceOutdated = Boolean(
    workspace.draft &&
    workspace.draft.sourcePublishedSyllabusStructureId !==
      workspace.currentPublishedSyllabusStructureId,
  );
  const needsSaveBeforePublish = dirty || !latestReview;
  const isSharedDraftReady = Boolean(
    sharedAssessment?.localLink?.isFromShared && workspace.draft,
  );
  const hasNewerSharedAssessment = Boolean(
    sharedAssessment &&
    hasPublishedSyllabus &&
    !sharedAssessment.localLink?.matchesLatestShared,
  );

  return (
    <div className="space-y-5 pb-20">
      {error ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          role="alert"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            {error}
          </span>
          <button
            className="inline-flex items-center gap-1 rounded-[8px] border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
            onClick={() => void load()}
            type="button"
          >
            <RefreshCw className="size-3.5" />
            刷新恢复
          </button>
        </div>
      ) : null}

      {message ? (
        <div
          className="flex items-center gap-2 rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          role="status"
        >
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
          {message}
        </div>
      ) : null}

      <section className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                正式方案状态
              </h2>
              {workspace.current ? (
                workspace.current.isSourceOutdated ? (
                  <StatusBadge tone="warning">来源已更新 · 需核对</StatusBadge>
                ) : (
                  <StatusBadge tone="success">
                    已发布 v{workspace.current.versionNumber}
                  </StatusBadge>
                )
              ) : isSharedDraftReady ? (
                <StatusBadge tone="success">草稿已就绪</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">未发布</StatusBadge>
              )}
              {isSharedDraftReady ? (
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                  {workspace.current
                    ? "同校共享已载入"
                    : "同校共享预载 · 待审核发布"}
                </span>
              ) : !hasPublishedSyllabus && sharedAssessment ? (
                <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-800">
                  同校已有共享方案 v{sharedAssessment.versionNumber}
                </span>
              ) : null}
            </div>
            <p className="text-muted-foreground text-sm">
              {workspace.current
                ? `当前正式考核方案为第 ${workspace.current.versionNumber} 版，已用于成绩总评与课程目标达成度计算。`
                : isSharedDraftReady && sharedAssessment
                  ? `已自动载入同校共享正式方案（${sharedAssessment.teacherName} · ${sharedAssessment.sourceTerm} · v${sharedAssessment.versionNumber}）作为本课草稿，核对或微调权重后即可发布生效。`
                  : "从已发布的正式教学大纲提取考核权重与课程目标比例，核对无误后发布生效。"}
            </p>
            {workspace.current?.isSourceOutdated ? (
              <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-amber-800">
                <AlertCircle className="size-3.5 shrink-0" />
                正式教学大纲已更新
                {draftSourceOutdated
                  ? "；当前草稿仍引用旧版，直接发布会被拦截。请先点击“从正式大纲重新生成”并核对新草稿。"
                  : "，请核对并发布基于新版大纲的考核方案。"}
              </p>
            ) : null}
          </div>

          {hasPublishedSyllabus ? (
            <button
              className={
                workspace.draft
                  ? "tt-btn-line inline-flex items-center gap-1.5 disabled:opacity-50"
                  : "inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
              }
              disabled={submitting}
              onClick={handleGenerateClick}
              type="button"
            >
              <Sparkles className="size-4" />
              {workspace.draft ? "从正式大纲重新生成" : "生成考核方案草稿"}
            </button>
          ) : (
            <Link
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800"
              href={`/teacher/courses/${courseId}/syllabus`}
            >
              前往发布教学大纲
              <ArrowRight className="size-4" />
            </Link>
          )}
        </div>

        {isSharedDraftReady && sharedAssessment && !workspace.current ? (
          <div className="mt-4 rounded-[9px] border border-sky-200/90 bg-gradient-to-br from-sky-50/55 via-white to-white px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900">
                已预载同校共享考核构成
              </span>
              <span className="text-sky-800">
                来源：{sharedAssessment.teacherName}（
                {sharedAssessment.sourceTerm}）v{sharedAssessment.versionNumber}
              </span>
            </div>
            {sharedAssessment.components.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {sharedAssessment.components.map((component) => (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-[7px] border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 tabular-nums"
                    key={`${component.name}:${component.weight}`}
                  >
                    <span>{component.name}</span>
                    <strong className="font-semibold text-sky-800">
                      {component.weight}%
                    </strong>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-600">
                {sharedAssessment.componentSummary}
              </p>
            )}
          </div>
        ) : null}

        {hasNewerSharedAssessment && sharedAssessment ? (
          <SharedCourseAssetBanner
            asset={sharedAssessment}
            assetType="assessment"
            courseId={courseId}
            hasExistingLocalContent={Boolean(workspace.draft)}
            onImported={load}
            variant="inline"
          />
        ) : null}

        {!hasPublishedSyllabus ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
            <span className="flex items-center gap-2">
              <AlertCircle className="size-4 shrink-0 text-amber-700" />
              {sharedAssessment
                ? `完成并发布第 01 步「教学大纲」后，系统将自动为您预载同校共享考核方案草稿（${sharedAssessment.componentSummary}），无需手动重新配置。`
                : "需先审核并发布正式教学大纲后，才能从大纲提取课程目标与考核项目草稿。"}
            </span>
          </div>
        ) : null}
      </section>

      {structure && workspace.draft && readiness ? (
        <section className="bg-card space-y-6 rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              考核方案 · 修订 {workspace.draft.revisionNumber}
            </h2>
            {dirty ? (
              <StatusBadge tone="warning">有未保存修改</StatusBadge>
            ) : null}
          </div>

          <div className="space-y-3" id="assessment-outcomes-section">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                1. 课程目标与达成阈值（{structure.outcomes.length}）
              </h3>
              <span className="text-muted-foreground text-xs">
                调整阈值后需重新勾选下方确认框
              </span>
            </div>
            <div className="space-y-2.5">
              {structure.outcomes.map((outcome, outcomeIndex) => {
                const thresholdComplete =
                  typeof outcome.attainmentThreshold === "number" &&
                  Number.isFinite(outcome.attainmentThreshold) &&
                  outcome.attainmentThreshold >= 0 &&
                  outcome.attainmentThreshold <= 100;

                return (
                  <div
                    className={`relative grid scroll-mt-24 items-center gap-3 rounded-[10px] border border-slate-200/90 bg-slate-50/40 p-4 pr-12 transition-shadow md:grid-cols-[96px_1fr_180px] ${
                      highlightedTargetId ===
                      `assessment-outcome-${outcome.code}`
                        ? "ring-2 ring-amber-400"
                        : ""
                    }`}
                    id={`assessment-outcome-${outcome.code}`}
                    key={outcome.code}
                  >
                    <span className="inline-flex w-fit rounded-md bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                      {outcome.code}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {outcome.title}
                      </p>
                      <p className="text-muted-foreground mt-1 text-xs leading-5">
                        {outcome.description}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        来源页：
                        {outcome.sourceRefs
                          .map((ref) => `第 ${ref.page} 页`)
                          .join("、") || "教师补充"}
                      </p>
                    </div>
                    <label className="text-xs font-medium text-slate-700">
                      达成阈值（0–1）
                      <FieldRequirement />
                      <input
                        className="border-input mt-1 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                        inputMode="decimal"
                        type="number"
                        min={0}
                        max={1}
                        step="0.0001"
                        placeholder="例如：0.6"
                        value={
                          outcome.attainmentThreshold === null
                            ? ""
                            : String(outcome.attainmentThreshold / 100)
                        }
                        onKeyDown={(event) =>
                          completePlaceholderExampleOnTab(event, (example) => {
                            mutateStructure((draft) => {
                              draft.outcomes[
                                outcomeIndex
                              ]!.attainmentThreshold =
                                thresholdRatioToPercent(example);
                              draft.thresholdConfirmed = false;
                            });
                          })
                        }
                        onChange={(event) => {
                          mutateStructure((draft) => {
                            draft.outcomes[outcomeIndex]!.attainmentThreshold =
                              thresholdRatioToPercent(event.target.value);
                            draft.thresholdConfirmed = false;
                          });
                        }}
                      />
                    </label>
                    <span
                      aria-label={
                        thresholdComplete ? "目标阈值已完成" : "目标阈值未完成"
                      }
                      className="absolute top-1/2 right-4 -translate-y-1/2"
                      title={
                        thresholdComplete ? "目标阈值已完成" : "目标阈值未完成"
                      }
                    >
                      {thresholdComplete ? (
                        <CheckCircle2
                          aria-hidden="true"
                          className="size-4 text-emerald-700"
                        />
                      ) : (
                        <AlertCircle
                          aria-hidden="true"
                          className="size-4 text-red-700"
                        />
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className={`relative scroll-mt-24 rounded-[10px] border border-sky-200/80 bg-sky-50/50 p-4 pr-12 text-sm transition-shadow ${
              highlightedTargetId === "assessment-threshold-confirm"
                ? "ring-2 ring-amber-400"
                : ""
            }`}
            id="assessment-threshold-confirm"
          >
            <span
              aria-label={
                structure.thresholdConfirmed === true
                  ? "计算方式已确认"
                  : "计算方式未确认"
              }
              className="absolute top-1/2 right-4 -translate-y-1/2"
              title={
                structure.thresholdConfirmed === true
                  ? "计算方式已确认"
                  : "计算方式未确认"
              }
            >
              {structure.thresholdConfirmed === true ? (
                <CheckCircle2
                  aria-hidden="true"
                  className="size-4 text-emerald-700"
                />
              ) : (
                <AlertCircle
                  aria-hidden="true"
                  className="size-4 text-red-700"
                />
              )}
            </span>
            <p className="font-semibold text-slate-900">
              计算方式说明（
              {structure.calculationMethod === "FORWARD_DECOMPOSITION"
                ? "正向分解法"
                : "逆向矩阵法"}
              ）
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              课程目标达成度 = 目标实际得分 ÷ 目标可得满分；每个考核项目满分默认
              100 分，总评按项目权重加权计算。
              {structure.calculationMethod === "FORWARD_DECOMPOSITION"
                ? "正向分解模式下，每个最小计分项均须单独人工录入成绩。"
                : "逆向矩阵模式下，每个启用考核项目内的课程目标分配比例合计须为 100%。"}
            </p>
            <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-800">
              <input
                checked={structure.thresholdConfirmed === true}
                className="size-4 rounded border-slate-300 text-sky-700"
                onChange={(event) => {
                  mutateStructure((draft) => {
                    draft.thresholdConfirmed = event.target.checked;
                  });
                }}
                type="checkbox"
              />
              <span>
                我已对照教学大纲核对计分分值、计算方法及各课程目标的达成线（默认
                60%）
              </span>
            </label>
          </div>

          <div className="space-y-3.5" id="assessment-components-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                2. 考核项目与目标分配比例（{structure.components.length}）
              </h3>
              <span
                className={`inline-flex shrink-0 scroll-mt-24 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs leading-5 font-semibold transition-shadow ${
                  readiness.weightValid
                    ? "border-emerald-300 bg-emerald-100 text-emerald-900"
                    : "border-red-300 bg-red-100 text-red-900"
                } ${highlightedTargetId === "assessment-weight-summary" ? "ring-2 ring-amber-400" : ""}`}
                id="assessment-weight-summary"
                role="status"
              >
                {readiness.weightValid ? (
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-emerald-700"
                  />
                ) : (
                  <AlertCircle
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-red-700"
                  />
                )}
                <span>
                  {readiness.weightValid
                    ? `${readiness.enabledCount}项 · 权重合计 100%`
                    : `${readiness.enabledCount}项 · 权重合计 ${readiness.totalWeight}%（需 100%）`}
                </span>
              </span>
            </div>

            {structure.components.map((component, componentIndex) => {
              const componentState = readiness.componentStates[componentIndex]!;
              const sourceRequiresPlatformDataMode =
                component.type === "REGULAR_PERFORMANCE" &&
                component.sourceType === "PLATFORM_DATA";
              const sourceComplete =
                Boolean(component.sourceType) &&
                (!sourceRequiresPlatformDataMode ||
                  Boolean(component.platformDataMode));
              const sourceStatusLabel = !component.sourceType
                ? "尚未选择成绩来源"
                : sourceComplete
                  ? "成绩来源已选择"
                  : "请选择平台数据具体内容";
              return (
                <div
                  className={`scroll-mt-24 space-y-4 rounded-[10px] border p-4 transition-all ${
                    component.enabled
                      ? componentState.issues.length > 0
                        ? "border-amber-200/90 bg-white"
                        : "border-slate-200/90 bg-white"
                      : "border-slate-200/70 bg-slate-50/70 opacity-75"
                  } ${
                    highlightedTargetId ===
                    `assessment-component-${component.code}`
                      ? "ring-2 ring-amber-400"
                      : ""
                  }`}
                  id={`assessment-component-${component.code}`}
                  key={component.code}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-900">
                        <input
                          checked={component.enabled}
                          className="size-4 rounded border-slate-300 text-sky-700"
                          onChange={(event) => {
                            mutateStructure((draft) => {
                              draft.components[componentIndex]!.enabled =
                                event.target.checked;
                            });
                          }}
                          type="checkbox"
                        />
                        <span>{component.name || component.code}</span>
                      </label>
                      <StatusBadge
                        tone={component.enabled ? "info" : "neutral"}
                      >
                        {component.enabled ? "已启用" : "已停用"}
                      </StatusBadge>
                      {component.enabled && componentState.issues.length > 0 ? (
                        <StatusBadge tone="warning">
                          {componentState.issues[0]}
                        </StatusBadge>
                      ) : null}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      来源页：
                      {component.sourceRefs.map((ref) => ref.page).join("、") ||
                        "无"}
                      {component.sourceGroup
                        ? ` · 分组：${component.sourceGroup}`
                        : ""}
                      {component.sourcePoints
                        ? ` · 原表分值：${component.sourcePoints}`
                        : ""}
                    </p>
                  </div>

                  <div className="grid gap-3 md:grid-cols-4">
                    <label className="text-xs font-medium text-slate-700 md:col-span-2">
                      <span>
                        项目名称
                        <FieldRequirement />
                      </span>
                      <input
                        className="border-input mt-1 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                        value={component.name}
                        onChange={(event) => {
                          mutateStructure((draft) => {
                            draft.components[componentIndex]!.name =
                              event.target.value;
                          });
                        }}
                      />
                    </label>
                    <label className="text-xs font-medium text-slate-700">
                      <span>
                        项目满分（默认 100）
                        <FieldRequirement optional />
                      </span>
                      <input
                        className="border-input mt-1 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                        inputMode="decimal"
                        placeholder="100"
                        value={component.fullScore ?? ""}
                        onChange={(event) => {
                          mutateStructure((draft) => {
                            draft.components[componentIndex]!.fullScore =
                              numberOrNull(event.target.value);
                          });
                        }}
                      />
                    </label>
                    <label className="text-xs font-medium text-slate-700">
                      <span>
                        总评权重（%）
                        <FieldRequirement />
                      </span>
                      <input
                        className="border-input mt-1 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                        inputMode="decimal"
                        placeholder="例如：30"
                        value={component.weight ?? ""}
                        onKeyDown={(event) =>
                          completePlaceholderExampleOnTab(event, (example) =>
                            mutateStructure((draft) => {
                              draft.components[componentIndex]!.weight =
                                numberOrNull(example);
                            }),
                          )
                        }
                        onChange={(event) => {
                          mutateStructure((draft) => {
                            draft.components[componentIndex]!.weight =
                              numberOrNull(event.target.value);
                          });
                        }}
                      />
                    </label>

                    <label className="text-xs font-medium text-slate-700 md:col-span-2">
                      <span>
                        成绩来源
                        <FieldRequirement />
                      </span>
                      <span className="mt-1 flex items-center gap-3">
                        <select
                          className="border-input min-w-0 flex-1 rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                          value={component.sourceType ?? ""}
                          onChange={(event) => {
                            mutateStructure((draft) => {
                              const sourceType = event.target.value || null;
                              draft.components[componentIndex]!.sourceType =
                                sourceType as typeof component.sourceType;
                              draft.components[
                                componentIndex
                              ]!.platformDataMode = null;
                              draft.components[
                                componentIndex
                              ]!.assignmentAggregationConfirmed =
                                sourceType === "PLATFORM_ASSIGNMENT" &&
                                [
                                  "COURSE_ASSIGNMENT",
                                  "COURSE_EXPERIMENT",
                                ].includes(component.type);
                            });
                          }}
                        >
                          <option disabled value="">
                            请选择成绩来源
                          </option>
                          {component.sourceType === "PLATFORM_ASSIGNMENT" &&
                          component.type === "REGULAR_PERFORMANCE" ? (
                            <option disabled value="PLATFORM_ASSIGNMENT">
                              平台作业（旧配置，请改为平台数据）
                            </option>
                          ) : null}
                          {component.sourceType === "TEMPLATE_IMPORT" ? (
                            <option disabled value="TEMPLATE_IMPORT">
                              模板导入（旧配置，请重新选择）
                            </option>
                          ) : null}
                          {component.sourceType === "ATTENDANCE" ? (
                            <option disabled value="ATTENDANCE">
                              考勤（旧配置，请改为平台数据）
                            </option>
                          ) : null}
                          {SOURCE_OPTIONS.filter(([value]) => {
                            if (
                              structure.calculationMethod ===
                                "FORWARD_DECOMPOSITION" &&
                              value !== "MANUAL"
                            )
                              return false;
                            if (component.type === "REGULAR_PERFORMANCE")
                              return (
                                value === "PLATFORM_DATA" || value === "MANUAL"
                              );
                            return (
                              value === "PLATFORM_ASSIGNMENT" ||
                              value === "MANUAL"
                            );
                          }).map(([value, label]) => (
                            <option key={value} value={value}>
                              {value === "PLATFORM_ASSIGNMENT" &&
                              ["MIDTERM_EXAM", "FINAL_EXAM"].includes(
                                component.type,
                              )
                                ? "平台考试"
                                : label}
                            </option>
                          ))}
                        </select>
                        {component.sourceType === "PLATFORM_DATA" &&
                        component.type === "REGULAR_PERFORMANCE" ? (
                          <select
                            aria-label="平台数据具体内容"
                            className="border-input w-44 rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900"
                            value={component.platformDataMode ?? ""}
                            onChange={(event) => {
                              mutateStructure((draft) => {
                                draft.components[
                                  componentIndex
                                ]!.platformDataMode = event.target.value as
                                  "ASSIGNMENT" | "ATTENDANCE" | "BOTH";
                              });
                            }}
                          >
                            <option disabled value="">
                              选择平台数据内容
                            </option>
                            <option value="ASSIGNMENT">作业</option>
                            <option value="ATTENDANCE">考勤</option>
                            <option value="BOTH">作业 + 考勤</option>
                          </select>
                        ) : null}
                        <span
                          aria-label={sourceStatusLabel}
                          className="shrink-0"
                          title={sourceStatusLabel}
                        >
                          {sourceComplete ? (
                            <CheckCircle2
                              aria-hidden="true"
                              className="size-4 text-emerald-700"
                            />
                          ) : (
                            <AlertCircle
                              aria-hidden="true"
                              className="size-4 text-red-700"
                            />
                          )}
                        </span>
                      </span>
                    </label>

                    {component.sourceType === "PLATFORM_DATA" ? (
                      <p
                        className={`mt-2 text-xs md:col-span-2 ${
                          component.type === "REGULAR_PERFORMANCE" &&
                          !component.platformDataMode
                            ? "text-red-700"
                            : "text-slate-500"
                        }`}
                      >
                        {component.platformDataMode === "ASSIGNMENT"
                          ? "发布并按此方案建立班级台账后，可同步对应类别的已公布平台作业成绩。"
                          : component.platformDataMode === "ATTENDANCE"
                            ? "发布并按此方案建立班级台账后，可按出勤规则汇总已结束的考勤场次。"
                            : component.platformDataMode === "BOTH"
                              ? "发布并按此方案建立班级台账后，可同时汇总平台作业成绩与考勤出勤率，两类数据按等权计算。"
                              : "请选择平台数据具体内容。"}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-[8px] border border-slate-100 bg-slate-50/60 p-3.5">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        各课程目标分配比例（%）
                      </span>
                      <span
                        className={`${
                          componentState.mappingValid
                            ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs leading-5 font-semibold text-emerald-900"
                            : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-2.5 py-1 text-xs leading-5 font-semibold text-red-900"
                        }`}
                      >
                        {componentState.mappingValid ? (
                          <CheckCircle2
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-emerald-700"
                          />
                        ) : (
                          <AlertCircle
                            aria-hidden="true"
                            className="size-3.5 shrink-0 text-red-700"
                          />
                        )}
                        <span>
                          {componentState.mappingValid
                            ? "比例合计 100%"
                            : componentState.hasMissingMapping
                              ? `比例未填写完整：当前合计 ${componentState.mappingTotal}%，需 100%`
                              : `比例不正确：合计 ${componentState.mappingTotal}%，需 100%`}
                        </span>
                      </span>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      {component.mappings.map((mapping, mappingIndex) => {
                        const outcome = structure.outcomes.find(
                          (item) => item.code === mapping.objectiveCode,
                        );
                        return (
                          <label
                            className="text-xs text-slate-700"
                            key={mapping.objectiveCode}
                          >
                            <span className="line-clamp-1 font-medium">
                              {outcome?.title ?? mapping.objectiveCode}
                            </span>
                            <input
                              className="border-input mt-1 w-full rounded-[8px] border bg-white px-3 py-1.5 text-sm text-slate-900"
                              inputMode="decimal"
                              placeholder="0 ~ 100"
                              value={mapping.allocationRate ?? ""}
                              onChange={(event) => {
                                mutateStructure((draft) => {
                                  draft.components[componentIndex]!.mappings[
                                    mappingIndex
                                  ]!.allocationRate = numberOrNull(
                                    event.target.value,
                                  );
                                });
                              }}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="bg-card rounded-[10px] border border-slate-200/90 p-6 shadow-[var(--shadow-card)]">
          <EmptyState
            compact
            description={
              hasPublishedSyllabus
                ? "点击上方「生成考核方案草稿」，系统将自动从已发布的正式教学大纲中提取考核项目与课程目标。"
                : "请先完成第 1 步「教学大纲」的解析与发布，随后即可回到这里生成考核方案草稿。"
            }
            icon={ClipboardCheck}
            title="尚无考核方案草稿"
          />
        </div>
      )}

      <section className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
        <h2 className="text-base font-semibold text-slate-900">正式版本历史</h2>
        {workspace.history.length ? (
          <div className="mt-3 divide-y divide-slate-100 text-sm">
            {workspace.history.map((item) => (
              <div
                className="flex flex-wrap items-center justify-between gap-2 py-3"
                key={item.id}
              >
                <span className="font-medium text-slate-900">
                  版本 v{item.versionNumber}
                </span>
                <StatusBadge
                  tone={item.isSourceOutdated ? "warning" : "success"}
                >
                  {item.isSourceOutdated
                    ? "来源大纲已更新"
                    : "来自当前正式大纲"}
                </StatusBadge>
                <span className="text-muted-foreground text-xs">
                  {new Date(item.publishedAt).toLocaleString("zh-CN")}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground mt-2 text-sm">
            暂无已发布的正式版本。
          </p>
        )}
      </section>

      {structure && workspace.draft && readiness ? (
        <div className="sticky bottom-3 z-20 mr-16 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 bg-white/95 py-3 pr-4 pl-4 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] backdrop-blur">
          <div className="min-w-0 flex-1 text-xs">
            {readiness.ready ? (
              <p className="flex items-center gap-1.5 font-medium text-emerald-700">
                <CheckCircle2 className="size-4 shrink-0" />
                所有发布项校验已通过（总权重 {readiness.totalWeight}%）
                {dirty ? " · 有未保存修改" : ""}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 font-medium text-amber-800">
                <span className="flex min-w-0 items-center gap-1.5">
                  <AlertCircle className="size-4 shrink-0" />
                  <span className="truncate">
                    发布前需完善：{readiness.blockingItems[0]?.message}
                  </span>
                </span>
                {readiness.blockingItems.length > 1 ? (
                  <span className="shrink-0 text-amber-700/80">
                    （共 {readiness.blockingItems.length} 项）
                  </span>
                ) : null}
                {readiness.blockingItems[0] ? (
                  <button
                    className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100"
                    onClick={() =>
                      jumpToTarget(readiness.blockingItems[0]!.targetId)
                    }
                    type="button"
                  >
                    去定位
                    <ArrowRight className="size-3" />
                  </button>
                ) : null}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              disabled={submitting || (!dirty && Boolean(latestReview))}
              onClick={() => void saveDraft()}
              type="button"
            >
              <Save className="size-4" />
              保存审核修订
            </button>
            <button
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
              disabled={submitting || draftSourceOutdated}
              title={
                draftSourceOutdated
                  ? "请先从当前正式教学大纲重新生成草稿"
                  : undefined
              }
              onClick={() => setPublishDialogOpen(true)}
              type="button"
            >
              <Send className="size-4" />
              {draftSourceOutdated
                ? "请先重新生成草稿"
                : needsSaveBeforePublish
                  ? "保存并发布正式方案"
                  : "发布正式方案"}
            </button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        busy={submitting}
        busyLabel="正在重新生成…"
        cancelLabel="保留当前草稿"
        confirmLabel="确认重新生成"
        onCancel={() => setRegenerateDialogOpen(false)}
        onConfirm={() => void executeGenerate()}
        open={regenerateDialogOpen}
        title="确认从正式大纲重新生成？"
        tone="warning"
      >
        <p>
          重新生成会用当前正式教学大纲覆盖现有草稿中的未发布调整，是否继续？
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        busy={submitting}
        busyLabel={
          needsSaveBeforePublish ? "正在保存并发布…" : "正在发布考核方案…"
        }
        cancelLabel={readiness?.ready ? "返回继续核对" : "返回完善"}
        confirmLabel={
          needsSaveBeforePublish ? "确认已审核，保存并发布" : "确认发布"
        }
        hideConfirm={!readiness?.ready || draftSourceOutdated}
        flushBody={!readiness?.ready || draftSourceOutdated}
        onCancel={() => setPublishDialogOpen(false)}
        onConfirm={() => void executePublish()}
        open={publishDialogOpen}
        compactIcon={!readiness?.ready || draftSourceOutdated}
        title={
          draftSourceOutdated
            ? "请从当前正式教学大纲重新生成草稿"
            : !readiness?.ready
              ? "发布前还需完善以下内容"
              : needsSaveBeforePublish
                ? "确认已完成审核并发布考核方案？"
                : "确认发布考核方案？"
        }
        tone={
          !readiness?.ready
            ? "danger"
            : needsSaveBeforePublish
              ? "warning"
              : "info"
        }
      >
        {!readiness?.ready ? (
          <ul className="space-y-2 text-sm text-amber-950">
            {(readiness?.blockingItems ?? []).map((item) => (
              <li
                className="flex items-center justify-between gap-3 rounded-[8px] border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs"
                key={item.message}
              >
                <span>{item.message}</span>
                <button
                  className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-50"
                  onClick={() => jumpToTarget(item.targetId)}
                  type="button"
                >
                  去完善
                  <ArrowRight className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <p>
              {needsSaveBeforePublish
                ? "检测到您有尚未保存的修改。确认无误后，系统将自动保存并发布生效。"
                : "当前考核方案已校验通过，发布后将作为本课程成绩核算依据。"}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                已启用 {readiness.enabledCount} 个考核项
              </span>
              <span className="rounded-[6px] border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                总评权重 {readiness.totalWeight}%
              </span>
            </div>
          </>
        )}
      </ConfirmDialog>

      <CourseSetupCompletionToast
        description="新方案已发布。已有班级台账保留原版本；进入成绩台账后，请在对应班级点击“按新方案建立”，即可按方案设置同步平台数据。"
        onClose={() => setPublishToastOpen(false)}
        open={publishToastOpen}
        primaryAction={{
          label: "下一步：生成知识图谱",
          href: `/teacher/courses/${courseId}/knowledge-graph`,
        }}
        primaryActionFirst
        progressPercent={75}
        secondaryAction={{
          label: "为班级建立新版台账",
          href: `/teacher/courses/${courseId}/gradebook`,
        }}
        stepLabel="3 / 4"
        title="正式考核方案已发布"
      />
    </div>
  );
}
