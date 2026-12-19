"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Clock,
  FileSearch,
  FileText,
  History,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import {
  shouldPollSyllabusParse,
  syllabusParseFailureMessage,
} from "@/components/courses/syllabus-parse-presenter";
import { presentSyllabusWarnings } from "@/components/courses/syllabus-warnings-presenter";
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

function formatHistoryTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function parseDraftStatusMeta(status: DraftView["status"]): {
  label: string;
  className: string;
} {
  switch (status) {
    case "SUCCEEDED":
      return {
        label: "解析成功",
        className: "border-emerald-200 bg-emerald-50 text-emerald-800",
      };
    case "FAILED":
      return {
        label: "解析失败",
        className: "border-rose-200 bg-rose-50 text-rose-800",
      };
    case "PROCESSING":
      return {
        label: "解析中",
        className: "border-sky-200 bg-sky-50 text-sky-800",
      };
    default:
      return {
        label: "排队中",
        className: "border-slate-200 bg-slate-50 text-slate-600",
      };
  }
}

function objectivePendingCount(
  objective: SyllabusParseOutput["objectives"][number],
): number {
  return [objective.code, objective.title, objective.description].filter(
    isUnparsed,
  ).length;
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
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-3 py-1 text-[13px] leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-3 py-1 text-[13px] leading-5 font-semibold text-red-900"
      }
    >
      {complete ? (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-emerald-700"
        />
      ) : (
        <AlertCircle
          aria-hidden="true"
          className="size-4 shrink-0 text-red-700"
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
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-100 px-3 py-1 text-[13px] leading-5 font-semibold text-emerald-900"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-red-300 bg-red-100 px-3 py-1 text-[13px] leading-5 font-semibold text-red-900"
      }
    >
      {valid ? (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-emerald-700"
        />
      ) : (
        <AlertCircle
          aria-hidden="true"
          className="size-4 shrink-0 text-red-700"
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
  const showRequiredMissing = Boolean(missing && !optional);

  return (
    <label className="block space-y-1.5 text-sm font-medium text-slate-700">
      <span className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center">
          {label}
          {optional ? <FieldRequirement optional /> : <FieldRequirement />}
        </span>
        {showRequiredMissing ? (
          <span className="inline-flex items-center rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
            待补充
          </span>
        ) : null}
      </span>
      <div className="min-w-0">{children}</div>
    </label>
  );
}

const inputClass =
  "w-full rounded-[8px] border border-slate-200 bg-white px-3.5 py-2.5 text-base text-slate-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none";
const missingInputClass =
  "w-full rounded-[8px] border border-red-300 bg-red-50/30 px-3.5 py-2.5 text-base text-slate-900 focus:border-red-500 focus:ring-2 focus:ring-red-500/15 focus:outline-none";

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

function syncDerivedOverallRates(
  value: SyllabusParseOutput,
): SyllabusParseOutput {
  const next = structuredClone(value);
  let derived: number[] | null = null;

  if (
    next.assessmentMethod === "FORWARD_DECOMPOSITION" &&
    next.forwardAssessmentTable &&
    next.forwardAssessmentTable.objectiveTotals.length ===
      next.objectives.length
  ) {
    const candidate = next.forwardAssessmentTable.objectiveTotals.map(Number);
    if (
      candidate.length > 0 &&
      candidate.every((rate) => Number.isFinite(rate) && rate >= 0) &&
      Math.abs(candidate.reduce((sum, rate) => sum + rate, 0) - 100) < 0.01
    ) {
      derived = candidate;
    }
  } else if (
    next.objectives.length > 0 &&
    next.assessments.length > 0 &&
    next.assessments.every((assessment) => assessment.weight != null) &&
    Math.abs(
      next.assessments.reduce(
        (sum, assessment) => sum + (assessment.weight ?? 0),
        0,
      ) - 100,
    ) < 0.000001 &&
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
    const candidate = next.objectives.map((objective) =>
      next.assessments.reduce(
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
      ),
    );
    if (
      candidate.every((rate) => Number.isFinite(rate) && rate >= 0) &&
      Math.abs(candidate.reduce((sum, rate) => sum + rate, 0) - 100) < 0.01
    ) {
      derived = candidate;
    }
  }

  if (derived) {
    const rounded = derived.map(Math.round);
    const useRounded =
      derived.every(
        (rate, index) => Math.abs(rate - rounded[index]!) <= 0.01,
      ) && rounded.reduce((sum, rate) => sum + rate, 0) === 100;
    next.objectives.forEach((objective, index) => {
      objective.overallAllocationRate = useRounded
        ? rounded[index]!
        : Number(derived![index]!.toFixed(4));
    });
  } else {
    next.objectives.forEach((objective) => {
      objective.overallAllocationRate = null;
    });
  }

  return next;
}

function prepareObjectiveEditor(
  value: SyllabusParseOutput,
  original?: SyllabusParseOutput,
): SyllabusParseOutput {
  const next = structuredClone(value);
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
  return next;
}

export function CourseSyllabusReviewPanel({
  courseId,
  defaultCourseCode = null,
  defaultCourseCodeSource = null,
}: {
  courseId: string;
  defaultCourseCode?: string | null;
  defaultCourseCodeSource?: "catalog" | "course" | null;
}) {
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
  const [activeSectionId, setActiveSectionId] = useState("syllabus-info");
  const [extraBasicInfoOpen, setExtraBasicInfoOpen] = useState(false);
  const [highlightedReviewTarget, setHighlightedReviewTarget] = useState<
    string | null
  >(null);
  const [pendingDeleteObjective, setPendingDeleteObjective] = useState<{
    index: number;
    title: string;
  } | null>(null);
  const [expandedChapters, setExpandedChapters] = useState<
    Record<string, boolean>
  >({});
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [historyTab, setHistoryTab] = useState<"published" | "parse">(
    "published",
  );
  const [expandedPublishedId, setExpandedPublishedId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!historyDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyDrawerOpen]);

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
        ? prepareObjectiveEditor(editable, original ?? undefined)
        : null;
      setStructure(prepared);
      setDirty(false);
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

  const currentStatus = state?.current?.status ?? null;
  const hasParsedStructure = Boolean(
    structure && currentStatus === "SUCCEEDED",
  );
  useEffect(() => {
    if (!hasParsedStructure || typeof IntersectionObserver === "undefined") {
      return;
    }
    const sectionIds = [
      "syllabus-info",
      "syllabus-objectives",
      "syllabus-chapters",
      "syllabus-practice",
      "syllabus-assessments",
      "syllabus-materials",
    ];
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (left, right) =>
              left.boundingClientRect.top - right.boundingClientRect.top,
          );
        if (visible[0]?.target.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: 0 },
    );
    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [hasParsedStructure]);

  const current = state?.current ?? null;
  const courseInfoPendingCount = structure
    ? [
        structure.courseInfo.courseName,
        structure.courseInfo.credits,
        structure.courseInfo.totalHours,
        structure.courseInfo.courseCode,
      ].filter(isUnparsed).length
    : 0;
  const objectivesPendingCount = structure
    ? structure.objectives.length === 0
      ? 1
      : structure.objectives.reduce(
          (total, objective) => total + objectivePendingCount(objective),
          0,
        )
    : 0;
  const totalKnowledgePoints = structure
    ? structure.chapters.reduce(
        (total, chapter) => total + chapter.knowledgePoints.length,
        0,
      )
    : 0;
  const hasAnyKnowledgePoints = totalKnowledgePoints > 0;
  const allChaptersExpanded =
    hasAnyKnowledgePoints &&
    Boolean(
      structure?.chapters.every(
        (chapter, chapterIndex) =>
          chapter.knowledgePoints.length === 0 ||
          Boolean(expandedChapters[`${chapter.code}-${chapterIndex}`]),
      ),
    );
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
          label: "课程目标",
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
    if (targetId === "syllabus-chapters" && structure) {
      const nextExpanded: Record<string, boolean> = {};
      structure.chapters.forEach((chapter, chapterIndex) => {
        if (
          chapter.knowledgePoints.length > 0 &&
          chapterPendingCount(chapter) > 0
        ) {
          nextExpanded[`${chapter.code}-${chapterIndex}`] = true;
        }
      });
      if (Object.keys(nextExpanded).length > 0) {
        setExpandedChapters((previous) => ({ ...previous, ...nextExpanded }));
      }
    }
    setHighlightedReviewTarget(targetId);
    window.setTimeout(() => {
      const element = document.getElementById(targetId);
      if (!element) return;
      const missingField = element.querySelector<HTMLElement>(
        "input.border-red-300:not([disabled]), textarea.border-red-300:not([disabled]), select.border-red-300:not([disabled])",
      );
      const focusTarget =
        missingField ??
        element.querySelector<HTMLElement>(
          "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
        );
      (missingField ?? element).scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      focusTarget?.focus({ preventScroll: true });
    }, 80);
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
    const payloadStructure = syncDerivedOverallRates(structure);
    const result = await requestApi<ReviewView>(
      `/api/teacher/courses/${courseId}/syllabus/parse/${current.id}/review`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedRevisionNumber: state?.review?.revisionNumber ?? 0,
          structure: payloadStructure,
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
      structure.courseInfo.totalHours == null ||
      isUnparsed(structure.courseInfo.courseCode)
    ) {
      const missingCredits = structure.courseInfo.credits == null;
      const missingTotalHours = structure.courseInfo.totalHours == null;
      const fieldId = missingCredits
        ? "syllabus-credits"
        : missingTotalHours
          ? "syllabus-total-hours"
          : "syllabus-course-code";
      setPublishDialogOpen(false);
      setError(
        missingCredits
          ? "请填写学分后再发布。"
          : missingTotalHours
            ? "请填写总学时后再发布。"
            : "请填写课程代码后再发布。",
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
  const sourceEntries = structure
    ? [
        ...structure.courseInfo.sourceRefs.map((ref) => ({
          label: "课程信息",
          ref,
        })),
        ...structure.objectives.flatMap((objective) =>
          objective.sourceRefs.map((ref) => ({
            label: `课程目标 ${objective.code}`,
            ref,
          })),
        ),
        ...structure.chapters.flatMap((chapter) =>
          chapter.sourceRefs.map((ref) => ({
            label: `章节 ${chapter.code}`,
            ref,
          })),
        ),
        ...structure.assessments.flatMap((assessment) =>
          assessment.sourceRefs.map((ref) => ({
            label: `考核方式 ${assessment.code}`,
            ref,
          })),
        ),
      ]
    : [];

  return (
    <section
      className="bg-card rounded-[10px] border border-slate-200/90 px-5 py-6 shadow-[var(--shadow-card)] sm:px-8"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            二、教学大纲解析与审核
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {structure && current?.status === "SUCCEEDED" ? (
            <CourseFeatureGuide
              autoShow
              courseId={courseId}
              featureKey="syllabus"
              steps={[
                {
                  title: "解析结果已就绪，优先核对红色待补充项",
                  description:
                    "大纲内容已自动整理为 6 个模块。完整解析字段保持清爽白底，仅带红色「待补充」的必填项需优先核对；低频元数据可按需展开查看。",
                  targetSelector: '[data-guide-target="syllabus-info"]',
                },
                {
                  title: "右侧独立「目录 / 1～6」轨道随时跳节",
                  description:
                    "滚动审核长页面时，可直接点击右侧独立悬浮轨道中的 1～6 节号快速跳转，或点顶部「目录」展开完整中文清单，一眼看出哪一节有红色待办（与下方紫色 AI 助手清晰区分）。",
                  targetSelector: '[data-guide-target="syllabus-side-nav"]',
                },
                {
                  title: "章节知识点默认收起，按需展开审校",
                  description:
                    "第 3 节中各章节知识点默认收起以保持视野清爽，点击章节右上角「展开知识点」或顶部「全部展开知识点」即可逐条核对。",
                  targetSelector: '[data-guide-target="syllabus-chapters"]',
                },
                {
                  title: "一键「去定位」直达缺项并发布生效",
                  description:
                    "底部操作栏会汇总剩余待完善项；点击「去定位 →」自动滚至并聚焦首个缺失输入框，全部就绪后点击「发布课程大纲结构」即可生效。",
                  targetSelector: '[data-guide-target="syllabus-publish-bar"]',
                },
              ]}
              title="大纲审核引导"
            />
          ) : null}
          {state &&
          (state.history.length > 1 || state.published.history.length > 0) ? (
            <button
              type="button"
              onClick={() => {
                setHistoryTab(
                  state.published.history.length > 0 ? "published" : "parse",
                );
                setHistoryDrawerOpen(true);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800"
            >
              <History aria-hidden="true" className="size-3.5" />
              <span>
                版本历史
                {state.published.current
                  ? `（正式 v${state.published.current.versionNumber}）`
                  : `（${state.history.length}）`}
              </span>
            </button>
          ) : null}
          <StatusBadge tone={statusTone}>
            {noSyllabusYet ? "等待上传文件" : badgeLabel}
          </StatusBadge>
        </div>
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#075985] disabled:opacity-60"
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
        <p className="mt-4 flex items-center gap-2 rounded-lg bg-[#f0f9ff] p-4 text-sm text-[#0369a1]">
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
        <div className="mt-6 space-y-12 pb-24">
          {sourceEntries.length > 0 ? (
            <details className="rounded-lg border border-sky-100 bg-sky-50/50 p-4 text-sm">
              <summary className="cursor-pointer font-medium text-sky-900">
                原文来源对照
              </summary>
              <ul className="mt-3 space-y-2 text-slate-700">
                {sourceEntries.map(({ label, ref }, index) => (
                  <li key={`${label}-${ref.page}-${index}`}>
                    <span className="font-medium">
                      {label} · 第 {ref.page} 页
                    </span>
                    {ref.quote ? <span>：{ref.quote}</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {(() => {
            const navSections = [
              {
                id: "syllabus-info",
                num: 1,
                label: "基本信息",
                pending: courseInfoPendingCount,
              },
              {
                id: "syllabus-objectives",
                num: 2,
                label: "课程目标",
                pending: objectivesPendingCount,
              },
              {
                id: "syllabus-chapters",
                num: 3,
                label: "章节与知识点",
                pending: chaptersPending,
              },
              {
                id: "syllabus-practice",
                num: 4,
                label: "实践项目",
                pending: practicePending,
              },
              {
                id: "syllabus-assessments",
                num: 5,
                label: "考核映射",
                pending: assessmentPending,
              },
              {
                id: "syllabus-materials",
                num: 6,
                label: "教材与提示",
                pending: materialsPending,
              },
            ];
            return (
              <>
                <nav
                  aria-label="大纲审核分段导航"
                  className="grid grid-cols-2 gap-1.5 rounded-[10px] border border-slate-200/90 bg-slate-50/80 p-1.5 text-sm sm:grid-cols-3 lg:grid-cols-6"
                >
                  {navSections.map((item) => (
                    <a
                      className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-[7px] border border-transparent px-2.5 py-2 font-medium text-slate-700 transition-colors hover:border-sky-200 hover:bg-white hover:text-sky-800"
                      href={`#${item.id}`}
                      key={item.id}
                      onClick={() => setActiveSectionId(item.id)}
                    >
                      <span className="truncate">
                        {item.num}. {item.label}
                      </span>
                      {item.pending > 0 ? (
                        <span
                          aria-label={`${item.pending}项待完成`}
                          className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-100 px-1.5 py-0.5 text-xs leading-none font-semibold text-red-700 tabular-nums"
                        >
                          {item.pending}
                        </span>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="size-2 shrink-0 rounded-full bg-emerald-500"
                          title="已完成"
                        />
                      )}
                    </a>
                  ))}
                </nav>

                {/* 右侧独立悬空 1～6 节数字进度轨道（样式 S1）：与贴边紫色 AI 助手清晰区分 */}
                <div className="fixed top-[42%] right-3.5 z-40 flex -translate-y-1/2 items-start gap-2.5">
                  <div
                    aria-label="大纲审核分段导航"
                    className={
                      syllabusNavOpen
                        ? "w-60 rounded-[12px] border border-slate-200/90 bg-white/98 p-2.5 text-sm shadow-[0_18px_40px_-14px_rgba(15,23,42,0.24)] backdrop-blur"
                        : "hidden"
                    }
                    hidden={!syllabusNavOpen}
                    id="syllabus-review-navigation"
                  >
                    <div className="mb-1.5 flex items-center justify-between border-b border-slate-100 px-2 pt-0.5 pb-2">
                      <span className="text-sm font-semibold text-slate-900">
                        大纲目录导航
                      </span>
                      <button
                        aria-label="收起审核导航"
                        className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
                        onClick={() => setSyllabusNavOpen(false)}
                        type="button"
                      >
                        <X aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                    <nav className="space-y-1" aria-label="大纲审核分段导航">
                      {navSections.map((item) => (
                        <a
                          className={`flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-sm font-medium transition-colors ${
                            activeSectionId === item.id
                              ? "bg-sky-50 font-semibold text-sky-800"
                              : "text-slate-700 hover:bg-sky-50/70 hover:text-sky-800"
                          }`}
                          href={`#${item.id}`}
                          key={item.id}
                          onClick={() => {
                            setActiveSectionId(item.id);
                            setSyllabusNavOpen(false);
                          }}
                        >
                          <span>
                            {item.num}. {item.label}
                          </span>
                          {item.pending > 0 ? (
                            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-red-100 px-1.5 py-0.5 text-xs leading-none font-semibold text-red-700 tabular-nums">
                              {item.pending}
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-emerald-500"
                            />
                          )}
                        </a>
                      ))}
                    </nav>
                  </div>

                  <aside
                    aria-label="右侧大纲进度轨道"
                    className="flex w-12 flex-col items-center gap-1 rounded-[14px] border border-slate-200/90 bg-white/95 px-1.5 py-2 shadow-[0_10px_28px_-10px_rgba(15,23,42,0.18)] backdrop-blur"
                    data-guide-target="syllabus-side-nav"
                  >
                    <button
                      aria-controls="syllabus-review-navigation"
                      aria-expanded={syllabusNavOpen}
                      aria-label={
                        syllabusNavOpen ? "收起大纲目录" : "打开大纲审核导航"
                      }
                      className="flex h-8 w-9 items-center justify-center rounded-lg bg-[#0369a1] text-[11px] font-semibold text-white transition-colors hover:bg-[#075985]"
                      onClick={() => setSyllabusNavOpen((open) => !open)}
                      title={
                        syllabusNavOpen
                          ? "收起大纲目录"
                          : "展开完整中文大纲目录"
                      }
                      type="button"
                    >
                      目录
                    </button>
                    <span
                      aria-hidden="true"
                      className="my-0.5 h-px w-6 bg-slate-200"
                    />
                    {navSections.map((item) => {
                      const isActive = activeSectionId === item.id;
                      return (
                        <a
                          aria-current={isActive ? "location" : undefined}
                          className={`relative flex h-8 w-9 items-center justify-center rounded-[8px] border text-xs font-semibold tabular-nums transition-colors ${
                            isActive
                              ? "border-sky-300 bg-sky-50 text-sky-800"
                              : "border-transparent text-slate-600 hover:border-sky-200 hover:bg-sky-50/70 hover:text-sky-800"
                          }`}
                          href={`#${item.id}`}
                          key={item.id}
                          onClick={() => setActiveSectionId(item.id)}
                          title={`${item.num}. ${item.label}${item.pending > 0 ? `（${item.pending} 项待完善）` : "（已完成）"}`}
                        >
                          {item.num}
                          {item.pending > 0 ? (
                            <span
                              aria-label={`${item.pending}项待完成`}
                              className="absolute -top-0.5 -right-0.5 flex min-w-3.5 items-center justify-center rounded-full bg-red-600 px-1 text-[9.5px] leading-3.5 font-bold text-white"
                            >
                              {item.pending}
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500"
                            />
                          )}
                        </a>
                      );
                    })}
                  </aside>
                </div>
              </>
            );
          })()}

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-info" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            data-guide-target="syllabus-info"
            id="syllabus-info"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  1. 课程基本信息
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-6">
                  优先核对课程名称、学分、学时与课程简介；其余低频元数据可按需展开补充。
                </p>
              </div>
              <CompletionBadge pendingCount={courseInfoPendingCount} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field
                label="课程名称"
                missing={isUnparsed(structure.courseInfo.courseName)}
              >
                <input
                  className={
                    isUnparsed(structure.courseInfo.courseName)
                      ? missingInputClass
                      : inputClass
                  }
                  value={structure.courseInfo.courseName ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseName = e.target.value || null;
                    })
                  }
                />
              </Field>
              <Field
                label="学分"
                missing={isUnparsed(structure.courseInfo.credits)}
              >
                <input
                  className={
                    isUnparsed(structure.courseInfo.credits)
                      ? missingInputClass
                      : inputClass
                  }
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
                label="总学时"
                missing={isUnparsed(structure.courseInfo.totalHours)}
              >
                <input
                  className={
                    isUnparsed(structure.courseInfo.totalHours)
                      ? missingInputClass
                      : inputClass
                  }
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
              <Field label="理论学时" optional>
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
              </Field>
              <Field label="实践学时" optional>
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
              </Field>
              <Field
                label="课程代码"
                missing={isUnparsed(structure.courseInfo.courseCode)}
              >
                <input
                  aria-label="课程代码"
                  className={
                    isUnparsed(structure.courseInfo.courseCode)
                      ? missingInputClass
                      : inputClass
                  }
                  id="syllabus-course-code"
                  required
                  value={structure.courseInfo.courseCode ?? ""}
                  onChange={(e) =>
                    change((d) => {
                      d.courseInfo.courseCode = e.target.value || null;
                    })
                  }
                />
                {defaultCourseCode &&
                (structure.courseInfo.courseCode ?? "").trim() !==
                  defaultCourseCode ? (
                  <button
                    className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
                    onClick={() =>
                      change((d) => {
                        d.courseInfo.courseCode = defaultCourseCode;
                      })
                    }
                    title={
                      defaultCourseCodeSource === "catalog"
                        ? "使用学校课程目录中配置的课程代码"
                        : "使用当前开课课程绑定的课程号"
                    }
                    type="button"
                  >
                    <span>
                      一键填充（
                      {defaultCourseCodeSource === "catalog"
                        ? "学校课程代码"
                        : "开课课程号"}
                      ：{defaultCourseCode}）
                    </span>
                  </button>
                ) : null}
              </Field>
            </div>

            {(() => {
              const extraFilledCount = [
                structure.courseInfo.courseCategory,
                structure.courseInfo.courseNature,
                structure.courseInfo.teachingLanguage,
                structure.courseInfo.offeredTerm,
                structure.courseInfo.applicableMajors,
                structure.courseInfo.teachingCollege,
              ].filter((value) => !isUnparsed(value)).length;
              return (
                <div className="mt-5 border-t border-dashed border-slate-200 pt-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-slate-600">
                      更多课程元数据（类别、性质、语言、学期、专业、学院）·
                      已填写{" "}
                      <strong className="font-semibold text-slate-800 tabular-nums">
                        {extraFilledCount} / 6
                      </strong>{" "}
                      项
                    </span>
                    <button
                      aria-expanded={extraBasicInfoOpen}
                      className="inline-flex items-center gap-1 rounded-[7px] border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                      onClick={() => setExtraBasicInfoOpen((open) => !open)}
                      type="button"
                    >
                      {extraBasicInfoOpen ? (
                        <>
                          收起更多属性
                          <ChevronUp aria-hidden="true" className="size-4" />
                        </>
                      ) : (
                        <>
                          展开更多属性
                          <ChevronDown aria-hidden="true" className="size-4" />
                        </>
                      )}
                    </button>
                  </div>
                  {extraBasicInfoOpen ? (
                    <div className="mt-3.5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      <Field label="课程类别" optional>
                        <input
                          className={inputClass}
                          value={structure.courseInfo.courseCategory ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.courseInfo.courseCategory =
                                e.target.value || null;
                            })
                          }
                        />
                      </Field>
                      <Field label="课程性质" optional>
                        <input
                          className={inputClass}
                          value={structure.courseInfo.courseNature ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.courseInfo.courseNature =
                                e.target.value || null;
                            })
                          }
                        />
                      </Field>
                      <Field label="授课语言" optional>
                        <input
                          className={inputClass}
                          value={structure.courseInfo.teachingLanguage ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.courseInfo.teachingLanguage =
                                e.target.value || null;
                            })
                          }
                        />
                      </Field>
                      <Field label="授课学期" optional>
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
                      <Field label="适用专业" optional>
                        <input
                          className={inputClass}
                          value={structure.courseInfo.applicableMajors ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.courseInfo.applicableMajors =
                                e.target.value || null;
                            })
                          }
                        />
                      </Field>
                      <Field label="授课学院" optional>
                        <input
                          className={inputClass}
                          value={structure.courseInfo.teachingCollege ?? ""}
                          onChange={(e) =>
                            change((d) => {
                              d.courseInfo.teachingCollege =
                                e.target.value || null;
                            })
                          }
                        />
                      </Field>
                    </div>
                  ) : null}
                </div>
              );
            })()}

            <div className="mt-5 space-y-1.5">
              <label
                className="inline-flex items-center text-sm font-medium text-slate-700"
                htmlFor="syllabus-course-description"
              >
                课程简介
                <FieldRequirement optional />
              </label>
              <div className="overflow-hidden rounded-[10px] border border-slate-200 bg-white focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-500/15">
                <AutoResizeTextarea
                  className="min-h-36 w-full border-0 bg-white px-4 py-3 text-base leading-8 text-slate-900 focus:outline-none"
                  id="syllabus-course-description"
                  minRows={4}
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
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-objectives" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-objectives"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  2. 课程目标
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-6">
                  核对课程目标编码、名称与具体说明；目标占比由下方第 5
                  节考核映射自动联动。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  className="rounded-[8px] border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700 disabled:opacity-50"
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
                <StatusBadge tone="info">
                  共 {structure.objectives.length} 项
                </StatusBadge>
                <CompletionBadge pendingCount={objectivesPendingCount} />
              </div>
            </div>
            <div className="mt-4 space-y-4">
              {structure.objectives.map((objective, index) => {
                const pending = objectivePendingCount(objective);
                return (
                  <div
                    className={`overflow-hidden rounded-[10px] border transition-colors ${
                      pending > 0
                        ? "border-red-200 bg-red-50/20"
                        : "border-slate-200/90 bg-slate-50/40"
                    }`}
                    key={`${objective.code}-${index}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-white px-5 py-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center rounded-xl bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-700">
                          目标 {index + 1}
                        </span>
                        <span className="truncate text-[15px] font-semibold text-slate-900">
                          {objective.code || "未填编码"}
                          {objective.title ? ` · ${objective.title}` : ""}
                        </span>
                        {pending > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
                            <AlertCircle
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            {pending} 项待完善
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            已完整
                          </span>
                        )}
                      </div>
                      <button
                        className="rounded-xl border border-red-200 bg-white px-3 py-1 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-45"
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
                    <div className="space-y-3.5 p-5">
                      <div className="grid gap-3.5 sm:grid-cols-[184px_minmax(0,1fr)]">
                        <label className="space-y-1.5 text-sm font-medium text-slate-700">
                          <span>
                            目标编码
                            <FieldRequirement />
                          </span>
                          <input
                            aria-label={`目标 ${index + 1} 编码`}
                            className={
                              isUnparsed(objective.code)
                                ? missingInputClass
                                : inputClass
                            }
                            value={objective.code}
                            onChange={(e) =>
                              change((d) => {
                                const previous = d.objectives[index]!.code;
                                d.objectives[index]!.code = e.target.value;
                                d.objectiveAssessmentMappings.forEach(
                                  (mapping) => {
                                    if (mapping.objectiveCode === previous) {
                                      mapping.objectiveCode = e.target.value;
                                    }
                                  },
                                );
                              })
                            }
                          />
                        </label>
                        <label className="space-y-1.5 text-sm font-medium text-slate-700">
                          <span>
                            目标名称
                            <FieldRequirement />
                          </span>
                          <input
                            aria-label={`目标 ${index + 1} 标题`}
                            className={
                              isUnparsed(objective.title)
                                ? missingInputClass
                                : inputClass
                            }
                            value={objective.title}
                            onChange={(e) =>
                              change((d) => {
                                d.objectives[index]!.title = e.target.value;
                              })
                            }
                          />
                        </label>
                      </div>
                      <label className="block space-y-1.5 text-sm font-medium text-slate-700">
                        <span>
                          目标具体说明
                          <FieldRequirement />
                        </span>
                        <AutoResizeTextarea
                          aria-label={`目标 ${index + 1} 描述`}
                          className={`${isUnparsed(objective.description) ? missingInputClass : inputClass} min-h-20 leading-7`}
                          minRows={2}
                          value={objective.description}
                          onChange={(e) =>
                            change((d) => {
                              d.objectives[index]!.description = e.target.value;
                            })
                          }
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-chapters" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            data-guide-target="syllabus-chapters"
            id="syllabus-chapters"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  3. 章节、知识点、重点与难点
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-6">
                  各章节知识点默认收起以方便快速核对章节结构，点击章节右上角开关可按需展开编辑。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {hasAnyKnowledgePoints ? (
                  <button
                    className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                    onClick={() => {
                      const nextExpanded = !allChaptersExpanded;
                      const nextState: Record<string, boolean> = {};
                      structure.chapters.forEach((chapter, chapterIndex) => {
                        if (chapter.knowledgePoints.length > 0) {
                          nextState[`${chapter.code}-${chapterIndex}`] =
                            nextExpanded;
                        }
                      });
                      setExpandedChapters(nextState);
                    }}
                    type="button"
                  >
                    {allChaptersExpanded ? (
                      <>
                        全部收起知识点
                        <ChevronUp aria-hidden="true" className="size-4" />
                      </>
                    ) : (
                      <>
                        全部展开知识点
                        <ChevronDown aria-hidden="true" className="size-4" />
                      </>
                    )}
                  </button>
                ) : null}
                <StatusBadge tone="info">
                  共 {structure.chapters.length} 章 · {totalKnowledgePoints}{" "}
                  个知识点
                </StatusBadge>
                <CompletionBadge pendingCount={chaptersPending} />
              </div>
            </div>
            <div className="mt-4 space-y-4">
              {structure.chapters.map((chapter, chapterIndex) => {
                const chapterKey = `${chapter.code}-${chapterIndex}`;
                const isExpanded = Boolean(expandedChapters[chapterKey]);
                const chapterHasPending = chapterPendingCount(chapter) > 0;
                return (
                  <div
                    className={`overflow-hidden rounded-[10px] border transition-colors ${
                      chapterHasPending
                        ? "border-red-200 bg-red-50/20"
                        : "border-slate-200/90 bg-slate-50/40"
                    }`}
                    key={chapterKey}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-white px-5 py-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center rounded-xl bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-700">
                          第 {chapterIndex + 1} 章
                        </span>
                        <span className="text-sm font-medium text-slate-600 tabular-nums">
                          共 {chapter.knowledgePoints.length} 个知识点
                        </span>
                        {chapterHasPending ? (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
                            <AlertCircle
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            待完善
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            已完整
                          </span>
                        )}
                      </div>
                      {chapter.knowledgePoints.length > 0 ? (
                        <button
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 rounded-[7px] border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                          onClick={() =>
                            setExpandedChapters((previous) => ({
                              ...previous,
                              [chapterKey]: !previous[chapterKey],
                            }))
                          }
                          type="button"
                        >
                          {isExpanded ? (
                            <>
                              收起知识点
                              <ChevronUp
                                aria-hidden="true"
                                className="size-4"
                              />
                            </>
                          ) : (
                            <>
                              展开知识点（{chapter.knowledgePoints.length}）
                              <ChevronDown
                                aria-hidden="true"
                                className="size-4"
                              />
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                    <div className="p-5">
                      <div className="grid gap-3.5 sm:grid-cols-[140px_1fr_112px]">
                        <label className="space-y-1.5 text-sm font-medium text-slate-700">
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
                        <label className="space-y-1.5 text-sm font-medium text-slate-700">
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
                                d.chapters[chapterIndex]!.title =
                                  e.target.value;
                              })
                            }
                          />
                        </label>
                        <label className="space-y-1.5 text-sm font-medium text-slate-700">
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
                      {chapter.knowledgePoints.length > 0 && !isExpanded ? (
                        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-dashed border-slate-200 pt-3.5 text-sm">
                          <span className="text-sm text-slate-500">
                            包含知识点：
                          </span>
                          {chapter.knowledgePoints.map((point, pointIndex) => (
                            <span
                              className="inline-flex items-center rounded-[7px] border border-slate-200 bg-white px-2.5 py-1 text-sm text-slate-800"
                              key={`${point.code}-${pointIndex}`}
                            >
                              {point.code ? `${point.code} ` : ""}
                              {point.name || "未命名知识点"}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      {chapter.knowledgePoints.length > 0 && isExpanded ? (
                        <div className="mt-4 overflow-hidden rounded-[8px] border border-slate-200/90 bg-white">
                          <div className="hidden grid-cols-[160px_1fr] gap-3 border-b border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-sm font-semibold text-slate-600 sm:grid">
                            <span>知识点编码</span>
                            <span>知识点名称</span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {chapter.knowledgePoints.map(
                              (point, pointIndex) => (
                                <div
                                  className="space-y-2.5 p-4"
                                  key={pointIndex}
                                >
                                  <div className="grid items-center gap-3 sm:grid-cols-[160px_1fr]">
                                    <input
                                      aria-label="知识点编码"
                                      className={inputClass}
                                      placeholder="编码"
                                      value={point.code}
                                      onChange={(e) =>
                                        change((d) => {
                                          d.chapters[
                                            chapterIndex
                                          ]!.knowledgePoints[pointIndex]!.code =
                                            e.target.value;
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
                                          d.chapters[
                                            chapterIndex
                                          ]!.knowledgePoints[pointIndex]!.name =
                                            e.target.value;
                                        })
                                      }
                                    />
                                  </div>
                                  <label className="block space-y-1.5 text-sm font-medium text-slate-600">
                                    <span>内容要点说明</span>
                                    <AutoResizeTextarea
                                      aria-label="知识点描述"
                                      className={`${inputClass} min-h-20 leading-7`}
                                      minRows={2}
                                      placeholder="具体内容边界、操作要点或教学要求"
                                      value={point.description ?? ""}
                                      onChange={(e) =>
                                        change((d) => {
                                          const value = e.target.value;
                                          d.chapters[
                                            chapterIndex
                                          ]!.knowledgePoints[
                                            pointIndex
                                          ]!.description = value.trim()
                                            ? value
                                            : null;
                                        })
                                      }
                                    />
                                  </label>
                                  {point.subtopics?.length ? (
                                    <ul className="space-y-2 border-l border-slate-200 pl-4">
                                      {point.subtopics.map(
                                        (subtopic, subtopicIndex) => (
                                          <li
                                            className="flex items-center gap-3 text-sm text-slate-600"
                                            key={subtopicIndex}
                                          >
                                            <span className="shrink-0">
                                              {subtopic.code}
                                            </span>
                                            <input
                                              aria-label={`子知识点 ${subtopic.code} 名称`}
                                              className={inputClass}
                                              value={subtopic.name}
                                              onChange={(event) =>
                                                change((draft) => {
                                                  const target =
                                                    draft.chapters[chapterIndex]
                                                      ?.knowledgePoints[
                                                      pointIndex
                                                    ]?.subtopics?.[
                                                      subtopicIndex
                                                    ];
                                                  if (target)
                                                    target.name =
                                                      event.target.value;
                                                })
                                              }
                                            />
                                          </li>
                                        ),
                                      )}
                                    </ul>
                                  ) : null}
                                </div>
                              ),
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-practice" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-practice"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  4. 实践教学项目
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-6">
                  实验、实训与课程设计与理论章节分开审核；「关联章节编码」对应上方理论章节编码。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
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
              <div className="mt-4 overflow-hidden rounded-[10px] border border-slate-200/90">
                <div className="hidden grid-cols-[112px_120px_minmax(0,1fr)_84px_144px_28px] gap-2.5 border-b border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-sm font-semibold text-slate-600 lg:grid">
                  <span>项目编码</span>
                  <span>实践类型</span>
                  <span>实践项目名称</span>
                  <span>建议学时</span>
                  <span>关联章节编码</span>
                </div>
                <div className="divide-y divide-slate-100 bg-white">
                  {structure.practiceItems.map((item, index) => (
                    <div
                      className="grid items-center gap-2.5 p-3.5 lg:grid-cols-[112px_120px_minmax(0,1fr)_84px_144px_28px]"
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
                        aria-label="实践类型"
                        className={inputClass}
                        maxLength={500}
                        placeholder="实践类型"
                        value={item.practiceType ?? ""}
                        onChange={(event) =>
                          change((draft) => {
                            draft.practiceItems[index]!.practiceType =
                              event.target.value || null;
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
                          className={`${inputClass} pr-8`}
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
                        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-slate-400">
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
              <p className="text-muted-foreground mt-3 text-base">
                未解析到实践教学项目；如大纲包含实验，请重新解析或人工补充。
              </p>
            )}
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-assessments" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-assessments"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  5. 考核项目与课程目标映射
                </h3>
                <p className="text-muted-foreground mt-1 text-sm leading-6">
                  核对各考核方式的总评权重及对每个课程目标的支撑比例。
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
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
              <div className="mt-4 overflow-hidden rounded-[10px] border border-slate-200/90">
                <div className="hidden grid-cols-[130px_1fr_150px_116px_28px] gap-2.5 border-b border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-sm font-semibold text-slate-600 sm:grid">
                  <span>项目编码</span>
                  <span>考核名称</span>
                  <span>考核类别</span>
                  <span>总评权重</span>
                  <span aria-hidden="true" />
                </div>
                <div className="divide-y divide-slate-100 bg-white">
                  {structure.assessments.map((assessment, index) => (
                    <div
                      className="grid items-center gap-2.5 p-3.5 sm:grid-cols-[130px_1fr_150px_116px_28px]"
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
                          className={`${inputClass} pr-8`}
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
                        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-slate-400">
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
              <div className="mt-5 overflow-x-auto rounded-[10px] border border-slate-200/90 bg-white">
                <table className="min-w-full border-collapse text-[15px]">
                  <caption className="border-b border-slate-200/80 bg-slate-50/80 px-4 py-3 text-left text-sm font-semibold text-slate-700">
                    正向分解法 · 原文第{" "}
                    {structure.forwardAssessmentTable.tableNumber}{" "}
                    张表的计分项与课程目标分值（DOCX 来源单元 1）
                  </caption>
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/60 text-sm font-semibold text-slate-600">
                      <th className="border-r border-slate-200/70 px-3.5 py-2.5 text-left">
                        计分项
                      </th>
                      <th className="border-r border-slate-200/70 px-3.5 py-2.5 text-left">
                        分组
                      </th>
                      {structure.objectives.map((objective) => (
                        <th
                          className="border-r border-slate-200/70 px-3.5 py-2.5 text-center"
                          key={objective.code}
                        >
                          {objective.title}
                        </th>
                      ))}
                      <th className="px-3.5 py-2.5 text-center">分值</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {structure.forwardAssessmentTable.items.map((item) => (
                      <tr key={item.code}>
                        <td className="border-r border-slate-100 px-3.5 py-2.5 font-medium text-slate-800">
                          {item.name}
                        </td>
                        <td className="border-r border-slate-100 px-3.5 py-2.5 text-slate-600">
                          {item.group}
                        </td>
                        {item.objectivePoints.map((points, index) => (
                          <td
                            className="border-r border-slate-100 px-3.5 py-2.5 text-center"
                            key={index}
                          >
                            <input
                              aria-label={`${item.name}对目标 ${index + 1} 的分值`}
                              className="w-28 rounded-[7px] border border-slate-200 bg-white px-2.5 py-2 text-center text-[15px] tabular-nums focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none"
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
                        <td className="px-3.5 py-2.5 text-center font-medium text-slate-800 tabular-nums">
                          {item.points}
                        </td>
                      </tr>
                    ))}
                    <tr className="border-t border-slate-200/80 bg-slate-50/80 font-semibold text-slate-800">
                      <td className="border-r border-slate-200/70 px-3.5 py-2.5">
                        目标可得分值
                      </td>
                      <td className="border-r border-slate-200/70 px-3.5 py-2.5" />
                      {structure.forwardAssessmentTable.objectiveTotals.map(
                        (points, index) => (
                          <td
                            className="border-r border-slate-200/70 px-3.5 py-2.5 text-center tabular-nums"
                            key={index}
                          >
                            {points}
                          </td>
                        ),
                      )}
                      <td className="px-3.5 py-2.5 text-center tabular-nums">
                        {structure.forwardAssessmentTable.totalPoints}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p className="border-t border-slate-100 bg-slate-50/40 px-4 py-2.5 text-sm text-slate-600">
                  每个计分项分配给课程目标的分值之和须等于该项分值；目标合计自动更新。
                </p>
              </div>
            ) : null}
            {structure.assessmentMethod !== "FORWARD_DECOMPOSITION" &&
            structure.objectives.length &&
            structure.assessments.length ? (
              <div className="mt-5 overflow-x-auto rounded-[10px] border border-slate-200/90 bg-white">
                <table className="min-w-full border-collapse text-[15px]">
                  <caption className="border-b border-slate-200/80 bg-slate-50/80 px-4 py-3 text-left text-sm font-semibold text-slate-700">
                    课程目标在各考核方式中占比（%）
                  </caption>
                  <thead>
                    <tr className="border-b border-slate-200/80 bg-slate-50/60 text-sm font-semibold text-slate-600">
                      <th className="min-w-48 border-r border-slate-200/70 px-3.5 py-2.5 text-left">
                        课程目标
                      </th>
                      {structure.assessments.map((assessment) => (
                        <th
                          className="min-w-36 border-r border-slate-200/70 px-3.5 py-2.5 text-center"
                          key={assessment.code}
                        >
                          <span>{assessment.name}</span>
                          {assessment.weight != null ? (
                            <span className="ml-1 font-normal text-slate-400 tabular-nums">
                              ({assessment.weight}%)
                            </span>
                          ) : null}
                        </th>
                      ))}
                      <th className="min-w-28 px-3.5 py-2.5 text-center text-sky-800">
                        联动总占比
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {structure.objectives.map((objective) => {
                      const derivedShare =
                        assessmentWeightValid &&
                        structure.assessments.every((assessment) =>
                          structure.objectiveAssessmentMappings.some(
                            (item) =>
                              item.objectiveCode === objective.code &&
                              item.assessmentCode === assessment.code &&
                              item.allocationRate != null,
                          ),
                        )
                          ? Number(
                              structure.assessments
                                .reduce(
                                  (sum, assessment) =>
                                    sum +
                                    ((assessment.weight ?? 0) *
                                      (structure.objectiveAssessmentMappings.find(
                                        (item) =>
                                          item.objectiveCode ===
                                            objective.code &&
                                          item.assessmentCode ===
                                            assessment.code,
                                      )?.allocationRate ?? 0)) /
                                      100,
                                  0,
                                )
                                .toFixed(1),
                            )
                          : null;
                      return (
                        <tr key={objective.code}>
                          <th className="border-r border-slate-100 px-3.5 py-2.5 text-left font-medium text-slate-800">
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
                                className="border-r border-slate-100 p-2.5 text-center"
                                key={`${objective.code}-${assessment.code}`}
                              >
                                <input
                                  aria-label={`${objective.title}在${assessment.name}中占比`}
                                  className={`w-28 rounded-[7px] border px-2.5 py-2 text-center text-[15px] tabular-nums focus:outline-none ${
                                    mapping?.allocationRate == null
                                      ? "border-red-300 bg-red-50/30 focus:border-red-500 focus:ring-2 focus:ring-red-500/15"
                                      : "border-slate-200 bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15"
                                  }`}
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
                          <td className="px-3.5 py-2.5 text-center font-semibold text-sky-800 tabular-nums">
                            {derivedShare != null ? `${derivedShare}%` : "—"}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="border-t border-slate-200/80 bg-slate-50/80 font-semibold">
                      <th className="border-r border-slate-200/70 px-3.5 py-2.5 text-left text-slate-700">
                        列合计
                      </th>
                      {structure.assessments.map((assessment) => {
                        const total = Number(
                          structure.objectives
                            .reduce(
                              (sum, objective) =>
                                sum +
                                (structure.objectiveAssessmentMappings.find(
                                  (item) =>
                                    item.objectiveCode === objective.code &&
                                    item.assessmentCode === assessment.code,
                                )?.allocationRate ?? 0),
                              0,
                            )
                            .toFixed(2),
                        );
                        const ok = Math.abs(total - 100) < 0.000001;
                        return (
                          <td
                            className={`border-r border-slate-200/70 px-3.5 py-2.5 text-center tabular-nums ${ok ? "text-emerald-700" : "text-red-700"}`}
                            key={assessment.code}
                          >
                            <span className="flex items-center justify-center gap-1.5">
                              {total}%
                              <ParseStatusIcon missing={!ok} small />
                            </span>
                          </td>
                        );
                      })}
                      <td className="px-3.5 py-2.5 text-center text-sm font-medium text-slate-500">
                        自动联动
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}
            {structure.assessmentMethod !== "FORWARD_DECOMPOSITION" ? (
              <p className="text-muted-foreground mt-3 text-sm leading-6">
                每种考核方式下的课程目标占比必须合计
                100%。这些数值将进入正式考核方案和课程目标达成度计算；空白表示尚未确认。
              </p>
            ) : null}
          </div>

          <div
            className={`scroll-mt-20 transition-shadow ${highlightedReviewTarget === "syllabus-materials" ? "rounded-[8px] ring-2 ring-amber-400" : ""}`}
            id="syllabus-materials"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">
                6. 教材与参考资料
              </h3>
              <CompletionBadge pendingCount={materialsPending} />
            </div>
            {structure.materials.length ? (
              <div className="mt-4 overflow-hidden rounded-[10px] border border-slate-200/90">
                <div className="hidden grid-cols-[1fr_130px_28px] gap-2.5 border-b border-slate-200/80 bg-slate-50/80 px-4 py-2.5 text-sm font-semibold text-slate-600 sm:grid">
                  <span>教材 / 资料名称</span>
                  <span>资料类型</span>
                  <span aria-hidden="true" />
                </div>
                <ul className="divide-y divide-slate-100 bg-white text-[15px]">
                  {structure.materials.map((item) => (
                    <li
                      className="grid items-center gap-2.5 px-4 py-3 sm:grid-cols-[1fr_130px_28px]"
                      key={item.code}
                    >
                      <span className="font-medium text-slate-800">
                        {item.title}
                      </span>
                      <span className="inline-flex w-fit rounded-md bg-slate-100 px-2.5 py-0.5 text-[13px] font-medium text-slate-600">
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
              <p className="text-muted-foreground mt-3 text-base">
                未解析到教材或参考资料。
              </p>
            )}
          </div>

          {(() => {
            const { actionItems, infoItems } = presentSyllabusWarnings(
              structure.warnings,
              structure,
            );
            if (actionItems.length > 0) {
              return (
                <div className="rounded-[10px] border border-amber-200/90 bg-amber-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-base font-semibold text-amber-900">
                      <AlertCircle
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      建议关注（{actionItems.length} 项）
                    </h3>
                    <span className="text-xs text-amber-800/80">
                      在上方补齐对应字段后，相关提示会自动消除
                    </span>
                  </div>
                  <ul className="mt-3 space-y-2">
                    {actionItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-200/80 bg-white px-3.5 py-2.5 text-sm text-slate-800"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          {item.badge ? (
                            <span
                              className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                item.badge === "需手动补充"
                                  ? "border-rose-200 bg-rose-50 text-rose-800"
                                  : "border-amber-200 bg-amber-50 text-amber-800"
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                          <span className="leading-6">{item.text}</span>
                        </div>
                        {item.targetSectionId && item.actionLabel ? (
                          <button
                            type="button"
                            onClick={() =>
                              jumpToReviewTarget(item.targetSectionId!)
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100"
                          >
                            {item.actionLabel}
                            <ArrowRight
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  {infoItems.length > 0 ? (
                    <details className="mt-3 border-t border-dashed border-amber-200 pt-2.5 text-xs text-slate-600">
                      <summary className="cursor-pointer font-medium text-slate-600 select-none hover:text-slate-900">
                        查看其余 {infoItems.length}{" "}
                        条非阻塞解析说明（原文未列出项，不影响发布）
                      </summary>
                      <ul className="mt-2 list-disc space-y-1 pl-5 leading-5 text-slate-600">
                        {infoItems.map((item) => (
                          <li key={item.id}>{item.text}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              );
            }
            return (
              <div className="rounded-[10px] border border-emerald-200/80 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-800">
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-4 shrink-0 text-emerald-600"
                  />
                  <span>
                    <strong className="font-semibold">解析提示：</strong>
                    未发现待处理的异常提醒，核对无误后即可直接发布。
                  </span>
                </div>
                {infoItems.length > 0 ? (
                  <details className="mt-2 border-t border-dashed border-emerald-200/80 pt-2 text-xs text-emerald-900/80">
                    <summary className="cursor-pointer font-medium select-none hover:text-emerald-950">
                      查看 {infoItems.length}{" "}
                      条非阻塞解析说明（原文未列出项，不影响发布）
                    </summary>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 leading-5">
                      {infoItems.map((item) => (
                        <li key={item.id}>{item.text}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            );
          })()}

          <div
            className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 bg-white/95 px-5 py-3.5 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] backdrop-blur"
            data-guide-target="syllabus-publish-bar"
          >
            <div className="min-w-0 flex-1 text-sm">
              {unresolvedReviewSections.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2.5 font-medium text-amber-800">
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-0.5 text-[13px] font-semibold text-red-700 tabular-nums">
                    <AlertCircle aria-hidden="true" className="size-4" />
                    {unresolvedReviewTotal} 项待完善
                  </span>
                  <span className="min-w-0 truncate">
                    发布前需完善：{unresolvedReviewSections[0]!.label}
                    {unresolvedReviewSections.length > 1
                      ? ` 等 ${unresolvedReviewSections.length} 节`
                      : ""}
                    {dirty ? " · 有未保存修改" : ""}
                  </span>
                  <button
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-sm font-medium text-amber-900 transition-colors hover:bg-amber-100"
                    onClick={() =>
                      jumpToReviewTarget(unresolvedReviewSections[0]!.id)
                    }
                    type="button"
                  >
                    去定位
                    <ArrowRight aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[13px] font-semibold text-emerald-700">
                    <CheckCircle2 aria-hidden="true" className="size-4" />
                    全部 6 节已就绪
                  </span>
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
                      {state.published.current
                        ? `当前正式版本 v${state.published.current.versionNumber} 已发布生效`
                        : "当前审核稿已发布生效"}
                    </span>
                  ) : (
                    <span className="font-medium text-sky-800">
                      已保存审核草稿（第 {state.review.revisionNumber}{" "}
                      次保存），随时可发布
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-4 py-2.5 text-[15px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0369a1] px-4 py-2.5 text-[15px] font-medium text-white transition-colors hover:bg-[#075985] disabled:opacity-50"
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

      {historyDrawerOpen && state ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setHistoryDrawerOpen(false);
            }
          }}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="教学大纲版本历史"
            className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  教学大纲版本历史
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  已发布正式版本不可修改，每次修订发布都会保留完整的只读历史追溯。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭版本历史"
                onClick={() => setHistoryDrawerOpen(false)}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>

            <div className="flex gap-1.5 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5">
              <button
                type="button"
                onClick={() => setHistoryTab("published")}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === "published"
                    ? "border-sky-200 bg-white text-sky-800 shadow-xs"
                    : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                正式版本（{state.published.history.length}）
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab("parse")}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === "parse"
                    ? "border-sky-200 bg-white text-sky-800 shadow-xs"
                    : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                解析记录（{state.history.length}）
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {historyTab === "published" ? (
                state.published.history.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-500">
                    暂无已发布的正式教学大纲版本。
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {state.published.history.map((item) => {
                      const isCurrentPublished =
                        item.id ===
                        state.published.currentPublishedSyllabusStructureId;
                      const expanded = expandedPublishedId === item.id;
                      const kpTotal = item.structure.chapters.reduce(
                        (sum, chapter) => sum + chapter.knowledgePoints.length,
                        0,
                      );
                      const weightTotal = item.structure.assessments.reduce(
                        (sum, assessment) => sum + (assessment.weight ?? 0),
                        0,
                      );
                      return (
                        <li
                          key={item.id}
                          className={`rounded-xl border p-3.5 transition-colors ${
                            isCurrentPublished
                              ? "border-emerald-300 bg-emerald-50/40"
                              : "border-slate-200 bg-white"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-slate-900">
                                正式版本 v{item.versionNumber}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  isCurrentPublished
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                    : "border-slate-200 bg-slate-50 text-slate-600"
                                }`}
                              >
                                {isCurrentPublished ? "当前生效" : "历史只读"}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                  item.isFromCurrentSyllabus
                                    ? "border-sky-200 bg-sky-50 text-sky-800"
                                    : "border-slate-200 bg-slate-50 text-slate-500"
                                }`}
                              >
                                {item.isFromCurrentSyllabus
                                  ? "基于当前文件"
                                  : "基于历史文件"}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPublishedId(
                                  expanded ? null : item.id,
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {expanded ? "收起摘要" : "查看摘要"}
                              {expanded ? (
                                <ChevronUp
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              ) : (
                                <ChevronDown
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              )}
                            </button>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <FileText
                                aria-hidden="true"
                                className="size-3.5 shrink-0"
                              />
                              {item.syllabus.originalName}（第{" "}
                              {item.syllabus.versionNumber} 次上传）
                            </span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock
                                aria-hidden="true"
                                className="size-3.5 shrink-0"
                              />
                              {formatHistoryTimestamp(item.publishedAt)}
                            </span>
                          </div>

                          {expanded ? (
                            <div className="mt-3 space-y-2 rounded-lg border border-slate-200/80 bg-slate-50/80 p-3 text-xs text-slate-700">
                              <p className="font-medium text-slate-900">
                                快照摘要：{item.structure.objectives.length}{" "}
                                个课程目标 · {item.structure.chapters.length} 章
                                · {kpTotal} 个知识点 ·{" "}
                                {item.structure.practiceItems.length} 个实践项目
                                · {item.structure.assessments.length}{" "}
                                个考核项（合计 {weightTotal}%）
                              </p>
                              {item.structure.objectives.length > 0 ? (
                                <ul className="space-y-1 text-slate-600">
                                  {item.structure.objectives.map((obj) => (
                                    <li key={obj.code}>
                                      <span className="mr-1.5 font-mono text-[11px] text-slate-500">
                                        {obj.code}
                                      </span>
                                      {obj.title}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )
              ) : state.history.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  暂无解析记录。
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {state.history.map((item) => {
                    const meta = parseDraftStatusMeta(item.status);
                    const isActiveDraft =
                      item.isCurrentSyllabusVersion && item.id === current?.id;
                    const publishedFromFile = state.published.history.filter(
                      (pub) => pub.syllabusId === item.syllabus.id,
                    );
                    return (
                      <li
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="inline-flex items-center gap-1.5 text-sm font-semibold [overflow-wrap:anywhere] text-slate-900">
                              <FileText
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-slate-400"
                              />
                              {item.syllabus.originalName}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.className}`}
                              >
                                {meta.label}
                              </span>
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600">
                                第 {item.syllabus.versionNumber} 次上传文件
                              </span>
                              {isActiveDraft ? (
                                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800">
                                  当前解析稿
                                </span>
                              ) : null}
                              {publishedFromFile.length > 0 ? (
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                                  对应正式{" "}
                                  {publishedFromFile
                                    .map((pub) => `v${pub.versionNumber}`)
                                    .join("、")}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-500 tabular-nums">
                            <Clock aria-hidden="true" className="size-3" />
                            {formatHistoryTimestamp(item.updatedAt)}
                          </span>
                        </div>
                        {item.status === "FAILED" ? (
                          <p className="mt-2 text-xs text-rose-700">
                            失败原因：
                            {syllabusParseFailureMessage(item.errorCode)}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        </div>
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
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-50"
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
                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {structure.objectives.length} 个课程目标
                </span>
                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {structure.chapters.length} 个理论章节
                </span>
                <span className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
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
