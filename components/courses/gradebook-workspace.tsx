"use client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CourseFeatureGuide } from "@/components/courses/course-feature-guide";
import {
  GradeImportPreviewTable,
  type GradeImportPreviewRow,
} from "@/components/courses/grade-import-preview-table";
import { FieldRequirement } from "@/components/ui/field-requirement";
import {
  ASSIGNMENT_CATEGORY_LABELS,
  type AssignmentCategoryValue,
} from "@/services/assignments/category";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TemplateFormatHint } from "@/components/ui/template-format-hint";
import { ChevronDown, Download, RefreshCw, Send, Target } from "lucide-react";
import { correctGradeEntrySchema } from "@/services/gradebook/schemas";
import { COURSE_GRADE_RULE_VERSION } from "@/services/gradebook/constants";

type Revision = {
  revisionNumber: number;
  status: string;
  score: string | null;
};
type Item = {
  enabled: boolean;
  id: string;
  name: string;
  maxScore: string;
  sourceType: string;
  componentId: string;
  entries: Array<{ studentId: string; revisions: Revision[] }>;
};
type Student = {
  id: string;
  studentNo: string | null;
  displayName: string;
  importedComponentScores?: Record<string, string>;
  latestGrade: {
    calculationRuleVersion: string;
    calculatedScore: string | null;
    componentResultsJson?: Array<{
      componentId: string;
      score: string | null;
      status: string;
    }>;
    effectiveStatus: string;
    effectiveScore: string | null;
  } | null;
};
type Workspace = {
  gradebook: {
    id: string;
    course: { name: string };
    classroom: { name: string };
    scheme: {
      components: Array<{
        id: string;
        name: string;
        enabled: boolean;
        sourceType: string;
        platformDataMode: string | null;
        type: string;
        weight: string;
      }>;
    };
  };
  items: Item[];
  currentGradeSources: string[];
  students: Student[];
  assignments: Array<{
    id: string;
    title: string;
    status: string;
    examSession: { type: string } | null;
    category: AssignmentCategoryValue;
    categoryNeedsReview: boolean;
    syncBlockedReasons: Record<string, string | null>;
    legacyBindingWarning: boolean;
  }>;
  currentPublication: { versionNumber: number; publishedAt: string } | null;
  hasOutcomeAttainment: boolean;
};
type SourceGroupId =
  "regular" | "courseAssignment" | "courseExperiment" | "midterm" | "final";
type MultiSourceGroupId = "courseAssignment" | "courseExperiment";
type SingleSourceGroupId = Exclude<SourceGroupId, MultiSourceGroupId>;
type SourceSelections = Record<SingleSourceGroupId, string> &
  Record<MultiSourceGroupId, string[]>;
type PlatformSyncSource = {
  assignmentId: string;
  componentId: string;
  title: string;
  typeLabel: string;
};
type PlatformSyncSourceGroup = {
  id: SourceGroupId;
  label: string;
  items: PlatformSyncSource[];
};
type SyncableComponent = Workspace["gradebook"]["scheme"]["components"][number];

function isMultiSourceGroup(id: SourceGroupId): id is MultiSourceGroupId {
  return id === "courseAssignment" || id === "courseExperiment";
}

function supportsPlatformAssignmentSync(component: SyncableComponent) {
  return (
    component.sourceType === "PLATFORM_ASSIGNMENT" ||
    (component.sourceType === "PLATFORM_DATA" &&
      ["ASSIGNMENT", "BOTH"].includes(component.platformDataMode ?? ""))
  );
}

const statusOptions = [
  ["SCORED", "数值成绩"],
  ["NOT_ENTERED", "尚未录入"],
  ["ABSENT", "缺考"],
  ["DEFERRED", "缓考"],
  ["LEAVE", "请假"],
  ["EXEMPT", "免修/不参与"],
  ["CHEATING", "作弊"],
  ["OTHER", "其他"],
] as const;

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = (await response.json()) as {
    success: boolean;
    data?: unknown;
    error?: string;
  };
  if (!response.ok || !payload.success)
    throw new Error(payload.error ?? "请求失败。");
  return payload.data;
}

export function GradebookWorkspace({
  gradebookId,
  courseId,
}: {
  gradebookId: string;
  courseId: string;
}) {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const [retryPlatformSync, setRetryPlatformSync] = useState(false);
  const [busy, setBusy] = useState(false);
  const [platformConfirmOpen, setPlatformConfirmOpen] = useState(false);
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sourcesDialogRef = useRef<HTMLDialogElement>(null);
  const [sourcesDialogOpen, setSourcesDialogOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState<"platform" | "external" | null>(
    null,
  );
  const [needsCalculation, setNeedsCalculation] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [itemFilter, setItemFilter] = useState("");
  const [page, setPage] = useState(1);
  const editDialogRef = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState<{
    item: Item;
    student: Student;
    status: string;
    score: string;
    reason: string;
    expectedRevisionNumber: number;
    idempotencyKey: string;
  } | null>(null);
  const editDialogOpen = editing !== null;
  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!editDialogOpen || !dialog) return;
    dialog.showModal();
    dialog
      .querySelector<HTMLInputElement>('input[type="number"]:enabled')
      ?.focus();
    return () => dialog.close();
  }, [editDialogOpen]);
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
  const [exportWithoutAttainmentOpen, setExportWithoutAttainmentOpen] =
    useState(false);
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

  const platformComponents = useMemo(
    () =>
      data?.gradebook.scheme.components.filter(
        (item) =>
          item.enabled &&
          ["PLATFORM_DATA", "PLATFORM_ASSIGNMENT", "ATTENDANCE"].includes(
            item.sourceType,
          ),
      ) ?? [],
    [data],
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
    ["__REGULAR_BOTH__", "__ATTENDANCE__"].includes(sourceSelections.regular) &&
    platformAttendanceTarget,
  );
  async function action(url: string, body?: unknown) {
    if (busy) return;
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
      };
      const refreshed = await load();
      const isCalculated =
        url.endsWith("/recalculate") || url.endsWith("/publish");
      setNeedsCalculation(!isCalculated);
      if (url.endsWith("/execute")) {
        setPreview(null);
        setFile(null);
        setFileInputVersion((value) => value + 1);
      }
      if (refreshed)
        setMessage(
          url.endsWith("/attendance-sync")
            ? `考勤已汇总 ${result.closedSessionCount ?? 0} 个已结束场次，更新 ${result.syncedCount ?? 0} 人、复用 ${result.reusedCount ?? 0} 人。请重新计算总评。`
            : url.endsWith("/publish")
              ? "已重新汇总并发布正式成绩，可导出完整成绩单。"
              : url.endsWith("/recalculate")
                ? "总评已更新，核对后可发布正式成绩。"
                : "成绩已更新，请计算总评后核对。",
        );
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
    setMessage("正在按考核方案同步平台成绩…");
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
      setNeedsCalculation(true);
      if (refreshed) {
        const selectedGroups = sourceGroups
          .filter((group) => {
            const selection = sourceSelections[group.id];
            return Array.isArray(selection)
              ? selection.length > 0
              : Boolean(selection);
          })
          .map((group) => group.label.replace("来源", ""))
          .join("、");
        setMessage(
          `平台数据同步完成：已选${selectedGroups || "考勤来源"}，导入 ${selectedPlatformSources.length} 个作业/考试来源（含 ${publishedSubmissionCount} 份已发布成绩）${shouldSyncAttendance ? `，汇总 ${closedSessionCount} 个已结束考勤场次` : ""}；更新 ${syncedCount} 条成绩，复用 ${reusedCount} 条。请重新计算总评。`,
        );
      }
      if (failures.length) {
        setRetryPlatformSync(true);
        setError(`部分平台数据未同步：${failures.join("；")}`);
      }
    } catch (caught) {
      setRetryPlatformSync(false);
      setError(caught instanceof Error ? caught.message : "同步平台成绩失败。");
      setMessage(null);
    } finally {
      setBusy(false);
    }
  }
  function edit(item: Item, student: Student) {
    const current = item.entries.find((entry) => entry.studentId === student.id)
      ?.revisions[0];
    setEditing({
      item,
      student,
      status: current?.status ?? "SCORED",
      score: current?.score ?? "",
      reason: "",
      expectedRevisionNumber: current?.revisionNumber ?? 0,
      idempotencyKey: crypto.randomUUID(),
    });
    setError(null);
    setMessage(null);
  }
  function cancelEdit() {
    setEditing(null);
    setError(null);
  }
  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy) return;
    const {
      item,
      student,
      status,
      score,
      reason,
      expectedRevisionNumber,
      idempotencyKey,
    } = editing;
    const input = correctGradeEntrySchema.safeParse({
      status,
      score: status === "SCORED" && score.trim() ? Number(score) : null,
      reason,
      expectedRevisionNumber,
      idempotencyKey,
    });
    if (!input.success) {
      setError("请检查成绩状态和分数。");
      return;
    }
    if (input.data.score !== null && input.data.score > Number(item.maxScore)) {
      setError(`分数不能超过满分 ${item.maxScore}。`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestJson(
        `/api/teacher/gradebooks/${gradebookId}/items/${item.id}/students/${student.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input.data),
        },
      );
      const refreshed = await load();
      setNeedsCalculation(true);
      setEditing(null);
      if (refreshed)
        setMessage("成绩已保存。请重新计算总评，确认后发布正式版本。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "录入失败。");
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

  const filteredStudents = (data?.students ?? []).filter((student) =>
    `${student.studentNo ?? ""} ${student.displayName}`
      .toLowerCase()
      .includes(keyword.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / 20));
  const currentPage = Math.min(page, totalPages);
  const visibleStudents = filteredStudents.slice(
    (currentPage - 1) * 20,
    currentPage * 20,
  );
  const selectedComponent = data?.gradebook.scheme.components.find(
    ({ id }) => id === itemFilter,
  );
  const visibleItems = (data?.items ?? []).filter(
    (item) => item.enabled && (!itemFilter || item.componentId === itemFilter),
  );
  const statusLabel = (value: string) =>
    statusOptions.find(([status]) => status === value)?.[1] ?? "其他";
  const attainmentHref = `/teacher/courses/${courseId}/gradebook/${gradebookId}/outcome-attainment#generate-outcome-attainment`;
  const exportHref = `/api/teacher/gradebooks/${gradebookId}/export`;
  if (!data)
    return (
      <div className="rounded-xl border bg-white p-6">
        {error ?? "正在加载成绩台账…"}
        {error && (
          <button
            className="ml-3 underline"
            onClick={() =>
              retryPlatformSync ? void syncPlatformData() : void load()
            }
          >
            {retryPlatformSync ? "重试所选来源" : "刷新台账"}
          </button>
        )}
      </div>
    );
  const gradeSources = data.currentGradeSources ?? [];
  const gradeSourceLabels = [
    gradeSources.some((source) =>
      ["PLATFORM_DATA", "PLATFORM_ASSIGNMENT", "ATTENDANCE"].includes(source),
    ) && "平台数据",
    gradeSources.includes("TEMPLATE_IMPORT") && "外部导入",
    gradeSources.includes("MANUAL") && "手动录入",
  ].filter(Boolean);
  return (
    <div className="space-y-6">
      {message && !sourcesDialogOpen && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          {message}
        </div>
      )}
      <dialog
        ref={editDialogRef}
        aria-labelledby="gradebook-edit-title"
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) cancelEdit();
        }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-sky-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/35"
      >
        {editing && (
          <form onSubmit={saveEdit} className="space-y-3">
            <h2 id="gradebook-edit-title" className="font-semibold">
              修改成绩 · {editing.student.displayName} · {editing.item.name}
            </h2>
            <p className="text-xs text-slate-500">
              满分 {editing.item.maxScore}
              ，修改保留历史修订；不会自动覆盖已发布的正式成绩。
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span>
                  成绩状态
                  <FieldRequirement />
                </span>
                <select
                  disabled={busy}
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({ ...editing, status: e.target.value })
                  }
                  className="block w-full rounded-md border p-2"
                >
                  {statusOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                分数
                {editing.status === "SCORED" ? <FieldRequirement /> : null}
                <input
                  type="number"
                  step="any"
                  min="0"
                  max={editing.item.maxScore}
                  required={editing.status === "SCORED"}
                  disabled={busy || editing.status !== "SCORED"}
                  value={editing.status === "SCORED" ? editing.score : ""}
                  onChange={(e) =>
                    setEditing({ ...editing, score: e.target.value })
                  }
                  className="block w-full rounded-md border p-2"
                />
              </label>
              <label className="space-y-1 text-sm">
                <span>修正原因</span>
                <input
                  maxLength={500}
                  disabled={busy}
                  value={editing.reason}
                  onChange={(e) =>
                    setEditing({ ...editing, reason: e.target.value })
                  }
                  className="block w-full rounded-md border p-2"
                  placeholder="选填"
                />
              </label>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <button
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white"
              >
                {busy ? "保存中…" : "保存修订"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={cancelEdit}
                className="rounded-md border px-4 py-2 text-sm"
              >
                取消
              </button>
            </div>
          </form>
        )}
      </dialog>
      {error && !sourcesDialogOpen && !editDialogOpen ? (
        <div
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
          <button className="ml-3 underline" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : null}
      <CourseFeatureGuide
        courseId={courseId}
        featureKey="gradebook"
        title="班级成绩台账"
        autoShow={data.students.length === 0 || data.items.length === 0}
        steps={[
          {
            title: "同步作业/考试或导入外部成绩",
            description:
              "切换到「同步与导入」页签，可将平台已批改的作业/考试成绩一键同步，或上传 Excel 导入线下成绩。",
            targetSelector: '[data-guide-target="gradebook-sources"]',
          },
          {
            title: "核对成绩明细与修正异常项",
            description:
              "在「成绩明细」中点击任意学生分项分数即可修订分数或标记缺考、缓考、免修等特殊状态。",
            targetSelector: '[data-guide-target="gradebook-grades"]',
          },
          {
            title: "计算总评并发布正式成绩",
            description:
              "核对无误后点击「计算总评」更新总分，再点击「发布正式成绩」，导出成绩单与教学质量报告将引用该版本。",
            targetSelector: '[data-guide-target="gradebook-publish"]',
          },
        ]}
        prerequisites={[
          {
            label:
              data.students.length > 0
                ? `本班已有 ${data.students.length} 名在读学生`
                : "本班暂无在读学生，请先导入学生名单",
            ready: data.students.length > 0,
            actionLabel: "去导入学生名单",
            actionHref: `/teacher/courses/${courseId}/students`,
          },
          {
            label: `已绑定 ${data.gradebook.scheme.components.length} 项正式考核组成`,
            ready: data.gradebook.scheme.components.length > 0,
          },
        ]}
      />

      {/* 顶部 4 格 KPI 摘要带 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">当前台账状态</p>
          <p className="mt-1">
            <span
              className={`inline-flex rounded-[3px] border px-2 py-0.5 text-xs font-semibold ${
                data.currentPublication
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {data.currentPublication
                ? `已发布 · v${data.currentPublication.versionNumber}`
                : "草稿 · 待发布"}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">在读学生 / 考核组成</p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {data.students.length} 人{" "}
            <span className="text-xs font-normal text-slate-400">
              · {data.gradebook.scheme.components.length} 项考核
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">已计算总评均分</p>
          <p className="mt-1 text-base font-bold text-[#0369a1] tabular-nums">
            {(() => {
              const scored = data.students
                .map((s) =>
                  s.latestGrade?.effectiveStatus === "SCORED" &&
                  s.latestGrade.effectiveScore != null
                    ? Number(s.latestGrade.effectiveScore)
                    : null,
                )
                .filter((v): v is number => v !== null && Number.isFinite(v));
              return scored.length
                ? (scored.reduce((a, b) => a + b, 0) / scored.length).toFixed(1)
                : "—";
            })()}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs text-slate-500">待计算 / 特殊状态</p>
          <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
            {
              data.students.filter(
                (s) =>
                  !s.latestGrade || s.latestGrade.effectiveStatus !== "SCORED",
              ).length
            }{" "}
            <span className="text-xs font-normal text-slate-400">人</span>
          </p>
        </div>
      </div>

      {/* 吸顶主操作与工作区切换条 */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {data.gradebook.classroom.name}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {needsCalculation
                ? "分项已修改，总评待更新；发布时会自动重新计算。"
                : "先核对分项与总评再发布；导出与教学质量报告均采用最近一次正式发布版本。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-sky-50 px-3 py-1 text-sm text-sky-700">
              {data.currentPublication
                ? `已发布 v${data.currentPublication.versionNumber}`
                : "待发布"}
            </span>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t pt-4">
          <button
            disabled={busy || !data.students.length}
            className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm disabled:opacity-50"
            onClick={() =>
              void action(`/api/teacher/gradebooks/${gradebookId}/recalculate`)
            }
          >
            <RefreshCw size={16} />
            计算总评
          </button>
          <button
            disabled={busy || !data.students.length}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm text-white disabled:opacity-50"
            onClick={() => setPublishConfirmOpen(true)}
            type="button"
          >
            <Send size={16} />
            {busy ? "正在处理…" : "发布正式成绩"}
          </button>
          <Link
            className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-white px-4 py-2.5 text-sm font-medium text-sky-700 hover:bg-sky-50"
            href={attainmentHref}
          >
            <Target size={16} aria-hidden="true" />
            课程目标达成度
          </Link>
          {data.currentPublication ? (
            <a
              className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-medium text-sky-700"
              href={exportHref}
              onClick={(event) => {
                if (data.hasOutcomeAttainment) return;
                event.preventDefault();
                setExportWithoutAttainmentOpen(true);
              }}
            >
              <Download size={16} />
              导出完整成绩单
            </a>
          ) : (
            <span className="text-sm text-slate-500">发布后可导出成绩单</span>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {data.students.some(
            ({ latestGrade }) =>
              latestGrade &&
              latestGrade.calculationRuleVersion !== COURSE_GRADE_RULE_VERSION,
          )
            ? "当前台账中有旧规则的总评。点击「计算总评」，按向上取整后的分项和权重重新计算。"
            : needsCalculation
              ? "分项已修改，总评待更新。发布时会按台账分项重新汇总总评。"
              : "先核对分项与总评，再发布。导出采用最近一次正式发布的成绩。"}
        </p>
      </section>
      <section className="rounded-2xl border bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">班级成绩明细</h2>
            <p className="mt-1 text-xs text-slate-500">
              总览按考核项目汇总；选择项目后查看和编辑每次成绩。汇总与总评来自最近一次计算。
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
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
              className="inline-flex items-center gap-2 rounded-lg border border-slate-900 bg-slate-900 px-3 py-2 text-sm font-medium text-white enabled:hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw size={16} className={busy ? "animate-spin" : ""} />
              同步与导入
            </button>
            <p className="text-right text-xs text-slate-600">
              当前成绩来源：{gradeSourceLabels.join("、") || "暂无成绩"}
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          <input
            aria-label="搜索学生姓名或学号"
            placeholder="搜索姓名或学号"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-3 py-2 text-sm"
          />
          <select
            aria-label="筛选成绩考核项目"
            value={itemFilter}
            onChange={(e) => {
              setItemFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-md border px-3 py-2 text-sm"
          >
            <option value="">考核总览</option>
            {data.gradebook.scheme.components.map((component) => (
              <option key={component.id} value={component.id}>
                {component.name}
              </option>
            ))}
          </select>
          <span className="self-center text-xs text-slate-500">
            {filteredStudents.length} 位学生 ·{" "}
            {itemFilter ? `${visibleItems.length} 个成绩项` : "考核项目汇总"}
          </span>
        </div>
        {selectedComponent && visibleItems.length === 0 ? (
          <p role="status" className="mt-2 text-xs text-slate-600">
            「{selectedComponent.name}」暂无成绩项，可同步或导入成绩。
          </p>
        ) : null}
        <div className="isolate mt-3 max-h-[600px] overflow-auto rounded-lg border">
          {data.students.length ? (
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="sticky top-0 left-0 z-20 min-w-40 bg-sky-50 p-3">
                    学号 / 姓名
                  </th>
                  {!itemFilter &&
                    data.gradebook.scheme.components.map((component) => (
                      <th
                        key={component.id}
                        className="sticky top-0 z-10 min-w-32 bg-sky-50 p-3"
                      >
                        <button
                          className="text-left text-sky-700 hover:underline"
                          onClick={() => setItemFilter(component.id)}
                        >
                          {component.name}
                          <span className="block text-xs font-normal text-slate-500">
                            权重 {Number(component.weight)}% · 查看明细
                          </span>
                        </button>
                      </th>
                    ))}
                  {selectedComponent ? (
                    <th scope="col" className="sticky top-0 bg-sky-50 p-3">
                      {selectedComponent.name}汇总
                    </th>
                  ) : null}
                  {itemFilter &&
                    visibleItems.map((item) => (
                      <th
                        className="sticky top-0 z-10 min-w-36 border-b border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700"
                        key={item.id}
                      >
                        {item.name}
                        <span className="block text-[11px] font-normal text-slate-500">
                          满分 {item.maxScore}
                        </span>
                      </th>
                    ))}
                  {!itemFilter && (
                    <th className="sticky top-0 right-0 z-20 min-w-24 border-b border-l border-slate-200 bg-[#f0f9ff] px-3 py-2.5 text-xs font-semibold text-[#0369a1]">
                      总评
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map((student) => (
                  <tr
                    className="border-b border-slate-100 even:bg-slate-50/60 hover:bg-slate-50/70"
                    key={student.id}
                  >
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-inherit px-3 py-2.5 text-xs">
                      <span className="font-semibold text-slate-900">
                        {student.studentNo ?? "—"}
                      </span>
                      <span className="block text-slate-600">
                        {student.displayName}
                      </span>
                    </td>
                    {(selectedComponent
                      ? [selectedComponent]
                      : data.gradebook.scheme.components
                    ).map((component) => {
                      const result =
                        student.latestGrade?.componentResultsJson?.find(
                          (row) => row.componentId === component.id,
                        );
                      const imported =
                        student.importedComponentScores?.[component.type];
                      return (
                        <td className="p-3 tabular-nums" key={component.id}>
                          {result?.score != null
                            ? Math.ceil(Number(result.score))
                            : result?.status === "EXEMPT"
                              ? "免修"
                              : imported != null
                                ? Math.ceil(Number(imported))
                                : "待完善"}
                        </td>
                      );
                    })}
                    {itemFilter &&
                      visibleItems.map((item) => {
                        const current = item.entries.find(
                          (entry) => entry.studentId === student.id,
                        )?.revisions[0];
                        return (
                          <td className="p-2" key={item.id}>
                            <button
                              className={`rounded-[3px] border px-2 py-1 text-left text-xs transition ${
                                !current || current.status === "NOT_ENTERED"
                                  ? "border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100"
                                  : "border-slate-200 bg-white text-slate-800 hover:border-[#0369a1] hover:bg-[#f0f9ff]"
                              }`}
                              disabled={busy}
                              aria-label={`编辑${student.displayName}的${item.name}成绩`}
                              aria-haspopup="dialog"
                              onClick={() => edit(item, student)}
                              type="button"
                            >
                              {current
                                ? current.status === "SCORED"
                                  ? current.score
                                  : statusLabel(current.status)
                                : "未录入"}
                            </button>
                          </td>
                        );
                      })}
                    {!itemFilter && (
                      <td className="sticky right-0 z-10 border-l border-slate-200 bg-[#f8fbff] px-3 py-2.5 text-xs font-semibold text-[#0369a1] tabular-nums">
                        {student.latestGrade
                          ? student.latestGrade.effectiveStatus === "SCORED"
                            ? student.latestGrade.effectiveScore == null
                              ? "—"
                              : Number(
                                  student.latestGrade.effectiveScore,
                                ).toFixed(2)
                            : statusLabel(student.latestGrade.effectiveStatus)
                          : "待计算"}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-3 text-sm text-gray-500">班级暂无在读学生。</p>
          )}
        </div>
        {data.students.length > 0 && filteredStudents.length === 0 && (
          <p className="mt-3 text-sm text-slate-500">
            没有匹配的学生，请调整搜索条件。
          </p>
        )}
        <div className="mt-3 flex items-center justify-between text-sm">
          <span>
            第 {currentPage} / {totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
              className="rounded-md border px-3 py-1 disabled:opacity-40"
            >
              上一页
            </button>
            <button
              disabled={currentPage >= totalPages}
              onClick={() => setPage(currentPage + 1)}
              className="rounded-md border px-3 py-1 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </section>
      <dialog
        ref={sourcesDialogRef}
        aria-labelledby="gradebook-sources-title"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/35 sm:p-6"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          setSourcesDialogOpen(false);
          setSourceMode(null);
          setOpenMultiSourceGroup(null);
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="gradebook-sources-title" className="text-base font-semibold">
            同步与导入
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => sourcesDialogRef.current?.close()}
            className="rounded-md border px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            关闭
          </button>
        </div>
        <div
          role="group"
          aria-label="选择成绩来源方式"
          className="mt-4 grid grid-cols-2 gap-2 border-b border-slate-200 pb-4"
        >
          {(
            [
              ["platform", "同步平台数据"],
              ["external", "导入外部成绩"],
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
              className={`rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50 ${sourceMode === mode ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-700 hover:bg-sky-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        ) : null}
        {message ? (
          <p
            role="status"
            className="mt-3 rounded-md bg-sky-50 p-3 text-sm text-sky-800"
          >
            {message}
          </p>
        ) : null}
        {sourceMode === "platform" ? (
          <section aria-label="同步平台数据">
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
                    <div className="space-y-1 text-sm" key={group.id}>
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
                          className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm disabled:opacity-50"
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
                          <ChevronDown size={16} aria-hidden="true" />
                        </button>
                        {openMultiSourceGroup === multiSourceGroupId &&
                        group.items.length > 0 ? (
                          <div
                            ref={multiSourcePopover}
                            popover="manual"
                            role="group"
                            aria-label={group.label}
                            className="fixed inset-auto z-30 m-0 overflow-auto rounded-md border border-slate-200 bg-white p-2 shadow-lg"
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
                  <label className="space-y-1 text-sm" key={group.id}>
                    <span className="block font-medium text-slate-700">
                      {group.label}
                    </span>
                    <select
                      aria-label={group.label}
                      className="w-full rounded-md border px-3 py-2 text-sm"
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
                      {group.items.length > 0 ? (
                        <option
                          value={
                            isRegular ? "__REGULAR_ASSIGNMENTS__" : "__ALL__"
                          }
                        >
                          {isRegular ? "平时作业" : "该类全部已发布成绩"}
                        </option>
                      ) : null}
                      {hasAttendanceSource ? (
                        <option value="__ATTENDANCE__">考勤</option>
                      ) : null}
                      {hasAttendanceSource && group.items.length > 0 ? (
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
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                disabled={
                  busy ||
                  (!selectedPlatformSources.length && !shouldSyncAttendance)
                }
                className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50"
                onClick={() => void syncPlatformData()}
              >
                {busy ? "正在同步…" : "一键导入所选来源"}
              </button>
              <span className="text-xs text-slate-500">
                已选择 {selectedPlatformSources.length}
                个作业/考试来源{shouldSyncAttendance ? "，含考勤" : ""}
              </span>
            </div>
            {data.assignments.some((item) => item.legacyBindingWarning) ? (
              <p className="mt-2 text-xs text-amber-800">
                存在旧作业分类与原台账规则不一致的记录，原关联和历史成绩保留，不会自动迁移。
              </p>
            ) : null}
          </section>
        ) : null}
        {sourceMode === "external" ? (
          <section aria-label="导入外部成绩">
            <div className="mt-3 space-y-3">
              <FileDropzone
                requirement="required"
                key={fileInputVersion}
                accept=".xls,.xlsx"
                ariaLabel="选择外部成绩文件"
                buttonLabel="选择成绩表"
                className="data-[file-selected]:border-solid data-[file-selected]:border-sky-500 data-[file-selected]:bg-sky-50 [&_[data-file-selection-summary]]:mt-2 [&_[data-file-selection-summary]]:inline-block [&_[data-file-selection-summary]]:max-w-full [&_[data-file-selection-summary]]:rounded-md [&_[data-file-selection-summary]]:bg-sky-100 [&_[data-file-selection-summary]]:px-2.5 [&_[data-file-selection-summary]]:py-1 [&_[data-file-selection-summary]]:text-sm [&_[data-file-selection-summary]]:font-semibold"
                compact
                description="支持系统模板及常见外部成绩表。按学号、姓名匹配学生，只导入分项成绩；Excel 总评列不读取，由平台按考核权重计算。"
                disabled={busy}
                onFilesSelected={(files) => {
                  setFile(files[0] ?? null);
                  setPreview(null);
                }}
                selectedSummary={file?.name ?? null}
                title="将外部成绩 Excel 文件拖拽到此处，或点击选择"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  disabled={busy || !file}
                  className="rounded-[8px] border border-slate-900 bg-slate-900 px-3.5 py-2 text-sm font-medium text-white enabled:hover:bg-slate-800 disabled:opacity-50"
                  onClick={() => void upload()}
                  type="button"
                >
                  上传并预览
                </button>
                <Link
                  className="inline-flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-sm text-sky-700 hover:bg-sky-50"
                  download
                  href="/api/teacher/gradebooks/system-template"
                >
                  <Download size={16} />
                  下载系统通用模板
                </Link>
              </div>
              <TemplateFormatHint>
                如果因文件格式或表头原因预览失败，请下载系统通用模板，填写后重新上传。
              </TemplateFormatHint>
            </div>
            {preview ? (
              <div className="mt-4 rounded-lg border border-sky-300 bg-sky-50 p-4 text-sm">
                <p className="mb-1 font-semibold text-sky-900" role="status">
                  成绩预览已生成
                </p>
                <p>
                  已读取「{preview.sourceSheetName}
                  」中的分项成绩，总评由平台按考核权重计算。有效{" "}
                  {preview.validRows} 行，错误 {preview.invalidRows} 行。
                </p>
                <p className="mt-1">
                  特殊状态 {preview.finalCount} 条
                  {preview.componentSummary.map(
                    ({ name, count }) => " · " + name + " " + count + " 条",
                  )}
                </p>
                {preview.rosterIssues.map(({ name, missing }) => (
                  <p role="alert" key={name} className="mt-1 text-red-700">
                    「{name}」缺 {missing.length}{" "}
                    名在读学生的成绩，请补齐后重新上传。
                    {missing
                      .map(
                        ({ studentNo, studentName }) =>
                          studentNo + " " + studentName,
                      )
                      .join("、")}
                  </p>
                ))}
                <GradeImportPreviewTable
                  rows={preview.rows}
                  statusLabel={statusLabel}
                />
                <button
                  disabled={
                    busy ||
                    preview.invalidRows > 0 ||
                    preview.validRows === 0 ||
                    preview.rosterIssues.length > 0
                  }
                  className="mt-3 rounded-md bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
                  onClick={() => setImportConfirmOpen(true)}
                  type="button"
                >
                  确认导入
                </button>
              </div>
            ) : null}
          </section>
        ) : null}
      </dialog>
      <ConfirmDialog
        open={exportWithoutAttainmentOpen}
        title="当前正式成绩暂无课程目标达成度"
        tone="warning"
        busy={false}
        confirmLabel="继续导出"
        cancelLabel="取消"
        onCancel={() => setExportWithoutAttainmentOpen(false)}
        onConfirm={() => {
          setExportWithoutAttainmentOpen(false);
          window.location.assign(exportHref);
        }}
      >
        <p>可以继续导出成绩单。目标加权得分和达成度将留空。</p>
        <Link
          className="mt-2 inline-block font-medium text-sky-700 underline"
          href={attainmentHref}
        >
          前往生成课程目标达成度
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
          系统将根据台账中已有的分项成绩重新汇总总评，并向学生公布正式结果。
        </p>
        <p>请确认已核对分项成绩和特殊状态。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={importConfirmOpen && Boolean(preview)}
        title="确认导入外部成绩"
        tone="warning"
        busy={busy}
        busyLabel="正在导入…"
        confirmLabel="确认导入"
        onCancel={() => setImportConfirmOpen(false)}
        onConfirm={async () => {
          if (
            !preview ||
            preview.invalidRows > 0 ||
            preview.validRows === 0 ||
            preview.rosterIssues.length > 0
          )
            return;
          await action(`/api/teacher/grade-imports/${preview.id}/execute`);
          setImportConfirmOpen(false);
        }}
      >
        <p>即将导入预览中的 {preview?.validRows} 行有效成绩。</p>
        <p>文件包含的分项将改用本次导入的来源计分，原成绩保留在历史记录中。</p>
      </ConfirmDialog>
    </div>
  );
}
