"use client";

import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileText,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ActionToast } from "@/components/ui/action-toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { FileDropzone } from "@/components/ui/file-dropzone";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import {
  IMPORT_TYPE_OPTIONS,
  issuesForImportQuestion,
  importObjectiveSelection,
  requestQuestionImportApi,
} from "@/components/questions/import/import-helpers";
import { ImportQuestionRow } from "@/components/questions/import/import-question-row";
import { downloadQuestionImportTemplate } from "@/components/questions/import/import-templates";
import type {
  QuestionImportCourseOption,
  QuestionImportDraft,
  QuestionImportObjectiveCourse,
  QuestionImportPreview,
} from "@/services/question-import/types";

const ASYNC_JOB_THRESHOLD = 500;
const SYNC_CHUNK_SIZE = 50;

type StatusFilter = "all" | "issue" | "ready" | "duplicate";

interface AsyncJobStatus {
  jobId: string;
  status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  progress: number;
  totalCount: number;
  createdCount: number;
  skippedCount: number;
  errorCode: string | null;
  fileName: string;
}

interface CommitResultSummary {
  createdCount: number;
  skippedCount: number;
  fileName: string;
}

export interface QuestionFileImportProps {
  courses: QuestionImportCourseOption[];
  mode: "ADMIN" | "TEACHER";
  returnHref?: string;
  objectiveCourses?: QuestionImportObjectiveCourse[];
}

export function QuestionFileImport({
  courses,
  mode,
  returnHref,
  objectiveCourses = [],
}: QuestionFileImportProps) {
  const isAdmin = mode === "ADMIN";
  const previewEndpoint = isAdmin
    ? "/api/admin/questions/import/preview"
    : "/api/teacher/questions/import/preview";
  const commitEndpoint = isAdmin
    ? "/api/admin/questions/import/commit"
    : "/api/teacher/questions/import/commit";
  const jobsEndpoint = isAdmin
    ? "/api/admin/questions/import/jobs"
    : "/api/teacher/questions/import/jobs";
  const backHref =
    returnHref ?? (isAdmin ? "/admin/questions" : "/teacher/questions");

  const [preview, setPreview] = useState<QuestionImportPreview | null>(null);
  const [categoryId, setCategoryId] = useState(
    courses.length === 1 ? courses[0].id : "",
  );
  const [objectiveCourseId, setObjectiveCourseId] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [keyword, setKeyword] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [commitProgress, setCommitProgress] = useState<{
    processed: number;
    total: number;
    label: string;
  } | null>(null);
  const [asyncJob, setAsyncJob] = useState<AsyncJobStatus | null>(null);
  const [finishedResult, setFinishedResult] =
    useState<CommitResultSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);
  const [confirmRemoveIssuesOpen, setConfirmRemoveIssuesOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  const objectiveOptions = useMemo(
    () => objectiveCourses.filter((course) => course.categoryId === categoryId),
    [objectiveCourses, categoryId],
  );
  const objectiveCourse = useMemo(
    () => objectiveOptions.find((course) => course.id === objectiveCourseId),
    [objectiveOptions, objectiveCourseId],
  );

  const allQuestions = useMemo(
    () => preview?.questions ?? [],
    [preview?.questions],
  );

  // Unchanged rows keep their identity during edits. Revalidate only the edited row.
  const validateRow = useMemo(() => {
    const cache = new WeakMap<QuestionImportDraft, string[]>();
    return (question: QuestionImportDraft) => {
      const cached = cache.get(question);
      if (cached) return cached;
      const issues = issuesForImportQuestion(
        question,
        isAdmin,
        objectiveCourse,
        categoryId,
      );
      cache.set(question, issues);
      return issues;
    };
  }, [isAdmin, objectiveCourse, categoryId]);
  const issueMap = useMemo(
    () => new Map(allQuestions.map((q) => [q.rowKey, validateRow(q)])),
    [allQuestions, validateRow],
  );

  const counts = useMemo(() => {
    let issue = 0;
    let duplicate = 0;
    let ready = 0;
    for (const q of allQuestions) {
      const qIssues = issueMap.get(q.rowKey) ?? [];
      if (qIssues.length > 0) issue += 1;
      else if (q.duplicate) duplicate += 1;
      else ready += 1;
    }
    return { total: allQuestions.length, issue, duplicate, ready };
  }, [allQuestions, issueMap]);

  const filteredQuestions = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return allQuestions.filter((q) => {
      // Keep the row mounted when a keystroke changes its match or validity.
      if (q.rowKey === editingKey) return true;
      const qIssues = issueMap.get(q.rowKey) ?? [];
      if (statusFilter === "issue" && qIssues.length === 0) return false;
      if (statusFilter === "duplicate" && !q.duplicate) return false;
      if (statusFilter === "ready" && (qIssues.length > 0 || q.duplicate))
        return false;
      if (typeFilter !== "ALL" && q.type !== typeFilter) return false;
      if (kw) {
        const hay = `${q.title} ${q.content} ${q.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [allQuestions, issueMap, statusFilter, typeFilter, keyword, editingKey]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredQuestions.length / pageSize),
  );
  const safePage = Math.min(page, totalPages);
  const visibleQuestions = filteredQuestions.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  // 后台导入任务轮询（终态自动停止）
  useEffect(() => {
    if (
      !asyncJob ||
      (asyncJob.status !== "PENDING" && asyncJob.status !== "RUNNING")
    ) {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const latest = await requestQuestionImportApi<AsyncJobStatus>(
          `${jobsEndpoint}/${asyncJob.jobId}`,
          { method: "GET" },
        );
        setAsyncJob(latest);
        if (latest.status === "SUCCEEDED") {
          setFinishedResult({
            createdCount: latest.createdCount,
            skippedCount: latest.skippedCount,
            fileName: latest.fileName,
          });
          setPreview(null);
          setBusy(false);
          setCommitProgress(null);
          setIsError(false);
          setMessage(
            `后台导入完成：成功写入 ${latest.createdCount} 道题${latest.skippedCount > 0 ? `，自动跳过重复 ${latest.skippedCount} 道` : ""}。`,
          );
        } else if (
          latest.status === "FAILED" ||
          latest.status === "CANCELLED"
        ) {
          setBusy(false);
          setCommitProgress(null);
          setIsError(true);
          setMessage(
            `后台导入失败（${latest.errorCode ?? "任务异常"}），请检查题目或稍后重试。`,
          );
        }
      } catch {
        // 网络抖动时保留轮询，下一轮继续拉取
      }
    }, 2_000);
    return () => window.clearInterval(timer);
  }, [asyncJob, jobsEndpoint]);

  const activeStep = finishedResult ? 3 : preview || asyncJob ? 2 : 1;

  async function runPreview(file: File) {
    setParsing(true);
    setMessage(null);
    setIsError(false);
    setFinishedResult(null);
    setAsyncJob(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const data = await requestQuestionImportApi<QuestionImportPreview>(
        previewEndpoint,
        { method: "POST", body: formData },
      );
      setPreview(data);
      setEditingKey(null);
      setExpandedKeys({});
      setStatusFilter("all");
      setTypeFilter("ALL");
      setKeyword("");
      setPage(1);
      setMessage(
        `已解析 ${data.questions.length} 道题目${data.summary.needsReview > 0 ? `，其中 ${data.summary.needsReview} 道需补充信息` : "，校验全部通过"}。`,
      );
    } catch (error: unknown) {
      setIsError(true);
      setMessage(error instanceof Error ? error.message : "文件解析失败。");
    } finally {
      setParsing(false);
    }
  }

  function handleSelectFile(file: File) {
    if (preview && preview.questions.length > 0) {
      setPendingFile(file);
      setConfirmReplaceOpen(true);
      return;
    }
    void runPreview(file);
  }

  function updateQuestion(
    rowKey: string,
    updater: (q: QuestionImportDraft) => QuestionImportDraft,
  ) {
    setEditingKey(rowKey);
    setPreview((current) =>
      current
        ? {
            ...current,
            questions: current.questions.map((item) =>
              item.rowKey === rowKey ? updater(item) : item,
            ),
          }
        : null,
    );
  }

  function removeQuestion(rowKey: string) {
    setPreview((current) =>
      current
        ? {
            ...current,
            questions: current.questions.filter(
              (item) => item.rowKey !== rowKey,
            ),
          }
        : null,
    );
    setToast("已从本次导入列表中移除该题");
  }

  function removeAllInvalidQuestions() {
    setPreview((current) =>
      current
        ? {
            ...current,
            questions: current.questions.filter(
              (item) => (issueMap.get(item.rowKey)?.length ?? 0) === 0,
            ),
          }
        : null,
    );
    setConfirmRemoveIssuesOpen(false);
    setStatusFilter("all");
    setPage(1);
    setIsError(false);
    setMessage("已移除全部异常题目，其余题目可直接导入。");
  }

  async function handleCommit() {
    if (!preview || !categoryId) {
      setIsError(true);
      setMessage("请先选择所属课程分类。");
      return;
    }
    if (counts.issue > 0) {
      setIsError(true);
      setMessage(
        `仍有 ${counts.issue} 道异常题未处理，请先修正或点击「一键移除异常题」。`,
      );
      setEditingKey(null);
      setStatusFilter("issue");
      setPage(1);
      return;
    }

    const questionsToCommit = allQuestions.filter(
      (q) => !(skipDuplicates && q.duplicate),
    );
    if (questionsToCommit.length === 0) {
      setIsError(true);
      setMessage("当前没有可写入的新题目（重复题已全部跳过）。");
      return;
    }

    setBusy(true);
    setIsError(false);
    setMessage(null);

    const buildPayload = (items: QuestionImportDraft[]) => ({
      source: {
        fileName: preview.source.fileName,
        checksum: preview.source.checksum,
      },
      categoryId,
      ...(objectiveCourse
        ? {
            objectiveScope: {
              courseId: objectiveCourse.id,
              syllabusStructureId: objectiveCourse.syllabusStructureId,
              graphVersionId: objectiveCourse.graphVersionId ?? undefined,
            },
          }
        : {}),
      knowledgePointIds: [],
      skipDuplicates,
      questions: items.map((item) => ({
        rowKey: item.rowKey,
        title: item.title,
        content: item.content,
        type: item.type,
        defaultObjectiveKind: item.defaultObjectiveKind ?? null,
        options: item.options,
        answer: item.answer,
        explanation: item.explanation,
        tags: item.tags,
        ...importObjectiveSelection(item, objectiveCourse),
        ...(item.programmingConfig
          ? { programmingConfig: item.programmingConfig }
          : {}),
      })),
    });

    try {
      // >500 题自动走后台异步长任务队列
      if (questionsToCommit.length > ASYNC_JOB_THRESHOLD) {
        const job = await requestQuestionImportApi<AsyncJobStatus>(
          jobsEndpoint,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildPayload(questionsToCommit)),
          },
        );
        setAsyncJob(job);
        setCommitProgress({
          processed: 0,
          total: job.totalCount,
          label: "已提交后台异步导入队列，正在分批写入…",
        });
        return;
      }

      // <=500 题按每 50 题分片提交，实时推进进度条并避免长事务超时
      let createdTotal = 0;
      let skippedTotal = 0;
      for (
        let offset = 0;
        offset < questionsToCommit.length;
        offset += SYNC_CHUNK_SIZE
      ) {
        const chunk = questionsToCommit.slice(offset, offset + SYNC_CHUNK_SIZE);
        setCommitProgress({
          processed: offset,
          total: questionsToCommit.length,
          label: `正在分批写入：${offset} / ${questionsToCommit.length} 题…`,
        });
        const result = await requestQuestionImportApi<{
          createdCount: number;
          skippedCount: number;
        }>(commitEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildPayload(chunk)),
        });
        createdTotal += result.createdCount;
        skippedTotal += result.skippedCount;
      }

      const clientSkipped = allQuestions.length - questionsToCommit.length;
      setCommitProgress(null);
      setFinishedResult({
        createdCount: createdTotal,
        skippedCount: skippedTotal + clientSkipped,
        fileName: preview.source.fileName,
      });
      setPreview(null);
      setBusy(false);
      setIsError(false);
      setMessage(
        `导入成功：已写入 ${createdTotal} 道题目到共享题库${skippedTotal + clientSkipped > 0 ? `，跳过重复 ${skippedTotal + clientSkipped} 道` : ""}。`,
      );
    } catch (error: unknown) {
      setBusy(false);
      setCommitProgress(null);
      setIsError(true);
      setMessage(error instanceof Error ? error.message : "批量导入失败。");
    }
  }

  const expectedWriteCount = allQuestions.filter(
    (q) =>
      (issueMap.get(q.rowKey)?.length ?? 0) === 0 &&
      !(skipDuplicates && q.duplicate),
  ).length;

  return (
    <div className="space-y-4">
      {/* 真实 3 步状态条 */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-[6px] border border-slate-200 bg-white px-4 py-2.5 text-xs">
        {[
          { step: 1, label: "上传与解析" },
          { step: 2, label: "分类与逐题核对" },
          { step: 3, label: "完成导入" },
        ].map((item, idx) => {
          const done = activeStep > item.step;
          const active = activeStep === item.step;
          return (
            <div key={item.step} className="flex items-center gap-2.5">
              {idx > 0 ? (
                <span className="h-px w-8 bg-slate-200" aria-hidden="true" />
              ) : null}
              <span
                className={`inline-flex items-center gap-2 rounded-[4px] border px-3 py-1.5 font-medium ${
                  done
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : active
                      ? "border-[#1b56e8] bg-[#eef4ff] text-[#1b56e8]"
                      : "border-slate-200 bg-slate-50 text-slate-500"
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-semibold ${
                    done
                      ? "bg-emerald-600 text-white"
                      : active
                        ? "bg-[#1b56e8] text-white"
                        : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {done ? <Check className="h-3 w-3" /> : item.step}
                </span>
                <span>{item.label}</span>
              </span>
            </div>
          );
        })}

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => downloadQuestionImportTemplate("txt")}
            className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            TXT 示例模板
          </button>
          <button
            type="button"
            onClick={() => downloadQuestionImportTemplate("json")}
            className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            JSON 示例模板
          </button>
        </div>
      </div>

      {/* 状态提示条 */}
      {message ? (
        <div
          className={`flex items-center gap-2 rounded-[6px] border px-3.5 py-2.5 text-sm ${
            isError
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {isError ? (
            <AlertCircle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{message}</span>
        </div>
      ) : null}

      {/* 第 1 步：未解析时显示标准 FileDropzone，解析后自动折叠为单行摘要条 */}
      {!preview && !finishedResult && !asyncJob ? (
        <div className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4">
          <FileDropzone
            accept=".doc,.docx,.pdf,.txt,.json"
            maxBytes={20 * 1024 * 1024}
            disabled={parsing}
            title={
              parsing
                ? "正在解析题库文件，请稍候…"
                : "拖拽或点击上传题库文件（支持单次最多 3,000 题）"
            }
            description="支持 DOC / DOCX / 文本型 PDF / TXT / JSON（最大 20MB）。超过 500 题自动进入后台分批异步导入。"
            onFilesSelected={(files) => {
              const file = files[0];
              if (file) handleSelectFile(file);
            }}
          />
          {parsing ? (
            <TaskProgressStrip
              hint="正在拆分题干、识别题型与答案并校验重复项，大文件约需 10–30 秒，请勿关闭页面。"
              label="正在解析题库文件…"
              tone="brand"
            />
          ) : null}
        </div>
      ) : null}

      {preview ? (
        <>
          {/* 折叠后的文件摘要条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-[#1b56e8]" />
              <span className="font-semibold text-slate-900">
                {preview.source.fileName}
              </span>
              <span className="rounded-[3px] border border-slate-200 bg-white px-1.5 py-0.5 text-slate-600">
                {preview.source.format} ·{" "}
                {(preview.source.size / 1024).toFixed(0)} KB
              </span>
              <span className="text-slate-600">
                共 {counts.total} 题（可导入 {counts.ready} · 需补充{" "}
                {counts.issue} · 疑似重复 {counts.duplicate}）
              </span>
            </div>
            <div>
              <input
                ref={replaceInputRef}
                type="file"
                accept=".doc,.docx,.pdf,.txt,.json"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) handleSelectFile(file);
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => replaceInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                更换文件
              </button>
            </div>
          </div>

          {/* 警告提示（精简中性条） */}
          {preview.warnings.length > 0 ? (
            <div className="space-y-1 rounded-[6px] border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              {preview.warnings.map((warning) => (
                <div key={warning}>• {warning}</div>
              ))}
            </div>
          ) : null}

          {/* 第 2 步：课程分类与目标课程双列并排 */}
          <div className="rounded-[6px] border border-slate-200 bg-white p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  所属课程分类（写入本校共享题库）
                  <FieldRequirement />
                </label>
                <select
                  value={categoryId}
                  onChange={(event) => {
                    setCategoryId(event.target.value);
                    setObjectiveCourseId("");
                  }}
                  className="w-full rounded-[4px] border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#1b56e8] focus:ring-2 focus:ring-[#1b56e8]/15"
                >
                  <option value="">请选择课程分类…</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.name}
                    </option>
                  ))}
                </select>
              </div>

              {!isAdmin ? (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    目标归属课程
                  </label>
                  <select
                    value={objectiveCourseId}
                    disabled={!categoryId || objectiveOptions.length === 0}
                    onChange={(event) =>
                      setObjectiveCourseId(event.target.value)
                    }
                    className="w-full rounded-[4px] border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#1b56e8] disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">
                      {!categoryId
                        ? "请先选择课程分类"
                        : objectiveOptions.length === 0
                          ? "该分类下暂无已发布大纲的本人课程"
                          : "不绑定课程目标（仅导入题目）"}
                    </option>
                    {objectiveOptions.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.name}（{course.objectives.length} 项课程目标）
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          </div>

          {/* 第 3 步：异常优先分流与核对列表 */}
          <div className="space-y-3 rounded-[6px] border border-slate-200 bg-white p-4">
            {/* 顶部筛选与批量治理工具栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["all", `全部 (${counts.total})`],
                    ["issue", `需补充 (${counts.issue})`],
                    ["ready", `可导入 (${counts.ready})`],
                    ["duplicate", `重复 (${counts.duplicate})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setEditingKey(null);
                      setStatusFilter(key);
                      setPage(1);
                    }}
                    className={`rounded-[4px] border px-2.5 py-1 text-xs font-medium transition ${
                      statusFilter === key
                        ? "border-[#1b56e8] bg-[#1b56e8] text-white"
                        : key === "issue" && counts.issue > 0
                          ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(event) =>
                      setSkipDuplicates(event.target.checked)
                    }
                    className="h-3.5 w-3.5 accent-[#1b56e8]"
                  />
                  自动跳过重复题
                </label>

                {counts.issue > 0 ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveIssuesOpen(true)}
                    className="inline-flex items-center gap-1 rounded-[4px] border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    一键移除全部异常题 ({counts.issue})
                  </button>
                ) : null}
              </div>
            </div>

            {/* 题型 + 关键词 + 每页条数 */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(event) => {
                    setEditingKey(null);
                    setKeyword(event.target.value);
                    setPage(1);
                  }}
                  placeholder="按题目标题、题干或标签快速搜索…"
                  className="w-full rounded-[4px] border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 outline-none focus:border-[#1b56e8]"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(event) => {
                  setEditingKey(null);
                  setTypeFilter(event.target.value);
                  setPage(1);
                }}
                className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-[#1b56e8]"
              >
                <option value="ALL">全部题型</option>
                {IMPORT_TYPE_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-[#1b56e8]"
              >
                <option value={20}>每页 20 题</option>
                <option value={50}>每页 50 题</option>
                <option value={100}>每页 100 题</option>
              </select>
            </div>

            {/* 紧凑题目行列表 */}
            <div className="space-y-1.5">
              {visibleQuestions.length === 0 ? (
                <div className="rounded-[4px] border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                  当前筛选条件下没有题目。
                </div>
              ) : (
                visibleQuestions.map((question, idx) => (
                  <ImportQuestionRow
                    key={question.rowKey}
                    question={question}
                    indexNumber={(safePage - 1) * pageSize + idx + 1}
                    issues={issueMap.get(question.rowKey) ?? []}
                    expanded={Boolean(expandedKeys[question.rowKey])}
                    onToggleExpand={() => {
                      setEditingKey(null);
                      setExpandedKeys((current) => ({
                        ...current,
                        [question.rowKey]: !current[question.rowKey],
                      }));
                    }}
                    onUpdate={(updater) =>
                      updateQuestion(question.rowKey, updater)
                    }
                    onRemove={() => removeQuestion(question.rowKey)}
                    isAdmin={isAdmin}
                    objectiveCourse={objectiveCourse}
                    skipDuplicates={skipDuplicates}
                  />
                ))
              )}
            </div>

            {/* 分页条 */}
            {totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-600">
                <span>
                  共筛选出 {filteredQuestions.length} 题 · 第 {safePage} /{" "}
                  {totalPages} 页
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 hover:bg-slate-50 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          {/* 底部提交与进度条 */}
          <div className="sticky bottom-3 z-20 rounded-[6px] border border-[#1b56e8]/30 bg-white px-4 py-3 shadow-sm">
            {commitProgress ? (
              <div className="mb-2 space-y-1">
                <div className="flex items-center justify-between text-xs text-slate-700">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#1b56e8]" />
                    {commitProgress.label}
                  </span>
                  <span>
                    {Math.round(
                      (commitProgress.processed /
                        Math.max(1, commitProgress.total)) *
                        100,
                    )}
                    %
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="ui-job-progress h-full bg-[#1b56e8]"
                    style={{
                      width: `${Math.min(100, Math.round((commitProgress.processed / Math.max(1, commitProgress.total)) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                预计写入{" "}
                <strong className="text-slate-900">{expectedWriteCount}</strong>{" "}
                道题目到共享题库
                {expectedWriteCount > ASYNC_JOB_THRESHOLD
                  ? "（>500 题将自动走后台异步分批写入）"
                  : expectedWriteCount > SYNC_CHUNK_SIZE
                    ? `（按每 ${SYNC_CHUNK_SIZE} 题分批写入）`
                    : ""}
                {counts.issue > 0 ? (
                  <span className="ml-2 font-medium text-rose-600">
                    · 仍有 {counts.issue} 道异常题待处理或移除
                  </span>
                ) : null}
              </div>

              <button
                type="button"
                disabled={busy || !categoryId || expectedWriteCount === 0}
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#1b56e8] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1546c4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                ) : null}
                {expectedWriteCount > ASYNC_JOB_THRESHOLD
                  ? `提交后台异步导入 (${expectedWriteCount} 题)`
                  : `确认导入 (${expectedWriteCount} 题)`}
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* 超 500 题后台异步任务实时进度卡 */}
      {asyncJob && !finishedResult ? (
        <div className="space-y-3 rounded-[6px] border border-[#1b56e8]/30 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <LoaderCircle className="h-4 w-4 animate-spin text-[#1b56e8]" />
              后台异步导入进行中：{asyncJob.fileName}
            </div>
            <span className="rounded-[3px] border border-[#1b56e8]/25 bg-[#eef4ff] px-2 py-0.5 text-xs font-medium text-[#1b56e8]">
              {asyncJob.status === "PENDING" ? "排队中" : "分批写入中"} ·{" "}
              {asyncJob.progress}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="ui-job-progress h-full bg-[#1b56e8]"
              style={{ width: `${asyncJob.progress}%` }}
            />
          </div>
          <p className="text-xs text-slate-500">
            总计 {asyncJob.totalCount} 题，后台 worker 正在按每 50
            题分批写入共享题库，完成后会自动显示结果。
          </p>
        </div>
      ) : null}

      {/* 第 3 步完成结果卡 */}
      {finishedResult ? (
        <div className="rounded-[6px] border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-base font-semibold text-emerald-800">
                <CheckCircle2 className="h-5 w-5" />
                批量导入已完成
              </div>
              <p className="text-sm text-emerald-900/80">
                文件「{finishedResult.fileName}」已成功写入{" "}
                <strong>{finishedResult.createdCount}</strong>{" "}
                道题目至本校共享题库
                {finishedResult.skippedCount > 0
                  ? `，自动跳过重复 ${finishedResult.skippedCount} 道`
                  : ""}
                。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFinishedResult(null);
                  setAsyncJob(null);
                  setMessage(null);
                }}
                className="rounded-[4px] border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                继续导入下一份
              </button>
              <Link
                href={backHref}
                className="rounded-[4px] bg-[#1b56e8] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#1546c4]"
              >
                前往题库查看
              </Link>
            </div>
          </div>
        </div>
      ) : null}

      {/* 二次确认：更换文件 */}
      <ConfirmDialog
        open={confirmReplaceOpen}
        title="确认更换导入文件？"
        busy={parsing}
        tone="warning"
        confirmLabel="确认更换"
        onCancel={() => {
          setConfirmReplaceOpen(false);
          setPendingFile(null);
        }}
        onConfirm={() => {
          const next = pendingFile;
          setConfirmReplaceOpen(false);
          setPendingFile(null);
          if (next) void runPreview(next);
        }}
      >
        <p className="text-sm text-slate-600">
          当前已有 {allQuestions.length}{" "}
          道待审核题目，更换文件将清空本次已做的校对修改。是否继续？
        </p>
      </ConfirmDialog>

      {/* 二次确认：一键移除全部异常题 */}
      <ConfirmDialog
        open={confirmRemoveIssuesOpen}
        title="一键移除全部异常题目？"
        busy={false}
        tone="danger"
        confirmLabel={`移除 ${counts.issue} 道异常题`}
        onCancel={() => setConfirmRemoveIssuesOpen(false)}
        onConfirm={removeAllInvalidQuestions}
      >
        <p className="text-sm text-slate-600">
          将从本次预览列表中移除 <strong>{counts.issue}</strong>{" "}
          道存在缺失或格式异常的题目，其余{" "}
          <strong>{counts.total - counts.issue}</strong>{" "}
          道题目保留并可直接导入。
        </p>
      </ConfirmDialog>
      <ActionToast message={toast} onClose={() => setToast(null)} />
    </div>
  );
}
