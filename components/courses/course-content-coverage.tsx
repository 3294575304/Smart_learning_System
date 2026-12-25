"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Download,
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

const GAP_PREVIEW_LIMIT = 8;

type CoverageTab =
  | "chapters"
  | "unbound"
  | "objectives"
  | "evidence"
  | "scheme";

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
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [selectedClassroomId, setSelectedClassroomId] = useState(
    () => coverage?.classroomEvidence?.[0]?.classroomId ?? "",
  );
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
    // 根据本地刚更新的覆盖项计算实时增量（含 DERIVED -> MANUAL 正式确认变化）
    let mappedDelta = 0;
    let confirmedDelta = 0;
    let derivedDelta = 0;
    for (const point of coverage?.objectiveGaps ?? []) {
      const next = objectiveOverrides.get(point.conceptId);
      if (!next) continue;
      const prev = point.objectiveLinks ?? [];
      if (prev.length === 0 && next.length > 0) mappedDelta += 1;
      if (prev.length > 0 && next.length === 0) mappedDelta -= 1;
      const prevConfirmed = prev.some(
        (l) => l.source === "MANUAL" && !l.needsReview,
      );
      const nextConfirmed = next.some(
        (l) => l.source === "MANUAL" && !l.needsReview,
      );
      if (!prevConfirmed && nextConfirmed) confirmedDelta += 1;
      if (prevConfirmed && !nextConfirmed) confirmedDelta -= 1;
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
        (baseTotals.confirmedConceptCount ?? 0) + confirmedDelta,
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
  const classroomEvidence = coverage.classroomEvidence ?? [];
  const assessmentConsistency = coverage.assessmentConsistency ?? {
    schemeVersion: null,
    totalWeightPercent: 0,
    readyCount: 0,
    totalCount: 0,
    items: [],
  };
  const activeClassroomEvidence =
    classroomEvidence.find((c) => c.classroomId === selectedClassroomId) ??
    classroomEvidence[0] ??
    null;
  const assessmentWarnCount = Math.max(
    0,
    assessmentConsistency.totalCount - assessmentConsistency.readyCount,
  );
  const confirmedObjectiveRate =
    totals.conceptCount > 0 && objectives.length > 0
      ? Math.round(
          (liveObjectiveTotals.confirmedConceptCount / totals.conceptCount) *
            100,
        )
      : null;
  const maxChapterQuestionCount = Math.max(
    1,
    ...chapters.map((ch) => ch.totalQuestionCount ?? 0),
  );
  const topQuestionChapter = [...chapters].sort(
    (a, b) => (b.totalQuestionCount ?? 0) - (a.totalQuestionCount ?? 0),
  )[0];
  const totalChapterQuestionRefs = chapters.reduce(
    (sum, ch) => sum + (ch.totalQuestionCount ?? 0),
    0,
  );
  const topChapterShare =
    topQuestionChapter && totalChapterQuestionRefs > 0
      ? Math.round(
          ((topQuestionChapter.totalQuestionCount ?? 0) /
            totalChapterQuestionRefs) *
            100,
        )
      : 0;
  const zeroQuestionChapters =
    totals.zeroQuestionChapterCount ??
    chapters.filter((ch) => (ch.totalQuestionCount ?? 0) === 0).length;
  const gradebookHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/gradebook`,
    origin,
  );
  const schemeHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/assessment-scheme`,
    origin,
  );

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
            href={withTeacherReturnOrigin(
              `/teacher/courses/${courseId}/knowledge-graph`,
              {
                type: "course-subpage",
                courseId,
                subpage: "content-coverage",
              },
            )}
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
            href={withTeacherReturnOrigin(
              `/teacher/courses/${courseId}/knowledge-graph`,
              {
                type: "course-subpage",
                courseId,
                subpage: "content-coverage",
              },
            )}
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

  function handleExportReport() {
    if (!coverage) return;
    const today = new Date().toISOString().slice(0, 10);
    const lines: string[] = [
      `# ${coverage.course.name} · 内容覆盖诊断报告`,
      ``,
      `- 导出日期：${today}`,
      `- 正式知识图谱版本：v${coverage.graphVersion ?? "-"}`,
      `- 知识点基础覆盖率：${totals.bindingRate ?? 0}%（${totals.boundConceptCount}/${totals.conceptCount}）`,
      `- 题量充足率（≥3题）：${totals.sufficientRate ?? 0}%（${totals.sufficientConceptCount ?? 0}/${totals.conceptCount}）`,
      `- OBJ 正式确认覆盖率：${confirmedObjectiveRate ?? 0}%（已确认 ${liveObjectiveTotals.confirmedConceptCount} · AI 推断待审 ${liveObjectiveTotals.derivedLinkCount} · 未映射 ${liveObjectiveTotals.unmappedConceptCount}）`,
      `- 学生评分证据覆盖：${totals.evidenceRate ?? 0}%（${totals.evidencedConceptCount}/${totals.conceptCount}）`,
      ``,
      `## 一、各章节覆盖与题量分布`,
      ``,
      `| 章节 | 覆盖知识点 | 覆盖率 | 关联题数 | 支撑 OBJ |`,
      `|---|---:|---:|---:|---|`,
      ...chapters.map((ch) => {
        const pct =
          ch.conceptCount > 0
            ? Math.round((ch.boundConceptCount / ch.conceptCount) * 100)
            : 0;
        const objs = (ch.coveredObjectiveCodes ?? []).join("、") || "—";
        return `| ${chapterDisplayTitle(ch)} | ${ch.boundConceptCount}/${ch.conceptCount} | ${pct}% | ${ch.totalQuestionCount ?? 0} | ${objs} |`;
      }),
      ``,
      `## 二、尚未绑定题目的知识点（${gaps.length} 个）`,
      ``,
      ...(gaps.length
        ? gaps.map(
            (g) => `- [${g.code}] ${g.name}（${pointChapterLabel(g)}）`,
          )
        : ["- 全部知识点均已绑定题目。"]),
    ];
    if (assessmentConsistency.items.length > 0) {
      lines.push(
        ``,
        `## 三、考核方案一致性检查（v${assessmentConsistency.schemeVersion}，权重合计 ${assessmentConsistency.totalWeightPercent}%）`,
        ``,
        `| 考核项目 | 权重 | 来源模式 | 诊断状态 | 说明 |`,
        `|---|---:|---|---|---|`,
        ...assessmentConsistency.items.map(
          (item) =>
            `| ${item.name} | ${item.weightPercent}% | ${item.sourceLabel} | ${item.statusLabel} | ${item.detail} |`,
        ),
      );
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${coverage.course.name}-内容覆盖诊断报告-${today}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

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
      <button
        className={quietLink}
        onClick={handleExportReport}
        type="button"
      >
        <Download aria-hidden="true" className="size-3.5" />
        导出报告
      </button>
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
        {hideHeading ? null : (
          <SectionHeading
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

        {/* 4 维诊断看板（P0 升级：基础覆盖/题量充足 + OBJ 正式确认 + 学生评分覆盖 + 考核方案一致性） */}
        <div
          data-guide-target="coverage-metrics"
          className={`${hideHeading ? "" : "mt-4"} grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4`}
        >
          <button
            type="button"
            onClick={() => setActiveTab("unbound")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "unbound" || activeTab === "chapters"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>知识点覆盖 / 题量充足</span>
              <StatusTag
                complete={missingBindings === 0}
                label={
                  missingBindings === 0
                    ? "已全覆盖"
                    : `缺题 ${missingBindings} 个`
                }
              />
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {totals.bindingRate ?? 0}%
              <span className="text-ink-soft ml-1.5 text-sm font-medium">
                ({totals.boundConceptCount}/{totals.conceptCount})
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${missingBindings === 0 ? "bg-emerald-500" : "bg-sky-600"}`}
                style={{ width: `${totals.bindingRate ?? 0}%` }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs tabular-nums">
              题量充足（≥3题）：{totals.sufficientConceptCount ?? 0} 个（
              {totals.sufficientRate ?? 0}%）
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
              <span>OBJ 正式确认覆盖率</span>
              {objectives.length > 0 ? (
                <StatusTag
                  complete={pendingObjCount === 0}
                  label={
                    pendingObjCount === 0
                      ? "已全部确认"
                      : `待审 ${liveObjectiveTotals.derivedLinkCount} 条`
                  }
                />
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  无大纲目标
                </span>
              )}
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {objectives.length > 0 ? `${confirmedObjectiveRate ?? 0}%` : "—"}
              <span className="text-ink-soft ml-1.5 text-sm font-medium">
                ({liveObjectiveTotals.confirmedConceptCount}/
                {totals.conceptCount})
              </span>
            </p>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-emerald-500"
                style={{ width: `${confirmedObjectiveRate ?? 0}%` }}
              />
              <div
                className="h-full bg-amber-400"
                style={{
                  width: `${Math.max(0, (liveObjectiveTotals.objectiveRate ?? 0) - (confirmedObjectiveRate ?? 0))}%`,
                }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs tabular-nums">
              {objectives.length > 0
                ? `已确认 ${liveObjectiveTotals.confirmedConceptCount} · AI 推断 ${liveObjectiveTotals.derivedLinkCount} · 未映射 ${liveObjectiveTotals.unmappedConceptCount}`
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
              <span>学生评分覆盖</span>
              <StatusTag
                complete={missingEvidence === 0}
                label={
                  missingEvidence === 0
                    ? "已达标"
                    : `${totals.evidencedConceptCount}/${totals.conceptCount} 有效`
                }
              />
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {totals.evidenceRate ?? 0}%
              {activeClassroomEvidence ? (
                <span className="text-ink-soft ml-1.5 text-xs font-medium">
                  ({activeClassroomEvidence.classroomName} ·{" "}
                  {activeClassroomEvidence.studentCount}人)
                </span>
              ) : null}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-600"
                style={{ width: `${totals.evidenceRate ?? 0}%` }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs tabular-nums">
              {activeClassroomEvidence
                ? `覆盖 ≥50% 学生的知识点：${activeClassroomEvidence.highCoverageConceptCount} 个`
                : "任一学生已有有效评分证据"}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("scheme")}
            className={`rounded-xl border p-4 text-left transition-all ${
              activeTab === "scheme"
                ? "border-sky-600 bg-sky-50/40 ring-2 ring-sky-600/15"
                : "border-line bg-card hover:border-sky-300"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
              <span>考核方案一致性</span>
              {assessmentConsistency.totalCount > 0 ? (
                <StatusTag
                  complete={assessmentWarnCount === 0}
                  label={
                    assessmentWarnCount === 0
                      ? "来源齐全"
                      : `${assessmentWarnCount} 项待核对`
                  }
                />
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  未发布方案
                </span>
              )}
            </div>
            <p className="text-ink mt-2 text-2xl font-bold tabular-nums">
              {assessmentConsistency.totalCount > 0
                ? `${assessmentConsistency.readyCount} / ${assessmentConsistency.totalCount}`
                : "—"}
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${assessmentWarnCount === 0 && assessmentConsistency.totalCount > 0 ? "bg-emerald-500" : "bg-amber-500"}`}
                style={{
                  width: `${
                    assessmentConsistency.totalCount > 0
                      ? Math.round(
                          (assessmentConsistency.readyCount /
                            assessmentConsistency.totalCount) *
                            100,
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
            <p className="text-ink-soft mt-2 text-xs tabular-nums">
              {assessmentConsistency.totalCount > 0
                ? `权重合计 ${assessmentConsistency.totalWeightPercent}% · 支持人工录入豁免`
                : "发布正式考核方案后自动核查"}
            </p>
          </button>
        </div>

        {/* 优先处理诊断项（轻量单卡收敛） */}
        {gaps.length > 0 ||
        liveObjectiveTotals.derivedLinkCount > 0 ||
        zeroQuestionChapters > 0 ||
        assessmentWarnCount > 0 ? (
          <div className="mt-4 rounded-xl border border-amber-200/70 bg-amber-50/40 px-4 py-2.5">
            <div className="divide-y divide-amber-200/50 text-xs">
              {gaps.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <AlertTriangle
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-amber-600"
                    />
                    <strong className="font-semibold text-slate-900">
                      {gaps.length} 个知识点尚未绑定题目
                    </strong>
                    {zeroQuestionChapters > 0
                      ? `（含 ${zeroQuestionChapters} 个零题章节）`
                      : ""}
                  </span>
                  <button
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-sky-700 px-2.5 text-xs font-semibold text-white hover:bg-sky-800"
                    onClick={() => setActiveTab("unbound")}
                    type="button"
                  >
                    去补题 →
                  </button>
                </div>
              ) : null}
              {liveObjectiveTotals.derivedLinkCount > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                  <span className="text-slate-700">
                    <strong className="font-semibold text-slate-900">
                      {liveObjectiveTotals.derivedLinkCount} 条 AI 推断 OBJ
                      映射待确认
                    </strong>
                    （当前正式确认率 {confirmedObjectiveRate ?? 0}%）
                  </span>
                  <button
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                    onClick={() => setActiveTab("objectives")}
                    type="button"
                  >
                    去审核推断 →
                  </button>
                </div>
              ) : null}
              {topQuestionChapter && topChapterShare >= 50 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                  <span className="text-slate-700">
                    <strong className="font-semibold text-slate-900">
                      「{chapterDisplayTitle(topQuestionChapter)}」题量占比达{" "}
                      {topChapterShare}%（
                      {topQuestionChapter.totalQuestionCount ?? 0} 题）
                    </strong>
                    ，建议均衡补充其余章节
                  </span>
                  <button
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                    onClick={() => setActiveTab("chapters")}
                    type="button"
                  >
                    查看章节分布
                  </button>
                </div>
              ) : null}
              {assessmentWarnCount > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0">
                  <span className="text-slate-700">
                    <strong className="font-semibold text-slate-900">
                      考核方案中有 {assessmentWarnCount} 项数据来源待核对
                    </strong>
                    （人工录入项仅核对成绩录入完整度）
                  </span>
                  <button
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                    onClick={() => setActiveTab("scheme")}
                    type="button"
                  >
                    核对考核方案 →
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* 5-Tab 诊断工作台 + 右侧快捷入口 */}
        <div className="border-line mt-5 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <div className="flex flex-wrap gap-1.5" role="tablist">
            {(
              [
                {
                  id: "chapters",
                  label: "章节覆盖与分布",
                  count: `${chapters.length} 章`,
                },
                {
                  id: "unbound",
                  label: "未绑题知识点",
                  count: String(gaps.length),
                },
                {
                  id: "objectives",
                  label: "OBJ 映射确认",
                  count: String(pendingObjCount),
                },
                {
                  id: "evidence",
                  label: "学生评分覆盖",
                  count: String(pointsWithoutEvidence.length),
                },
                {
                  id: "scheme",
                  label: "考核方案一致性",
                  count:
                    assessmentConsistency.totalCount > 0
                      ? `${assessmentConsistency.readyCount}/${assessmentConsistency.totalCount}`
                      : "0",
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
          {actions}
        </div>

        {/* Tab 1: 按章节覆盖总览（含覆盖率与题量分布双可视化图 + 章节明细表） */}
        {activeTab === "chapters" ? (
          <div className="mt-3 space-y-4">
            {chapters.length > 0 ? (
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        各章节知识点覆盖率
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        点击缺题章节直达补题
                      </p>
                    </div>
                    {zeroQuestionChapters > 0 ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                        {zeroQuestionChapters} 章为 0%
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        全章节有题
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {chapters.map((chapter) => {
                      const title = chapterDisplayTitle(chapter);
                      const pct =
                        chapter.conceptCount > 0
                          ? Math.round(
                              (chapter.boundConceptCount /
                                chapter.conceptCount) *
                                100,
                            )
                          : 0;
                      const hasGap =
                        chapter.boundConceptCount < chapter.conceptCount;
                      return (
                        <button
                          key={`cov-${chapter.key}`}
                          type="button"
                          onClick={() => {
                            if (hasGap) {
                              setUnboundChapterSeed(title);
                              setActiveTab("unbound");
                            }
                          }}
                          title={
                            hasGap
                              ? `点击前往「${title}」未绑题知识点补题`
                              : `${title}已全覆盖`
                          }
                          className={`grid w-full grid-cols-[minmax(0,130px)_1fr_46px] items-center gap-2.5 rounded-lg px-2 py-1 text-left text-xs transition-colors ${
                            hasGap
                              ? "cursor-pointer hover:bg-sky-50/80"
                              : "cursor-default"
                          }`}
                        >
                          <span className="truncate text-slate-700">
                            {title}
                          </span>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                pct >= 80
                                  ? "bg-emerald-500"
                                  : pct >= 40
                                    ? "bg-amber-500"
                                    : "bg-rose-500"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span
                            className={`text-right font-semibold tabular-nums ${
                              pct === 0 ? "text-rose-700" : "text-slate-700"
                            }`}
                          >
                            {pct}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">
                        各章节关联题量分布
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        点击有题章节直达题目关联查看，零题章节直达补题
                      </p>
                    </div>
                    {topChapterShare >= 50 ? (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                        分布失衡
                      </span>
                    ) : (
                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                        共 {totals.totalBoundQuestionCount ?? 0} 题
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {chapters.map((chapter) => {
                      const title = chapterDisplayTitle(chapter);
                      const qCount = chapter.totalQuestionCount ?? 0;
                      const barPct =
                        qCount > 0
                          ? Math.max(
                              4,
                              Math.round(
                                (qCount / maxChapterQuestionCount) * 100,
                              ),
                            )
                          : 0;
                      const rowClass =
                        "grid w-full grid-cols-[minmax(0,130px)_1fr_52px] items-center gap-2.5 rounded-lg px-2 py-1 text-left text-xs transition-colors hover:bg-sky-50/80";
                      if (qCount > 0) {
                        return (
                          <Link
                            key={`qty-${chapter.key}`}
                            href={withTeacherReturnOrigin(
                              `/teacher/courses/${courseId}/question-mapping?chapter=${encodeURIComponent(chapter.key)}&bound=1`,
                              origin,
                            )}
                            title={`点击查看「${title}」已关联的 ${qCount} 道题目`}
                            className={rowClass}
                          >
                            <span className="truncate text-slate-700">
                              {title}
                            </span>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-sky-600 transition-all duration-300"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span className="text-right font-semibold tabular-nums text-slate-700">
                              {qCount} 题
                            </span>
                          </Link>
                        );
                      }
                      return (
                        <button
                          key={`qty-${chapter.key}`}
                          type="button"
                          onClick={() => {
                            setUnboundChapterSeed(title);
                            setActiveTab("unbound");
                          }}
                          title={`点击为「${title}」补充题目`}
                          className={`${rowClass} cursor-pointer`}
                        >
                          <span className="truncate text-slate-700">
                            {title}
                          </span>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100" />
                          <span className="text-right font-semibold tabular-nums text-rose-700">
                            0 题
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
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
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {chapter.boundConceptCount > 0 ? (
                                <Link
                                  className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-sky-300 hover:text-sky-700"
                                  href={withTeacherReturnOrigin(
                                    `/teacher/courses/${courseId}/question-mapping?chapter=${encodeURIComponent(chapter.key)}&bound=1`,
                                    origin,
                                  )}
                                >
                                  查题
                                </Link>
                              ) : null}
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
                            </div>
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
            {gaps.length ? (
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
                  points={gaps}
                  courseId={courseId}
                  mode="create"
                  initialChapter={unboundChapterSeed}
                  pageSize={showAllGaps ? 0 : GAP_PREVIEW_LIMIT}
                />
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

        {/* Tab 4: 学生评分覆盖与暂无评分证据 */}
        {activeTab === "evidence" ? (
          <div className="mt-3 space-y-4">
            {classroomEvidence.length > 0 && activeClassroomEvidence ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      按教学班查看学生评分覆盖率
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      区分「任一学生有分」与「全班实际评分覆盖比例」，避免 1
                      人作答即误判为充分覆盖。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {classroomEvidence.length > 1 ? (
                      <select
                        aria-label="选择教学班"
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                        onChange={(event) =>
                          setSelectedClassroomId(event.target.value)
                        }
                        value={activeClassroomEvidence.classroomId}
                      >
                        {classroomEvidence.map((cls) => (
                          <option key={cls.classroomId} value={cls.classroomId}>
                            {cls.classroomName}（{cls.studentCount} 人）
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                        {activeClassroomEvidence.classroomName} ·{" "}
                        {activeClassroomEvidence.studentCount} 人
                      </span>
                    )}
                    <Link className={quietLink} href={profilesHref}>
                      查看课程画像 →
                    </Link>
                  </div>
                </div>

                {activeClassroomEvidence.points.length > 0 ? (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 text-left text-[11px] font-semibold text-slate-500">
                          <th className="px-3 py-2">知识点</th>
                          <th className="px-3 py-2">有效评分学生</th>
                          <th className="px-3 py-2">学生覆盖率</th>
                          <th className="px-3 py-2">绑定题数</th>
                          <th className="px-3 py-2">充分度判断</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeClassroomEvidence.points
                          .slice(0, 20)
                          .map((point) => (
                            <tr
                              key={point.conceptId}
                              className="hover:bg-slate-50/70"
                            >
                              <td className="px-3 py-2.5">
                                <span className="font-medium text-slate-900">
                                  {point.name}
                                </span>
                                <span className="ml-1.5 text-[11px] text-slate-400">
                                  {point.chapterTitle}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-slate-700">
                                {point.scoredStudentCount} /{" "}
                                {activeClassroomEvidence.studentCount} 人
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                    <div
                                      className={`h-full rounded-full ${
                                        point.tier === "SUFFICIENT"
                                          ? "bg-emerald-500"
                                          : point.tier === "LOW"
                                            ? "bg-amber-500"
                                            : "bg-rose-500"
                                      }`}
                                      style={{
                                        width: `${Math.min(100, point.studentCoverageRate)}%`,
                                      }}
                                    />
                                  </div>
                                  <span className="font-semibold tabular-nums text-slate-900">
                                    {point.studentCoverageRate}%
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-slate-600">
                                {point.questionCount} 题
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    point.tier === "SUFFICIENT"
                                      ? "bg-emerald-50 text-emerald-700"
                                      : point.tier === "LOW"
                                        ? "bg-amber-50 text-amber-700"
                                        : point.tier === "SPARSE"
                                          ? "bg-rose-50 text-rose-700"
                                          : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {point.tier === "SUFFICIENT"
                                    ? "证据充分"
                                    : point.tier === "LOW"
                                      ? "覆盖偏低"
                                      : point.tier === "SPARSE"
                                        ? "样本极少"
                                        : "暂无评分"}
                                </span>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 py-4 text-center text-xs text-slate-500">
                    本班当前尚未产生已绑题知识点的学生评分记录。
                  </p>
                )}
              </div>
            ) : null}

            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                已绑题但暂无评分证据的知识点（{pointsWithoutEvidence.length}{" "}
                个）
              </h3>
              {pointsWithoutEvidence.length ? (
                <>
                  <p className="text-ink-soft mt-1 text-xs">
                    可查看已绑题目，按教学进度安排作业或练习，并核对已有作答的评分情况。
                  </p>
                  <CoveragePointList
                    points={pointsWithoutEvidence}
                    courseId={courseId}
                    mode="view"
                    pageSize={showAllGaps ? 0 : GAP_PREVIEW_LIMIT}
                  />
                </>
              ) : (
                <p className="text-ink-soft py-5 text-center text-sm">
                  当前没有已绑题但缺少评分证据的知识点。
                </p>
              )}
            </div>
          </div>
        ) : null}

        {/* Tab 5: 考核方案一致性检查 */}
        {activeTab === "scheme" ? (
          <div className="mt-3 space-y-3">
            {assessmentConsistency.totalCount === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center">
                <p className="text-sm font-medium text-slate-700">
                  当前课程尚未发布正式考核方案，暂无法执行来源一致性检查。
                </p>
                <Link className={`${quietLink} mt-3`} href={schemeHref}>
                  前往配置考核方案 →
                </Link>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-2.5 text-xs text-sky-950">
                  <span>
                    已发布考核方案 v{assessmentConsistency.schemeVersion} ·
                    权重合计{" "}
                    <strong>{assessmentConsistency.totalWeightPercent}%</strong>
                    。配置为「人工录入 / 表格导入」的考核项仅检查成绩录入完整度，不要求绑定平台题目。
                  </span>
                  <div className="flex items-center gap-2">
                    <Link className={quietLink} href={schemeHref}>
                      考核方案设置
                    </Link>
                    <Link className={quietLink} href={gradebookHref}>
                      查看形成性数据 →
                    </Link>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-left text-[11px] font-semibold text-slate-500">
                        <th className="px-3.5 py-2.5">考核项目</th>
                        <th className="px-3.5 py-2.5">权重</th>
                        <th className="px-3.5 py-2.5">数据来源模式</th>
                        <th className="px-3.5 py-2.5">一致性诊断</th>
                        <th className="px-3.5 py-2.5">核查明细</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {assessmentConsistency.items.map((item) => (
                        <tr
                          key={item.componentId}
                          className="hover:bg-slate-50/70"
                        >
                          <td className="px-3.5 py-3 font-semibold text-slate-900">
                            {item.name}
                          </td>
                          <td className="px-3.5 py-3 font-semibold tabular-nums text-slate-700">
                            {item.weightPercent}%
                          </td>
                          <td className="px-3.5 py-3 text-slate-600">
                            {item.sourceLabel}
                          </td>
                          <td className="px-3.5 py-3">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                item.status === "OK"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : item.status === "MANUAL_OK"
                                    ? "bg-sky-50 text-sky-700"
                                    : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {item.statusLabel}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 text-slate-600">
                            {item.detail}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* 统计口径折叠说明与轻量化注脚 */}
        <div className="border-line mt-5 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              仅作备课检查提示，不作为教学考核依据；「有评分证据」不代表全班均已练习，按学生核对请看
              <Link
                className="ml-1 text-sky-700 underline underline-offset-2"
                href={profilesHref}
              >
                课程画像
              </Link>
              。
            </span>
            <button
              aria-controls="coverage-methodology-panel"
              aria-expanded={methodologyOpen}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
                methodologyOpen
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-800"
              }`}
              onClick={() => setMethodologyOpen((open) => !open)}
              type="button"
            >
              <Info aria-hidden="true" className="size-3.5" />
              统计口径与数据链路说明
              <ChevronDown
                aria-hidden="true"
                className={`size-3.5 transition-transform duration-200 ${
                  methodologyOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
          <div
            aria-hidden={!methodologyOpen}
            className={`grid transition-[grid-template-rows,opacity] duration-250 ease-out ${
              methodologyOpen
                ? "mt-3 grid-rows-[1fr] opacity-100"
                : "grid-rows-[0fr] opacity-0"
            }`}
            id="coverage-methodology-panel"
          >
            <div className="overflow-hidden">
              <dl className="grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-xs leading-5 text-slate-600 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200/70 bg-white p-3">
                  <dt className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-800">
                      1
                    </span>
                    正式知识点
                  </dt>
                  <dd className="mt-1.5 text-slate-600">
                    以当前正式发布的课程图谱为准。各项覆盖率均以正式图谱中的知识点总数为分母。
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/70 bg-white p-3">
                  <dt className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-800">
                      2
                    </span>
                    已绑题知识点
                  </dt>
                  <dd className="mt-1.5 text-slate-600">
                    至少绑定一道启用、未删除且属于本课程题库分类的有效题目。完成绑定后即计入覆盖，题目是否已布置单独判断。
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/70 bg-white p-3">
                  <dt className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-800">
                      3
                    </span>
                    目标 (OBJ) 映射
                  </dt>
                  <dd className="mt-1.5 text-slate-600">
                    绑题、修改题目目标或发布新图谱时系统自动刷新推断候选（≥2
                    题且占比
                    ≥50%），绝不覆盖教师已确认或手动指定的映射；仅教师已确认映射用于学生端「按目标看掌握度」，课程目标达成度仍由考核方案分项权重确定性计算。
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/70 bg-white p-3">
                  <dt className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <span className="inline-flex size-4.5 items-center justify-center rounded-full bg-sky-100 text-[11px] font-bold text-sky-800">
                      4
                    </span>
                    有评分证据的知识点
                  </dt>
                  <dd className="mt-1.5 text-slate-600">
                    任一学生在本课程的最新掌握度记录中已有该知识点的有效评分证据。评分证据随作答评分及掌握度更新，用于衡量覆盖范围，学生个人的掌握情况请查看课程画像。
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </Panel>
    </div>
  );
}
