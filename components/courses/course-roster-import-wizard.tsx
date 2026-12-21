"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { TeacherBackLink } from "@/components/dashboard/teacher-back-link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  RefreshCw,
  ShieldAlert,
  UsersRound,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { RosterImportMappingForm } from "@/components/courses/roster-import-mapping-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FileDropzone } from "@/components/ui/file-dropzone";
import {
  EXECUTION_ACTION_LABELS,
  EXECUTION_ACTION_STYLES,
  PREVIEW_STATUS_LABELS,
  PREVIEW_STATUS_STYLES,
  ROSTER_IMPORT_STEPS,
  executionRowGuidance,
  executionSummaryItems,
  previewBlockingReason,
} from "@/components/courses/roster-import-presenters";
import type { StudentImportMappingFormData } from "@/services/student-imports/schemas";
import type { TeacherCourseClassroomView } from "@/services/courses/types";
import type { CourseFileVersionView } from "@/services/course-files/types";
import type {
  StudentImportExecutionResult,
  StudentImportPreviewPage,
} from "@/services/student-imports/types";

type CourseFileVersionClientView = Omit<CourseFileVersionView, "createdAt"> & {
  createdAt: string;
};

const ACCEPTED_ROSTER_TYPES = [
  ".csv",
  ".xls",
  ".xlsx",
  "text/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

function formatDate(value: string | Date | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN");
}

function formatFileSize(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function WizardSteps({ currentStep }: { currentStep: number }) {
  return (
    <ol className="grid gap-3 md:grid-cols-4" aria-label="名单导入步骤">
      {ROSTER_IMPORT_STEPS.map((step) => {
        const active = step.number === currentStep;
        const complete = step.number < currentStep;
        return (
          <li
            aria-current={active ? "step" : undefined}
            className={`rounded-lg border p-3 ${
              active
                ? "border-[#0369a1] bg-[#0369a1] text-white"
                : complete
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "bg-white text-gray-600"
            }`}
            key={step.number}
          >
            <div className="flex items-center gap-2">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  active
                    ? "bg-white text-gray-900"
                    : complete
                      ? "bg-emerald-600 text-white"
                      : "bg-sky-100/70 text-gray-700"
                }`}
              >
                {complete ? "✓" : step.number}
              </span>
              <span className="text-sm font-semibold">{step.label}</span>
            </div>
            <p
              className={`mt-2 text-xs ${
                active ? "text-gray-300" : "text-current opacity-75"
              }`}
            >
              {step.description}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function FileHistory({
  files,
  isLoading,
  selectedFileId,
  onSelect,
}: {
  files: CourseFileVersionClientView[];
  isLoading: boolean;
  selectedFileId: string;
  onSelect: (fileId: string) => void;
}) {
  if (isLoading) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-sm text-gray-500">
        <RefreshCw className="mr-2 inline h-4 w-4 animate-spin" />
        正在读取名单文件历史版本...
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-6 text-center">
        <FileSpreadsheet className="mx-auto h-8 w-8 text-gray-400" />
        <p className="mt-3 text-sm font-medium">还没有名单文件</p>
        <p className="text-muted-foreground mt-1 text-xs">
          上传后每次都会生成独立版本，不会覆盖历史文件。
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-sky-50/70 text-xs text-gray-600">
          <tr>
            <th className="px-4 py-3 font-medium">选择</th>
            <th className="px-4 py-3 font-medium">版本与文件</th>
            <th className="px-4 py-3 font-medium">大小</th>
            <th className="px-4 py-3 font-medium">上传时间</th>
            <th className="px-4 py-3 font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {files.map((file, index) => (
            <tr
              className={file.id === selectedFileId ? "bg-[#f0f9ff]/70" : ""}
              key={file.id}
            >
              <td className="px-4 py-3">
                <input
                  aria-label={`选择名单版本 v${file.versionNumber}`}
                  checked={file.id === selectedFileId}
                  name="roster-file"
                  onChange={() => onSelect(file.id)}
                  type="radio"
                />
              </td>
              <td className="px-4 py-3">
                <p className="font-medium">
                  v{file.versionNumber}
                  {index === 0 ? (
                    <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                      最新
                    </span>
                  ) : null}
                </p>
                <p
                  className="mt-1 max-w-80 truncate text-xs text-gray-600"
                  title={file.originalFileName}
                >
                  {file.originalFileName}
                </p>
              </td>
              <td className="px-4 py-3 text-gray-600">
                {formatFileSize(file.sizeBytes)}
              </td>
              <td className="px-4 py-3 text-gray-600">
                {formatDate(file.createdAt)}
              </td>
              <td className="px-4 py-3">
                <a
                  className="font-medium text-[#0369a1] hover:underline"
                  href={`/api/teacher/course-files/${file.id}/download`}
                >
                  下载原文件
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewSummary({ preview }: { preview: StudentImportPreviewPage }) {
  const summary = preview.batch.summary;
  const items = [
    ["总记录", summary.totalRows],
    ["将自动注册账号", summary.newUserRows],
    ["已有账号", summary.existingUserRows],
    ["已在班级", summary.alreadyEnrolledRows],
    ["警告记录", summary.warningRows],
    ["错误记录", summary.errorRows],
  ] as const;

  return (
    <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {items.map(([label, value]) => (
        <div className="rounded-lg border bg-white p-3" key={label}>
          <p className="text-muted-foreground text-xs">{label}</p>
          <p className="mt-1 text-xl font-semibold">{value}</p>
        </div>
      ))}
    </div>
  );
}

function BatchIssues({ preview }: { preview: StudentImportPreviewPage }) {
  if (preview.batch.batchIssues.length === 0) return null;
  return (
    <section
      data-roster-batch-issues
      tabIndex={-1}
      className="rounded-lg border border-amber-200 bg-amber-50 p-4"
    >
      <h3 className="text-sm font-semibold text-amber-950">批次校验信息</h3>
      <ul className="mt-3 space-y-2">
        {preview.batch.batchIssues.map((issue, index) => (
          <li className="text-sm text-amber-900" key={`${issue.code}-${index}`}>
            <span className="font-medium">
              {issue.level === "error" ? "阻断错误" : "提醒"}：
            </span>
            {issue.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

function PreviewRowsTable({
  preview,
  targetClassroomName,
  onRemove,
  busy,
}: {
  preview: StudentImportPreviewPage;
  targetClassroomName?: string;
  onRemove: (rowNumber: number) => void;
  busy: boolean;
}) {
  const hasSourceClassName =
    preview.batch.mappingConfig.fieldMappings.some(
      (mapping) => mapping.field === "className",
    ) || preview.rows.some((row) => Boolean(row.className));
  const serialOffset =
    (preview.pagination.page - 1) * preview.pagination.pageSize;
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const filteredRows = preview.rows.filter((row) => {
    if (statusFilter === "ALL") return true;
    if (statusFilter === "ISSUES") return row.issues.length > 0;
    return row.previewStatus === statusFilter;
  });
  const filterCounts = {
    ALL: preview.rows.length,
    NEW_USER: preview.rows.filter((r) => r.previewStatus === "NEW_USER").length,
    EXISTING_USER: preview.rows.filter(
      (r) => r.previewStatus === "EXISTING_USER",
    ).length,
    ALREADY_ENROLLED: preview.rows.filter(
      (r) => r.previewStatus === "ALREADY_ENROLLED",
    ).length,
    ISSUES: preview.rows.filter((r) => r.issues.length > 0).length,
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            ["ALL", `本页全部 (${filterCounts.ALL})`],
            ["NEW_USER", `新建待认领 (${filterCounts.NEW_USER})`],
            ["EXISTING_USER", `已有账号入班 (${filterCounts.EXISTING_USER})`],
            ["ALREADY_ENROLLED", `已在班级 (${filterCounts.ALREADY_ENROLLED})`],
            ["ISSUES", `有提醒/错误 (${filterCounts.ISSUES})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setStatusFilter(key)}
            className={`rounded-full border px-3 py-1 transition ${
              statusFilter === key
                ? "border-sky-700 bg-sky-50 font-medium text-sky-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead className="bg-sky-50/70 text-xs text-gray-600">
            <tr>
              <th className="w-14 px-3 py-3 text-center font-medium">序号</th>
              <th className="px-3 py-3 font-medium">学号</th>
              <th className="px-3 py-3 font-medium">姓名</th>
              <th className="px-3 py-3 font-medium">
                {hasSourceClassName ? "名单班级" : "导入班级"}
              </th>
              <th className="px-3 py-3 font-medium">判定</th>
              <th className="px-3 py-3 font-medium">校验信息</th>
              <th className="w-16 px-3 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-6 text-center text-xs text-slate-500"
                >
                  当前筛选条件下暂无记录。
                </td>
              </tr>
            ) : (
              filteredRows.map((row, index) => {
                const serialNumber = serialOffset + index + 1;
                return (
                  <tr key={row.rowNumber} data-roster-row={row.rowNumber}>
                    <td
                      className="px-3 py-3 text-center text-slate-600 tabular-nums"
                      title={`源文件第 ${row.rowNumber} 行`}
                    >
                      {serialNumber}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs whitespace-nowrap">
                      {row.studentNo || "—"}
                    </td>
                    <td className="px-3 py-3 font-medium whitespace-nowrap">
                      {row.studentName || "—"}
                    </td>
                    <td className="px-3 py-3 text-slate-700">
                      {row.className || targetClassroomName || "—"}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs ${PREVIEW_STATUS_STYLES[row.previewStatus]}`}
                      >
                        {PREVIEW_STATUS_LABELS[row.previewStatus]}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {row.issues.length === 0 ? (
                        <span className="text-emerald-700">校验通过</span>
                      ) : (
                        <details className="block w-full max-w-[320px] min-w-0">
                          <summary className="cursor-pointer font-medium text-gray-700">
                            {
                              row.issues.filter(
                                (issue) => issue.level === "error",
                              ).length
                            }{" "}
                            个错误，
                            {
                              row.issues.filter(
                                (issue) => issue.level === "warning",
                              ).length
                            }{" "}
                            个提醒
                            <span className="ml-1 text-xs font-normal text-slate-500">
                              （源文件第 {row.rowNumber} 行）
                            </span>
                          </summary>
                          <ul className="mt-2 w-full min-w-0 space-y-2 rounded-md bg-sky-50/70 p-3 text-xs">
                            {row.issues.map((issue, issueIndex) => (
                              <li
                                className="break-words"
                                key={`${issue.code}-${issueIndex}`}
                              >
                                <span
                                  className={
                                    issue.level === "error"
                                      ? "font-medium text-red-700"
                                      : "font-medium text-amber-800"
                                  }
                                >
                                  {issue.level === "error" ? "错误" : "提醒"}
                                </span>
                                ：{issue.message}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`删除第 ${serialNumber} 条记录（源文件第 ${row.rowNumber} 行）`}
                        onClick={() => onRemove(row.rowNumber)}
                        className="text-red-700 underline-offset-2 hover:underline disabled:opacity-50"
                      >
                        删除
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ResultRows({ result }: { result: StudentImportExecutionResult }) {
  const [filter, setFilter] = useState<string>("ALL");
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const filtered = result.rows.filter((row) => {
    if (filter === "ALL") return true;
    if (filter === "CREATED") {
      return (
        row.action === "CREATED_ACCOUNT" || row.action === "CREATED_IDENTITY"
      );
    }
    if (filter === "MATCHED") {
      return (
        row.action === "MATCHED_EXISTING_USER" ||
        row.action === "ALREADY_ENROLLED"
      );
    }
    return row.action === "FAILED" || row.action === "SKIPPED";
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleRows = filtered.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  const counts = {
    ALL: result.rows.length,
    CREATED: result.rows.filter(
      (r) => r.action === "CREATED_ACCOUNT" || r.action === "CREATED_IDENTITY",
    ).length,
    MATCHED: result.rows.filter(
      (r) =>
        r.action === "MATCHED_EXISTING_USER" || r.action === "ALREADY_ENROLLED",
    ).length,
    ISSUES: result.rows.filter(
      (r) => r.action === "FAILED" || r.action === "SKIPPED",
    ).length,
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            ["ALL", `全部 (${counts.ALL})`],
            ["CREATED", `新建待认领 (${counts.CREATED})`],
            ["MATCHED", `已有账号/已在班 (${counts.MATCHED})`],
            ["ISSUES", `未导入/跳过 (${counts.ISSUES})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setFilter(key);
              setPage(1);
            }}
            className={`rounded-full border px-3 py-1 transition ${
              filter === key
                ? "border-sky-700 bg-sky-50 font-medium text-sky-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="bg-sky-50/70 text-xs text-gray-600">
            <tr>
              <th className="w-14 px-3 py-3 text-center font-medium">序号</th>
              <th className="px-3 py-3 font-medium">学号</th>
              <th className="px-3 py-3 font-medium">姓名</th>
              <th className="px-3 py-3 font-medium">处理结果</th>
              <th className="px-3 py-3 font-medium">说明与后续建议</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-6 text-center text-xs text-slate-500"
                >
                  当前筛选条件下暂无记录。
                </td>
              </tr>
            ) : (
              visibleRows.map((row, index) => {
                const serialNumber = (safePage - 1) * pageSize + index + 1;
                return (
                  <tr key={row.rowNumber}>
                    <td
                      className="px-3 py-3 text-center text-slate-600 tabular-nums"
                      title={`源文件第 ${row.rowNumber} 行`}
                    >
                      {serialNumber}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs whitespace-nowrap">
                      {row.studentNo || "—"}
                    </td>
                    <td className="px-3 py-3 font-medium whitespace-nowrap">
                      {row.studentName || "—"}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${EXECUTION_ACTION_STYLES[row.action]}`}
                      >
                        {EXECUTION_ACTION_LABELS[row.action]}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {executionRowGuidance(row.action, row.errorCode)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {totalPages > 1 ? (
        <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            共 {filtered.length} 条 · 第 {safePage} / {totalPages} 页（每页{" "}
            {pageSize} 条）
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一页
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 disabled:opacity-50"
            >
              下一页
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function CourseRosterImportWizard({
  courseId,
  linkedClassrooms,
  initialClassroomId,
  lockedClassroomId,
  onContinue,
  onImportCompleted,
}: {
  courseId: string;
  linkedClassrooms: TeacherCourseClassroomView[];
  initialClassroomId?: string;
  lockedClassroomId?: string;
  onContinue?: () => void;
  onImportCompleted?: (info: { classroomName: string; count: number }) => void;
}) {
  const [currentStep, setCurrentStep] = useState(1);
  const [completionToastDismissed, setCompletionToastDismissed] =
    useState(false);
  const resultOverviewRef = useRef<HTMLDivElement>(null);
  const [files, setFiles] = useState<CourseFileVersionClientView[]>([]);
  const [selectedFileId, setSelectedFileId] = useState("");
  const [selectedClassroomId, setSelectedClassroomId] = useState(
    lockedClassroomId ?? initialClassroomId ?? linkedClassrooms[0]?.id ?? "",
  );
  const [preview, setPreview] = useState<StudentImportPreviewPage | null>(null);
  const [execution, setExecution] =
    useState<StudentImportExecutionResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);
  const [excludedRows, setExcludedRows] = useState<number[]>([]);
  const [rowToRemove, setRowToRemove] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadFiles = useCallback(
    async (preferLatest = false) => {
      setIsLoading(true);
      setError(null);
      const result = await requestApi<CourseFileVersionClientView[]>(
        `/api/teacher/courses/${courseId}/files/student-roster`,
      );
      setIsLoading(false);
      if (!result.success) {
        setError(result.error);
        return false;
      }
      setFiles(result.data);
      setSelectedFileId((current) =>
        preferLatest
          ? result.data[0]?.id || ""
          : current || (lockedClassroomId ? "" : result.data[0]?.id || ""),
      );
      return true;
    },
    [courseId, lockedClassroomId],
  );

  useEffect(() => {
    void loadFiles();
  }, [loadFiles]);

  const selectedClassroom =
    linkedClassrooms.find(
      (classroom) => classroom.id === selectedClassroomId,
    ) ?? null;

  function resetDownstreamState() {
    setExcludedRows([]);
    setPreview(null);
    setExecution(null);
    setMessage(null);
  }

  async function returnToLatestFileVersion() {
    setCurrentStep(1);
    resetDownstreamState();
    const refreshed = await loadFiles(true);
    if (refreshed) {
      setMessage("已选择最新名单版本，请重新预览后再导入。");
    }
  }

  async function uploadRoster(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    setIsUploading(true);
    setError(null);
    resetDownstreamState();
    const result = await requestApi<CourseFileVersionClientView>(
      `/api/teacher/courses/${courseId}/files/student-roster`,
      { method: "POST", body: formData },
    );
    setIsUploading(false);

    if (!result.success) {
      setError(result.error);
      return;
    }
    setFiles((current) => [
      result.data,
      ...current.filter((item) => item.id !== result.data.id),
    ]);
    setSelectedFileId(result.data.id);
    setMessage(
      `已上传 ${result.data.originalFileName}，生成 v${result.data.versionNumber}。`,
    );
  }

  async function analyzeFile() {
    if (!selectedFileId || !selectedClassroomId) {
      setError("请选择名单文件和目标班级。");
      return;
    }
    setIsPreviewing(true);
    setError(null);
    setMessage(null);
    const result = await requestApi<StudentImportPreviewPage>(
      `/api/teacher/course-files/${selectedFileId}/student-import-preview`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          classroomId: selectedClassroomId,
          confirmMapping: false,
          page: 1,
          pageSize: 20,
        }),
      },
    );
    setIsPreviewing(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setPreview(result.data);
    setCurrentStep(2);
  }

  async function confirmMapping(data: StudentImportMappingFormData) {
    if (!selectedFileId || !selectedClassroomId) return;
    setIsPreviewing(true);
    setError(null);
    setMessage(null);
    const result = await requestApi<StudentImportPreviewPage>(
      `/api/teacher/course-files/${selectedFileId}/student-import-preview`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          classroomId: selectedClassroomId,
          fieldMappings: data.fieldMappings,
          excludedRowNumbers: excludedRows,
          confirmMapping: true,
          page: 1,
          pageSize: 20,
        }),
      },
    );
    setIsPreviewing(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setPreview(result.data);
    setCurrentStep(3);
  }

  async function removePreviewRow() {
    if (!preview || rowToRemove === null || isPreviewing) return;
    const nextExcludedRows = [...excludedRows, rowToRemove];
    const config = preview.batch.mappingConfig;
    setIsPreviewing(true);
    setError(null);
    const result = await requestApi<StudentImportPreviewPage>(
      `/api/teacher/course-files/${preview.batch.sourceFileVersionId}/student-import-preview`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          classroomId: selectedClassroomId,
          sheetName: config.sourceSheetName,
          headerRowNumber: config.headerRowNumber,
          fieldMappings: Object.fromEntries(
            config.fieldMappings.map((mapping) => [
              mapping.field,
              mapping.sourceColumnIndex,
            ]),
          ),
          excludedRowNumbers: nextExcludedRows,
          confirmMapping: true,
          page: preview.pagination.page,
          pageSize: preview.pagination.pageSize,
        }),
      },
    );
    setIsPreviewing(false);
    setRowToRemove(null);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setExcludedRows(nextExcludedRows);
    setPreview(result.data);
    setMessage(`已从本次导入移除第 ${rowToRemove} 行。`);
  }

  async function locateFirstError() {
    const firstError = preview?.firstError;
    if (!firstError || !preview) return;
    if (firstError.page !== preview.pagination.page) {
      await changePreviewPage(firstError.page);
    }
    requestAnimationFrame(() => {
      const row = document.querySelector(
        `[data-roster-row="${firstError.rowNumber}"]`,
      );
      const details = row?.querySelector("details");
      if (!details) return;
      details.open = true;
      details.querySelector("summary")?.focus({ preventScroll: true });
      details.scrollIntoView({ block: "center" });
    });
  }

  async function changePreviewPage(page: number) {
    if (!preview) return;
    setIsPreviewing(true);
    setError(null);
    const result = await requestApi<StudentImportPreviewPage>(
      `/api/teacher/student-import-batches/${preview.batch.id}?page=${page}&pageSize=${preview.pagination.pageSize}`,
    );
    setIsPreviewing(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    setPreview(result.data);
  }

  async function executeImport() {
    if (!preview || isExecuting || isPreviewing) return;
    const alreadyImported = preview.batch.status === "SUCCEEDED";
    if (
      !alreadyImported &&
      (!preview.batch.summary.canImport || preview.batch.status !== "CONFIRMED")
    )
      return;
    setConfirmImportOpen(false);
    setCurrentStep(4);
    setIsExecuting(true);
    setError(null);
    setMessage(null);
    const result = await requestApi<StudentImportExecutionResult>(
      `/api/teacher/student-import-batches/${preview.batch.id}/execute`,
      { method: "POST" },
    );
    setIsExecuting(false);
    if (!result.success) {
      if (
        result.error === "学生名单预览已不是当前文件版本，请重新预览后再导入。"
      ) {
        await returnToLatestFileVersion();
        return;
      }
      setError(result.error);
      return;
    }
    setExecution(result.data);
    setCompletionToastDismissed(false);
    const importedCount =
      result.data.summary.createdUserRows +
      (result.data.summary.createdIdentityRows ?? 0) +
      result.data.summary.matchedExistingUserRows +
      result.data.summary.alreadyEnrolledRows;
    onImportCompleted?.({
      classroomName: selectedClassroom?.name ?? "当前班级",
      count: importedCount,
    });
    setMessage(
      alreadyImported
        ? "已载入本批次的导入结果。"
        : "正式导入完成。新账号需学生在首次登录并修改初始密码后完成认领。",
    );
  }

  const blockingReason = preview
    ? (previewBlockingReason(preview.batch.summary) ??
      (preview.batch.status === "PROCESSING"
        ? "本批次正在导入，请稍后重新预览查看状态。"
        : preview.batch.status !== "CONFIRMED" &&
            preview.batch.status !== "SUCCEEDED"
          ? "本批次尚未确认，请调整字段映射并重新预览。"
          : null))
    : null;
  const staleSourceFile = Boolean(
    preview?.batch.batchIssues.some(
      (batchIssue) => batchIssue.code === "STALE_SOURCE_FILE_VERSION",
    ),
  );

  return (
    <div
      className="space-y-6"
      data-roster-import-preview={currentStep === 3 ? "true" : undefined}
    >
      <WizardSteps currentStep={currentStep} />

      {error ? (
        <div
          className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
          role="alert"
        >
          <p className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </p>
          <button
            className="inline-flex shrink-0 items-center gap-2 font-medium"
            onClick={() => {
              setError(null);
              if (currentStep === 1) void loadFiles();
            }}
            type="button"
          >
            <RefreshCw className="h-4 w-4" />
            {currentStep === 1 ? "重新加载" : "关闭提示后重试"}
          </button>
        </div>
      ) : null}

      {message ? (
        <p
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
          role="status"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {message}
        </p>
      ) : null}

      {currentStep === 1 ? (
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-semibold">第一步：上传名单文件</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                支持固定模板的 .xls、同表头 .xlsx，并兼容
                CSV。学号始终按文本读取；若因格式或表头问题导入失败，请下载右侧系统通用模板，修改后重新上传。
              </p>
            </div>
            <a
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:border-sky-300 hover:text-sky-700"
              href="/api/teacher/student-imports/roster-template"
            >
              <Download aria-hidden="true" className="size-4" />
              下载系统通用模板
            </a>
          </div>

          {linkedClassrooms.length === 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-medium">当前课程还没有班级</p>
              <p className="mt-1">请先返回课程详情创建班级，再开始名单导入。</p>
              <TeacherBackLink href={`/teacher/courses/${courseId}`}>
                返回课程
              </TeacherBackLink>
            </div>
          ) : !lockedClassroomId ? (
            <label className="block text-sm">
              <span className="font-medium">
                目标班级
                <FieldRequirement />
              </span>
              <select
                className="border-input mt-2 w-full rounded-md border bg-white px-3 py-2 sm:max-w-md"
                onChange={(event) => {
                  setSelectedClassroomId(event.target.value);
                  resetDownstreamState();
                }}
                value={selectedClassroomId}
              >
                {linkedClassrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}（现有 {classroom.studentCount} 人）
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-slate-700">
              目标班级：<strong>{selectedClassroom?.name}</strong>
              。有效名单行都会进入此班级。
            </p>
          )}

          <FileDropzone
            requirement="required"
            accept={ACCEPTED_ROSTER_TYPES}
            ariaLabel="上传名单文件"
            buttonLabel={isUploading ? "正在上传…" : "选择名单文件"}
            compact={files.length > 0}
            description="学号列请保持文本格式；每次上传都会保留独立历史版本。"
            disabled={isUploading}
            onFilesSelected={(selected) => {
              const file = selected[0];
              if (file) void uploadRoster(file);
            }}
            title={
              files.length > 0
                ? "拖拽新名单文件到此处上传新版本，或点击选择"
                : "将学生名单文件拖拽到此处，或点击选择文件"
            }
          />
          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">名单文件历史版本</h3>
              <span className="text-muted-foreground text-xs">
                共 {files.length} 个版本
              </span>
            </div>
            <FileHistory
              files={files}
              isLoading={isLoading}
              onSelect={(fileId) => {
                setSelectedFileId(fileId);
                resetDownstreamState();
              }}
              selectedFileId={selectedFileId}
            />
          </div>

          <div className="flex justify-end">
            <button
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#075985] disabled:opacity-60"
              disabled={
                isPreviewing ||
                isUploading ||
                !selectedFileId ||
                !selectedClassroomId
              }
              onClick={() => void analyzeFile()}
              type="button"
            >
              {isPreviewing ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
              {isPreviewing ? "正在识别字段" : "下一步：字段映射"}
            </button>
          </div>
        </section>
      ) : null}

      {currentStep === 2 && preview ? (
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <div>
            <h2 className="font-semibold">第二步：字段映射</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              系统已根据表头自动映射。教师可以人工调整，只有学号和姓名是必填字段，其余均可选填。
            </p>
          </div>
          <BatchIssues preview={preview} />
          <RosterImportMappingForm
            config={preview.batch.mappingConfig}
            isSubmitting={isPreviewing}
            onBack={() => setCurrentStep(1)}
            onSubmit={confirmMapping}
          />
        </section>
      ) : null}

      {currentStep === 3 && preview ? (
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">第三步：数据预览与错误处理</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                正式导入时，系统会为没有现有账号的学生预创建账号（学生首次登录修改初始密码后完成认领）；长名单可直接在右上角确认导入。
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                className="inline-flex items-center justify-center gap-1.5 rounded-md border bg-white px-3 py-1.5 text-xs font-medium hover:bg-sky-50/70"
                onClick={() => setCurrentStep(2)}
                type="button"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                调整映射
              </button>
              {preview.batch.status !== "SUCCEEDED" && !staleSourceFile ? (
                <button
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0369a1] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-[#075985] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={
                    isExecuting ||
                    isPreviewing ||
                    !preview.batch.summary.canImport ||
                    preview.batch.status !== "CONFIRMED"
                  }
                  onClick={() => setConfirmImportOpen(true)}
                  type="button"
                >
                  <UsersRound className="h-3.5 w-3.5" />
                  确认正式导入
                </button>
              ) : null}
            </div>
          </div>
          <PreviewSummary preview={preview} />
          <BatchIssues preview={preview} />
          {blockingReason ? (
            <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">暂不能正式导入</p>
                <p className="mt-1">{blockingReason}</p>
                {preview.firstError ? (
                  <button
                    type="button"
                    disabled={isPreviewing}
                    onClick={() => void locateFirstError()}
                    className="mt-2 font-medium underline underline-offset-2 disabled:opacity-50"
                  >
                    定位错误
                  </button>
                ) : null}
                {preview.batch.batchIssues.length > 0 ? (
                  <button
                    type="button"
                    className="mt-2 ml-3 font-medium underline underline-offset-2"
                    onClick={(event) => {
                      const section = event.currentTarget.closest(
                        "[data-roster-import-preview]",
                      );
                      const issues = section?.querySelector<HTMLElement>(
                        "[data-roster-batch-issues]",
                      );
                      issues?.focus({ preventScroll: true });
                      issues?.scrollIntoView({ block: "center" });
                    }}
                  >
                    查看批次问题
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">预览校验通过</p>
                <p className="mt-1">
                  可以正式导入。已有账号不会重置密码；新账号初始密码为学号末尾四位，首次登录后必须修改。
                </p>
              </div>
            </div>
          )}
          {preview.rows.length ? (
            <PreviewRowsTable
              preview={preview}
              targetClassroomName={selectedClassroom?.name}
              busy={isPreviewing}
              onRemove={setRowToRemove}
            />
          ) : (
            <p className="text-muted-foreground text-sm">
              本次预览没有可导入的记录。
            </p>
          )}
          {preview.pagination.totalPages > 1 ? (
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                第 {preview.pagination.page} / {preview.pagination.totalPages}{" "}
                页
              </span>
              <div className="flex gap-2">
                <button
                  className="inline-flex items-center gap-1 rounded-md border px-3 py-2 disabled:opacity-50"
                  disabled={isPreviewing || preview.pagination.page <= 1}
                  onClick={() =>
                    void changePreviewPage(preview.pagination.page - 1)
                  }
                  type="button"
                >
                  <ChevronLeft className="h-4 w-4" />
                  上一页
                </button>
                <button
                  className="inline-flex items-center gap-1 rounded-md border px-3 py-2 disabled:opacity-50"
                  disabled={
                    isPreviewing ||
                    preview.pagination.page >= preview.pagination.totalPages
                  }
                  onClick={() =>
                    void changePreviewPage(preview.pagination.page + 1)
                  }
                  type="button"
                >
                  下一页
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button
              className="inline-flex items-center justify-center gap-2 rounded-md border bg-white px-4 py-2 text-sm font-medium hover:bg-sky-50/70"
              onClick={() => setCurrentStep(2)}
              type="button"
            >
              <ArrowLeft className="h-4 w-4" />
              调整字段映射
            </button>
            {preview.batch.status === "SUCCEEDED" ? (
              <button
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#075985] disabled:opacity-50"
                disabled={isPreviewing || isExecuting}
                onClick={() => void executeImport()}
                type="button"
              >
                查看导入结果
              </button>
            ) : staleSourceFile ? (
              <button
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#075985]"
                onClick={() => void returnToLatestFileVersion()}
                type="button"
              >
                选择最新版本并重新预览
              </button>
            ) : (
              <button
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0369a1] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#075985] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={
                  isExecuting ||
                  isPreviewing ||
                  !preview.batch.summary.canImport ||
                  preview.batch.status !== "CONFIRMED"
                }
                onClick={() => setConfirmImportOpen(true)}
                type="button"
              >
                <UsersRound className="h-4 w-4" />
                确认正式导入
              </button>
            )}
          </div>
        </section>
      ) : null}

      {currentStep === 4 ? (
        <section className="space-y-5 rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">第四步：导入结果与账号信息</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                没有现有账号的有效记录已自动注册为学生账号。初始密码为学号末尾四位，学生首次登录后必须修改。
              </p>
            </div>
            {execution && preview && !isExecuting && onContinue ? (
              <button
                className="bg-brand hover:bg-brand-strong inline-flex h-9 shrink-0 items-center rounded-xl px-4 text-sm font-semibold text-white shadow-xs transition disabled:opacity-60"
                disabled={isUploading || isPreviewing || isExecuting}
                onClick={onContinue}
                type="button"
              >
                完成本班，继续
              </button>
            ) : null}
          </div>

          {isExecuting ? (
            <div
              className="rounded-xl border border-sky-200 bg-[#f8fbff] p-6 text-center"
              role="status"
            >
              <RefreshCw className="mx-auto h-8 w-8 animate-spin text-[#0369a1]" />
              <p className="mt-3 font-semibold text-blue-950">
                正在正式导入学生名单
              </p>
              <p className="mt-1 text-sm text-slate-600">
                系统正在事务内匹配已有账号、注册新学生账号并加入班级，请勿重复提交或关闭页面。
              </p>
            </div>
          ) : execution && preview ? (
            <>
              <div
                aria-label="导入数据概览"
                className="grid scroll-mt-24 gap-3 sm:grid-cols-3 xl:grid-cols-7"
                ref={resultOverviewRef}
                role="region"
                tabIndex={-1}
              >
                {executionSummaryItems(execution.summary).map((item) => (
                  <div className="rounded-lg border p-3" key={item.label}>
                    <p className="text-muted-foreground text-xs">
                      {item.label}
                    </p>
                    <p className="mt-1 text-xl font-semibold">{item.value}</p>
                  </div>
                ))}
              </div>

              {execution.summary.createdUserRows === 0 &&
              (execution.summary.createdIdentityRows ?? 0) === 0 ? (
                <div className="rounded-lg border bg-sky-50/70 p-4 text-sm text-gray-700">
                  本批次没有新建账号；已有账号已按预览结果处理。
                </div>
              ) : (
                <div className="space-y-3">
                  {execution.summary.createdUserRows > 0 ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                      <p className="font-semibold">
                        已自动注册 {execution.summary.createdUserRows}{" "}
                        个学生账号
                      </p>
                      <p className="mt-1">
                        登录账号为学号，初始密码为学号末尾四位。首次登录后系统会要求学生修改密码，请通过安全方式通知学生。
                      </p>
                    </div>
                  ) : null}
                  {(execution.summary.createdIdentityRows ?? 0) > 0 ? (
                    <div className="rounded-lg border bg-sky-50/70 p-4 text-sm text-gray-700">
                      另有 {execution.summary.createdIdentityRows ?? 0}{" "}
                      条待认领身份记录。
                    </div>
                  ) : null}
                </div>
              )}

              <div>
                <h3 className="mb-3 text-sm font-semibold">逐行处理结果</h3>
                <ResultRows result={execution} />
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
              <p className="font-semibold">本次导入尚未完成</p>
              <p className="mt-1">
                {error ??
                  "未读取到导入结果。可以返回预览页再次提交；服务端幂等机制会避免重复创建身份。"}
              </p>
              <button
                className="mt-3 inline-flex items-center gap-2 font-medium"
                onClick={() => setCurrentStep(3)}
                type="button"
              >
                <ArrowLeft className="h-4 w-4" />
                返回预览
              </button>
            </div>
          )}
        </section>
      ) : null}
      {(onContinue ||
        (currentStep === 4 && execution && preview && !isExecuting)) && (
        <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/90 bg-white/95 px-4 py-3 shadow-[0_-4px_18px_-8px_rgba(15,23,42,0.14)] backdrop-blur-xs">
          {currentStep === 4 && execution && preview && !isExecuting ? (
            <button
              className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700"
              onClick={() => {
                resultOverviewRef.current?.focus({ preventScroll: true });
                resultOverviewRef.current?.scrollIntoView({ block: "start" });
              }}
              type="button"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              返回数据概览
            </button>
          ) : null}
          {onContinue ? (
            <button
              className={
                execution
                  ? "bg-brand hover:bg-brand-strong ml-auto inline-flex h-9 items-center rounded-xl px-5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-60"
                  : "ml-auto inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-700 disabled:opacity-60"
              }
              disabled={isUploading || isPreviewing || isExecuting}
              onClick={onContinue}
              type="button"
            >
              {execution ? "完成本班，继续" : "暂不导入，继续"}
            </button>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={rowToRemove !== null}
        title="删除预览记录"
        busy={isPreviewing}
        confirmLabel="删除"
        cancelLabel="取消"
        onCancel={() => setRowToRemove(null)}
        onConfirm={() => void removePreviewRow()}
        tone="danger"
      >
        <p>从本次导入中移除第 {rowToRemove} 行，并重新校验剩余记录。</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmImportOpen}
        title="确认正式导入名单"
        busy={isExecuting}
        confirmLabel="确定"
        cancelLabel="取消"
        onCancel={() => setConfirmImportOpen(false)}
        onConfirm={() => void executeImport()}
        tone="warning"
      >
        <p>
          确认将本次预览的有效名单行导入“
          {selectedClassroom?.name ?? "目标班级"}”吗？
        </p>
        <p>
          将自动注册 {preview?.batch.summary.newUserRows ?? 0} 个学生账号，匹配{" "}
          {preview?.batch.summary.existingUserRows ?? 0} 个已有账号。
        </p>
        {(preview?.batch.summary.newUserRows ?? 0) > 0 ? (
          <p>新账号初始密码为学号末尾四位，首次登录后必须修改。</p>
        ) : null}
      </ConfirmDialog>
      {!onContinue ? (
        <CourseSetupCompletionToast
          description="学生名单已导入完成。接下来可以进入「考核方案」配置成绩构成，或返回课程工作区。"
          onClose={() => setCompletionToastDismissed(true)}
          open={
            currentStep === 4 &&
            Boolean(execution) &&
            !isExecuting &&
            !completionToastDismissed
          }
          primaryAction={{
            label: "下一步：配置考核方案",
            href: `/teacher/courses/${courseId}/assessment-scheme`,
          }}
          progressPercent={50}
          secondaryAction={{
            label: "返回课程工作区",
            href: `/teacher/courses/${courseId}`,
          }}
          stepLabel="2 / 4"
          title={`班级「${selectedClassroom?.name ?? "当前班级"}」名单已导入`}
        />
      ) : null}
    </div>
  );
}
