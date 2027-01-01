"use client";
import { GradeTemplateButton } from "@/components/quality-reports/grade-template-dialog";
import { moveTabFocus } from "@/components/ui/tab-list-keys";
import { DraggableHorizontalStrip } from "@/components/ui/draggable-horizontal-strip";
import type { GradeSummary } from "@/services/quality-reports/grade-summary";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  GradeImportPreviewTable,
  type GradeImportPreviewRow,
} from "@/components/courses/grade-import-preview-table";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { ASSIGNMENT_CATEGORY_LABELS } from "@/services/assignments/category";
import {
  CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY,
} from "@/services/gradebook/constants";
import { studentGradeItems } from "@/services/gradebook/student-grade-items";
import {
  computeLiveGradebookOutcomes,
  computeLiveStudentGrade,
  roundHalfUp,
  type LiveItemEntryInput,
  type LiveStudentGradePreview,
} from "@/services/gradebook/live-table-calculation";
import { correctGradeEntrySchema } from "@/services/gradebook/schemas";
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Network,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  isMultiSourceGroup,
  QUICK_PILL_STATUSES,
  requestJson,
  statusOptions,
  supportsPlatformAssignmentSync,
  type DraftCellEdit,
  type Item,
  type MultiSourceGroupId,
  type PlatformSyncSourceGroup,
  type SourceGroupId,
  type SourceSelections,
  type Student,
  type Workspace,
} from "@/components/courses/gradebook-workspace-types";

export function GradebookWorkspace({
  gradebookId,
  courseId,
  backHref,
  backLabel,
  onReportReadiness,
  startWithImport = false,
  fromQualityReport = false,
  initialKeyword = "",
  initialAbnormalOnly = false,
}: {
  gradebookId: string;
  courseId: string;
  backHref: string;
  backLabel: string;
  startWithImport?: boolean;
  fromQualityReport?: boolean;
  initialKeyword?: string;
  initialAbnormalOnly?: boolean;
  onReportReadiness?: (state: {
    locate: (kind: "missing" | "differences") => void;
    summary: GradeSummary | null;
    publicationId: string | null;
    message: string;
    pending: boolean;
    hasGrades: boolean;
  }) => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [retryPlatformSync, setRetryPlatformSync] = useState(false);
  const [busy, setBusy] = useState(false);
  const [switchingClassId, setSwitchingClassId] = useState<string | null>(null);
  const [platformConfirmOpen, setPlatformConfirmOpen] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [exportWithoutAttainmentOpen, setExportWithoutAttainmentOpen] =
    useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const sourcesDialogRef = useRef<HTMLDialogElement>(null);
  const [sourcesDialogOpen, setSourcesDialogOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState<"platform" | "external">(
    "platform",
  );

  // 顶栏更多菜单
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // 表格视图与筛选状态
  const [keyword, setKeyword] = useState(initialKeyword);
  const [itemFilter, setItemFilter] = useState("");
  const [showOutcomeCols, setShowOutcomeCols] = useState(true);
  const [abnormalOnly, setAbnormalOnly] = useState(initialAbnormalOnly);
  const [page, setPage] = useState(1);

  const [activeInlineCell, setActiveInlineCell] = useState<{
    studentId: string;
    colKey: string;
  } | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, DraftCellEdit>>(
    {},
  );
  const [auditReason, setAuditReason] = useState("");
  const pendingFocusInputIdRef = useRef<string | null>(null);

  // 新增手动成绩项轻量浮层
  const [addingItemOpen, setAddingItemOpen] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemMaxScore, setNewItemMaxScore] = useState("100");

  const [sourceSelections, setSourceSelections] = useState<SourceSelections>({
    regular: "",
    courseAssignment: [],
    courseExperiment: [],
    midterm: "",
    final: "",
  });
  const [openMultiSourceGroup, setOpenMultiSourceGroup] =
    useState<MultiSourceGroupId | null>(null);
  const multiSourceTrigger = useRef<HTMLButtonElement>(null);
  const multiSourcePopover = useRef<HTMLDivElement>(null);
  const [fileInputVersion, setFileInputVersion] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    id: string;
    sourceSheetName: string;
    scoreHeader: string;
    finalCount: number;
    componentSummary: Array<{ name: string; count: number }>;
    rosterIssues: Array<{
      name: string;
      missing: Array<{ studentNo: string; studentName: string }>;
    }>;
    validRows: number;
    invalidRows: number;
    rows: GradeImportPreviewRow[];
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(
        (await requestJson(
          `/api/teacher/gradebooks/${gradebookId}`,
        )) as Workspace,
      );
      setError(null);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "加载失败。");
      return false;
    }
  }, [gradebookId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 点击外部自动收起单格输入框、状态胶囊与顶栏下拉菜单
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest("[data-more-dropdown]")) {
        setMoreMenuOpen(false);
      }
      if (
        !event.target.closest("[data-inline-editor]") &&
        !event.target.closest("[data-cell-trigger]")
      ) {
        setActiveInlineCell(null);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, []);

  useEffect(() => {
    if (!pendingFocusInputIdRef.current) return;
    const targetId = pendingFocusInputIdRef.current;
    pendingFocusInputIdRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(targetId) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.select();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  });

  useEffect(() => {
    const element = errorRef.current;
    if (!error || !element) return;
    const frame = window.requestAnimationFrame(() => {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [error]);

  useLayoutEffect(() => {
    if (!openMultiSourceGroup) return;
    const trigger = multiSourceTrigger.current;
    const panel = multiSourcePopover.current;
    if (!trigger || !panel) return;
    panel.showPopover?.();
    const position = () => {
      const anchor = trigger.getBoundingClientRect();
      const width = Math.min(anchor.width, window.innerWidth - 16);
      panel.style.width = `${width}px`;
      const below = window.innerHeight - anchor.bottom - 12;
      const above = anchor.top - 12;
      const preferredHeight = Math.min(256, panel.scrollHeight + 2);
      const opensAbove = below < preferredHeight && above > below;
      const height = Math.max(
        0,
        Math.min(preferredHeight, opensAbove ? above : below),
      );
      Object.assign(panel.style, {
        left: `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`,
        top: `${opensAbove ? anchor.top - height - 4 : anchor.bottom + 4}px`,
        maxHeight: `${height}px`,
      });
    };
    position();
    const closeWhenClickingOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-gradebook-multi-source]")
      )
        return;
      setOpenMultiSourceGroup(null);
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpenMultiSourceGroup(null);
      trigger.focus();
    };
    document.addEventListener("pointerdown", closeWhenClickingOutside);
    document.addEventListener("keydown", closeWithEscape);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      panel.hidePopover?.();
      document.removeEventListener("pointerdown", closeWhenClickingOutside);
      document.removeEventListener("keydown", closeWithEscape);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [openMultiSourceGroup]);

  const enabledComponents = useMemo(
    () =>
      data?.gradebook.scheme.components.filter((item) => item.enabled) ?? [],
    [data],
  );

  const platformComponents = useMemo(
    () =>
      enabledComponents.filter((item) =>
        ["PLATFORM_DATA", "PLATFORM_ASSIGNMENT", "ATTENDANCE"].includes(
          item.sourceType,
        ),
      ),
    [enabledComponents],
  );

  const platformAttendanceTarget = platformComponents.find(
    (item) =>
      item.type === "REGULAR_PERFORMANCE" &&
      (item.sourceType === "ATTENDANCE" ||
        (item.sourceType === "PLATFORM_DATA" &&
          ["ATTENDANCE", "BOTH"].includes(item.platformDataMode ?? ""))),
  );

  const sourceGroups = useMemo(() => {
    const groups: PlatformSyncSourceGroup[] = [
      { id: "regular", label: "平时成绩来源", items: [] },
      { id: "courseAssignment", label: "课程作业来源", items: [] },
      { id: "courseExperiment", label: "课程实验来源", items: [] },
      { id: "midterm", label: "期中考试来源", items: [] },
      { id: "final", label: "期末考试来源", items: [] },
    ];
    for (const assignment of data?.assignments ?? []) {
      if (
        assignment.status === "DRAFT" ||
        assignment.categoryNeedsReview ||
        assignment.legacyBindingWarning
      )
        continue;
      const component = platformComponents.find(
        (item) =>
          supportsPlatformAssignmentSync(item) &&
          assignment.syncBlockedReasons[item.id] === null,
      );
      if (!component) continue;
      let groupId: SourceGroupId;
      let typeLabel: string;
      if (assignment.examSession) {
        if (assignment.examSession.type === "MIDTERM") {
          groupId = "midterm";
          typeLabel = "期中考试";
        } else if (assignment.examSession.type === "FINAL") {
          groupId = "final";
          typeLabel = "期末考试";
        } else {
          groupId = "regular";
          typeLabel = "平时考试";
        }
      } else if (assignment.category === "COURSE_ASSIGNMENT") {
        groupId = "courseAssignment";
        typeLabel = ASSIGNMENT_CATEGORY_LABELS[assignment.category];
      } else if (assignment.category === "COURSE_EXPERIMENT") {
        groupId = "courseExperiment";
        typeLabel = ASSIGNMENT_CATEGORY_LABELS[assignment.category];
      } else {
        groupId = "regular";
        typeLabel =
          assignment.category === "PRACTICE"
            ? "平时作业"
            : ASSIGNMENT_CATEGORY_LABELS[assignment.category];
      }
      groups
        .find((group) => group.id === groupId)
        ?.items.push({
          assignmentId: assignment.id,
          componentId: component.id,
          title: assignment.title,
          typeLabel,
        });
    }
    return groups;
  }, [data, platformComponents]);

  const attendancePercent = data?.gradebook.scheme.structureJson?.components?.find(
    (component) => component.code === platformAttendanceTarget?.code,
  )?.attendancePercent;
  const regularBinding = data?.items.find(
    (item) => item.enabled && item.componentId === platformAttendanceTarget?.id &&
      item.sourceType === "PLATFORM_ASSIGNMENT",
  )?.sourceKey;
  const selectedPlatformSources = sourceGroups.flatMap((group) => {
    const selection = sourceSelections[group.id];
    if (Array.isArray(selection))
      return group.items.filter((item) =>
        selection.includes(item.assignmentId),
      );
    if (!selection || selection === "__ATTENDANCE__") return [];
    if (
      ["__ALL__", "__REGULAR_ASSIGNMENTS__", "__REGULAR_BOTH__"].includes(
        selection,
      )
    )
      return group.items;
    return group.items.filter((item) => item.assignmentId === selection);
  });

  const shouldSyncAttendance = Boolean(
    (["__REGULAR_BOTH__", "__ATTENDANCE__"].includes(sourceSelections.regular) ||
      (attendancePercent && sourceSelections.regular)) &&
    platformAttendanceTarget,
  );

  // 计算每个考核分项对应的有效成绩项（与后端 calculateStudentGradeInTransaction 口径一致）
  const itemsByComponentId = useMemo(() => {
    const map: Record<string, Item[]> = {};
    if (!data) return map;
    for (const component of enabledComponents) {
      const compItems = data.items.filter(
        (item) => item.componentId === component.id && item.enabled,
      );
      map[component.id] = compItems;
    }
    return map;
  }, [data, enabledComponents]);

  // 合并服务器分项与行内草稿（draftEdits），实时计算每位学生的总评与分项汇总
  const dirtyEntriesList = useMemo(
    () => Object.values(draftEdits),
    [draftEdits],
  );
  const openedImport = useRef(false);
  useEffect(() => {
    if (!data || !startWithImport || openedImport.current) return;
    openedImport.current = true;
    setSourceMode("external");
    sourcesDialogRef.current?.showModal();
    setSourcesDialogOpen(true);
  }, [data, startWithImport]);

  const dirtyStudentIds = useMemo(
    () => new Set(dirtyEntriesList.map((edit) => edit.studentId)),
    [dirtyEntriesList],
  );

  const liveGradesByStudentId = useMemo(() => {
    const map: Record<string, LiveStudentGradePreview> = {};
    if (!data) return map;

    const componentTypeById: Record<string, string> = {};
    for (const comp of enabledComponents) {
      componentTypeById[comp.id] = comp.type;
    }

    const bonusItemByCompId: Record<string, Item | undefined> = {};
    for (const item of data.items) {
      if (item.sourceKey === CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY) {
        bonusItemByCompId[item.componentId] = item;
      }
    }

    for (const student of data.students) {
      const entriesByComponentId: Record<string, LiveItemEntryInput[]> = {};
      const bonusByComponentId: Record<string, number> = {};

      for (const comp of enabledComponents) {
        const bonusRev = bonusItemByCompId[comp.id]?.entries.find(
          (entry) => entry.studentId === student.id,
        )?.revisions[0];
        if (bonusRev?.status === "SCORED" && bonusRev.score !== null) {
          const pts = Number(bonusRev.score);
          if (Number.isFinite(pts) && pts > 0) {
            bonusByComponentId[comp.id] = pts;
          }
        }

        const items = studentGradeItems(itemsByComponentId[comp.id] ?? [], comp.id, student.id);
        if (items.length === 0) {
          const newCompDraft =
            draftEdits[`new-component:${comp.id}:${student.id}`];
          if (newCompDraft) {
            entriesByComponentId[comp.id] = [
              {
                gradeItemId: `new:${comp.id}`,
                maxScore: comp.fullScore ?? "100",
                itemWeight: 1,
                status: newCompDraft.status,
                score:
                  newCompDraft.status === "SCORED" ? newCompDraft.score : null,
              },
            ];
          } else {
            entriesByComponentId[comp.id] = [];
          }
        } else {
          entriesByComponentId[comp.id] = items.map((item) => {
            const draft = draftEdits[`item:${item.id}:${student.id}`];
            const rev = item.entries.find((e) => e.studentId === student.id)
              ?.revisions[0];
            const status = draft
              ? draft.status
              : (rev?.status ?? "NOT_ENTERED");
            const score = draft
              ? draft.status === "SCORED"
                ? draft.score
                : null
              : (rev?.score ?? null);
            return {
              gradeItemId: item.id,
              maxScore: item.maxScore,
              itemWeight: item.itemWeight ?? "1",
              status,
              score,
            };
          });
        }
      }

      map[student.id] = computeLiveStudentGrade({
        components: enabledComponents.map((c) => ({
          id: c.id,
          code: c.code,
          name: c.name,
          weight: c.weight,
          enabled: c.enabled,
        })),
        entriesByComponentId,
        bonusByComponentId,
        fallbackComponentResults: student.latestGrade?.componentResultsJson,
        fallbackImportedScoresByType: student.importedComponentScores,
        componentTypeById,
      });
    }
    return map;
  }, [data, draftEdits, itemsByComponentId, enabledComponents]);

  useEffect(() => {
    if (!onReportReadiness) return;
    const pending =
      busy || dirtyEntriesList.length > 0 || Boolean(file || preview);
    let message = "";
    if (!data) message = "正在读取本班形成性评价数据…";
    else if (busy) message = "正在处理成绩，请稍候。";
    else if (file || preview) message = "请确认导入或清除待导入的文件。";
    else if (dirtyEntriesList.length) message = "请保存修改并更新发布成绩。";
    else if (!data.students.length)
      message = "本班暂无在读学生，请先核对名单。";
    else if (!data.currentPublication)
      message = "请审查成绩后点击「发布成绩」。";
    else if (!data.publicationMatchesDraft)
      message = "形成性评价数据或名单已有变化，请核对并更新发布。";
    else if (
      !data.students.some(
        (student) =>
          student.latestGrade?.effectiveStatus === "SCORED" &&
          student.latestGrade.effectiveScore != null,
      )
    )
      message = "本班暂无可统计的总评成绩，请核对分项和状态。";
    const summary: GradeSummary | null = data
      ? {
          scores: [],
          total: data.students.length,
          missing: 0,
          differences: 0,
          weights: enabledComponents
            .map((c) => c.name + " " + Number(c.weight) + "%")
            .join(" · "),
        }
      : null;
    const first = { missing: "", differences: "" };
    if (data && summary)
      for (const student of data.students) {
        const live = liveGradesByStudentId[student.id];
        const saved = student.latestGrade;
        const grade = dirtyStudentIds.has(student.id) ? live : (saved ?? live);
        if (grade?.effectiveStatus === "SCORED" && grade.effectiveScore != null)
          summary.scores.push(Math.round(Number(grade.effectiveScore)));
        else if (!grade || grade.effectiveStatus === "NOT_ENTERED") {
          summary.missing++;
          first.missing ||= student.id;
        }
        if (
          saved?.effectiveScore != null &&
          live?.effectiveScore != null &&
          Math.abs(Number(saved.effectiveScore) - live.effectiveScore) > 0.005
        ) {
          summary.differences++;
          first.differences ||= student.id;
        }
      }
    onReportReadiness({
      summary,
      locate(kind) {
        const index =
          data?.students.findIndex((student) => student.id === first[kind]) ??
          -1;
        if (index < 0) return;
        setAbnormalOnly(false);
        setKeyword("");
        setPage(Math.floor(index / PAGE_SIZE) + 1);
        requestAnimationFrame(() =>
          document
            .getElementById("report-student-" + first[kind])
            ?.scrollIntoView({ block: "center" }),
        );
      },
      message,
      pending,
      hasGrades: Boolean(
        data?.currentGradeSources.length || data?.currentPublication,
      ),
      publicationId: message ? null : (data?.currentPublication?.id ?? null),
    });
  }, [
    onReportReadiness,
    data,
    busy,
    file,
    preview,
    dirtyEntriesList.length,
    dirtyStudentIds,
    liveGradesByStudentId,
    enabledComponents,
  ]);

  // 实时计算全表每位学生的课程目标「加权得分」「达成度」与底部班级汇总行
  const outcomeTable = useMemo(() => {
    if (!data) {
      return computeLiveGradebookOutcomes({
        sourcePublishedSyllabusStructureId: null,
        components: [],
        outcomes: [],
        mappings: [],
        students: [],
      });
    }
    return computeLiveGradebookOutcomes({
      sourcePublishedSyllabusStructureId:
        data.gradebook.scheme.sourcePublishedSyllabusStructureId ?? null,
      components: enabledComponents.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        weight: c.weight,
        enabled: c.enabled,
      })),
      outcomes: data.gradebook.scheme.outcomes ?? [],
      mappings: data.gradebook.scheme.publishedAssessmentOutcomeMappings ?? [],
      students: data.students.map((student) => ({
        studentId: student.id,
        components: liveGradesByStudentId[student.id]?.components ?? {},
      })),
    });
  }, [data, enabledComponents, liveGradesByStudentId]);

  const isStudentAbnormal = useCallback(
    (student: Student) => {
      const live = liveGradesByStudentId[student.id];
      if (!live) return false;
      if (
        live.effectiveStatus !== "SCORED" &&
        live.effectiveStatus !== "NOT_ENTERED"
      )
        return true;
      if (live.effectiveScore !== null && live.effectiveScore < 60) return true;
      for (const comp of enabledComponents) {
        const compSnap = live.components[comp.id];
        if (
          compSnap?.status === "COMPLETE" &&
          compSnap.displayScore !== null &&
          compSnap.displayScore < 60
        ) {
          return true;
        }
      }
      return Boolean(live.specialLabel && live.specialLabel !== "部分免修");
    },
    [enabledComponents, liveGradesByStudentId],
  );

  const abnormalStudentCount = useMemo(
    () => (data?.students ?? []).filter(isStudentAbnormal).length,
    [data, isStudentAbnormal],
  );

  const classStats = useMemo(() => {
    const students = data?.students ?? [];
    const scoredScores: number[] = [];
    for (const student of students) {
      const live = liveGradesByStudentId[student.id];
      if (live?.effectiveStatus === "SCORED" && live.effectiveScore !== null) {
        scoredScores.push(live.effectiveScore);
      }
    }
    const avg =
      scoredScores.length > 0
        ? roundHalfUp(
            scoredScores.reduce((sum, s) => sum + s, 0) / scoredScores.length,
            2,
          )
        : null;
    const passCount = scoredScores.filter((s) => s >= 60).length;
    const passRate =
      scoredScores.length > 0
        ? ((passCount / scoredScores.length) * 100).toFixed(1)
        : null;
    return { avg, passRate, scoredCount: scoredScores.length };
  }, [data, liveGradesByStudentId]);

  function stageDraftEdit(
    targetType: "item" | "new-component",
    targetId: string,
    studentId: string,
    status: string,
    score: string,
  ) {
    const key = `${targetType}:${targetId}:${studentId}`;
    setDraftEdits((prev) => ({
      ...prev,
      [key]: { targetType, targetId, studentId, status, score },
    }));
  }

  function discardDraftEdits() {
    setDraftEdits({});
    setAuditReason("");
    setActiveInlineCell(null);
  }

  async function commitDraftEdits(silent = false): Promise<boolean> {
    if (!data || dirtyEntriesList.length === 0) return true;
    // 先校验所有草稿分值合法性
    for (const edit of dirtyEntriesList) {
      const maxScore =
        edit.targetType === "item"
          ? Number(
              data.items.find((i) => i.id === edit.targetId)?.maxScore ?? 100,
            )
          : Number(
              enabledComponents.find((c) => c.id === edit.targetId)
                ?.fullScore ?? 100,
            );
      const parsedNum =
        edit.status === "SCORED" && edit.score.trim() !== ""
          ? Number(edit.score)
          : null;
      const validated = correctGradeEntrySchema.safeParse({
        status: edit.status,
        score: parsedNum,
        reason: auditReason,
        expectedRevisionNumber: 0,
        idempotencyKey: "validation-placeholder",
      });
      if (!validated.success) {
        setError("存在未填写或格式有误的数值成绩，请核对后再保存。");
        return false;
      }
      if (parsedNum !== null && parsedNum > maxScore) {
        setError(`分数不能超过该项满分 ${maxScore}。`);
        return false;
      }
    }

    setBusy(true);
    setError(null);
    if (!silent) setMessage(null);
    try {
      // 1. 为尚未建立成绩项的空分项自动创建手动成绩项
      const createdItemIdByCompId = new Map<string, string>();
      const neededNewCompIds = [
        ...new Set(
          dirtyEntriesList
            .filter((e) => e.targetType === "new-component")
            .map((e) => e.targetId),
        ),
      ];
      for (const compId of neededNewCompIds) {
        const comp = enabledComponents.find((c) => c.id === compId);
        const created = (await requestJson(
          `/api/teacher/gradebooks/${gradebookId}/items`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              componentId: compId,
              name: comp?.name,
              maxScore: Number(comp?.fullScore ?? 100),
            }),
          },
        )) as { id: string };
        createdItemIdByCompId.set(compId, created.id);
      }

      // 2. 逐条提交变更（后端在同一事务内自动重算学生总评）
      const reasonText = auditReason.trim();
      for (const edit of dirtyEntriesList) {
        const gradeItemId =
          edit.targetType === "item"
            ? edit.targetId
            : createdItemIdByCompId.get(edit.targetId);
        if (!gradeItemId) continue;
        const existingItem = data.items.find((i) => i.id === gradeItemId);
        const expectedRevisionNumber =
          existingItem?.entries.find((e) => e.studentId === edit.studentId)
            ?.revisions[0]?.revisionNumber ?? 0;
        const scoreValue = edit.status === "SCORED" ? Number(edit.score) : null;
        await requestJson(
          `/api/teacher/gradebooks/${gradebookId}/items/${gradeItemId}/students/${edit.studentId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: edit.status,
              score: scoreValue,
              reason: reasonText,
              expectedRevisionNumber,
              idempotencyKey: crypto.randomUUID(),
            }),
          },
        );
      }

      const savedCount = dirtyEntriesList.length;
      setDraftEdits({});
      setAuditReason("");
      setActiveInlineCell(null);
      await load();
      if (!silent) {
        setMessage(
          `已保存 ${savedCount} 处成绩修改，总评与课程目标达成度已实时更新。`,
        );
      }
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存修改失败。");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateManualItem(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedComponent || busy) return;
    const maxNum = Number(newItemMaxScore);
    if (!Number.isFinite(maxNum) || maxNum <= 0 || maxNum > 1000) {
      setError("满分需在 1 到 1000 之间。");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestJson(`/api/teacher/gradebooks/${gradebookId}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          componentId: selectedComponent.id,
          name: newItemName.trim() || undefined,
          maxScore: maxNum,
        }),
      });
      setAddingItemOpen(false);
      setNewItemName("");
      setNewItemMaxScore("100");
      await load();
      setMessage("已新增成绩项，点击分数即可录入。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "新增成绩项失败。");
    } finally {
      setBusy(false);
    }
  }

  async function switchSiblingClassroom(
    sibling: NonNullable<
      Workspace["navigationContext"]
    >["siblingClassrooms"][number],
  ) {
    if (busy || switchingClassId) return;
    if (sibling.gradebookId === gradebookId) return;
    if (sibling.gradebookId) {
      router.push(
        `/teacher/courses/${courseId}/gradebook/${sibling.gradebookId}?classroomId=${encodeURIComponent(sibling.classroomId)}`,
      );
      return;
    }
    if (!sibling.canCreate || !sibling.expectedSchemeId) {
      router.push(
        `/teacher/courses/${courseId}/gradebook?classroomId=${encodeURIComponent(sibling.classroomId)}`,
      );
      return;
    }
    setSwitchingClassId(sibling.classroomId);
    setError(null);
    try {
      const created = (await requestJson(
        `/api/teacher/courses/${courseId}/gradebooks`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            classroomId: sibling.classroomId,
            expectedSchemeId: sibling.expectedSchemeId,
          }),
        },
      )) as { id: string };
      router.push(
        `/teacher/courses/${courseId}/gradebook/${created.id}?classroomId=${encodeURIComponent(sibling.classroomId)}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "切换班级形成性评价数据失败。");
      setSwitchingClassId(null);
    }
  }

  async function action(url: string, body?: unknown) {
    if (busy) return;
    if (url.endsWith("/publish") && dirtyEntriesList.length > 0) {
      const ok = await commitDraftEdits(true);
      if (!ok) return;
    }
    setRetryPlatformSync(false);
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = (await requestJson(url, {
        method: "POST",
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })) as {
        closedSessionCount?: number;
        studentCount?: number;
        syncedCount?: number;
        reusedCount?: number;
        outcomeAttainment?: {
          generated: boolean;
          code?: string;
          message?: string;
        };
      };
      const refreshed = await load();
      if (url.endsWith("/execute")) {
        setPreview(null);
        setFile(null);
        setFileInputVersion((value) => value + 1);
        sourcesDialogRef.current?.close();
      }
      if (refreshed) {
        if (url.endsWith("/publish")) {
          const attainmentGenerated =
            result.outcomeAttainment?.generated ?? true;
          setMessage(
            attainmentGenerated
              ? "已发布正式成绩并同步固化课程目标达成度快照，可直接导出完整成绩单。"
              : `已发布正式成绩（提示：${result.outcomeAttainment?.message ?? "当前尚未配置课程目标映射，达成度暂未生成"}）。`,
          );
        } else if (url.endsWith("/execute")) {
          setMessage(
            outcomeTable.readiness.ready
              ? "外部成绩已导入，表中已实时自动算出每位学生的总评与课程目标达成度。"
              : "外部成绩已导入并自动算出总评；当前课程尚未配置课程目标权重映射，请按上方提示补齐。",
          );
        } else if (url.endsWith("/attendance-sync")) {
          setMessage(
            `考勤已汇总 ${result.closedSessionCount ?? 0} 个已结束场次，更新 ${result.syncedCount ?? 0} 人，总评与达成度已自动重算。`,
          );
        } else {
          setMessage("成绩与课程目标达成度已自动更新。");
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "操作失败。");
    } finally {
      setBusy(false);
    }
  }

  async function syncPlatformData(confirmed = false) {
    if (busy) return;
    if (!selectedPlatformSources.length && !shouldSyncAttendance) {
      setRetryPlatformSync(false);
      setError("请先为需要导入的成绩类别选择平台来源。");
      setMessage(null);
      return;
    }
    const selectedComponentIds = new Set(
      selectedPlatformSources.map((source) => source.componentId),
    );
    if (shouldSyncAttendance && platformAttendanceTarget)
      selectedComponentIds.add(platformAttendanceTarget.id);
    if (
      !confirmed &&
      data?.items.some(
        (item) =>
          item.enabled &&
          item.sourceType === "TEMPLATE_IMPORT" &&
          selectedComponentIds.has(item.componentId),
      )
    ) {
      setPlatformConfirmOpen(true);
      return;
    }
    setBusy(true);
    setRetryPlatformSync(false);
    setError(null);
    setMessage("正在同步平台成绩并自动核算总评与达成度…");
    let syncedCount = 0;
    let reusedCount = 0;
    let publishedSubmissionCount = 0;
    let closedSessionCount = 0;
    const failures: string[] = [];
    try {
      for (const source of selectedPlatformSources) {
        try {
          const result = (await requestJson(
            `/api/teacher/gradebooks/${gradebookId}/platform-sync`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                componentId: source.componentId,
                assignmentId: source.assignmentId,
              }),
            },
          )) as {
            publishedSubmissionCount?: number;
            syncedCount?: number;
            reusedCount?: number;
          };
          publishedSubmissionCount += result.publishedSubmissionCount ?? 0;
          syncedCount += result.syncedCount ?? 0;
          reusedCount += result.reusedCount ?? 0;
        } catch (caught) {
          failures.push(
            `${source.title}：${caught instanceof Error ? caught.message : "同步失败"}`,
          );
        }
      }
      if (shouldSyncAttendance && platformAttendanceTarget) {
        try {
          const result = (await requestJson(
            `/api/teacher/gradebooks/${gradebookId}/attendance-sync`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                componentId: platformAttendanceTarget.id,
              }),
            },
          )) as {
            closedSessionCount?: number;
            syncedCount?: number;
            reusedCount?: number;
          };
          closedSessionCount += result.closedSessionCount ?? 0;
          syncedCount += result.syncedCount ?? 0;
          reusedCount += result.reusedCount ?? 0;
        } catch (caught) {
          failures.push(
            `考勤：${caught instanceof Error ? caught.message : "同步失败"}`,
          );
        }
      }
      const refreshed = await load();
      if (failures.length) {
        setRetryPlatformSync(true);
        setError(`部分平台数据未同步：${failures.join("；")}`);
      } else {
        sourcesDialogRef.current?.close();
        if (refreshed) {
          setMessage(
            `已同步 ${selectedPlatformSources.length} 个作业/考试来源（${publishedSubmissionCount} 份成绩）${shouldSyncAttendance ? `及 ${closedSessionCount} 个考勤场次` : ""}（更新 ${syncedCount} 条，复用 ${reusedCount} 条），总评与课程目标达成度已在表内实时更新。`,
          );
        }
      }
    } catch (caught) {
      setRetryPlatformSync(false);
      setError(caught instanceof Error ? caught.message : "同步平台成绩失败。");
      setMessage(null);
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    if (!file || busy) return;
    setPreview(null);
    setMessage(null);
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("idempotencyKey", crypto.randomUUID());
    try {
      setPreview(
        (await requestJson(`/api/teacher/gradebooks/${gradebookId}/imports`, {
          method: "POST",
          body: form,
        })) as typeof preview,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "预览失败。");
    } finally {
      setBusy(false);
    }
  }

  const filteredStudents = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (data?.students ?? []).filter((student) => {
      if (
        kw &&
        !`${student.studentNo ?? ""} ${student.displayName}`
          .toLowerCase()
          .includes(kw)
      ) {
        return false;
      }
      if (abnormalOnly && !isStudentAbnormal(student)) {
        return false;
      }
      return true;
    });
  }, [abnormalOnly, data?.students, isStudentAbnormal, keyword]);

  const PAGE_SIZE = 30;
  const totalPages = Math.max(
    1,
    Math.ceil(filteredStudents.length / PAGE_SIZE),
  );
  const currentPage = Math.min(page, totalPages);
  const visibleStudents = filteredStudents.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const selectedComponent = enabledComponents.find(
    ({ id }) => id === itemFilter,
  );
  const visibleItems = (data?.items ?? []).filter(
    (item) => item.enabled && (!itemFilter || item.componentId === itemFilter),
  );
  const statusLabel = (value: string) =>
    statusOptions.find(([status]) => status === value)?.[1] ?? "其他";

  const returnOriginMeta = {
    type: "gradebook-detail" as const,
    courseId,
    gradebookId,
    classroomId: data?.gradebook.classroom.id ?? null,
  };

  const assessmentSchemeHref = withTeacherReturnOrigin(
    `/teacher/courses/${courseId}/assessment-scheme`,
    returnOriginMeta,
  );
  const exportHref = `/api/teacher/gradebooks/${gradebookId}/export`;
  if (!data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        {error ?? "正在加载形成性评价数据…"}
        {error ? (
          <button
            type="button"
            className="ml-3 font-medium text-sky-700 underline"
            onClick={() =>
              retryPlatformSync ? void syncPlatformData() : void load()
            }
          >
            {retryPlatformSync ? "重试所选来源" : "刷新形成性评价数据"}
          </button>
        ) : null}
      </div>
    );
  }

  const gradeSources = data.currentGradeSources ?? [];
  const gradeSourceLabels = [
    gradeSources.some((source) =>
      ["PLATFORM_DATA", "PLATFORM_ASSIGNMENT", "ATTENDANCE"].includes(source),
    ) && "平台数据",
    gradeSources.includes("TEMPLATE_IMPORT") && "外部导入",
    gradeSources.includes("MANUAL") && "手动录入",
  ].filter(Boolean);

  const showOutcomeInOverview =
    !itemFilter && outcomeTable.readiness.ready && showOutcomeCols;

  function renderScoreBadge(
    val: number | string | null,
    specialStatus: string | undefined,
    isDirty: boolean,
  ) {
    const dot = isDirty ? (
      <span
        className="ml-1.5 inline-block size-1.5 rounded-full bg-sky-600 align-middle"
        title="待保存修改"
      />
    ) : null;
    if (
      specialStatus &&
      specialStatus !== "SCORED" &&
      specialStatus !== "COMPLETE"
    ) {
      if (specialStatus === "NOT_ENTERED" || specialStatus === "INCOMPLETE") {
        return <span className="text-slate-400">—{dot}</span>;
      }
      if (specialStatus === "EXEMPT") {
        return <span className="text-slate-500">免修{dot}</span>;
      }
      const isDanger =
        specialStatus === "ABSENT" || specialStatus === "CHEATING";
      return (
        <>
          <span
            className={`rounded px-1.5 py-0.5 font-medium ${
              isDanger
                ? "bg-rose-50 text-rose-700"
                : "bg-amber-50 text-amber-700"
            }`}
          >
            {statusLabel(specialStatus)}
          </span>
          {dot}
        </>
      );
    }
    if (val === null || val === "") {
      return <span className="text-slate-400">—{dot}</span>;
    }
    const num = typeof val === "number" ? val : Number(val);
    const formatted = Number.isFinite(num) ? roundHalfUp(num, 2).toFixed(2) : val;
    if (Number.isFinite(num) && num < 60) {
      return (
        <>
          <span className="rounded bg-rose-50 px-1.5 py-0.5 font-bold text-rose-700 tabular-nums">
            {formatted}
          </span>
          {dot}
        </>
      );
    }
    return (
      <span className="text-slate-900 tabular-nums">
        {formatted}
        {dot}
      </span>
    );
  }

  function renderLiveFinal(live: LiveStudentGradePreview | undefined) {
    if (!live) return <span className="text-slate-400">—</span>;
    if (live.effectiveStatus !== "SCORED") {
      if (live.effectiveStatus === "NOT_ENTERED") {
        return <span className="text-slate-400">待录齐</span>;
      }
      return (
        <span className="font-semibold text-amber-700">
          {statusLabel(live.effectiveStatus)}
        </span>
      );
    }
    if (live.effectiveScore === null) {
      return <span className="text-slate-400">—</span>;
    }
    return (
      <span
        className={`font-bold tabular-nums ${
          live.effectiveScore < 60 ? "text-rose-700" : "text-sky-700"
        }`}
      >
        {live.effectiveScore.toFixed(2)}
      </span>
    );
  }

  function renderSavedOrLiveFinal(
    saved: NonNullable<Student["latestGrade"]>,
    live: LiveStudentGradePreview | undefined,
  ) {
    if (saved.effectiveStatus === "SCORED" && saved.effectiveScore != null) {
      const scoreNum = Number(saved.effectiveScore);
      return (
        <span
          className={`font-bold tabular-nums ${
            scoreNum < 60 ? "text-rose-700" : "text-sky-700"
          }`}
        >
          {scoreNum.toFixed(2)}
        </span>
      );
    }
    if (saved.effectiveStatus !== "NOT_ENTERED") {
      return (
        <span className="font-semibold text-amber-700">
          {statusLabel(saved.effectiveStatus)}
        </span>
      );
    }
    return renderLiveFinal(live);
  }

  function startInlineCell(studentId: string, colKey: string) {
    setActiveInlineCell({ studentId, colKey });
    pendingFocusInputIdRef.current = `grade-inp-${studentId}-${colKey}`;
  }

  function renderEditableScoreCell(params: {
    student: Student;
    nextStudentId: string | null;
    targetType: "item" | "new-component";
    targetId: string;
    maxScore: number;
    persistedStatus: string;
    persistedScore: string | null;
    displayValue: number | string | null;
  }) {
    const {
      student,
      nextStudentId,
      targetType,
      targetId,
      maxScore,
      persistedStatus,
      persistedScore,
      displayValue,
    } = params;
    const colKey = `${targetType}-${targetId}`;
    const draftKey = `${targetType}:${targetId}:${student.id}`;
    const draft = draftEdits[draftKey];
    const isDirty = Boolean(draft);
    const curStatus = draft ? draft.status : persistedStatus;
    const curScore = draft ? draft.score : (persistedScore ?? "");

    const isSingleEditing =
      activeInlineCell?.studentId === student.id &&
      activeInlineCell.colKey === colKey;

    if (!isSingleEditing) {
      return (
        <button
          type="button"
          data-cell-trigger
          disabled={busy}
          aria-label={`修改${student.displayName}成绩`}
          onClick={() => startInlineCell(student.id, colKey)}
          className="-mx-2 w-20 cursor-text rounded-md border border-transparent px-2 py-1 text-left transition hover:border-slate-200 hover:bg-slate-50"
        >
          {renderScoreBadge(
            draft ? (curStatus === "SCORED" ? curScore : null) : displayValue,
            curStatus,
            isDirty,
          )}
        </button>
      );
    }

    const inputId = `grade-inp-${student.id}-${colKey}`;

    const handleScoreInput = (raw: string) => {
      if (raw === "") {
        stageDraftEdit(targetType, targetId, student.id, "SCORED", "");
        return;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const clamped = Math.max(0, Math.min(maxScore, parsed));
      stageDraftEdit(
        targetType,
        targetId,
        student.id,
        "SCORED",
        String(clamped),
      );
    };

    const handleStatusPick = (nextStatus: string) => {
      const nextScore =
        nextStatus === "SCORED"
          ? curScore !== ""
            ? curScore
            : (persistedScore ?? "60")
          : "";
      stageDraftEdit(targetType, targetId, student.id, nextStatus, nextScore);
      if (nextStatus !== "SCORED") {
        setActiveInlineCell(null);
      } else {
        pendingFocusInputIdRef.current = inputId;
      }
    };

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setActiveInlineCell(null);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (nextStudentId) {
          startInlineCell(nextStudentId, colKey);
        } else {
          setActiveInlineCell(null);
        }
      }
    };

    const statusPillBar = (
      <div className="absolute top-full left-0 z-30 mt-1 inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 whitespace-nowrap shadow-md">
        {QUICK_PILL_STATUSES.map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => handleStatusPick(val)}
            className={`rounded-md px-2 py-0.5 text-xs transition ${
              curStatus === val
                ? "bg-[#0369a1] font-medium text-white"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    );

    return (
      <div data-inline-editor className="relative -mx-2 inline-block">
        {curStatus === "SCORED" ? (
          <input
            id={inputId}
            type="number"
            min="0"
            max={maxScore}
            step="any"
            value={curScore}
            placeholder={`0-${maxScore}`}
            onChange={(e) => handleScoreInput(e.target.value)}
            onKeyDown={handleKeyDown}
            className="h-7 w-16 rounded-md border border-sky-600 bg-white px-2 text-xs font-semibold text-slate-900 tabular-nums shadow-sm ring-2 ring-sky-600/15 focus:outline-none"
          />
        ) : (
          <div className="inline-flex h-7 w-16 items-center rounded-md border border-sky-600 bg-white px-2 text-xs font-semibold text-amber-700 ring-2 ring-sky-600/15">
            {statusLabel(curStatus)}
          </div>
        )}
        {statusPillBar}
      </div>
    );
  }

  const navCourses = onReportReadiness
    ? []
    : (data.navigationContext?.courses ?? []);
  const siblingClassrooms = onReportReadiness
    ? []
    : (data.navigationContext?.siblingClassrooms ?? []);

  return (
    <div className="space-y-3">
      {/* 1. 极简一体化顶栏：课程切换 + 同课平行班秒切 + 核心动作 */}
      <header className="flex flex-wrap items-center justify-between gap-3 lg:flex-nowrap">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">

          {navCourses.length > 1 && !fromQualityReport ? (
            <select
              aria-label="切换形成性评价数据"
              value={courseId}
              onChange={(event) => {
                const nextCourseId = event.target.value;
                const target = navCourses.find((c) => c.id === nextCourseId);
                if (!target) return;
                if (target.primaryGradebookId) {
                  router.push(
                    `/teacher/courses/${target.id}/gradebook/${target.primaryGradebookId}`,
                  );
                } else {
                  router.push(`/teacher/courses/${target.id}/gradebook`);
                }
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {navCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900">
              {data.gradebook.course.name}
            </span>
          )}

          {fromQualityReport ? (
            <span
              title="当前从教学质量报告进入核对，已锁定本教学班以防误切"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-[#0369a1]"
            >
              {data.gradebook.classroom.name}
              <span className="text-[11px] font-medium text-sky-700/80">
                · 核对中
              </span>
            </span>
          ) : siblingClassrooms.length > 0 ? (
            <div className="min-w-0 max-w-[min(100%,460px)] rounded-lg border border-slate-200 bg-white p-0.5">
              <DraggableHorizontalStrip
                ariaLabel="同课程教学班切换"
                fadeBg="#ffffff"
                trackClassName="gap-1"
              >
                {siblingClassrooms.map((sibling) => {
                  const isCurrent = sibling.gradebookId === gradebookId;
                  const isSwitching = switchingClassId === sibling.classroomId;
                  return (
                    <button
                      key={sibling.classroomId}
                      type="button"
                      disabled={busy || Boolean(switchingClassId)}
                      aria-pressed={isCurrent}
                      title={sibling.classroomName}
                      onClick={() => void switchSiblingClassroom(sibling)}
                      className={`shrink-0 rounded-md px-2.5 py-1 text-xs whitespace-nowrap transition ${
                        isCurrent
                          ? "bg-sky-700 font-semibold text-white"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      {isSwitching ? "切换中…" : sibling.classroomName}
                    </button>
                  );
                })}
              </DraggableHorizontalStrip>
            </div>
          ) : (
            <span className="text-xs font-semibold text-slate-800">
              {data.gradebook.classroom.name}
            </span>
          )}

          <span
            className={`rounded px-2 py-0.5 text-xs font-medium ${
              data.currentPublication
                ? "bg-emerald-50 text-emerald-700"
                : "border border-slate-200 bg-white text-slate-600"
            }`}
          >
            {data.currentPublication
              ? `已发布 v${data.currentPublication.versionNumber}`
              : "草稿"}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 lg:shrink-0 lg:flex-nowrap">
          <GradeTemplateButton key={gradebookId} courseId={courseId} gradebookId={gradebookId} disabled={busy || dirtyEntriesList.length > 0 || Boolean(file || preview) || !data.students.length} />
          <div className="relative" data-more-dropdown>
            <button
              type="button"
              onClick={() => setMoreMenuOpen((open) => !open)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-sky-400"
            >
              <Download aria-hidden="true" className="size-3.5" />
              导出与更多
              <ChevronDown className="size-3.5 text-slate-400" />
            </button>

            {moreMenuOpen ? (
              <div className="absolute right-0 z-30 mt-1.5 grid w-60 max-w-[calc(100vw-2rem)] gap-1 rounded-lg border border-slate-200 bg-white p-1 text-xs shadow-lg">
                {data.students.length > 0 ? (
                  <>
                    <a
                      href={exportHref}
                      onClick={(event) => {
                        setMoreMenuOpen(false);
                        if (
                          data.hasOutcomeAttainment ||
                          outcomeTable.readiness.ready
                        )
                          return;
                        event.preventDefault();
                        setExportWithoutAttainmentOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-md bg-green-50 p-2 text-left text-green-800 hover:bg-green-100 focus-visible:bg-green-100"
                    >
                      <FileSpreadsheet
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      {data.currentPublication
                        ? "成绩单（含课程目标达成度）"
                        : "成绩单（含课程目标达成度）· 草稿"}
                    </a>
                    <a
                      href={exportHref + "?format=basic"}
                      onClick={() => setMoreMenuOpen(false)}
                      className="flex w-full items-center gap-2 rounded-md bg-green-50 p-2 text-left text-green-800 hover:bg-green-100 focus-visible:bg-green-100"
                    >
                      <FileSpreadsheet
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      成绩单（不含课程目标达成度）
                      {!data.currentPublication && " · 草稿"}
                    </a>
                  </>
                ) : (
                  <span className="flex items-center gap-2 p-2 text-slate-400">
                    <FileSpreadsheet
                      aria-hidden="true"
                      className="size-4 shrink-0"
                    />
                    暂无学生成绩可导出
                  </span>
                )}

                {!fromQualityReport ? (
                  <Link
                    href={withTeacherReturnOrigin(
                      `/teacher/courses/${courseId}/quality-report?` +
                        new URLSearchParams({
                          ...(data.gradebook.classroom.id
                            ? { classroomId: data.gradebook.classroom.id }
                            : {}),
                          gradebookId,
                          ...(data.currentPublication?.id
                            ? { publicationId: data.currentPublication.id }
                            : {}),
                          ...(dirtyEntriesList.length === 0
                            ? { reviewed: "1" }
                            : {}),
                        }).toString(),
                      returnOriginMeta,
                    )}
                    onClick={() => setMoreMenuOpen(false)}
                    className="flex w-full items-center gap-2 rounded-md bg-purple-50 p-2 text-left text-purple-800 hover:bg-purple-100 focus-visible:bg-purple-100"
                  >
                    <FileText aria-hidden="true" className="size-4 shrink-0" />
                    生成教学质量报告
                  </Link>
                ) : null}

                <Link
                  href={assessmentSchemeHref}
                  onClick={() => setMoreMenuOpen(false)}
                  className="flex w-full items-center gap-2 rounded-md bg-yellow-50 p-2 text-left text-yellow-900 hover:bg-yellow-100 focus-visible:bg-yellow-100"
                >
                  <Network aria-hidden="true" className="size-4 shrink-0" />
                  考核方案与目标映射
                </Link>
              </div>
            ) : null}
          </div>

          <span
            aria-hidden="true"
            className="hidden h-5 w-px bg-slate-200 sm:inline-block"
          />

          <button
            type="button"
            disabled={busy || !data.students.length}
            onClick={() => setPublishConfirmOpen(true)}
            className="rounded-lg bg-[#0369a1] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
          >
            {busy
              ? "处理中…"
              : data.currentPublication
                ? "更新发布"
                : "发布成绩"}
          </button>

          {fromQualityReport && !onReportReadiness ? (
            dirtyEntriesList.length > 0 ? (
              <span
                title="当前有未保存的成绩修改，请先保存后再返回继续生成报告"
                className="inline-flex cursor-not-allowed items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800"
              >
                请先保存修改再返回报告
              </span>
            ) : (
              <Link
                href={withTeacherReturnOrigin(
                  `/teacher/courses/${courseId}/quality-report?` +
                    new URLSearchParams({
                      ...(data.gradebook.classroom.id
                        ? { classroomId: data.gradebook.classroom.id }
                        : {}),
                      gradebookId,
                      ...(data.currentPublication?.id
                        ? { publicationId: data.currentPublication.id }
                        : {}),
                      reviewed: "1",
                    }).toString(),
                  returnOriginMeta,
                )}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                完成核对，继续生成报告 →
              </Link>
            )
          ) : null}

          {!onReportReadiness && (
            <TeacherBackLink href={backHref}>{backLabel}</TeacherBackLink>
          )}
        </div>
      </header>

      {/* 反馈提示与错误横幅 */}
      {message && !sourcesDialogOpen ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800"
        >
          <span>{message}</span>
          <button
            type="button"
            onClick={() => setMessage(null)}
            className="p-0.5 text-emerald-700 hover:text-emerald-950"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {error && !sourcesDialogOpen ? (
        <div
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <span>{error}</span>
          <button
            type="button"
            className="shrink-0 font-semibold underline"
            onClick={() => void load()}
          >
            重试
          </button>
        </div>
      ) : null}

      {/* 2. 未配置课程目标/映射时的主动提醒条（已配置时完全隐藏，零空间浪费） */}
      {!outcomeTable.readiness.ready ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50/80 px-4 py-2.5 text-xs"
        >
          <div className="space-y-0.5">
            <span className="font-semibold text-amber-900">
              提醒：
              {outcomeTable.readiness.reasonCode ===
              "SYLLABUS_OUTCOMES_REQUIRED"
                ? "当前考核方案尚未关联正式教学大纲的课程目标"
                : `课程目标 ${outcomeTable.readiness.missingOutcomeCodes.join("、")} 尚未配置考核项目权重映射`}
            </span>
            <span className="ml-2 text-amber-800/90">
              分项与总评已自动计算完成；补齐目标映射并发布方案后，下方表格将直接生成各课程目标的「加权得分」与「达成度」列。
            </span>
          </div>
          <Link
            href={assessmentSchemeHref}
            className="shrink-0 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
          >
            立即配置目标映射 →
          </Link>
        </div>
      ) : null}

      {/* 3. 一体化成绩与目标达成度实时主表 */}
      <section className="overflow-visible rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="tablist" onKeyDown={moveTabFocus}
              aria-label="筛选成绩考核项目"
              className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-0.5 text-xs"
            >
              <button
                type="button"
                role="tab"
                aria-selected={itemFilter === ""}
                tabIndex={itemFilter === "" ? 0 : -1}
                onClick={() => {
                  setItemFilter("");
                  setAddingItemOpen(false);
                  setActiveInlineCell(null);
                  setPage(1);
                }}
                className={`shrink-0 rounded-md px-2.5 py-1 transition ${
                  itemFilter === ""
                    ? "bg-white font-semibold text-sky-700 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                考核总览
              </button>
              {enabledComponents.map((component) => {
                const active = itemFilter === component.id;
                return (
                  <button
                    key={component.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => {
                      setItemFilter(component.id);
                      setAddingItemOpen(false);
                      setActiveInlineCell(null);
                      setPage(1);
                    }}
                    className={`shrink-0 rounded-md px-2.5 py-1 transition ${
                      active
                        ? "bg-white font-semibold text-sky-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {component.name} {Number(component.weight)}%
                  </button>
                );
              })}
            </div>

            {selectedComponent ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setNewItemName(
                    `${selectedComponent.name} ${visibleItems.length + 1}`,
                  );
                  setNewItemMaxScore("100");
                  setAddingItemOpen((v) => !v);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-1 text-xs font-medium text-sky-700 transition hover:border-sky-500 hover:bg-sky-50/50"
              >
                <Plus className="size-3.5" />
                新增成绩项
              </button>
            ) : null}
          </div>

          <button
            type="button"
            disabled={busy}
            aria-haspopup="dialog"
            onClick={() => {
              sourcesDialogRef.current?.showModal();
              setSourcesDialogOpen(true);
              setError(null);
              setMessage(null);
            }}
            className="ml-auto inline-flex shrink-0 items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:opacity-50"
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${busy ? "animate-spin" : ""}`}
            />
            同步与导入
          </button>

          <div className="flex w-full flex-wrap items-center gap-2 text-xs">
            <span className="mr-1 hidden text-slate-500 tabular-nums lg:inline">
              {data.students.length} 人 · 均分{" "}
              <strong className="font-semibold text-slate-800">
                {classStats.avg !== null ? classStats.avg.toFixed(1) : "—"}
              </strong>{" "}
              · 及格率{" "}
              <strong className="font-semibold text-slate-800">
                {classStats.passRate !== null ? `${classStats.passRate}%` : "—"}
              </strong>
            </span>

            {!itemFilter && outcomeTable.readiness.ready ? (
              <button
                type="button"
                onClick={() => setShowOutcomeCols((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 transition ${
                  showOutcomeCols
                    ? "border-sky-300 bg-sky-50 font-medium text-sky-800"
                    : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                }`}
              >
                {showOutcomeCols ? "收起目标列" : "展开目标列"}
              </button>
            ) : null}

            <div className="group relative inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setAbnormalOnly((v) => !v);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 tabular-nums transition ${
                  abnormalOnly
                    ? "border-rose-300 bg-rose-50 font-semibold text-rose-700"
                    : "border-slate-200 bg-white text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>不及格 / 异常 ({abnormalStudentCount})</span>
                <HelpCircle
                  aria-hidden="true"
                  className="size-3.5 text-slate-400"
                />
              </button>
              <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 hidden w-64 rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-50 shadow-lg group-hover:block">
                筛选总评或任一分项低于 60 分，以及缺考/缓考等特殊状态学生。
              </div>
            </div>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 size-3.5 text-slate-400" />
              <input
                aria-label="搜索学生姓名或学号"
                placeholder="搜索姓名或学号"
                type="search"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setPage(1);
                }}
                className="w-36 rounded-lg border border-slate-200 bg-slate-50/60 py-1 pr-2.5 pl-7 text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none sm:w-44"
              />
            </div>
          </div>
        </div>

        {/* 新增手动成绩项内联条 */}
        {addingItemOpen && selectedComponent ? (
          <form
            onSubmit={handleCreateManualItem}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-700">
                在「{selectedComponent.name}」新增成绩项：
              </span>
              <input
                type="text"
                required
                maxLength={120}
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="成绩项名称"
                className="w-44 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs focus:border-sky-600 focus:outline-none"
              />
              <label className="inline-flex items-center gap-1 text-slate-600">
                <span>满分</span>
                <input
                  type="number"
                  required
                  min="1"
                  max="1000"
                  step="any"
                  value={newItemMaxScore}
                  onChange={(e) => setNewItemMaxScore(e.target.value)}
                  className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs tabular-nums focus:border-sky-600 focus:outline-none"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAddingItemOpen(false)}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-sky-700 px-3 py-1 font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                创建并录分
              </button>
            </div>
          </form>
        ) : null}

        {/* 未保存修改提示条（平时完全隐藏） */}
        {dirtyEntriesList.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50/70 px-4 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-sky-900">
                已修改 {dirtyEntriesList.length}{" "}
                处成绩（表中总评、课程目标加权得分/达成度及表底平均分已实时更新）
              </span>
              <input
                type="text"
                maxLength={500}
                value={auditReason}
                onKeyDown={(event) =>
                  completePlaceholderExampleOnTab(event, setAuditReason)
                }
                onChange={(e) => setAuditReason(e.target.value)}
                placeholder="选填修改备注（如：卷面复核 / 平时表现调整，Tab 补全）"
                className="w-64 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={discardDraftEdits}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                撤销
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void commitDraftEdits()}
                className="rounded-lg bg-sky-700 px-3 py-1 font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {busy ? "保存中…" : "保存修改"}
              </button>
            </div>
          </div>
        ) : null}

        {selectedComponent && visibleItems.length === 0 ? (
          <p
            role="status"
            className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-xs text-slate-600"
          >
            「{selectedComponent.name}」暂无独立成绩项，可点击上方「+
            新增成绩项」在线录分，或通过「同步与导入」批量导入。
          </p>
        ) : null}

        {/* 主表格区域 */}
        <div className="isolate max-h-[640px] overflow-auto">
          {data.students.length ? (
            <table className="min-w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-20 bg-slate-50 text-slate-600">
                <tr className="border-b border-slate-200">
                  <th
                    rowSpan={showOutcomeInOverview ? 2 : 1}
                    className="sticky left-0 z-30 min-w-36 border-r border-slate-200 bg-slate-50 px-3.5 py-2.5 align-middle font-semibold text-slate-800"
                  >
                    学号 / 姓名
                  </th>

                  {!itemFilter &&
                    enabledComponents.map((component) => (
                      <th
                        key={component.id}
                        rowSpan={showOutcomeInOverview ? 2 : 1}
                        className="border-b border-slate-200 bg-slate-50 px-3 py-2 align-middle font-medium whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setItemFilter(component.id);
                            setPage(1);
                          }}
                          className="text-left transition hover:text-sky-700"
                        >
                          <div className="font-semibold text-slate-800">
                            {component.name}
                          </div>
                          <div className="font-normal text-slate-500">
                            {Number(component.weight)}%
                          </div>
                        </button>
                      </th>
                    ))}

                  {itemFilter &&
                    visibleItems.map((item) => (
                      <th
                        key={item.id}
                        className="min-w-28 border-b border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold whitespace-nowrap text-slate-700"
                      >
                        <div>{item.name}</div>
                        <div className="text-[11px] font-normal text-slate-500">
                          满分 {Number(item.maxScore)}
                        </div>
                      </th>
                    ))}

                  {selectedComponent ? (
                    <th
                      scope="col"
                      className="border-b border-l border-slate-200 bg-slate-50 px-3.5 py-2.5 font-semibold whitespace-nowrap text-sky-700"
                    >
                      {selectedComponent.name}汇总 (
                      {Number(selectedComponent.weight)}%)
                    </th>
                  ) : null}

                  {!itemFilter && (
                    <th
                      rowSpan={showOutcomeInOverview ? 2 : 1}
                      className="border-b border-l border-slate-200 bg-slate-50 px-3.5 py-2.5 align-middle font-semibold whitespace-nowrap text-sky-700"
                    >
                      总评成绩
                    </th>
                  )}

                  {showOutcomeInOverview &&
                    outcomeTable.outcomes.map((outcome) => (
                      <th
                        key={outcome.outcomeId}
                        colSpan={2}
                        title={outcome.title}
                        className="border-b border-l border-slate-200 bg-slate-50 px-2.5 py-1.5 text-center font-semibold whitespace-nowrap text-slate-800"
                      >
                        {outcome.displayLabel}
                        <span className="ml-1 font-normal text-slate-500">
                          （满分{outcome.maximum}）
                        </span>
                      </th>
                    ))}

                  {!itemFilter && (
                    <th
                      rowSpan={showOutcomeInOverview ? 2 : 1}
                      className="border-b border-l border-slate-200 bg-slate-50 px-3 py-2.5 align-middle font-medium whitespace-nowrap text-slate-600"
                    >
                      特殊状态
                    </th>
                  )}
                </tr>

                {showOutcomeInOverview ? (
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    {outcomeTable.outcomes.flatMap((outcome) => [
                      <th
                        key={`${outcome.outcomeId}-w`}
                        className="border-l border-slate-200 bg-slate-50 px-2.5 py-1.5 font-normal whitespace-nowrap"
                      >
                        加权得分
                      </th>,
                      <th
                        key={`${outcome.outcomeId}-i`}
                        className="bg-slate-50 px-2.5 py-1.5 font-normal whitespace-nowrap"
                      >
                        达成度
                      </th>,
                    ])}
                  </tr>
                ) : null}
              </thead>

              <tbody className="divide-y divide-slate-100">
                {visibleStudents.map((student, rowIdx) => {
                  const nextStudentId = visibleStudents[rowIdx + 1]?.id ?? null;
                  const liveGrade = liveGradesByStudentId[student.id];
                  const studentOutcomeMap =
                    outcomeTable.studentOutcomes[student.id] ?? {};

                  return (
                    <tr
                      id={"report-student-" + student.id}
                      key={student.id}
                      className="bg-white transition-colors hover:bg-slate-50/70"
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-200 bg-inherit px-3.5 py-2 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 tabular-nums">
                          {student.studentNo ?? "—"}
                        </div>
                        <div className="text-slate-500">
                          {student.displayName}
                        </div>
                      </td>

                      {/* 总览视图下的各分项列（单子项或空分项支持直接原地改分；多子项点击自动展开子项编辑） */}
                      {!itemFilter &&
                        enabledComponents.map((component) => {
                          const compItems =
                            studentGradeItems(itemsByComponentId[component.id] ?? [], component.id, student.id);
                          const compSnap = liveGrade?.components[component.id];
                          const displayScore =
                            compSnap?.status === "COMPLETE" &&
                            compSnap.displayScore !== null
                              ? compSnap.displayScore
                              : null;

                          if (compItems.length === 1) {
                            const item = compItems[0];
                            if (item) {
                              const rev = item.entries.find(
                                (e) => e.studentId === student.id,
                              )?.revisions[0];
                              return (
                                <td
                                  key={component.id}
                                  className="px-3 py-2 whitespace-nowrap"
                                >
                                  {renderEditableScoreCell({
                                    student,
                                    nextStudentId,
                                    targetType: "item",
                                    targetId: item.id,
                                    maxScore: Number(item.maxScore),
                                    persistedStatus:
                                      rev?.status ?? "NOT_ENTERED",
                                    persistedScore:
                                      rev?.score != null
                                        ? String(Number(rev.score))
                                        : null,
                                    displayValue: displayScore,
                                  })}
                                </td>
                              );
                            }
                          }

                          if (compItems.length === 0) {
                            return (
                              <td
                                key={component.id}
                                className="px-3 py-2 whitespace-nowrap"
                              >
                                {renderEditableScoreCell({
                                  student,
                                  nextStudentId,
                                  targetType: "new-component",
                                  targetId: component.id,
                                  maxScore: Number(component.fullScore ?? 100),
                                  persistedStatus:
                                    compSnap?.status === "EXEMPT"
                                      ? "EXEMPT"
                                      : compSnap?.status === "COMPLETE"
                                        ? "SCORED"
                                        : "NOT_ENTERED",
                                  persistedScore:
                                    displayScore !== null
                                      ? String(displayScore)
                                      : null,
                                  displayValue: displayScore,
                                })}
                              </td>
                            );
                          }

                          // 多子项聚合列：单击直接切入该分项明细并定位到该生的第一个子成绩项
                          const firstSubItem = compItems[0];
                          return (
                            <td
                              key={component.id}
                              className="px-3 py-2 whitespace-nowrap"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setItemFilter(component.id);
                                  if (firstSubItem) {
                                    startInlineCell(
                                      student.id,
                                      `item-${firstSubItem.id}`,
                                    );
                                  }
                                }}
                                title={`由 ${compItems.length} 个子成绩项汇总，点击进入子项修改`}
                                className="-mx-2 rounded-md border border-transparent px-2 py-1 text-left transition hover:border-slate-200 hover:bg-slate-50"
                              >
                                {renderScoreBadge(
                                  displayScore,
                                  compSnap?.status,
                                  false,
                                )}
                              </button>
                            </td>
                          );
                        })}

                      {/* 分项明细视图下的各子成绩项列 */}
                      {itemFilter &&
                        visibleItems.map((item) => {
                          const rev = item.entries.find(
                            (entry) => entry.studentId === student.id,
                          )?.revisions[0];
                          const numScore =
                            rev?.score != null ? Number(rev.score) : null;
                          return (
                            <td
                              key={item.id}
                              className="px-3 py-2 whitespace-nowrap"
                            >
                              {renderEditableScoreCell({
                                student,
                                nextStudentId,
                                targetType: "item",
                                targetId: item.id,
                                maxScore: Number(item.maxScore),
                                persistedStatus: rev?.status ?? "NOT_ENTERED",
                                persistedScore:
                                  numScore !== null ? String(numScore) : null,
                                displayValue: numScore,
                              })}
                            </td>
                          );
                        })}

                      {/* 分项明细视图下的右侧该分项汇总列 */}
                      {selectedComponent ? (
                        <td className="border-l border-slate-200 px-3.5 py-2 font-semibold whitespace-nowrap tabular-nums">
                          {renderScoreBadge(
                            liveGrade?.components[selectedComponent.id]
                              ?.displayScore ?? null,
                            liveGrade?.components[selectedComponent.id]?.status,
                            false,
                          )}
                        </td>
                      ) : null}

                      {/* 总评成绩列（保留测试断言结构） */}
                      {!itemFilter && (
                        <td className="border-l border-slate-200 px-3.5 py-2 whitespace-nowrap tabular-nums">
                          {student.latestGrade &&
                          !dirtyStudentIds.has(student.id)
                            ? renderSavedOrLiveFinal(
                                student.latestGrade,
                                liveGrade,
                              )
                            : renderLiveFinal(liveGrade)}
                        </td>
                      )}

                      {/* 课程目标达成度双子列（加权得分 + 达成度，实时联动计算） */}
                      {showOutcomeInOverview &&
                        outcomeTable.outcomes.flatMap((outcome) => {
                          const cell = studentOutcomeMap[outcome.outcomeId];
                          return [
                            <td
                              key={`${outcome.outcomeId}-w`}
                              className="border-l border-slate-200 bg-slate-50/35 px-2.5 py-2 whitespace-nowrap text-slate-700 tabular-nums"
                            >
                              {cell?.status === "INCLUDED" &&
                              cell.weightedScore !== null
                                ? cell.weightedScore.toFixed(2)
                                : "—"}
                            </td>,
                            <td
                              key={`${outcome.outcomeId}-i`}
                              className="bg-slate-50/35 px-2.5 py-2 whitespace-nowrap tabular-nums"
                            >
                              {cell?.status === "INCLUDED" &&
                              cell.attainmentIndex !== null ? (
                                <span
                                  className={
                                    cell.attained === false
                                      ? "rounded bg-rose-50 px-1.5 py-0.5 font-bold text-rose-700"
                                      : "font-medium text-slate-800"
                                  }
                                >
                                  {roundHalfUp(cell.attainmentIndex, 2).toFixed(2)}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>,
                          ];
                        })}

                      {!itemFilter && (
                        <td className="border-l border-slate-200 px-3 py-2 whitespace-nowrap text-slate-500">
                          {liveGrade?.specialLabel || "—"}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>

              {/* 表底全班平均分与整体课程目标达成度汇总行（对齐《完整成绩单.xlsx》） */}
              <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-800">
                {!selectedComponent ? (
                  <tr>
                    <td className="sticky left-0 z-30 border-r border-slate-200 bg-slate-50 px-3.5 py-2.5 whitespace-nowrap">
                      平均分 / 整体达成
                    </td>
                    {enabledComponents.map((component) => {
                      const scores = data.students
                        .map(
                          (s) =>
                            liveGradesByStudentId[s.id]?.components[
                              component.id
                            ]?.displayScore ?? null,
                        )
                        .filter((v): v is number => v !== null);
                      const compAvg =
                        scores.length > 0
                          ? (
                              scores.reduce((sum, v) => sum + v, 0) /
                              scores.length
                            ).toFixed(2)
                          : "—";
                      return (
                        <td
                          key={component.id}
                          className="px-3 py-2.5 whitespace-nowrap tabular-nums"
                        >
                          {compAvg}
                        </td>
                      );
                    })}
                    <td className="border-l border-slate-200 px-3.5 py-2.5 font-bold whitespace-nowrap text-sky-700 tabular-nums">
                      {classStats.avg !== null
                        ? classStats.avg.toFixed(2)
                        : "—"}
                    </td>
                    {showOutcomeInOverview &&
                      outcomeTable.outcomes.flatMap((outcome) => [
                        <td
                          key={`${outcome.outcomeId}-foot-w`}
                          className="border-l border-slate-200 px-2.5 py-2.5 whitespace-nowrap tabular-nums"
                        >
                          {outcome.meanWeightedScore !== null
                            ? outcome.meanWeightedScore.toFixed(2)
                            : "—"}
                        </td>,
                        <td
                          key={`${outcome.outcomeId}-foot-i`}
                          className={`px-2.5 py-2.5 font-bold whitespace-nowrap tabular-nums ${
                            outcome.attained === null
                              ? "text-slate-400"
                              : outcome.attained
                                ? "text-emerald-700"
                                : "text-rose-700"
                          }`}
                        >
                          {outcome.attainmentIndex !== null
                            ? roundHalfUp(outcome.attainmentIndex, 2).toFixed(2)
                            : "—"}
                        </td>,
                      ])}
                    <td className="border-l border-slate-200 px-3 py-2.5 font-normal whitespace-nowrap text-slate-500">
                      全班汇总
                    </td>
                  </tr>
                ) : (
                  <tr>
                    <td className="sticky left-0 z-30 border-r border-slate-200 bg-slate-50 px-3.5 py-2.5 whitespace-nowrap">
                      班级平均分
                    </td>
                    {visibleItems.map((item) => {
                      const vals = data.students
                        .map((s) => {
                          const draft = draftEdits[`item:${item.id}:${s.id}`];
                          if (draft) {
                            return draft.status === "SCORED" &&
                              draft.score !== ""
                              ? Number(draft.score)
                              : null;
                          }
                          const rev = item.entries.find(
                            (e) => e.studentId === s.id,
                          )?.revisions[0];
                          return rev?.status === "SCORED" && rev.score !== null
                            ? Number(rev.score)
                            : null;
                        })
                        .filter(
                          (v): v is number => v !== null && Number.isFinite(v),
                        );
                      const iAvg =
                        vals.length > 0
                          ? (
                              vals.reduce((sum, v) => sum + v, 0) / vals.length
                            ).toFixed(2)
                          : "—";
                      return (
                        <td
                          key={item.id}
                          className="px-3 py-2.5 whitespace-nowrap tabular-nums"
                        >
                          {iAvg}
                        </td>
                      );
                    })}
                    <td className="border-l border-slate-200 px-3.5 py-2.5 font-bold whitespace-nowrap text-sky-700 tabular-nums">
                      {(() => {
                        const vals = data.students
                          .map(
                            (s) =>
                              liveGradesByStudentId[s.id]?.components[
                                selectedComponent.id
                              ]?.displayScore ?? null,
                          )
                          .filter((v): v is number => v !== null);
                        return vals.length > 0
                          ? (
                              vals.reduce((sum, v) => sum + v, 0) / vals.length
                            ).toFixed(2)
                          : "—";
                      })()}
                    </td>
                  </tr>
                )}
              </tfoot>
            </table>
          ) : (
            <p className="p-6 text-xs text-slate-500">
              当前班级暂无在读学生，请先导入学生名单。
            </p>
          )}
        </div>

        {data.students.length > 0 && filteredStudents.length === 0 ? (
          <p className="border-t border-slate-100 px-4 py-4 text-center text-xs text-slate-500">
            当前筛选条件下没有匹配的学生记录。
          </p>
        ) : null}

        {/* 底栏：操作轻提示 + 来源 + 分页 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-xs text-slate-500">
          <span>
            来源：{gradeSourceLabels.join("、") || "暂无成绩"} ·
            单击任意分数直接输入（按 Enter 自动跳下一行，点击空白处完成）。
          </span>

          {totalPages > 1 ? (
            <div className="flex items-center gap-2">
              <span className="tabular-nums">
                第 {currentPage} / {totalPages} 页
              </span>
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
                className="rounded border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(currentPage + 1)}
                className="rounded border border-slate-200 px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          ) : (
            <span className="tabular-nums">
              共 {filteredStudents.length} 位学生
            </span>
          )}
        </div>
      </section>

      {/* 同步与导入弹窗 */}
      <dialog
        ref={sourcesDialogRef}
        aria-labelledby="gradebook-sources-title"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/35 open:flex"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setSourcesDialogOpen(false);
          setOpenMultiSourceGroup(null);
        }}
      >
        <div className="shrink-0 border-b border-slate-200 px-5 pt-5 pb-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2
                id="gradebook-sources-title"
                className="text-base font-semibold text-slate-900"
              >
                同步与导入
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                同步或导入完成后，系统自动在主表实时算出每位学生的总评与课程目标达成度。
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => sourcesDialogRef.current?.close()}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              关闭
            </button>
          </div>

          <div
            role="group"
            aria-label="选择成绩来源方式"
            className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            {(
              [
                ["platform", "同步平台数据"],
                ["external", "导入外部成绩 (.xlsx)"],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                disabled={busy}
                aria-pressed={sourceMode === mode}
                onClick={() => {
                  setSourceMode(mode);
                  setOpenMultiSourceGroup(null);
                  setError(null);
                  setMessage(null);
                }}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                  sourceMode === mode
                    ? "bg-white text-[#0369a1] shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {error ? (
            <p
              role="alert"
              className="mb-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-700"
            >
              {error}
            </p>
          ) : null}
          {message ? (
            <p
              role="status"
              className="mb-3 rounded-lg bg-sky-50 p-3 text-xs text-sky-800"
            >
              {message}
            </p>
          ) : null}

          {sourceMode === "platform" ? (
            <section aria-label="同步平台数据">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {sourceGroups.map((group) => {
                const isRegular = group.id === "regular";
                const hasAttendanceSource =
                  isRegular && Boolean(platformAttendanceTarget);
                const hasSources =
                  group.items.length > 0 || hasAttendanceSource;
                if (isMultiSourceGroup(group.id)) {
                  const multiSourceGroupId = group.id;
                  const selection = sourceSelections[multiSourceGroupId];
                  const allSelected =
                    group.items.length > 0 &&
                    selection.length === group.items.length;
                  return (
                    <div className="space-y-1 text-xs" key={group.id}>
                      <span className="block font-medium text-slate-700">
                        {group.label}
                      </span>
                      <div
                        className="relative"
                        data-gradebook-multi-source={multiSourceGroupId}
                      >
                        <button
                          type="button"
                          aria-label={`选择${group.label}`}
                          aria-expanded={
                            openMultiSourceGroup === multiSourceGroupId
                          }
                          disabled={busy || group.items.length === 0}
                          className="flex w-full items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-left text-xs disabled:opacity-50"
                          onClick={(event) => {
                            multiSourceTrigger.current = event.currentTarget;
                            setOpenMultiSourceGroup((current) =>
                              current === multiSourceGroupId
                                ? null
                                : multiSourceGroupId,
                            );
                          }}
                        >
                          <span>
                            {selection.length > 0
                              ? `已选 ${selection.length} 项`
                              : group.items.length > 0
                                ? `请选择${group.label}`
                                : "暂无可用来源"}
                          </span>
                          <ChevronDown size={14} aria-hidden="true" />
                        </button>
                        {openMultiSourceGroup === multiSourceGroupId &&
                        group.items.length > 0 ? (
                          <div
                            ref={multiSourcePopover}
                            popover="manual"
                            role="group"
                            aria-label={group.label}
                            className="fixed inset-auto z-30 m-0 overflow-auto rounded-md border border-slate-200 bg-white p-2 text-xs shadow-lg"
                          >
                            <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 font-medium text-slate-700 hover:bg-sky-50">
                              <input
                                type="checkbox"
                                checked={allSelected}
                                disabled={busy}
                                onChange={(event) => {
                                  setSourceSelections((current) => ({
                                    ...current,
                                    [multiSourceGroupId]: event.target.checked
                                      ? group.items.map(
                                          (item) => item.assignmentId,
                                        )
                                      : [],
                                  }));
                                  setError(null);
                                  setMessage(null);
                                  setRetryPlatformSync(false);
                                }}
                              />
                              该类全部已发布成绩
                            </label>
                            <div className="my-1 border-t" />
                            {group.items.map((item) => (
                              <label
                                className="flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-slate-700 hover:bg-sky-50"
                                key={item.assignmentId}
                              >
                                <input
                                  type="checkbox"
                                  checked={selection.includes(
                                    item.assignmentId,
                                  )}
                                  disabled={busy}
                                  onChange={(event) => {
                                    setSourceSelections((current) => {
                                      const selected = new Set(
                                        current[multiSourceGroupId],
                                      );
                                      if (event.target.checked)
                                        selected.add(item.assignmentId);
                                      else selected.delete(item.assignmentId);
                                      return {
                                        ...current,
                                        [multiSourceGroupId]: [...selected],
                                      };
                                    });
                                    setError(null);
                                    setMessage(null);
                                    setRetryPlatformSync(false);
                                  }}
                                />
                                <span>
                                  {item.typeLabel} · {item.title}
                                </span>
                              </label>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                }
                return (
                  <label className="space-y-1 text-xs" key={group.id}>
                    <span className="block font-medium text-slate-700">
                      {group.label}
                    </span>
                    <select
                      aria-label={group.label}
                      className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs"
                      disabled={busy || !hasSources}
                      value={sourceSelections[group.id]}
                      onChange={(event) => {
                        setSourceSelections((current) => ({
                          ...current,
                          [group.id]: event.target.value,
                        }));
                        setError(null);
                        setMessage(null);
                        setRetryPlatformSync(false);
                      }}
                    >
                      <option value="">
                        {hasSources ? `请选择${group.label}` : "暂无可用来源"}
                      </option>
                      {isRegular && attendancePercent ? group.items.filter(
                        item => !regularBinding || regularBinding === "assignment:" + item.assignmentId
                      ).map(item => (
                        <option key={item.assignmentId} value={item.assignmentId}>
                          考勤 {attendancePercent}% + {item.title} {100-attendancePercent}%
                        </option>
                      )) : group.items.length > 0 ? (
                        <option
                          value={
                            isRegular ? "__REGULAR_ASSIGNMENTS__" : "__ALL__"
                          }
                        >
                          {isRegular ? "平时作业" : "该类全部已发布成绩"}
                        </option>
                      ) : null}
                      {hasAttendanceSource && !attendancePercent ? (
                        <option value="__ATTENDANCE__">考勤</option>
                      ) : null}
                      {hasAttendanceSource && !attendancePercent && group.items.length > 0 ? (
                        <option value="__REGULAR_BOTH__">平时作业与考勤</option>
                      ) : null}
                      {!isRegular &&
                        group.items.map((item) => (
                          <option
                            key={item.assignmentId}
                            value={item.assignmentId}
                          >
                            {item.typeLabel} · {item.title}
                          </option>
                        ))}
                    </select>
                  </label>
                );
              })}
            </div>
            {data.assignments.some((item) => item.legacyBindingWarning) ? (
              <p className="mt-3 text-xs text-amber-800">
                存在旧作业分类与原形成性评价数据规则不一致的记录，原关联和历史成绩保留，不会自动迁移。
              </p>
            ) : null}
            {busy ? (
              <TaskProgressStrip
                className="sl-fade-slide mt-3"
                hint="正在同步所选作业、考试与考勤记录并重算总评与目标达成度…"
                label="正在同步平台成绩并自动计算…"
                tone="brand"
              />
            ) : null}
          </section>
        ) : null}

        {sourceMode === "external" ? (
          <section aria-label="导入外部成绩">
            {!preview ? (
              <div className="space-y-3">
                <FileDropzone
                  requirement="required"
                  key={fileInputVersion}
                  accept=".xls,.xlsx"
                  maxBytes={5 * 1024 * 1024}
                  ariaLabel="选择外部成绩文件"
                  buttonLabel="选择成绩表"
                  className="data-[file-selected]:border-solid data-[file-selected]:border-sky-500 data-[file-selected]:bg-sky-50 [&_[data-file-selection-summary]]:mt-2 [&_[data-file-selection-summary]]:inline-block [&_[data-file-selection-summary]]:max-w-full [&_[data-file-selection-summary]]:rounded-md [&_[data-file-selection-summary]]:bg-sky-100 [&_[data-file-selection-summary]]:px-2.5 [&_[data-file-selection-summary]]:py-1 [&_[data-file-selection-summary]]:text-sm [&_[data-file-selection-summary]]:font-semibold"
                  compact
                  description="支持系统模板及常见外部成绩表。按学号、姓名匹配学生，导入后由平台自动按权重算出总评及课程目标达成度。"
                  disabled={busy}
                  onFilesSelected={(files) => {
                    setFile(files[0] ?? null);
                    setPreview(null);
                  }}
                  selectedSummary={file?.name ?? null}
                  title="将外部成绩 Excel 文件拖拽到此处，或点击选择"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0369a1] hover:border-sky-300 hover:bg-sky-50"
                    download
                    href={`/api/teacher/gradebooks/system-template?gradebookId=${encodeURIComponent(gradebookId)}`}
                  >
                    <Download size={14} />
                    下载当前考核方案模板
                  </Link>
                </div>
                <TemplateFormatHint>
                  按当前考核方案的分项名称填写百分制成绩，权重由系统计算。
                </TemplateFormatHint>
                {busy ? (
                  <TaskProgressStrip
                    className="sl-fade-slide"
                    hint="正在读取工作表、匹配在读学生学号并校验分项成绩…"
                    label="正在解析外部成绩工作簿…"
                    tone="brand"
                  />
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-[#f0f9ff] px-3.5 py-2.5 text-xs">
                  <span className="text-slate-700">
                    已上传解析：
                    <strong className="ml-1 text-slate-900">
                      {file?.name ?? preview.sourceSheetName}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPreview(null);
                      setFile(null);
                      setFileInputVersion((v) => v + 1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                  >
                    更换文件 / 重新上传
                  </button>
                </div>
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-4 text-xs">
                  <p className="mb-1 font-semibold text-sky-900" role="status">
                    成绩预览已生成
                  </p>
                  <p>
                    已读取「{preview.sourceSheetName}
                    」中的分项成绩，确认导入后自动计算总评与课程目标达成度。有效{" "}
                    {preview.validRows} 行，错误 {preview.invalidRows} 行。
                  </p>
                  <p className="mt-1">
                    特殊状态 {preview.finalCount} 条
                    {preview.componentSummary.map(
                      ({ name, count }) => " · " + name + " " + count + " 条",
                    )}
                  </p>
                  {preview.rosterIssues.length > 0 && (() => {
                    const missingByStudent = new Map<
                      string,
                      { studentNo: string; studentName: string; components: string[] }
                    >();
                    for (const issue of preview.rosterIssues) {
                      for (const student of issue.missing) {
                        const key = `${student.studentNo}:${student.studentName}`;
                        const existing = missingByStudent.get(key) ?? {
                          studentNo: student.studentNo,
                          studentName: student.studentName,
                          components: [],
                        };
                        existing.components.push(issue.name);
                        missingByStudent.set(key, existing);
                      }
                    }
                    const missingList = [...missingByStudent.values()];
                    const shownList = missingList.slice(0, 6);
                    return (
                      <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                            <span
                              aria-hidden="true"
                              className="inline-block size-2 rounded-full bg-amber-500"
                            />
                            <span>
                              本次成绩表缺少 {missingList.length} 名在读学生的分项成绩
                            </span>
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              缺项留空 · 可继续导入
                            </span>
                          </div>
                        </div>
                        <p className="mt-1 text-slate-500">
                          未提供的分项保留原值或留空，不会计为零分；导入后可在成绩主表直接补录。
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {shownList.map((st) => (
                            <span
                              key={`${st.studentNo}-${st.studentName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
                            >
                              <span className="font-mono text-slate-500">
                                {st.studentNo}
                              </span>
                              <span className="font-medium text-slate-800">
                                {st.studentName}
                              </span>
                            </span>
                          ))}
                          {missingList.length > shownList.length ? (
                            <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-500">
                              等共 {missingList.length} 人
                            </span>
                          ) : null}
                        </div>
                        <details className="mt-2 border-t border-dashed border-slate-200 pt-2">
                          <summary className="cursor-pointer font-medium text-sky-700 hover:underline">
                            查看按分项缺人明细
                          </summary>
                          <div className="mt-1.5 space-y-1 text-slate-600">
                            {preview.rosterIssues.map(({ name, missing }) => (
                              <p key={name}>
                                <strong className="text-slate-800">{name}</strong>{" "}
                                缺 {missing.length} 人：
                                {missing
                                  .map(
                                    ({ studentNo, studentName }) =>
                                      `${studentNo} ${studentName}`,
                                  )
                                  .join("、")}
                              </p>
                            ))}
                          </div>
                        </details>
                      </div>
                    );
                  })()}
                  <GradeImportPreviewTable
                    rows={preview.rows}
                    statusLabel={statusLabel}
                  />
                </div>
              </div>
            )}
          </section>
        ) : null}
        </div>

        {/* 固定底栏：始终可见，无需下滑找确认按钮 */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
          {sourceMode === "platform" ? (
            <>
              <span className="text-xs text-slate-500">
                已选择 {selectedPlatformSources.length} 个作业/考试来源
                {shouldSyncAttendance ? "，含考勤" : ""}
              </span>
              <button
                type="button"
                disabled={
                  busy ||
                  (!selectedPlatformSources.length && !shouldSyncAttendance)
                }
                className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
                onClick={() => void syncPlatformData()}
              >
                {busy ? "正在同步并自动计算…" : "一键同步并计算达成度"}
              </button>
            </>
          ) : !preview ? (
            <>
              <span className="text-xs text-slate-500">
                支持 .xls / .xlsx 模板，点击右侧按钮上传并核对预览
              </span>
              <button
                disabled={busy || !file}
                className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition enabled:hover:bg-[#075985] disabled:opacity-50"
                onClick={() => void upload()}
                type="button"
              >
                {busy ? "正在解析…" : "上传并预览"}
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-slate-600">
                共 <strong>{preview.validRows}</strong> 行有效数据，错误{" "}
                <strong
                  className={
                    preview.invalidRows > 0
                      ? "text-rose-700"
                      : "text-emerald-700"
                  }
                >
                  {preview.invalidRows}
                </strong>{" "}
                行
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setPreview(null);
                    setFile(null);
                    setFileInputVersion((v) => v + 1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-300 hover:text-[#0369a1]"
                >
                  重新选择文件
                </button>
                <button
                  disabled={
                    busy ||
                    preview.invalidRows > 0 ||
                    preview.validRows === 0
                  }
                  className="rounded-lg bg-[#0369a1] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#075985] disabled:opacity-50"
                  onClick={() => setImportConfirmOpen(true)}
                  type="button"
                >
                  确认导入并自动计算（{preview.validRows} 行）
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>

      {/* 二次确认对话框组 */}
      <ConfirmDialog
        open={exportWithoutAttainmentOpen}
        title="当前课程尚未完成课程目标映射配置"
        tone="warning"
        busy={false}
        confirmLabel="继续导出基础成绩单"
        cancelLabel="取消"
        onCancel={() => setExportWithoutAttainmentOpen(false)}
        onConfirm={() => {
          setExportWithoutAttainmentOpen(false);
          window.location.assign(exportHref + "?format=basic");
        }}
      >
        <p>可以继续导出成绩单，但不包含目标加权得分和达成度列。</p>
        <Link
          className="mt-2 inline-block font-medium text-sky-700 underline"
          href={assessmentSchemeHref}
        >
          前往配置课程目标权重映射
        </Link>
      </ConfirmDialog>

      <ConfirmDialog
        open={platformConfirmOpen}
        title="确认切换至平台数据"
        tone="warning"
        busy={busy}
        confirmLabel="确认同步"
        onCancel={() => setPlatformConfirmOpen(false)}
        onConfirm={async () => {
          await syncPlatformData(true);
          setPlatformConfirmOpen(false);
        }}
      >
        <p>所选分项将改用平台数据，原导入成绩保留在历史记录中。</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={publishConfirmOpen}
        title="确认发布正式成绩"
        tone="warning"
        busy={busy}
        busyLabel="正在发布…"
        confirmLabel="确认发布"
        onCancel={() => setPublishConfirmOpen(false)}
        onConfirm={async () => {
          await action(`/api/teacher/gradebooks/${gradebookId}/publish`);
          setPublishConfirmOpen(false);
        }}
      >
        <p>
          {dirtyEntriesList.length > 0
            ? `将先自动保存当前表格中修改的 ${dirtyEntriesList.length} 处成绩，`
            : "系统将"}
          汇总发布正式成绩版本，并同步自动固化课程目标达成度正式快照（无需再单独前往达成度页面生成）。
        </p>
        <p>请确认已核对分项成绩、目标达成度与特殊状态。</p>
      </ConfirmDialog>

      {(() => {
        const missingMap = new Map<string, { studentNo: string; studentName: string }>();
        for (const issue of preview?.rosterIssues ?? []) {
          for (const st of issue.missing) {
            missingMap.set(`${st.studentNo}:${st.studentName}`, st);
          }
        }
        const uniqueMissing = [...missingMap.values()];
        const hasMissing = uniqueMissing.length > 0;
        const missingNames = uniqueMissing
          .slice(0, 5)
          .map((st) => `${st.studentName}（${st.studentNo}）`)
          .join("、");
        return (
          <ConfirmDialog
            open={importConfirmOpen && Boolean(preview)}
            title={
              hasMissing
                ? `检测到缺少 ${uniqueMissing.length} 人成绩，是否继续导入？`
                : "确认导入外部成绩"
            }
            tone="warning"
            busy={busy}
            busyLabel="正在导入…"
            confirmLabel={
              hasMissing ? "继续导入（缺项留空待补）" : "确认导入"
            }
            cancelLabel={hasMissing ? "取消，回去补充表格" : "取消"}
            onCancel={() => setImportConfirmOpen(false)}
            onConfirm={async () => {
              if (
                !preview ||
                preview.invalidRows > 0 ||
                preview.validRows === 0
              )
                return;
              await action(`/api/teacher/grade-imports/${preview.id}/execute`);
              setImportConfirmOpen(false);
            }}
          >
            <p>
              即将导入预览中的 {preview?.validRows}{" "}
              行有效成绩，导入后自动计算总评与课程目标达成度。
            </p>
            {hasMissing ? (
              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-700">
                <p>
                  <strong className="text-slate-900">缺失学生：</strong>
                  {missingNames}
                  {uniqueMissing.length > 5
                    ? ` 等共 ${uniqueMissing.length} 人`
                    : ""}
                </p>
                <p className="mt-1 text-slate-600">
                  继续导入后，这些学生缺失的分项将保持为空或保留原值（绝不计为
                  0 分），导入完成后可在成绩主表中直接补录。
                </p>
              </div>
            ) : (
              <p>
                仅对本次提供的学生和分项改用导入成绩，原成绩保留在历史记录中。未提供的成绩保持不变。
              </p>
            )}
          </ConfirmDialog>
        );
      })()}
    </div>
  );
}
