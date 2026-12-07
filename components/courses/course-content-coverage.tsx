"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Info,
  ListChecks,
  Target,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { CoveragePointList } from "@/components/courses/course-coverage-point-list";
import { requestApi } from "@/components/courses/request-api";
import { Panel, SectionHeading } from "@/components/ui/panel";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type {
  ContentCoverageChapter,
  ContentCoverageObjectiveLink,
  ContentCoveragePoint,
  CourseContentCoverage as CoverageData,
} from "@/services/courses/content-coverage";
import type { CourseObjectiveMap } from "@/services/learner-profiles/concept-objectives";

const quietLink =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-ink-body transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

const disclosureClass = "border-line mt-4 border-t pt-3";
const summaryClass =
  "cursor-pointer select-none py-1 text-sm font-medium text-ink-body hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";

const GAP_PREVIEW_LIMIT = 8;

type CoverageTab = "chapters" | "unbound" | "objectives" | "evidence";

function StatusTag({ complete, label }: { complete: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
        complete
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      {complete ? (
        <CheckCircle2 aria-hidden="true" className="size-3" />
      ) : (
        <AlertTriangle aria-hidden="true" className="size-3" />
      )}
      {label}
    </span>
  );
}

function chapterDisplayTitle(chapter: ContentCoverageChapter) {
  return chapter.title ?? chapter.name;
}

function pointChapterLabel(point: ContentCoveragePoint) {
  return point.chapterTitle ?? point.chapterName ?? "未归章";
}

export function CourseContentCoverage({
  courseId,
  coverage,
  hideHeading = false,
  open,
  showAllGaps = false,
  notice,
}: {
  courseId: string;
  coverage: CoverageData | null;
  hideHeading?: boolean;
  open?: "gaps" | "evidence" | "all";
  showAllGaps?: boolean;
  notice?: string | null;
}) {
  const initialTab: CoverageTab =
    open === "evidence"
      ? "evidence"
      : open === "gaps"
        ? "unbound"
        : open === "all"
          ? "chapters"
          : (coverage?.gaps.length ?? 0) > 0
            ? "unbound"
            : "chapters";

  const [activeTab, setActiveTab] = useState<CoverageTab>(initialTab);
  const [onlyGapChapters, setOnlyGapChapters] = useState(false);
  const [unboundChapterSeed, setUnboundChapterSeed] = useState("");
  const [objGapFilter, setObjGapFilter] = useState<
    "ALL" | "UNMAPPED" | "DERIVED"
  >("ALL");
  const [objectiveOverrides, setObjectiveOverrides] = useState<
    Map<string, ContentCoverageObjectiveLink[]>
  >(() => new Map());
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const origin = useMemo(
    () => ({
      type: "course-subpage" as const,
      courseId,
      subpage: "content-coverage" as const,
    }),
    [courseId],
  );

  const objectiveMapHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/objective-map`,
    origin,
  );
  const questionMappingHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/question-mapping`,
    origin,
  );
  const profilesHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/profiles`,
    origin,
  );

  const effectiveObjectiveGaps = useMemo(() => {
    const base = coverage?.objectiveGaps ?? [];
    if (objectiveOverrides.size === 0) return base;
    return base.map((point) => ({
      ...point,
      objectiveLinks:
        objectiveOverrides.get(point.conceptId) ?? point.objectiveLinks ?? [],
    }));
  }, [coverage?.objectiveGaps, objectiveOverrides]);

  const liveObjectiveTotals = useMemo(() => {
    const baseTotals = coverage?.totals;
    if (!baseTotals) {
      return {
        mappedConceptCount: 0,
        confirmedConceptCount: 0,
        derivedLinkCount: 0,
        unmappedConceptCount: 0,
        objectiveRate: null as number | null,
      };
    }
    if (objectiveOverrides.size === 0) {
      return {
        mappedConceptCount: baseTotals.mappedConceptCount ?? 0,
        confirmedConceptCount: baseTotals.confirmedConceptCount ?? 0,
        derivedLinkCount: baseTotals.derivedLinkCount ?? 0,
        unmappedConceptCount: baseTotals.unmappedConceptCount ?? 0,
        objectiveRate: baseTotals.objectiveRate ?? null,
      };
    }
    // 根据本地刚更新的覆盖项计算实时增量
    let mappedDelta = 0;
    let derivedDelta = 0;
    for (const point of coverage?.objectiveGaps ?? []) {
      const next = objectiveOverrides.get(point.conceptId);
      if (!next) continue;
      const prev = point.objectiveLinks ?? [];
      if (prev.length === 0 && next.length > 0) mappedDelta += 1;
      if (prev.length > 0 && next.length === 0) mappedDelta -= 1;
      const prevDerived = prev.filter((l) => l.source === "DERIVED").length;
      const nextDerived = next.filter((l) => l.source === "DERIVED").length;
      derivedDelta += nextDerived - prevDerived;
    }
    const mapped = Math.max(
      0,
      (baseTotals.mappedConceptCount ?? 0) + mappedDelta,
    );
    const derived = Math.max(
      0,
      (baseTotals.derivedLinkCount ?? 0) + derivedDelta,
    );
    const total = baseTotals.conceptCount;
    return {
      mappedConceptCount: mapped,
      confirmedConceptCount: Math.max(
        0,
        (baseTotals.confirmedConceptCount ?? 0) + Math.max(0, mappedDelta),
      ),
      derivedLinkCount: derived,
      unmappedConceptCount: Math.max(0, total - mapped),
      objectiveRate: total > 0 ? Math.round((mapped / total) * 100) : null,
    };
  }, [coverage?.objectiveGaps, coverage?.totals, objectiveOverrides]);

  if (!coverage) {
    return (
      <Panel>
        <SectionHeading
          description="请稍后刷新页面重试。"
          icon={
            <ClipboardCheck
              aria-hidden="true"
              className="text-ink-soft size-5"
            />
          }
          title="内容覆盖检查"
        />
        <p role="alert" className="mt-3 text-sm text-red-700">
          内容覆盖数据暂时无法读取。
        </p>
      </Panel>
    );
  }

  const { totals, chapters, gaps, pointsWithoutEvidence } = coverage;
  const objectives = coverage.objectives ?? [];

  if (!coverage.graphVersion) {
    return (
      <Panel>
        <SectionHeading
          description="发布正式知识图谱后，这里会核查题目覆盖、课程目标映射与评分证据。"
          icon={
            <ClipboardCheck
              aria-hidden="true"
              className="text-ink-soft size-5"
            />
          }
          title="内容覆盖检查"
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-ink-soft text-sm">当前还没有正式知识图谱版本。</p>
          <Link
            className={quietLink}
            href={`/teacher/courses/${courseId}/knowledge-graph`}
          >
            前往知识图谱
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </Panel>
    );
  }

  if (totals.conceptCount === 0) {
    return (
      <Panel>
        <SectionHeading
          description={`正式图谱 v${coverage.graphVersion} 暂无知识点。`}
          icon={
            <ClipboardCheck
              aria-hidden="true"
              className="text-ink-soft size-5"
            />
          }
          title="内容覆盖检查"
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-ink-soft text-sm">
            添加知识点并发布图谱后即可查看覆盖情况。
          </p>
          <Link
            className={quietLink}
            href={`/teacher/courses/${courseId}/knowledge-graph`}
          >
            前往知识图谱
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </Panel>
    );
  }

  function applyObjectiveMapResponse(data: CourseObjectiveMap) {
    const next = new Map<string, ContentCoverageObjectiveLink[]>();
    for (const concept of data.concepts) {
      next.set(
        concept.conceptId,
        concept.links.map((link) => ({
          objectiveCode: link.objectiveCode,
          source: link.source,
          needsReview: link.needsReview,
        })),
      );
    }
    setObjectiveOverrides(next);
  }

  async function handleInlineObjectiveToggle(
    conceptId: string,
    conceptCode: string,
    objectiveCode: string,
    existing?: ContentCoverageObjectiveLink,
  ) {
    const isConfirmed = existing?.source === "MANUAL" && !existing?.needsReview;
    const action = isConfirmed ? "remove" : "confirm";
    const key = `${conceptId}:${objectiveCode}`;
    setBusyKey(key);
    setActionError(null);
    setActionNotice(null);
    const result = await requestApi<CourseObjectiveMap>(
      `/api/teacher/courses/${courseId}/objective-map`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: "set",
          conceptId,
          objectiveCode,
          action,
        }),
      },
    );
    setBusyKey(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    applyObjectiveMapResponse(result.data);
    setActionNotice(
      action === "confirm"
        ? `已确认 ${conceptCode} → ${objectiveCode}（实时同步至图谱与学生端）`
        : `已移除 ${conceptCode} → ${objectiveCode}`,
    );
  }

  async function handleConfirmAllDerived() {
    setBusyKey("confirm-all");
    setActionError(null);
    setActionNotice(null);
    const result = await requestApi<CourseObjectiveMap>(
      `/api/teacher/courses/${courseId}/objective-map`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: "confirm-derived",
          reviewVersion: coverage?.reviewVersion ?? undefined,
        }),
      },
    );
    setBusyKey(null);
    if (!result.success) {
      setActionError(result.error);
      return;
    }
    applyObjectiveMapResponse(result.data);
    setActionNotice(
      "已确认全部自动推断目标映射，已同步生效至知识图谱与学生端「按目标看掌握度」。",
    );
  }

  const missingBindings = totals.conceptCount - totals.boundConceptCount;
  const missingEvidence = totals.conceptCount - totals.evidencedConceptCount;
  const topGaps = gaps.slice(0, GAP_PREVIEW_LIMIT);
  const visibleGaps = showAllGaps ? gaps : topGaps;
  const remainingGaps = showAllGaps ? 0 : gaps.length - topGaps.length;

  const pendingObjConcepts = effectiveObjectiveGaps.filter((point) => {
    const links = point.objectiveLinks ?? [];
    const isUnmapped = links.length === 0;
    const hasDerived = links.some(
      (link) => link.source === "DERIVED" || link.needsReview,
    );
    if (objGapFilter === "UNMAPPED") return isUnmapped;
    if (objGapFilter === "DERIVED") return hasDerived;
    return isUnmapped || hasDerived;
  });

  const pendingObjCount = effectiveObjectiveGaps.filter((point) => {
    const links = point.objectiveLinks ?? [];
    return (
      links.length === 0 ||
      links.some((link) => link.source === "DERIVED" || link.needsReview)
    );
  }).length;

  const gapChapterCount = chapters.filter((chapter) => {
    const missingBind = chapter.conceptCount - chapter.boundConceptCount;
    const missingEv = chapter.boundConceptCount - chapter.evidencedConceptCount;
    const missingObj =
      objectives.length > 0 && chapter.mappedConceptCount !== undefined
        ? chapter.conceptCount - chapter.mappedConceptCount
        : 0;
    const derivedCnt = chapter.derivedConceptCount ?? 0;
    return missingBind > 0 || missingEv > 0 || missingObj > 0 || derivedCnt > 0;
  }).length;

  const visibleChapters = onlyGapChapters
    ? chapters.filter((chapter) => {
        const missingBind = chapter.conceptCount - chapter.boundConceptCount;
        const missingEv =
          chapter.boundConceptCount - chapter.evidencedConceptCount;
        const missingObj =
          objectives.length > 0 && chapter.mappedConceptCount !== undefined
            ? chapter.conceptCount - chapter.mappedConceptCount
            : 0;
        const derivedCnt = chapter.derivedConceptCount ?? 0;
        return (
          missingBind > 0 || missingEv > 0 || missingObj > 0 || derivedCnt > 0
        );
      })
    : chapters;

  const actions = (
    <div data-guide-target="coverage-actions" className="flex flex-wrap gap-2">
      <Link className={quietLink} href={objectiveMapHref}>
        <Target aria-hidden="true" className="size-3.5" />
        知识点—目标映射
      </Link>
      <Link className={quietLink} href={questionMappingHref}>
        <ListChecks aria-hidden="true" className="size-3.5" />
        批量关联题目
      </Link>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* A+A 策略：有自动推断待确认时置顶提醒并支持一键确认 */}
      {objectives.length > 0 && liveObjectiveTotals.derivedLinkCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/80 bg-amber-50/70 px-4 py-3">
          <div className="min-w-0 flex-1 text-xs leading-5 text-amber-950">
            <strong className="font-semibold">
              有 {liveObjectiveTotals.derivedLinkCount}{" "}
              条自动推断目标待确认（已随绑题与图谱实时更新）：
            </strong>
            学生端「按目标看掌握度」仅展示教师已确认映射，确认后即刻生效，且后续自动重算不会覆盖。
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleConfirmAllDerived()}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Check aria-hidden="true" className="size-3.5" />
              {busyKey === "confirm-all"
                ? "确认中…"
                : `一键确认全部推断（${liveObjectiveTotals.derivedLinkCount}）`}
            </button>
            <Link className={quietLink} href={objectiveMapHref}>
              去目标映射矩阵核对 →
            </Link>
          </div>
        </div>
      ) : null}

      <Panel>
        {hideHeading ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-ink-soft text-xs">
              按课程汇总题目覆盖、OBJ
              目标映射与评分证据，仅作备课检查提示，不作为教学考核依据。
            </p>
            {actions}
          </div>
        ) : (
          <SectionHeading
            actions={actions}
            description="按课程汇总题目覆盖、OBJ 目标映射与评分证据，仅作备课检查提示，不作为教学考核依据。"
            icon={
              <ClipboardCheck
                aria-hidden="true"
                className="text-ink-soft size-5"
              />
            }
            title="内容覆盖检查"
          />
        )}

        {notice ? (
          <p
            role="status"
            className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
          >
            {notice}
          </p>
        ) : null}
        {actionNotice ? (
          <p
            role="status"
            className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
          >
            {actionNotice}
          </p>
        ) : null}
        {actionError ? (
          <p
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {actionError}
          </p>
        ) : null}

        {/* 4 环节串联看板 */}
        <div
          data-guide-target="coverage-metrics"
          className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => setActiveTab("chapters")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "chapters"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-flex size-5 items-center justify-center rounded text-[11px] font-bold ${
                    activeTab === "chapters"
                      ? "bg-sky-700 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  1
                </span>
                正式知识点
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                {chapters.length} 章
              </span>
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {totals.conceptCount}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full w-full rounded-full bg-slate-500" />
            </div>
            <p className="text-ink-soft mt-2 text-xs">
              当前正式图谱 v{coverage.graphVersion} · 按章看全貌
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("unbound")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "unbound"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-flex size-5 items-center justify-center rounded text-[11px] font-bold ${
                    activeTab === "unbound"
                      ? "bg-sky-700 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  2
                </span>
                已绑题知识点
              </span>
              <StatusTag
                complete={missingBindings === 0}
                label={
                  missingBindings === 0
                    ? "已达标"
                    : `待补 ${missingBindings} 个`
                }
              />
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {totals.boundConceptCount}
              <span className="text-ink-soft text-base font-medium">
                /{totals.conceptCount}
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${missingBindings === 0 ? "bg-emerald-500" : "bg-sky-600"}`}
                style={{ width: `${totals.bindingRate ?? 0}%` }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs">
              覆盖 {totals.bindingRate ?? 0}% ·{" "}
              {missingBindings
                ? `共 ${missingBindings} 个未绑题`
                : "全部已绑题"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("objectives")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "objectives"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-flex size-5 items-center justify-center rounded text-[11px] font-bold ${
                    activeTab === "objectives"
                      ? "bg-sky-700 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  3
                </span>
                目标 (OBJ) 映射
              </span>
              {objectives.length > 0 ? (
                <StatusTag
                  complete={pendingObjCount === 0}
                  label={
                    pendingObjCount === 0
                      ? "已全部确认"
                      : `待处理 ${pendingObjCount} 个`
                  }
                />
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  无大纲目标
                </span>
              )}
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {liveObjectiveTotals.mappedConceptCount}
              <span className="text-ink-soft text-base font-medium">
                /{totals.conceptCount}
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${pendingObjCount === 0 && objectives.length > 0 ? "bg-emerald-500" : "bg-violet-600"}`}
                style={{ width: `${liveObjectiveTotals.objectiveRate ?? 0}%` }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs">
              {objectives.length > 0
                ? `覆盖 ${liveObjectiveTotals.objectiveRate ?? 0}% · 待确认 ${liveObjectiveTotals.derivedLinkCount} · 未映射 ${liveObjectiveTotals.unmappedConceptCount}`
                : "请先在大纲中发布课程目标"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("evidence")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "evidence"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span className="flex items-center gap-1.5">
                <span
                  className={`inline-flex size-5 items-center justify-center rounded text-[11px] font-bold ${
                    activeTab === "evidence"
                      ? "bg-sky-700 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  4
                </span>
                有评分证据的知识点
              </span>
              <StatusTag
                complete={missingEvidence === 0}
                label={
                  missingEvidence === 0
                    ? "已达标"
                    : `待补 ${missingEvidence} 个`
                }
              />
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {totals.evidencedConceptCount}
              <span className="text-ink-soft text-base font-medium">
                /{totals.conceptCount}
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-600"
                style={{ width: `${totals.evidenceRate ?? 0}%` }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs">
              覆盖 {totals.evidenceRate ?? 0}% · 任一学生已有有效评分
            </p>
          </button>
        </div>

        <p className="border-line bg-muted/40 text-ink-soft mt-3 flex gap-2 rounded-lg border px-3 py-2 text-xs leading-5">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            「有评分证据」指该知识点至少有一名学生在最新掌握度中留下有效评分，
            <strong className="text-ink-body font-medium">
              不代表全班均已练习
            </strong>
            。按学生核对证据请到
            <Link
              className="text-sky-800 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
              href={profilesHref}
            >
              课程画像
            </Link>
            。
          </span>
        </p>

        {/* 4-Tab 诊断工作台 */}
        <div className="border-line mt-4 flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
          <div className="flex flex-wrap gap-1.5" role="tablist">
            {(
              [
                {
                  id: "chapters",
                  label: "按章节覆盖总览",
                  count: `${chapters.length} 章`,
                },
                {
                  id: "unbound",
                  label: "未绑题知识点",
                  count: String(gaps.length),
                },
                {
                  id: "objectives",
                  label: "目标 (OBJ) 映射检查",
                  count: String(pendingObjCount),
                },
                {
                  id: "evidence",
                  label: "已绑题但暂无评分证据",
                  count: String(pointsWithoutEvidence.length),
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {tab.label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    activeTab === tab.id
                      ? "bg-sky-700 text-white"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
          <span className="text-ink-soft text-xs">
            点击上方任意环节指标卡可快速切换视图
          </span>
        </div>

        {/* Tab 1: 按章节覆盖总览（4列去重设计，彻底消除三排重复进度条） */}
        {activeTab === "chapters" ? (
          <div className="mt-3">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-ink-soft text-xs">
                「评分证据」是「题目覆盖」的子集，仅当某章存在已绑题但尚无学生作答时才高亮差异；OBJ
                列直接展示本章支撑的课程目标。
              </p>
              {gapChapterCount > 0 ? (
                <label className="text-ink-body inline-flex cursor-pointer items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={onlyGapChapters}
                    onChange={(event) =>
                      setOnlyGapChapters(event.target.checked)
                    }
                    className="size-3.5 accent-sky-700"
                  />
                  仅看有缺口的章节（{gapChapterCount} 章）
                </label>
              ) : null}
            </div>
            {visibleChapters.length === 0 ? (
              <p className="text-ink-soft py-6 text-center text-sm">
                当前所有章节内容均已完整覆盖。
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="w-[28%] px-3 py-2.5 font-semibold">
                        章节
                      </th>
                      <th className="w-[26%] px-3 py-2.5 font-semibold">
                        题目覆盖与作答状态
                      </th>
                      <th className="w-[28%] px-3 py-2.5 font-semibold">
                        支撑课程目标 (OBJ)
                      </th>
                      <th className="w-[18%] px-3 py-2.5 text-right font-semibold">
                        检查结果 / 操作
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleChapters.map((chapter) => {
                      const title = chapterDisplayTitle(chapter);
                      const bindPct =
                        chapter.conceptCount > 0
                          ? Math.round(
                              (chapter.boundConceptCount /
                                chapter.conceptCount) *
                                100,
                            )
                          : 0;
                      const missingBind =
                        chapter.conceptCount - chapter.boundConceptCount;
                      const missingEv =
                        chapter.boundConceptCount -
                        chapter.evidencedConceptCount;
                      const mappedCount = chapter.mappedConceptCount ?? 0;
                      const missingObj =
                        objectives.length > 0
                          ? chapter.conceptCount - mappedCount
                          : 0;
                      const derivedCount = chapter.derivedConceptCount ?? 0;
                      const coveredCodes = chapter.coveredObjectiveCodes ?? [];

                      const gapParts: string[] = [];
                      if (missingBind > 0)
                        gapParts.push(`缺 ${missingBind} 题`);
                      if (missingObj > 0)
                        gapParts.push(`缺 ${missingObj} 目标`);
                      if (derivedCount > 0)
                        gapParts.push(`${derivedCount} 待确认`);
                      if (missingEv > 0) gapParts.push(`${missingEv} 无作答`);

                      return (
                        <tr key={chapter.key} className="hover:bg-slate-50/70">
                          <td className="px-3 py-3">
                            <p className="font-semibold [overflow-wrap:anywhere] text-slate-900">
                              {title}
                            </p>
                            <p className="text-ink-soft mt-0.5 text-[11px]">
                              {chapter.conceptCount} 个正式知识点
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-2">
                              <div
                                aria-label={`${title}绑题覆盖率 ${bindPct}%`}
                                className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100"
                                role="progressbar"
                                aria-valuenow={bindPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                              >
                                <div
                                  className={`h-full rounded-full ${
                                    missingBind === 0
                                      ? "bg-emerald-500"
                                      : "bg-amber-500"
                                  }`}
                                  style={{ width: `${bindPct}%` }}
                                />
                              </div>
                              <span className="font-semibold text-slate-900 tabular-nums">
                                {chapter.boundConceptCount}/
                                {chapter.conceptCount}
                              </span>
                            </div>
                            <p className="text-ink-soft mt-1 text-[11px]">
                              {missingEv > 0 ? (
                                <span className="font-medium text-amber-700">
                                  其中 {missingEv} 个已绑题尚无学生作答
                                </span>
                              ) : chapter.boundConceptCount === 0 ? (
                                "尚未绑定题目"
                              ) : (
                                <>
                                  {chapter.totalQuestionCount !== undefined
                                    ? `共 ${chapter.totalQuestionCount} 道题 · `
                                    : null}
                                  已绑题均有学生作答
                                </>
                              )}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            {objectives.length === 0 ? (
                              <span className="text-ink-soft text-[11px]">
                                暂无正式大纲目标
                              </span>
                            ) : (
                              <>
                                <div className="flex flex-wrap gap-1">
                                  {coveredCodes.length ? (
                                    coveredCodes.map((code) => (
                                      <span
                                        key={code}
                                        className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-800"
                                      >
                                        {code}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-[11px] text-rose-700">
                                      尚未映射到任何目标
                                    </span>
                                  )}
                                </div>
                                <p className="text-ink-soft mt-1 text-[11px]">
                                  {missingObj === 0 && derivedCount === 0 ? (
                                    <span className="text-emerald-700">
                                      全部 {chapter.conceptCount} 个已确认映射
                                    </span>
                                  ) : (
                                    <>
                                      {missingObj > 0 ? (
                                        <span className="font-medium text-rose-700">
                                          {missingObj} 个未映射
                                        </span>
                                      ) : null}
                                      {missingObj > 0 && derivedCount > 0
                                        ? " · "
                                        : null}
                                      {derivedCount > 0 ? (
                                        <span className="font-medium text-amber-700">
                                          {derivedCount} 个待确认
                                        </span>
                                      ) : null}
                                    </>
                                  )}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {gapParts.length === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                                <CheckCircle2
                                  aria-hidden="true"
                                  className="size-3"
                                />
                                本章完整
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (missingBind > 0) {
                                    setUnboundChapterSeed(title);
                                    setActiveTab("unbound");
                                  } else if (
                                    missingObj > 0 ||
                                    derivedCount > 0
                                  ) {
                                    setActiveTab("objectives");
                                  } else {
                                    setActiveTab("evidence");
                                  }
                                }}
                                className="border-line bg-card text-ink-body hover:bg-muted inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium"
                              >
                                处理（{gapParts.join(" / ")}）→
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {/* Tab 2: 未绑题知识点 */}
        {activeTab === "unbound" ? (
          <div data-guide-target="coverage-gaps" className="mt-3">
            {topGaps.length ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-ink text-sm font-medium">
                    尚未绑定题目的知识点
                    <span className="text-ink-soft ml-1 font-normal">
                      （{gaps.length} 个）
                    </span>
                  </h3>
                  <p className="text-ink-soft text-xs">
                    可为知识点创建题目，也可通过「批量关联题目」补充已有题目。
                  </p>
                </div>
                <CoveragePointList
                  key={`unbound-${unboundChapterSeed}`}
                  points={visibleGaps}
                  courseId={courseId}
                  mode="create"
                  initialChapter={unboundChapterSeed}
                />
                {!showAllGaps && remainingGaps > 0 ? (
                  <details className={disclosureClass}>
                    <summary className={summaryClass}>
                      查看其余 {remainingGaps} 个未绑题知识点
                    </summary>
                    <CoveragePointList
                      points={gaps.slice(topGaps.length)}
                      courseId={courseId}
                      mode="create"
                    />
                  </details>
                ) : null}
              </>
            ) : (
              <p className="text-ink-soft py-6 text-center text-sm">
                全部知识点均已绑定有效题目。
              </p>
            )}
          </div>
        ) : null}

        {/* Tab 3: 目标 (OBJ) 映射检查 */}
        {activeTab === "objectives" ? (
          <div className="mt-3">
            {objectives.length === 0 ? (
              <p className="text-ink-soft py-6 text-center text-sm">
                当前课程尚未发布包含课程目标（OBJ）的正式教学大纲。
              </p>
            ) : pendingObjCount === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm font-medium text-emerald-800">
                  全部 {totals.conceptCount}{" "}
                  个正式知识点均已完成教师确认的目标映射。
                </p>
                <Link className={`${quietLink} mt-3`} href={objectiveMapHref}>
                  打开完整目标映射矩阵调整 →
                </Link>
              </div>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="筛选目标映射状态"
                      className="min-h-8 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900"
                      value={objGapFilter}
                      onChange={(event) =>
                        setObjGapFilter(
                          event.target.value as "ALL" | "UNMAPPED" | "DERIVED",
                        )
                      }
                    >
                      <option value="ALL">
                        全部待处理（{pendingObjCount} 个）
                      </option>
                      <option value="UNMAPPED">仅看未映射 OBJ</option>
                      <option value="DERIVED">仅看自动推断待确认</option>
                    </select>
                    <span className="text-ink-soft text-xs">
                      点击右侧 OBJ 按钮即可就地手动指定或确认，实时同步至图谱。
                    </span>
                  </div>
                  <Link className={quietLink} href={objectiveMapHref}>
                    打开章节 × OBJ 批量矩阵 →
                  </Link>
                </div>
                <ul className="divide-y divide-slate-100">
                  {pendingObjConcepts.map((point) => {
                    const links = point.objectiveLinks ?? [];
                    const linkByCode = new Map(
                      links.map((link) => [link.objectiveCode, link]),
                    );
                    const hasDerived = links.some(
                      (link) => link.source === "DERIVED" || link.needsReview,
                    );
                    return (
                      <li
                        key={point.conceptId}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-600">
                              {point.code}
                            </span>
                            <span className="font-medium text-slate-900">
                              {point.name}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                links.length === 0
                                  ? "border-rose-200 bg-rose-50 text-rose-700"
                                  : hasDerived
                                    ? "border-amber-200 bg-amber-50 text-amber-800"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-800"
                              }`}
                            >
                              {links.length === 0
                                ? "未映射 OBJ"
                                : hasDerived
                                  ? "待确认推断"
                                  : "已确认"}
                            </span>
                          </div>
                          <p className="text-ink-soft mt-0.5 text-xs">
                            {pointChapterLabel(point)} · 已绑{" "}
                            {point.questionCount} 道题
                            {links.length === 0 && point.questionCount < 2
                              ? "（少于 2 题不触发自动推断，建议手动指定）"
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {objectives.map((objective) => {
                            const existing = linkByCode.get(objective.code);
                            const isManual =
                              existing?.source === "MANUAL" &&
                              !existing.needsReview;
                            const key = `${point.conceptId}:${objective.code}`;
                            return (
                              <button
                                key={objective.code}
                                type="button"
                                disabled={busyKey !== null}
                                title={objective.title}
                                onClick={() =>
                                  void handleInlineObjectiveToggle(
                                    point.conceptId,
                                    point.code,
                                    objective.code,
                                    existing,
                                  )
                                }
                                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                                  isManual
                                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                    : existing
                                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                      : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-800"
                                }`}
                              >
                                {busyKey === key
                                  ? "…"
                                  : isManual
                                    ? `✓ ${objective.code}`
                                    : existing
                                      ? `待确认 ${objective.code}`
                                      : `+ ${objective.code}`}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        ) : null}

        {/* Tab 4: 已绑题但暂无评分证据 */}
        {activeTab === "evidence" ? (
          <div className="mt-3">
            {pointsWithoutEvidence.length ? (
              <>
                <p className="text-ink-soft text-sm">
                  可查看已绑题目，按教学进度安排作业或练习，并核对已有作答的评分情况。
                </p>
                <CoveragePointList
                  points={pointsWithoutEvidence}
                  courseId={courseId}
                  mode="view"
                />
              </>
            ) : (
              <p className="text-ink-soft py-6 text-center text-sm">
                当前没有已绑题但缺少评分证据的知识点。
              </p>
            )}
          </div>
        ) : null}

        {/* 统计口径折叠说明 */}
        <details className={disclosureClass}>
          <summary className={summaryClass}>统计口径与数据链路说明</summary>
          <dl className="text-ink-soft mt-2 space-y-2 pb-1 text-xs leading-6">
            <div>
              <dt className="text-ink-body font-medium">1. 正式知识点</dt>
              <dd>
                以当前正式发布的课程图谱为准。各项覆盖率均以正式图谱中的知识点总数为分母。
              </dd>
            </div>
            <div>
              <dt className="text-ink-body font-medium">2. 已绑题知识点</dt>
              <dd>
                至少绑定一道启用、未删除且属于本课程题库分类的有效题目。完成绑定后即计入覆盖，题目是否已布置单独判断。
              </dd>
            </div>
            <div>
              <dt className="text-ink-body font-medium">3. 目标 (OBJ) 映射</dt>
              <dd>
                绑题、修改题目目标或发布新图谱时系统自动刷新推断候选（≥2
                题且占比
                ≥50%），绝不覆盖教师已确认或手动指定的映射；仅教师已确认映射用于学生端「按目标看掌握度」，课程目标达成度仍由考核方案分项权重确定性计算。
              </dd>
            </div>
            <div>
              <dt className="text-ink-body font-medium">
                4. 有评分证据的知识点
              </dt>
              <dd>
                任一学生在本课程的最新掌握度记录中已有该知识点的有效评分证据。评分证据随作答评分及掌握度更新，用于衡量覆盖范围，学生个人的掌握情况请查看课程画像。
              </dd>
            </div>
          </dl>
        </details>
      </Panel>
    </div>
  );
}
