"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  CheckCircle2,
  FileSearch,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import {
  shouldPollSyllabusParse,
  syllabusParseFailureMessage,
} from "@/components/courses/syllabus-parse-presenter";
import { EmptyState } from "@/components/dashboard/empty-state";
import { AutoResizeTextarea } from "@/components/ui/auto-resize-textarea";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import type {
  SyllabusParseOutput,
  SyllabusParseOutputV1,
} from "@/services/syllabus-parsing/schemas";

interface DraftView {
  id: string;
  status: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  parserVersion: string;
  errorCode: string | null;
  hasFieldSourceRefs: boolean;
  isCurrentSyllabusVersion: boolean;
  syllabus: { id: string; versionNumber: number; originalName: string };
  result: SyllabusParseOutput | SyllabusParseOutputV1 | null;
  updatedAt: string;
}

interface ReviewView {
  id: string;
  revisionNumber: number;
  structure: SyllabusParseOutput;
  updatedAt: string;
}

interface PublishedView {
  id: string;
  versionNumber: number;
  syllabusId: string;
  sourceReviewRevisionId: string;
  isFromCurrentSyllabus: boolean;
  publishedAt: string;
  syllabus: { versionNumber: number; originalName: string };
  structure: SyllabusParseOutput;
}

interface ParseState {
  current: DraftView | null;
  history: DraftView[];
  review: ReviewView | null;
  published: {
    currentPublishedStructure: PublishedView | null;
    currentPublishedSyllabusStructureId: string | null;
    sourceReviewRevisionId: string | null;
    currentReviewRevisionId: string | null;
    isCurrentReviewRevisionPublished: boolean;
    isCurrentPublishedStructureStale: boolean;
    current: PublishedView | null;
    history: PublishedView[];
  };
}

function isUnparsed(value: string | number | null | undefined): boolean {
  return value == null || (typeof value === "string" && value.trim() === "");
}

function compactPercentageInputValue(
  value: number | string | null | undefined,
): number | "" {
  if (value == null || value === "") return "";
  const normalized = Number(value);
  return Number.isFinite(normalized) ? normalized : "";
}

function objectivePendingCount(
  objective: SyllabusParseOutput["objectives"][number],
): number {
  return [
    objective.code,
    objective.title,
    objective.description,
    objective.overallAllocationRate,
  ].filter(isUnparsed).length;
}

function chapterPendingCount(
  chapter: SyllabusParseOutput["chapters"][number],
): number {
  return (
    [chapter.code, chapter.title].filter(isUnparsed).length +
    (chapter.order > 0 ? 0 : 1) +
    chapter.knowledgePoints.reduce(
      (pointTotal, point) =>
        pointTotal + [point.code, point.name].filter(isUnparsed).length,
      0,
    )
  );
}

function chaptersPendingCount(structure: SyllabusParseOutput): number {
  if (structure.chapters.length === 0) return 1;

  return (
    structure.chapters.reduce(
      (total, chapter) => total + chapterPendingCount(chapter),
      0,
    ) +
    structure.keyTopics.filter((topic) => isUnparsed(topic.name)).length +
    structure.difficultTopics.filter((topic) => isUnparsed(topic.name)).length +
    structure.prerequisites.reduce(
      (total, prerequisite) =>
        total +
        [
          prerequisite.fromKnowledgePointCode,
          prerequisite.toKnowledgePointCode,
        ].filter(isUnparsed).length,
      0,
    )
  );
}

function practiceItemPendingCount(
  item: SyllabusParseOutput["practiceItems"][number],
): number {
  return (
    [item.code, item.title, item.suggestedHours].filter(isUnparsed).length +
    (item.relatedChapterCodes.length === 0 ? 1 : 0)
  );
}

function practicePendingCount(structure: SyllabusParseOutput): number {
  return structure.practiceItems.reduce(
    (total, item) => total + practiceItemPendingCount(item),
    0,
  );
}

function assessmentItemPendingCount(
  item: SyllabusParseOutput["assessments"][number],
): number {
  return [item.code, item.name, item.type, item.weight].filter(isUnparsed)
    .length;
}

function assessmentPendingCount(structure: SyllabusParseOutput): number {
  if (structure.assessments.length === 0) return 1;

  const missingAssessmentFields = structure.assessments.reduce(
    (total, assessment) => total + assessmentItemPendingCount(assessment),
    0,
  );
  const assessmentWeightsComplete = structure.assessments.every(
    (assessment) => assessment.weight != null,
  );
  const assessmentWeightTotal = structure.assessments.reduce(
    (total, assessment) => total + (assessment.weight ?? 0),
    0,
  );
  const assessmentWeightPending =
    assessmentWeightsComplete &&
    Math.abs(assessmentWeightTotal - 100) < 0.000001
      ? 0
      : 1;

  if (structure.assessmentMethod === "FORWARD_DECOMPOSITION") {
    return missingAssessmentFields + assessmentWeightPending;
  }

  return (
    missingAssessmentFields +
    assessmentWeightPending +
    structure.assessments.reduce((pending, assessment) => {
      const rates = structure.objectives.map((objective) => {
        const mapping = structure.objectiveAssessmentMappings.find(
          (item) =>
            item.objectiveCode === objective.code &&
            item.assessmentCode === assessment.code,
        );
        return mapping?.allocationRate ?? null;
      });
      const missingRates = rates.filter((rate) => rate === null).length;
      const total = rates.reduce<number>((sum, rate) => sum + (rate ?? 0), 0);
      const incorrectTotal =
        rates.length > 0 &&
        missingRates === 0 &&
        Math.abs(total - 100) >= 0.000001;
      return pending + missingRates + (incorrectTotal ? 1 : 0);
    }, 0)
  );
}

function materialPendingCount(
  item: SyllabusParseOutput["materials"][number],
): number {
  return [item.code, item.title, item.type].filter(isUnparsed).length;
}

function materialsPendingCount(structure: SyllabusParseOutput): number {
  return structure.materials.reduce(
    (total, item) => total + materialPendingCount(item),
    0,
  );
}

function CompletionBadge({ pendingCount }: { pendingCount: number }) {
  const complete = pendingCount === 0;

  return (
    <span
      className={
        complete
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-2.5 py-1 text-xs leading-5 font-semibold text-red-900"
      }
    >
      {complete ? (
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
      <span>{complete ? "全部完成" : `${pendingCount}项待完成`}</span>
    </span>
  );
}

function PercentageTotalBadge({
  itemCount,
  label,
  total,
  complete,
  valid,
}: {
  itemCount?: number;
  label: string;
  total: number;
  complete: boolean;
  valid: boolean;
}) {
  return (
    <span
      className={
        valid
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-xs leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-2.5 py-1 text-xs leading-5 font-semibold text-red-900"
      }
    >
      {valid ? (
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
        {itemCount !== undefined ? `${itemCount}项 · ` : ""}
        {valid
          ? `${label}合计 100%`
          : complete
            ? `${label}不正确：合计 ${total}%，需 100%`
            : `${label}未填写完整：当前合计 ${total}%，需 100%`}
      </span>
    </span>
  );
}

function ParseStatusIcon({
  missing,
  optional = false,
  small = false,
}: {
  missing: boolean;
  optional?: boolean;
  small?: boolean;
}) {
  const Icon = missing ? AlertCircle : CheckCircle2;
  const label = missing ? (optional ? "选填，未填写" : "未解析") : "已解析";
  const color = missing
    ? optional
      ? "text-amber-500"
      : "text-red-600"
    : "text-emerald-600";

  return (
    <span
      aria-label={label}
      className={
        "flex shrink-0 items-center justify-center " +
        (small ? "size-5" : "size-6") +
        " " +
        color
      }
      role="img"
      title={label}
    >
      <Icon
        aria-hidden="true"
        className={small ? "size-4" : "size-5"}
        fill="currentColor"
        stroke="white"
        strokeWidth={2.5}
      />
    </span>
  );
}

function Field({
  label,
  missing,
  optional = false,
  children,
}: {
  label: string;
  missing?: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="space-y-1 text-sm">
      <span className="font-medium">
        {label}
        {!optional && <FieldRequirement />}
      </span>
      {missing === undefined ? (
        children
      ) : (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">{children}</div>
          <ParseStatusIcon missing={missing} optional={optional} />
        </div>
      )}
    </label>
  );
}

const inputClass =
  "w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none";

function materialTypeLabel(type: string): string {
  const normalized = type.trim().toUpperCase();
  const labels: Record<string, string> = {
    TEXTBOOK: "主教材",
    MAIN_TEXTBOOK: "主教材",
    REFERENCE: "参考资料",
    REFERENCE_BOOK: "参考书",
    DIGITAL: "数字资源",
    ONLINE: "在线资源",
    LAB_MANUAL: "实验指导书",
    OTHER: "其他资料",
  };
  return labels[normalized] ?? type;
}

function prepareObjectiveEditor(
  value: SyllabusParseOutput,
  original?: SyllabusParseOutput,
  autoFillOverall = false,
): SyllabusParseOutput {
  const next = structuredClone(value);
  const hasOverallRates = next.objectives.some(
    (objective) => objective.overallAllocationRate != null,
  );
  for (const objective of next.objectives) {
    if (objective.sourceObjectiveCode === undefined) {
      const match =
        original?.objectives.find(
          (candidate) => candidate.code === objective.code,
        ) ??
        original?.objectives.find(
          (candidate) =>
            objective.sourceRefs.length > 0 &&
            JSON.stringify(candidate.sourceRefs) ===
              JSON.stringify(objective.sourceRefs),
        );
      objective.sourceObjectiveCode = match?.code ?? objective.code;
    }
  }
  const normalizeNearIntegerRates = () => {
    const numericRates: number[] = [];
    for (const objective of next.objectives) {
      const rate = objective.overallAllocationRate;
      if (rate == null || !Number.isFinite(rate)) return;
      numericRates.push(rate);
    }
    if (numericRates.length === 0) return;
    const roundedRates = numericRates.map(Math.round);
    if (
      Math.abs(numericRates.reduce((sum, rate) => sum + rate, 0) - 100) >
        0.01 ||
      numericRates.some(
        (rate, index) => Math.abs(rate - roundedRates[index]!) > 0.01,
      ) ||
      roundedRates.reduce((sum, rate) => sum + rate, 0) !== 100
    ) {
      return;
    }

    next.objectives.forEach((objective, index) => {
      objective.overallAllocationRate = roundedRates[index]!;
    });
  };

  if (hasOverallRates || !autoFillOverall) {
    normalizeNearIntegerRates();
    return next;
  }
  if (
    next.assessmentMethod === "FORWARD_DECOMPOSITION" &&
    next.forwardAssessmentTable &&
    next.forwardAssessmentTable.objectiveTotals.length ===
      next.objectives.length
  ) {
    next.objectives.forEach((objective, index) => {
      objective.overallAllocationRate =
        next.forwardAssessmentTable!.objectiveTotals[index] ?? null;
    });
  } else if (
    next.assessments.length > 0 &&
    next.assessments.every((assessment) => assessment.weight != null) &&
    next.objectives.every((objective) =>
      next.assessments.every((assessment) =>
        next.objectiveAssessmentMappings.some(
          (mapping) =>
            mapping.objectiveCode === objective.code &&
            mapping.assessmentCode === assessment.code &&
            mapping.allocationRate != null,
        ),
      ),
    )
  ) {
    next.objectives.forEach((objective) => {
      objective.overallAllocationRate = next.assessments.reduce(
        (sum, assessment) =>
          sum +
          ((assessment.weight ?? 0) *
            (next.objectiveAssessmentMappings.find(
              (mapping) =>
                mapping.objectiveCode === objective.code &&
                mapping.assessmentCode === assessment.code,
            )?.allocationRate ?? 0)) /
            100,
        0,
      );
    });
  }
  normalizeNearIntegerRates();
  return next;
}

export function CourseSyllabusReviewPanel({ courseId }: { courseId: string }) {
  const router = useRouter();
  const [state, setState] = useState<ParseState | null>(null);
  const [structure, setStructure] = useState<SyllabusParseOutput | null>(null);
  const [loading, setLoading] = useState(true);
  const [noSyllabusYet, setNoSyllabusYet] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [publishedToastVersion, setPublishedToastVersion] = useState<
    number | null
  >(null);
  const [revisionToastVersion, setRevisionToastVersion] = useState<
    number | null
  >(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [syllabusNavOpen, setSyllabusNavOpen] = useState(false);
  const [highlightedReviewTarget, setHighlightedReviewTarget] = useState<
    string | null
  >(null);
  const [pendingDeleteObjective, setPendingDeleteObjective] = useState<{
    index: number;
    title: string;
  } | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      const result = await requestApi<ParseState>(
        `/api/teacher/courses/${courseId}/syllabus/parse`,
      );
      if (!silent) setLoading(false);
      if (!result.success) {
        setState(null);
        setStructure(null);
        if (result.status === 409 || result.code === "SYLLABUS_NOT_FOUND") {
          setNoSyllabusYet(true);
          setError(null);
        } else {
          setNoSyllabusYet(false);
          setError(result.error);
        }
        return null;
      }
      setNoSyllabusYet(false);
      setState(result.data);
      const editable =
        result.data.review?.structure ??
        (result.data.current?.hasFieldSourceRefs
          ? (result.data.current.result as SyllabusParseOutput | null)
          : null);
      const original = result.data.current?.hasFieldSourceRefs
        ? (result.data.current.result as SyllabusParseOutput | null)
        : null;
      const prepared = editable
        ? prepareObjectiveEditor(
            editable,
            original ?? undefined,
            !result.data.review,
          )
        : null;
      setStructure(prepared);
      setDirty(
        Boolean(
          editable &&
          prepared &&
          editable.objectives.some(
            (objective, index) =>
              objective.overallAllocationRate !==
              prepared.objectives[index]?.overallAllocationRate,
          ),
        ),
      );
      return result.data;
    },
    [courseId],
  );

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener("course-syllabus-updated", reload);
    return () => window.removeEventListener("course-syllabus-updated", reload);
  }, [load]);

  useEffect(() => {
    const status = state?.current?.status;
    if (!shouldPollSyllabusParse(status)) return;
    const timer = window.setInterval(() => void load(true), 2_000);
    return () => window.clearInterval(timer);
  }, [load, state]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  const current = state?.current ?? null;
  const courseInfoPendingCount = structure
    ? [
        structure.courseInfo.courseName,
        structure.courseInfo.credits,
        structure.courseInfo.totalHours,
      ].filter(isUnparsed).length
    : 0;
  const objectiveFieldsPendingCount = structure
    ? structure.objectives.length === 0
      ? 1
      : structure.objectives.reduce(
          (total, objective) => total + objectivePendingCount(objective),
          0,
        )
    : 0;
  const objectiveAllocationTotal = structure
    ? structure.objectives.reduce(
        (total, objective) => total + (objective.overallAllocationRate ?? 0),
        0,
      )
    : 0;
  const objectiveAllocationTotalRounded = Number(
    objectiveAllocationTotal.toFixed(2),
  );
  const objectiveAllocationComplete = Boolean(
    structure &&
    structure.objectives.length > 0 &&
    structure.objectives.every(
      (objective) => objective.overallAllocationRate != null,
    ),
  );
  const objectiveAllocationValid =
    objectiveAllocationComplete &&
    Math.abs(objectiveAllocationTotal - 100) < 0.000001;
  const objectiveRatePendingCount =
    structure && structure.objectives.length > 0 && !objectiveAllocationValid
      ? 1
      : 0;
  const objectivesPendingCount =
    objectiveFieldsPendingCount + objectiveRatePendingCount;
  const chaptersPending = structure ? chaptersPendingCount(structure) : 0;
  const practicePending = structure ? practicePendingCount(structure) : 0;
  const assessmentWeightsComplete = Boolean(
    structure &&
    structure.assessments.length > 0 &&
    structure.assessments.every((assessment) => assessment.weight != null),
  );
  const assessmentWeightTotal = structure
    ? structure.assessments.reduce(
        (total, assessment) => total + (assessment.weight ?? 0),
        0,
      )
    : 0;
  const assessmentWeightTotalRounded = Number(assessmentWeightTotal.toFixed(2));
  const assessmentWeightValid =
    assessmentWeightsComplete &&
    Math.abs(assessmentWeightTotal - 100) < 0.000001;
  const assessmentPending = structure ? assessmentPendingCount(structure) : 0;
  const materialsPending = structure ? materialsPendingCount(structure) : 0;
  const unresolvedReviewSections = structure
    ? [
        {
          id: "syllabus-info",
          label: "课程基本信息",
          pendingCount: courseInfoPendingCount,
        },
        {
          id: "syllabus-objectives",
          label: "课程目标与达成阈值",
          pendingCount: objectivesPendingCount,
        },
        {
          id: "syllabus-chapters",
          label: "章节、知识点、重点与难点",
          pendingCount: chaptersPending,
        },
        {
          id: "syllabus-practice",
          label: "实践教学",
          pendingCount: practicePending,
        },
        {
          id: "syllabus-assessments",
          label: "考核项目与目标分配",
          pendingCount: assessmentPending,
        },
        {
          id: "syllabus-materials",
          label: "教材与资料",
          pendingCount: materialsPending,
        },
      ].filter((item) => item.pendingCount > 0)
    : [];
  const unresolvedReviewTotal = unresolvedReviewSections.reduce(
    (total, item) => total + item.pendingCount,
    0,
  );
  const statusLabel = useMemo(() => {
    if (!current) return "未解析";
    return {
      PENDING: "等待解析",
      PROCESSING: "解析中",
      SUCCEEDED: "解析成功",
      FAILED: "解析失败",
    }[current.status];
  }, [current]);

  function change(mutator: (draft: SyllabusParseOutput) => void) {
    setStructure((value) => {
      if (!value) return value;
      const next = structuredClone(value);
      mutator(next);
      return next;
    });
    setDirty(true);
    setNotice(null);
  }

  function jumpToReviewTarget(targetId: string) {
    setPublishDialogOpen(false);
    setHighlightedReviewTarget(targetId);
    window.setTimeout(() => {
      const element = document.getElementById(targetId);
      if (!element) return;
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element
        .querySelector<HTMLElement>(
          "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
        )
        ?.focus({ preventScroll: true });
    }, 60);
    window.setTimeout(() => {
      setHighlightedReviewTarget((current) =>
        current === targetId ? null : current,
      );
    }, 2600);
  }

  async function parse() {
    setParsing(true);
    setError(null);
    const result = await requestApi<unknown>(
      `/api/teacher/courses/${courseId}/syllabus/parse`,
      { method: "POST" },
    );
    setParsing(false);
    if (!result.success) return setError(result.error);
    setNotice("教学大纲已进入持久化后台队列，解析完成后可审核保存。");
    await load();
  }

  async function save(reloadAfter = true): Promise<string | null> {
    if (!current || !structure) return null;
    setSaving(true);
    setError(null);
    const result = await requestApi<ReviewView>(
      `/api/teacher/courses/${courseId}/syllabus/parse/${current.id}/review`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevisionNumber: state?.review?.revisionNumber ?? 0,
          structure,
        }),
      },
    );
    setSaving(false);
    if (!result.success) {
      setError(
        result.status === 409
          ? `${result.error} 本地修改仍保留，请复制必要内容后重新加载。`
          : result.error,
      );
      return null;
    }
    if (reloadAfter) {
      setNotice(`审核草稿第 ${result.data.revisionNumber} 版已保存。`);
      await load();
    }
    return result.data.id;
  }

  async function publish() {
    if (!current || !structure) return;
    if (
      structure.courseInfo.credits == null ||
      structure.courseInfo.totalHours == null
    ) {
      const missingCredits = structure.courseInfo.credits == null;
      const fieldId = missingCredits
        ? "syllabus-credits"
        : "syllabus-total-hours";
      setPublishDialogOpen(false);
      setError(
        missingCredits ? "请填写学分后再发布。" : "请填写总学时后再发布。",
      );
      requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
      return;
    }
    const isFirstPublication = (state?.published.history.length ?? 0) === 0;
    setPublishing(true);
    setError(null);
    let reviewRevisionId = state?.review?.id ?? null;
    if (dirty || !reviewRevisionId) {
      reviewRevisionId = await save(false);
      if (!reviewRevisionId) {
        setPublishing(false);
        setPublishDialogOpen(false);
        return;
      }
    }
    const result = await requestApi<PublishedView>(
      `/api/teacher/courses/${courseId}/syllabus/parse/${current.id}/publish`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reviewRevisionId }),
      },
    );
    setPublishing(false);
    setPublishDialogOpen(false);
    if (!result.success) {
      await load();
      setError(result.error);
      return;
    }
    const refreshed = await load();
    if (
      refreshed?.published.currentPublishedSyllabusStructureId !==
      result.data.id
    ) {
      setError("发布结果未能从服务端恢复，请重试发布以修复课程正式大纲指针。");
      return;
    }
    setNotice(
      `教学大纲第 ${result.data.versionNumber} 版已正式发布，可继续配置考核方案与知识图谱。`,
    );
    if (isFirstPublication) {
      setRevisionToastVersion(null);
      setPublishedToastVersion(result.data.versionNumber);
    } else {
      setPublishedToastVersion(null);
      setRevisionToastVersion(result.data.versionNumber);
    }
    router.refresh();
  }

  const isCurrentReviewPublished = Boolean(
    state?.review &&
    state.published.currentPublishedStructure &&
    state.published.sourceReviewRevisionId === state.review.id &&
    !state.published.isCurrentPublishedStructureStale,
  );

  const statusTone = isCurrentReviewPublished
    ? "success"
    : current?.status === "FAILED"
      ? "danger"
      : current?.status === "PROCESSING" || current?.status === "PENDING"
        ? "info"
        : current?.status === "SUCCEEDED"
          ? "success"
          : "neutral";

  const badgeLabel = isCurrentReviewPublished ? "已发布" : statusLabel;

  return (
    <section
      className="bg-card rounded-[10px] border border-slate-200/90 px-5 py-6 shadow-[var(--shadow-card)] sm:px-8"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            二、教学大纲解析与审核
          </h2>
        </div>
        <StatusBadge tone={statusTone}>
          {noSyllabusYet ? "等待上传文件" : badgeLabel}
        </StatusBadge>
      </div>

      {loading ? (
        <p className="mt-4 rounded-[8px] border border-dashed border-slate-200 p-4 text-sm text-slate-500">
          <RefreshCw className="mr-2 inline size-4 animate-spin text-sky-600" />
          正在读取解析、审核和发布状态…
        </p>
      ) : null}
      {!loading && noSyllabusYet ? (
        <div className="mt-4">
          <EmptyState
            compact
            description="请先在上方上传教学大纲文件（推荐文本型 PDF），上传成功后即可在此启动 AI 结构提取与审核。"
            icon={FileSearch}
            title="等待上传教学大纲"
          />
        </div>
      ) : null}
      {!loading && !noSyllabusYet && !current && !error ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-sky-200/80 bg-sky-50/50 p-4 text-sm">
          <div>
            <p className="font-medium text-slate-900">当前教学大纲尚未解析</p>
            <p className="text-muted-foreground mt-1 text-xs">
              点击右侧按钮启动后台 AI
              解析，提取课程基本信息、课程目标、章节知识点与考核占比。
            </p>
          </div>
          <button
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
            disabled={parsing}
            onClick={() => void parse()}
            type="button"
          >
            <Sparkles className="size-4" />
            {parsing ? "正在提交解析…" : "开始解析"}
          </button>
        </div>
      ) : null}
      {current?.status === "FAILED" ? (
        <div className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">
          <p>
            解析失败：
            {syllabusParseFailureMessage(current.errorCode)}
          </p>
          <button
            aria-label="重新解析教学大纲"
            className="mt-3 inline-flex items-center gap-2 rounded-md border border-red-600 bg-white px-3 py-2 font-medium text-red-700 shadow-sm transition-colors hover:bg-red-100 focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            disabled={parsing}
            onClick={() => void parse()}
            type="button"
          >
            <RefreshCw className={`h-4 w-4 ${parsing ? "animate-spin" : ""}`} />
            {parsing ? "重新解析中..." : "重新解析"}
          </button>
        </div>
      ) : null}
      {current?.status === "PROCESSING" || current?.status === "PENDING" ? (
        <p className="mt-4 flex items-center gap-2 rounded-lg bg-blue-50 p-4 text-sm text-blue-700">
          <RefreshCw className="h-4 w-4 animate-spin" />
          解析正在进行，请稍后刷新。
        </p>
      ) : null}

      {state?.published.currentPublishedStructure &&
      state.published.isCurrentPublishedStructureStale ? (
        <p className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
          <AlertCircle className="h-4 w-4" />
          当前正式版本来自旧教学大纲文件。新文件需重新解析、审核并显式发布。
        </p>
      ) : null}

      {structure && current?.status === "SUCCEEDED" ? (
        <div className="mt-5 space-y-12 pb-16">
          <nav
            aria-label="大纲审核分段导航"
            className="flex flex-wrap items-center gap-1.5 rounded-[10px] border border-slate-200/80 bg-slate-50/80 p-2 text-xs"
          >
            {[
              ["#syllabus-info", "基本信息"],
              ["#syllabus-objectives", "课程目标"],
              ["#syllabus-chapters", "章节与知识点"],
              ["#syllabus-practice", "实践项目"],
              ["#syllabus-assessments", "考核映射"],
              ["#syllabus-materials", "教材与提示"],
            ].map(([href, label]) => (
              <a
                className="min-w-0 flex-1 basis-32 rounded-[7px] px-2.5 py-1.5 text-center font-medium text-slate-600 transition-colors hover:bg-white hover:text-sky-700"
                href={href}
                key={href}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="fixed top-[32%] right-0 z-40 -translate-y-1/2">
            {!syllabusNavOpen ? (
              <button
                aria-controls="syllabus-review-navigation"
                aria-expanded={false}
                aria-label="打开大纲审核导航"
                className="flex h-11 w-6 items-center justify-center rounded-l-[10px] border border-r-0 border-sky-200 bg-white text-slate-700 shadow-md transition-colors hover:bg-sky-50 hover:text-sky-800"
                onClick={() => setSyllabusNavOpen(true)}
                title="打开审核导航"
                type="button"
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="size-4"
                  strokeWidth={2.25}
                />
              </button>
            ) : null}
            <div
              aria-label="大纲审核分段导航"
              className={
                syllabusNavOpen
                  ? "mr-3 w-56 rounded-[10px] border border-slate-200 bg-white p-2 text-sm shadow-xl"
                  : "hidden"
              }
              hidden={!syllabusNavOpen}
              id="syllabus-review-navigation"
            >
              <div className="mb-1 flex items-center justify-between px-2 py-1">
                <span className="font-semibold text-slate-800">审核导航</span>
                <button
                  aria-label="收起审核导航"
                  className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  onClick={() => setSyllabusNavOpen(false)}
                  type="button"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
              <nav className="space-y-0.5" aria-label="大纲审核分段导航">
                {[
                  ["#syllabus-info", "基本信息"],
                  ["#syllabus-objectives", "课程目标"],
                  ["#syllabus-chapters", "章节与知识点"],
                  ["#syllabus-practice", "实践项目"],
                  ["#syllabus-assessments", "考核映射"],
                  ["#syllabus-materials", "教材与提示"],
                ].map(([href, label]) => (
                  <a
                    className="block rounded-[7px] px-2.5 py-2 font-medium text-slate-600 transition-colors hover:bg-sky-50 hover:text-sky-800"
                    href={href}
                    key={href}
                    onClick={() => setSyllabusNavOpen(false)}
                  >
                    {label}
                  </a>
                ))}
              </nav>
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-info" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-info"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  1. 课程基本信息
                </h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  核对课程名称、学分、学时与课程简介是否与教学大纲原文一致。
                </p>
              </div>
              <CompletionBadge pendingCount={courseInfoPendingCount} />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="课程名称"
                missing={isUnparsed(structure.courseInfo.courseName)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.courseName ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseName = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="课程代码"
                optional
                missing={isUnparsed(structure.courseInfo.courseCode)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.courseCode ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseCode = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="学分"
                missing={isUnparsed(structure.courseInfo.credits)}
              >
                <input
                  className={inputClass}
                  id="syllabus-credits"
                  min="0"
                  required
                  step="0.5"
                  type="number"
                  value={structure.courseInfo.credits ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.credits = e.target.value
                        ? Number(e.target.value)
                        : null;
                    })
                  }
                />
              </Field>
              <Field
                label="课程类别"
                optional
                missing={isUnparsed(structure.courseInfo.courseCategory)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.courseCategory ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseCategory = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="课程性质"
                optional
                missing={isUnparsed(structure.courseInfo.courseNature)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.courseNature ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseNature = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="授课语言"
                optional
                missing={isUnparsed(structure.courseInfo.teachingLanguage)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.teachingLanguage ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.teachingLanguage = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="授课学期"
                optional
                missing={isUnparsed(structure.courseInfo.offeredTerm)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.offeredTerm ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.offeredTerm = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="适用专业"
                optional
                missing={isUnparsed(structure.courseInfo.applicableMajors)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.applicableMajors ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.applicableMajors = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="授课学院"
                optional
                missing={isUnparsed(structure.courseInfo.teachingCollege)}
              >
                <input
                  className={inputClass}
                  value={structure.courseInfo.teachingCollege ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.teachingCollege = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="总学时"
                missing={isUnparsed(structure.courseInfo.totalHours)}
              >
                <input
                  className={inputClass}
                  id="syllabus-total-hours"
                  required
                  type="number"
                  value={structure.courseInfo.totalHours ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.totalHours = e.target.value
                        ? Number(e.target.value)
                        : null;
                    })
                  }
                />
              </Field>
              <Field label="理论 / 实践学时" optional>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <input
                      aria-label="理论学时"
                      className={inputClass}
                      type="number"
                      value={structure.courseInfo.theoryHours ?? ""}
                      onChange={(e) =>
                        change((d) => {
                          d.courseInfo.theoryHours = e.target.value
                            ? Number(e.target.value)
                            : null;
                        })
                      }
                    />
                    <ParseStatusIcon
                      missing={isUnparsed(structure.courseInfo.theoryHours)}
                      optional
                    />
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <input
                      aria-label="实践学时"
                      className={inputClass}
                      type="number"
                      value={structure.courseInfo.practiceHours ?? ""}
                      onChange={(e) =>
                        change((d) => {
                          d.courseInfo.practiceHours = e.target.value
                            ? Number(e.target.value)
                            : null;
                        })
                      }
                    />
                    <ParseStatusIcon
                      missing={isUnparsed(structure.courseInfo.practiceHours)}
                      optional
                    />
                  </div>
                </div>
              </Field>
            </div>
            <div className="mt-4 space-y-1.5">
              <label
                className="block font-medium text-slate-900"
                htmlFor="syllabus-course-description"
              >
                课程简介
              </label>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 overflow-hidden rounded-[10px] border border-slate-200 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/15">
                  <AutoResizeTextarea
                    className="min-h-36 w-full border-0 bg-white px-3.5 py-3 text-sm leading-7 text-slate-900 focus:outline-none"
                    id="syllabus-course-description"
                    minRows={5}
                    placeholder="请填写课程定位、主要教学内容与授课方式..."
                    value={structure.courseInfo.description ?? ""}
                    onChange={(e) =>
                      change((d) => {
                        const value = e.target.value;
                        d.courseInfo.description = value.trim() ? value : null;
                      })
                    }
                  />
                </div>
                <ParseStatusIcon
                  missing={isUnparsed(structure.courseInfo.description)}
                  optional
                />
              </div>
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-objectives" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-objectives"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                2. 课程目标
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className="rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700 disabled:opacity-50"
                  disabled={structure.objectives.length >= 100}
                  onClick={() =>
                    change((draft) => {
                      let number = draft.objectives.length + 1;
                      while (
                        draft.objectives.some(
                          (item) => item.code === `OBJ-${number}`,
                        )
                      )
                        number += 1;
                      draft.objectives.push({
                        code: `OBJ-${number}`,
                        title: `课程目标 ${number}`,
                        description: "",
                        overallAllocationRate: null,
                        sourceObjectiveCode: null,
                        sourceRefs: [],
                      });
                      if (draft.forwardAssessmentTable) {
                        draft.forwardAssessmentTable.objectiveTotals.push(0);
                        draft.forwardAssessmentTable.items.forEach((item) =>
                          item.objectivePoints.push(0),
                        );
                      }
                    })
                  }
                  type="button"
                >
                  + 新增课程目标
                </button>
                <PercentageTotalBadge
                  itemCount={structure.objectives.length}
                  label="比例"
                  total={objectiveAllocationTotalRounded}
                  complete={objectiveAllocationComplete}
                  valid={objectiveAllocationValid}
                />
                <CompletionBadge pendingCount={objectivesPendingCount} />
              </div>
            </div>
            <div className="mt-3 space-y-3">
              {structure.objectives.map((objective, index) => (
                <div
                  className="relative rounded-[10px] border border-slate-200/80 bg-slate-50/50 p-3 pr-10"
                  key={`${objective.code}-${index}`}
                >
                  <div className="mb-2 flex justify-end lg:absolute lg:top-3 lg:right-10 lg:mb-0">
                    <button
                      className="rounded-[6px] border border-red-800 bg-red-800 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-900 disabled:opacity-50"
                      disabled={structure.objectives.length <= 1}
                      onClick={() =>
                        setPendingDeleteObjective({
                          index,
                          title: objective.title || objective.code,
                        })
                      }
                      type="button"
                    >
                      删除
                    </button>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-[150px_minmax(220px,340px)_160px] sm:justify-start">
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        目标编码
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label={`目标 ${index + 1} 编码`}
                        className={inputClass}
                        value={objective.code}
                        onChange={(e) =>
                          change((d) => {
                            const previous = d.objectives[index]!.code;
                            d.objectives[index]!.code = e.target.value;
                            d.objectiveAssessmentMappings.forEach((mapping) => {
                              if (mapping.objectiveCode === previous) {
                                mapping.objectiveCode = e.target.value;
                              }
                            });
                          })
                        }
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        目标名称
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label={`目标 ${index + 1} 标题`}
                        className={inputClass}
                        value={objective.title}
                        onChange={(e) =>
                          change((d) => {
                            d.objectives[index]!.title = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        总体比例（%）
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label={`目标 ${index + 1} 总体比例`}
                        className={inputClass}
                        max="100"
                        min="0"
                        placeholder="请输入比例"
                        step="0.01"
                        type="number"
                        value={compactPercentageInputValue(
                          objective.overallAllocationRate,
                        )}
                        onChange={(event) =>
                          change((draft) => {
                            draft.objectives[index]!.overallAllocationRate =
                              event.target.value === ""
                                ? null
                                : Number(event.target.value);
                          })
                        }
                      />
                    </label>
                  </div>
                  <label className="mt-2 block space-y-1 text-xs font-medium text-slate-600">
                    <span>
                      目标具体说明
                      <FieldRequirement />
                    </span>
                    <AutoResizeTextarea
                      aria-label={`目标 ${index + 1} 描述`}
                      className={`${inputClass} min-h-16 leading-6`}
                      minRows={2}
                      value={objective.description}
                      onChange={(e) =>
                        change((d) => {
                          d.objectives[index]!.description = e.target.value;
                        })
                      }
                    />
                  </label>
                  <span className="absolute top-1/2 right-3 -translate-y-1/2">
                    <ParseStatusIcon
                      missing={objectivePendingCount(objective) > 0}
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-chapters" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-chapters"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  3. 章节、知识点、重点与难点
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="info">
                  共 {structure.chapters.length} 章
                </StatusBadge>
                <CompletionBadge pendingCount={chaptersPending} />
              </div>
            </div>
            <div className="mt-3 space-y-4">
              {structure.chapters.map((chapter, chapterIndex) => (
                <div
                  className="rounded-[10px] border border-slate-200/80 bg-slate-50/50 p-3.5"
                  key={`${chapter.code}-${chapterIndex}`}
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      第 {chapterIndex + 1} 章 · 共{" "}
                      {chapter.knowledgePoints.length} 个知识点
                    </span>
                    <ParseStatusIcon
                      missing={chapterPendingCount(chapter) > 0}
                      small
                    />
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-[120px_1fr_96px]">
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        章节编码
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label="章节编码"
                        className={inputClass}
                        value={chapter.code}
                        onChange={(e) =>
                          change((d) => {
                            d.chapters[chapterIndex]!.code = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        章节标题
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label="章节标题"
                        className={inputClass}
                        value={chapter.title}
                        onChange={(e) =>
                          change((d) => {
                            d.chapters[chapterIndex]!.title = e.target.value;
                          })
                        }
                      />
                    </label>
                    <label className="space-y-1 text-xs font-medium text-slate-600">
                      <span>
                        章节顺序
                        <FieldRequirement />
                      </span>
                      <input
                        aria-label="章节顺序"
                        className={inputClass}
                        type="number"
                        value={chapter.order}
                        onChange={(e) =>
                          change((d) => {
                            d.chapters[chapterIndex]!.order = Number(
                              e.target.value,
                            );
                          })
                        }
                      />
                    </label>
                  </div>
                  {chapter.knowledgePoints.length > 0 ? (
                    <div className="mt-3 overflow-hidden rounded-[8px] border border-slate-200/90 bg-white">
                      <div className="hidden grid-cols-[120px_1fr_120px] gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-[11px] font-semibold text-slate-500 sm:grid">
                        <span>知识点编码</span>
                        <span>知识点名称</span>
                        <span>重要程度</span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {chapter.knowledgePoints.map((point, pointIndex) => (
                          <div className="space-y-2 p-3" key={pointIndex}>
                            <div className="grid items-center gap-2 sm:grid-cols-[120px_1fr_120px]">
                              <input
                                aria-label="知识点编码"
                                className={inputClass}
                                placeholder="编码"
                                value={point.code}
                                onChange={(e) =>
                                  change((d) => {
                                    d.chapters[chapterIndex]!.knowledgePoints[
                                      pointIndex
                                    ]!.code = e.target.value;
                                  })
                                }
                              />
                              <input
                                aria-label="知识点名称"
                                className={inputClass}
                                placeholder="知识点名称"
                                value={point.name}
                                onChange={(e) =>
                                  change((d) => {
                                    d.chapters[chapterIndex]!.knowledgePoints[
                                      pointIndex
                                    ]!.name = e.target.value;
                                  })
                                }
                              />
                              <select
                                aria-label="知识点重要程度"
                                className={inputClass}
                                value={point.importance}
                                onChange={(e) =>
                                  change((d) => {
                                    d.chapters[chapterIndex]!.knowledgePoints[
                                      pointIndex
                                    ]!.importance = e.target.value as
                                      "CORE" | "NORMAL" | "EXTENDED";
                                  })
                                }
                              >
                                <option value="CORE">核心</option>
                                <option value="NORMAL">一般</option>
                                <option value="EXTENDED">拓展</option>
                              </select>
                            </div>
                            <label className="block space-y-1 text-[11px] font-medium text-slate-500">
                              <span>内容要点说明</span>
                              <div className="flex items-center gap-2">
                                <AutoResizeTextarea
                                  aria-label="知识点描述"
                                  className={`${inputClass} min-h-18 flex-1 leading-6`}
                                  minRows={2}
                                  placeholder="具体内容边界、操作要点或教学要求"
                                  value={point.description ?? ""}
                                  onChange={(e) =>
                                    change((d) => {
                                      const value = e.target.value;
                                      d.chapters[chapterIndex]!.knowledgePoints[
                                        pointIndex
                                      ]!.description = value.trim()
                                        ? value
                                        : null;
                                    })
                                  }
                                />
                                <ParseStatusIcon
                                  missing={isUnparsed(point.description)}
                                  optional
                                  small
                                />
                              </div>
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-practice" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-practice"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  4. 实践教学项目
                </h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  实验、实训与课程设计与理论章节分开审核；「关联章节编码」对应上方理论章节编码。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="info">
                  {structure.practiceItems.length} 项 · 共{" "}
                  {structure.practiceItems.reduce(
                    (sum, item) => sum + (item.suggestedHours ?? 0),
                    0,
                  )}{" "}
                  学时
                </StatusBadge>
                <CompletionBadge pendingCount={practicePending} />
              </div>
            </div>
            {structure.practiceItems.length ? (
              <div className="mt-3 overflow-hidden rounded-[8px] border border-slate-200/90">
                <div className="hidden grid-cols-[110px_1fr_92px_160px_24px] gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-600 sm:grid">
                  <span>项目编码</span>
                  <span>实践项目名称</span>
                  <span>建议学时</span>
                  <span>关联章节编码</span>
                </div>
                <div className="divide-y divide-slate-100 bg-white">
                  {structure.practiceItems.map((item, index) => (
                    <div
                      className="grid items-center gap-2 p-3 sm:grid-cols-[110px_1fr_92px_160px_24px]"
                      key={item.code + "-" + index}
                    >
                      <input
                        aria-label="实践项目编码"
                        className={inputClass}
                        placeholder="如 PRAC-1"
                        value={item.code}
                        onChange={(event) =>
                          change((draft) => {
                            draft.practiceItems[index]!.code =
                              event.target.value;
                          })
                        }
                      />
                      <input
                        aria-label="实践项目名称"
                        className={inputClass}
                        placeholder="实验或实训项目名称"
                        value={item.title}
                        onChange={(event) =>
                          change((draft) => {
                            draft.practiceItems[index]!.title =
                              event.target.value;
                          })
                        }
                      />
                      <div className="relative">
                        <input
                          aria-label="实践项目学时"
                          className={`${inputClass} pr-7`}
                          min="0"
                          placeholder="0"
                          type="number"
                          value={item.suggestedHours ?? ""}
                          onChange={(event) =>
                            change((draft) => {
                              draft.practiceItems[index]!.suggestedHours = event
                                .target.value
                                ? Number(event.target.value)
                                : null;
                            })
                          }
                        />
                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">
                          时
                        </span>
                      </div>
                      <input
                        aria-label="关联章节编码"
                        className={inputClass}
                        placeholder="CH-1, CH-2"
                        value={item.relatedChapterCodes.join(", ")}
                        onChange={(event) =>
                          change((draft) => {
                            draft.practiceItems[index]!.relatedChapterCodes =
                              event.target.value
                                .split(",")
                                .map((value) => value.trim())
                                .filter(Boolean);
                          })
                        }
                      />
                      <div className="flex justify-center">
                        <ParseStatusIcon
                          missing={practiceItemPendingCount(item) > 0}
                          small
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground mt-3 text-sm">
                未解析到实践教学项目；如大纲包含实验，请重新解析或人工补充。
              </p>
            )}
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-assessments" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-assessments"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  5. 考核项目与课程目标映射
                </h3>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  核对各考核方式的总评权重及对每个课程目标的支撑比例。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PercentageTotalBadge
                  label="总评权重"
                  total={assessmentWeightTotalRounded}
                  complete={assessmentWeightsComplete}
                  valid={assessmentWeightValid}
                />
                <CompletionBadge pendingCount={assessmentPending} />
              </div>
            </div>
            {structure.assessments.length ? (
              <div className="mt-3 overflow-hidden rounded-[8px] border border-slate-200/90">
                <div className="hidden grid-cols-[110px_1fr_130px_104px_24px] gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-600 sm:grid">
                  <span>项目编码</span>
                  <span>考核名称</span>
                  <span>考核类别</span>
                  <span>总评权重</span>
                  <span aria-hidden="true" />
                </div>
                <div className="divide-y divide-slate-100 bg-white">
                  {structure.assessments.map((assessment, index) => (
                    <div
                      className="grid items-center gap-2 p-3 sm:grid-cols-[110px_1fr_130px_104px_24px]"
                      key={`${assessment.code}-${index}`}
                    >
                      <input
                        aria-label="考核编码"
                        className={inputClass}
                        placeholder="如 ASSESS-1"
                        value={assessment.code}
                        onChange={(e) =>
                          change((d) => {
                            const previous = d.assessments[index]!.code;
                            d.assessments[index]!.code = e.target.value;
                            d.objectiveAssessmentMappings.forEach((mapping) => {
                              if (mapping.assessmentCode === previous) {
                                mapping.assessmentCode = e.target.value;
                              }
                            });
                          })
                        }
                      />
                      <input
                        aria-label="考核名称"
                        className={inputClass}
                        placeholder="考核方式名称"
                        value={assessment.name}
                        onChange={(e) =>
                          change((d) => {
                            d.assessments[index]!.name = e.target.value;
                          })
                        }
                      />
                      <input
                        aria-label="考核类型"
                        className={inputClass}
                        placeholder="如 期末考试"
                        value={assessment.type}
                        onChange={(e) =>
                          change((d) => {
                            d.assessments[index]!.type = e.target.value;
                          })
                        }
                      />
                      <div className="relative">
                        <input
                          aria-label="考核权重"
                          className={`${inputClass} pr-7`}
                          placeholder="0"
                          type="number"
                          value={assessment.weight ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.assessments[index]!.weight = e.target.value
                                ? Number(e.target.value)
                                : null;
                            })
                          }
                        />
                        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-slate-400">
                          %
                        </span>
                      </div>
                      <div className="flex justify-center">
                        <ParseStatusIcon
                          missing={assessmentItemPendingCount(assessment) > 0}
                          small
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {structure.assessmentMethod === "FORWARD_DECOMPOSITION" &&
            structure.forwardAssessmentTable ? (
              <div className="mt-5 overflow-x-auto rounded-md border">
                <table className="min-w-full border-collapse text-sm">
                  <caption className="bg-sky-50/60 px-3 py-2 text-left font-medium">
                    正向分解法 · 原文第{" "}
                    {structure.forwardAssessmentTable.tableNumber}{" "}
                    张表的计分项与课程目标分值（DOCX 来源单元 1）
                  </caption>
                  <thead>
                    <tr className="border-t bg-sky-50/60">
                      <th className="border-r px-3 py-2 text-left">计分项</th>
                      <th className="border-r px-3 py-2 text-left">分组</th>
                      {structure.objectives.map((objective) => (
                        <th className="border-r px-3 py-2" key={objective.code}>
                          {objective.title}
                        </th>
                      ))}
                      <th className="px-3 py-2">分值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {structure.forwardAssessmentTable.items.map((item) => (
                      <tr className="border-t" key={item.code}>
                        <td className="border-r px-3 py-2">{item.name}</td>
                        <td className="border-r px-3 py-2">{item.group}</td>
                        {item.objectivePoints.map((points, index) => (
                          <td
                            className="border-r px-3 py-2 text-center"
                            key={index}
                          >
                            <input
                              aria-label={`${item.name}对目标 ${index + 1} 的分值`}
                              className="w-24 rounded-md border bg-white px-2 py-1.5 text-center"
                              max="100"
                              min="0"
                              step="0.01"
                              type="number"
                              value={points}
                              onChange={(event) =>
                                change((draft) => {
                                  const table = draft.forwardAssessmentTable;
                                  if (!table) return;
                                  table.items.find(
                                    (entry) => entry.code === item.code,
                                  )!.objectivePoints[index] = Number(
                                    event.target.value,
                                  );
                                  table.sourceRefs = [];
                                  table.objectiveTotals[index] =
                                    table.items.reduce(
                                      (sum, entry) =>
                                        sum +
                                        (entry.objectivePoints[index] ?? 0),
                                      0,
                                    );
                                })
                              }
                            />
                          </td>
                        ))}
                        <td className="px-3 py-2 text-center">{item.points}</td>
                      </tr>
                    ))}
                    <tr className="border-t bg-sky-50/60 font-medium">
                      <td className="border-r px-3 py-2">目标可得分值</td>
                      <td className="border-r px-3 py-2" />
                      {structure.forwardAssessmentTable.objectiveTotals.map(
                        (points, index) => (
                          <td
                            className="border-r px-3 py-2 text-center"
                            key={index}
                          >
                            {points}
                          </td>
                        ),
                      )}
                      <td className="px-3 py-2 text-center">
                        {structure.forwardAssessmentTable.totalPoints}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-muted-foreground px-3 py-2 text-sm">
                  每个计分项分配给课程目标的分值之和须等于该项分值；目标合计自动更新。
                </p>
              </div>
            ) : null}
            {structure.assessmentMethod !== "FORWARD_DECOMPOSITION" &&
            structure.objectives.length &&
            structure.assessments.length ? (
              <div className="mt-5 overflow-x-auto rounded-md border">
                <table className="min-w-full border-collapse text-sm">
                  <caption className="bg-sky-50/60 px-3 py-2 text-left font-medium">
                    课程目标在各考核方式中占比（%）
                  </caption>
                  <thead>
                    <tr className="border-t bg-sky-50/60">
                      <th className="min-w-44 border-r px-3 py-2 text-left">
                        课程目标
                      </th>
                      {structure.assessments.map((assessment) => (
                        <th
                          className="min-w-32 border-r px-3 py-2 text-center last:border-r-0"
                          key={assessment.code}
                        >
                          {assessment.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {structure.objectives.map((objective) => (
                      <tr className="border-t" key={objective.code}>
                        <th className="border-r px-3 py-2 text-left font-medium">
                          {objective.code} · {objective.title}
                        </th>
                        {structure.assessments.map((assessment) => {
                          const mapping =
                            structure.objectiveAssessmentMappings.find(
                              (item) =>
                                item.objectiveCode === objective.code &&
                                item.assessmentCode === assessment.code,
                            );
                          return (
                            <td
                              className="border-r p-2 text-center last:border-r-0"
                              key={`${objective.code}-${assessment.code}`}
                            >
                              <input
                                aria-label={`${objective.title}在${assessment.name}中占比`}
                                className="w-24 rounded-md border bg-white px-2 py-1.5 text-center"
                                min="0"
                                max="100"
                                step="0.01"
                                type="number"
                                value={mapping?.allocationRate ?? ""}
                                onChange={(event) =>
                                  change((draft) => {
                                    let target =
                                      draft.objectiveAssessmentMappings.find(
                                        (item) =>
                                          item.objectiveCode ===
                                            objective.code &&
                                          item.assessmentCode ===
                                            assessment.code,
                                      );
                                    if (!target) {
                                      target = {
                                        objectiveCode: objective.code,
                                        assessmentCode: assessment.code,
                                        allocationRate: null,
                                        sourceRefs: [],
                                      };
                                      draft.objectiveAssessmentMappings.push(
                                        target,
                                      );
                                    }
                                    target.allocationRate = event.target.value
                                      ? Number(event.target.value)
                                      : null;
                                    target.sourceRefs = [];
                                  })
                                }
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <tr className="border-t bg-sky-50/60 font-medium">
                      <th className="border-r px-3 py-2 text-left">列合计</th>
                      {structure.assessments.map((assessment) => {
                        const total = structure.objectives.reduce(
                          (sum, objective) =>
                            sum +
                            (structure.objectiveAssessmentMappings.find(
                              (item) =>
                                item.objectiveCode === objective.code &&
                                item.assessmentCode === assessment.code,
                            )?.allocationRate ?? 0),
                          0,
                        );
                        return (
                          <td
                            className={`border-r px-3 py-2 text-center last:border-r-0 ${Math.abs(total - 100) < 0.000001 ? "text-emerald-700" : "text-red-700"}`}
                            key={assessment.code}
                          >
                            <span className="flex items-center justify-center gap-1">
                              {total}%
                              <ParseStatusIcon
                                missing={Math.abs(total - 100) >= 0.000001}
                                small
                              />
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}
            {structure.assessmentMethod !== "FORWARD_DECOMPOSITION" ? (
              <p className="text-muted-foreground mt-3 text-sm">
                每种考核方式下的课程目标占比必须合计
                100%。这些数值将进入正式考核方案和课程目标达成度计算；空白表示尚未确认。
              </p>
            ) : null}
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-materials" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-materials"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-semibold text-slate-900">
                6. 教材与参考资料
              </h3>
              <CompletionBadge pendingCount={materialsPending} />
            </div>
            {structure.materials.length ? (
              <div className="mt-3 overflow-hidden rounded-[8px] border border-slate-200/90">
                <div className="hidden grid-cols-[1fr_110px_24px] gap-2 border-b border-slate-200/80 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-600 sm:grid">
                  <span>教材 / 资料名称</span>
                  <span>资料类型</span>
                  <span aria-hidden="true" />
                </div>
                <ul className="divide-y divide-slate-100 bg-white text-sm">
                  {structure.materials.map((item) => (
                    <li
                      className="grid items-center gap-2 p-3 sm:grid-cols-[1fr_110px_24px]"
                      key={item.code}
                    >
                      <span className="font-medium text-slate-800">
                        {item.title}
                      </span>
                      <span className="inline-flex w-fit rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        {materialTypeLabel(item.type)}
                      </span>
                      <span className="flex justify-center">
                        <ParseStatusIcon
                          missing={materialPendingCount(item) > 0}
                          small
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-muted-foreground mt-2 text-sm">
                未解析到教材或参考资料。
              </p>
            )}
          </div>

          <div className="rounded-[10px] border border-amber-200/80 bg-amber-50/70 p-4">
            <h3 className="text-sm font-semibold text-amber-900">解析提示</h3>
            {structure.warnings.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-amber-800">
                {structure.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-amber-800">
                未发现异常提醒，核对无误后即可直接发布。
              </p>
            )}
          </div>

          <div className="sticky bottom-3 z-20 mr-16 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 bg-white/95 py-3 pr-4 pl-4 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] backdrop-blur">
            <div className="text-xs">
              {dirty ? (
                <span className="font-medium text-amber-800">
                  有未保存修改 · 可直接点击发布，系统将提示自动保存
                </span>
              ) : !state?.review ? (
                <span className="font-medium text-slate-600">
                  核对无误后可直接点击发布，系统将自动保存审核草稿并发布
                </span>
              ) : isCurrentReviewPublished ? (
                <span className="font-medium text-emerald-700">
                  当前审核草稿 v{state.review.revisionNumber} 已发布生效
                </span>
              ) : (
                <span className="font-medium text-sky-800">
                  已保存审核草稿 v{state.review.revisionNumber}，随时可发布
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                disabled={
                  saving || publishing || (!dirty && Boolean(state?.review))
                }
                onClick={() => void save()}
                type="button"
              >
                <Save className="size-4" />
                {saving ? "保存中..." : "保存审核稿"}
              </button>
              <button
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
                disabled={publishing || saving}
                onClick={() => setPublishDialogOpen(true)}
                type="button"
              >
                <Send className="size-4" />
                {publishing ? "发布中..." : "发布课程大纲结构"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {current &&
      !current.hasFieldSourceRefs &&
      current.status === "SUCCEEDED" ? (
        <p className="mt-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-800">
          此旧解析版本没有字段级来源，只能查看。请使用当前解析器重新解析当前教学大纲后审核。
        </p>
      ) : null}

      {state &&
      (state.history.length > 1 || state.published.history.length > 0) ? (
        <details className="mt-5 rounded-lg border p-4">
          <summary className="cursor-pointer font-medium">
            历史解析稿与正式版本
          </summary>
          <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <h4 className="font-medium">解析历史</h4>
              <ul className="mt-2 space-y-1">
                {state.history.map((item) => (
                  <li key={item.id}>
                    文件 v{item.syllabus.versionNumber} · {item.status} ·{" "}
                    {item.isCurrentSyllabusVersion ? "当前" : "只读"}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="font-medium">正式版本历史</h4>
              <ul className="mt-2 space-y-1">
                {state.published.history.map((item) => (
                  <li key={item.id}>
                    正式 v{item.versionNumber} · 文件 v
                    {item.syllabus.versionNumber} ·{" "}
                    {item.isFromCurrentSyllabus ? "当前文件" : "历史文件"}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </details>
      ) : null}
      {notice ? (
        <p className="mt-4 flex items-center gap-2 rounded-md bg-emerald-50 p-3 text-sm text-emerald-700">
          <CheckCircle2 className="h-4 w-4" />
          {notice}
        </p>
      ) : null}
      {error ? (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-md bg-red-50 p-3 text-sm text-red-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            {error}
          </span>
          <button
            className="flex items-center gap-1 font-medium"
            onClick={() => void load()}
            type="button"
          >
            <RefreshCw className="h-4 w-4" />
            重新加载
          </button>
        </div>
      ) : null}
      <ConfirmDialog
        busy={saving || publishing}
        busyLabel={
          dirty || !state?.review ? "正在保存并发布…" : "正在发布教学大纲…"
        }
        cancelLabel={
          unresolvedReviewSections.length > 0 ? "返回完善" : "返回继续核对"
        }
        confirmLabel={
          dirty || !state?.review ? "确认已审核，保存并发布" : "确认发布"
        }
        hideConfirm={unresolvedReviewSections.length > 0}
        flushBody
        onCancel={() => setPublishDialogOpen(false)}
        onConfirm={() => void publish()}
        open={publishDialogOpen}
        title={
          unresolvedReviewSections.length > 0
            ? "发布前还需完善以下内容"
            : dirty || !state?.review
              ? "确认已完成审核并发布教学大纲？"
              : "确认发布教学大纲？"
        }
        compactIcon
        tone={
          unresolvedReviewSections.length > 0
            ? "danger"
            : dirty || !state?.review
              ? "warning"
              : "info"
        }
      >
        {unresolvedReviewSections.length > 0 ? (
          <>
            <p className="mb-2 text-xs text-amber-900">
              共 {unresolvedReviewTotal} 项带感叹号的内容，请逐项完善。
            </p>
            <ul className="space-y-2 text-sm text-amber-950">
              {unresolvedReviewSections.map((item) => (
                <li
                  className="flex items-center justify-between gap-3 rounded-[8px] border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs"
                  key={item.id}
                >
                  <span className="min-w-0">
                    {item.label}：{item.pendingCount} 项仍带感叹号，请核对。
                  </span>
                  <button
                    className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-50"
                    onClick={() => jumpToReviewTarget(item.id)}
                    type="button"
                  >
                    去完善
                    <ArrowRight className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {unresolvedReviewSections.length === 0 ? (
          <>
            <p>
              {dirty || !state?.review
                ? "检测到您有尚未保存的审核内容。确认无误后，系统将自动为您保存并立即发布生效。"
                : "当前审核草稿已保存，发布后将作为本课程的正式教学大纲生效。"}
            </p>
            {structure ? (
              <div className="flex flex-wrap gap-2 pt-1">
                <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {structure.objectives.length} 个课程目标
                </span>
                <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {structure.chapters.length} 个理论章节
                </span>
                <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {structure.practiceItems.length} 项实践教学
                </span>
              </div>
            ) : null}
            <p className="rounded-[8px] bg-slate-50 px-3 py-2 text-xs text-slate-500">
              发布后可继续配置考核方案与知识图谱，不影响已有作业和成绩。
            </p>
          </>
        ) : null}
      </ConfirmDialog>

      <ConfirmDialog
        busy={false}
        cancelLabel="取消"
        confirmLabel="确认删除"
        onCancel={() => setPendingDeleteObjective(null)}
        onConfirm={() => {
          if (!pendingDeleteObjective) return;
          const targetIndex = pendingDeleteObjective.index;
          change((draft) => {
            const removed = draft.objectives.splice(targetIndex, 1)[0];
            if (!removed) return;
            draft.objectiveAssessmentMappings =
              draft.objectiveAssessmentMappings.filter(
                (mapping) => mapping.objectiveCode !== removed.code,
              );
            if (draft.forwardAssessmentTable) {
              draft.forwardAssessmentTable.objectiveTotals.splice(
                targetIndex,
                1,
              );
              draft.forwardAssessmentTable.items.forEach((item) =>
                item.objectivePoints.splice(targetIndex, 1),
              );
            }
          });
          setPendingDeleteObjective(null);
        }}
        open={pendingDeleteObjective !== null}
        title="确认删除课程目标？"
        tone="danger"
      >
        <p>
          即将删除课程目标「
          <strong className="font-medium text-slate-900">
            {pendingDeleteObjective?.title}
          </strong>
          」，其关联的考核占比也会一并移除。
        </p>
      </ConfirmDialog>

      <CourseSetupCompletionToast
        description="正式大纲已生效，现在可以继续创建课程班级，或直接配置「考核方案」与「知识图谱」。"
        onClose={() => setPublishedToastVersion(null)}
        open={publishedToastVersion !== null}
        primaryAction={{
          label: "下一步：创建课程班级",
          href: `/teacher/courses/${courseId}/classrooms`,
        }}
        progressPercent={25}
        secondaryAction={{
          label: "配置考核方案",
          href: `/teacher/courses/${courseId}/assessment-scheme`,
        }}
        stepLabel="1 / 4"
        title={`教学大纲 v${publishedToastVersion ?? 1} 已发布`}
      />
      {revisionToastVersion !== null ? (
        <aside
          aria-label="教学大纲修订发布提示"
          aria-live="polite"
          className="tt-guide-toast fixed right-5 bottom-5 z-40 w-[min(420px,calc(100vw-2.5rem))] overflow-hidden"
        >
          <div className="flex items-start gap-3 p-4">
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"
            >
              <CheckCircle2 className="size-4" strokeWidth={2.4} />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  教学大纲 v{revisionToastVersion} 修订已发布
                </h3>
                <button
                  aria-label="关闭修订发布提示"
                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                  onClick={() => setRevisionToastVersion(null)}
                  type="button"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
              <p className="text-xs leading-5 text-slate-600">
                修订内容已正式生效。
              </p>
            </div>
          </div>
          <div className="flex justify-end border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <Link className="tt-btn" href={`/teacher/courses/${courseId}`}>
              返回课程工作区
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </aside>
      ) : null}
    </section>
  );
}
