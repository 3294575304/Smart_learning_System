"use client";

import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  RefreshCw,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { SharedCourseAssetBanner } from "@/components/courses/shared-course-asset-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import type { SharedSyllabusSummary } from "@/services/courses/shared-baseline-types";
import type { CourseSyllabusView } from "@/services/courses/types";

type CourseSyllabusClientView = Omit<CourseSyllabusView, "uploadedAt"> & {
  uploadedAt: string;
};

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024;

function formatFileSize(sizeBytes: number): string {
  if (sizeBytes >= 1024 * 1024) {
    return `${(sizeBytes / 1024 / 1024).toFixed(2)} MB`;
  }
  return `${Math.max(sizeBytes / 1024, 0.01).toFixed(2)} KB`;
}

function formatFileTypeLabel(mimeType: string, originalName: string): string {
  const lower = originalName.toLowerCase();
  if (mimeType === "application/pdf" || lower.endsWith(".pdf")) {
    return "PDF 文档";
  }
  if (
    mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lower.endsWith(".docx")
  ) {
    return "Word 文档（DOCX）";
  }
  if (mimeType === "application/msword" || lower.endsWith(".doc")) {
    return "Word 文档（DOC）";
  }
  return "大纲文档";
}

function clientFileError(file: File): string | null {
  if (file.size <= 0) return "教学大纲文件不能为空。";
  if (file.size > MAX_FILE_SIZE_BYTES) return "教学大纲文件不能超过 20 MB。";
  const extension = file.name.toLowerCase().match(/\.(pdf|docx|doc)$/u)?.[1];
  const mimeTypes: Record<string, string> = {
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    doc: "application/msword",
  };
  if (!extension) return "教学大纲仅支持 PDF、DOCX 和 DOC 文件。";
  if (
    file.type &&
    file.type !== mimeTypes[extension] &&
    file.type !== "application/octet-stream"
  ) {
    return "教学大纲文件类型与扩展名不匹配。";
  }
  return null;
}

export function CourseSyllabusCard({
  courseId,
  sharedSyllabus = null,
}: {
  courseId: string;
  sharedSyllabus?: SharedSyllabusSummary | null;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [syllabus, setSyllabus] = useState<CourseSyllabusClientView | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const loadSyllabus = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const result = await requestApi<CourseSyllabusClientView | null>(
      `/api/teacher/courses/${courseId}/syllabus`,
    );
    setIsLoading(false);

    if (!result.success) {
      setError(result.error);
      return;
    }

    setSyllabus(result.data);
  }, [courseId]);

  useEffect(() => {
    void loadSyllabus();
    const reload = () => {
      void loadSyllabus();
    };
    window.addEventListener("course-syllabus-updated", reload);
    return () => window.removeEventListener("course-syllabus-updated", reload);
  }, [loadSyllabus]);

  async function executeUpload(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    setIsUploading(true);
    setError(null);
    setSuccessMessage(null);

    const result = await requestApi<CourseSyllabusClientView>(
      `/api/teacher/courses/${courseId}/syllabus`,
      {
        method: "POST",
        body: formData,
      },
    );

    setIsUploading(false);
    setPendingReplaceFile(null);
    if (!result.success) {
      setError(result.error);
      return;
    }

    const wasReplace = Boolean(syllabus);
    setSyllabus(result.data);
    setSuccessMessage(
      wasReplace
        ? "大纲文件已替换，请重新发起解析并审核发布。"
        : "大纲文件已上传，请点击下方「开始解析」提取结构。",
    );
    window.dispatchEvent(new CustomEvent("course-syllabus-updated"));
    router.refresh();
  }

  function handleSelectedFile(file: File) {
    if (isLoading || isUploading) return;

    const clientError = clientFileError(file);
    if (clientError) {
      setError(clientError);
      return;
    }
    setError(null);
    if (syllabus) {
      setPendingReplaceFile(file);
      return;
    }
    void executeUpload(file);
  }

  const isPreloadedFromShared = Boolean(
    syllabus && sharedSyllabus?.localLink?.isFromShared,
  );
  const hasUnpublishedSharedDraft =
    isPreloadedFromShared && !sharedSyllabus?.localLink?.hasPublished;
  const hasNewerSharedVersion = Boolean(
    sharedSyllabus &&
    syllabus &&
    !sharedSyllabus.localLink?.matchesLatestShared,
  );

  return (
    <section className="bg-card rounded-[10px] border border-slate-200/90 px-5 py-5 shadow-[var(--shadow-card)] sm:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-semibold text-slate-900">
              一、教学大纲原文件
            </h2>
            {syllabus ? (
              <StatusBadge tone="success">已上传</StatusBadge>
            ) : !isLoading ? (
              <StatusBadge tone="neutral">未上传</StatusBadge>
            ) : null}
            {isPreloadedFromShared ? (
              <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[13px] font-medium text-sky-800">
                {hasUnpublishedSharedDraft
                  ? "共享大纲已载入 · 待审核发布"
                  : "同校共享已载入"}
              </span>
            ) : null}
          </div>
          <p className="text-muted-foreground mt-1.5 text-sm leading-6">
            {hasUnpublishedSharedDraft
              ? "已载入同校共享大纲原文件与解析结构，您可以直接在下方核对并发布；如需使用自编大纲，可随时点击右侧替换或拖入本地文件。"
              : "支持拖拽或点击上传。推荐文本型 PDF（可直接 AI 解析），也支持 DOCX、DOC，大小不超过 20 MB。若因文件格式等原因解析失败，请下载系统模板，调整后重新上传。"}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 sm:flex-nowrap">
          <a
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
            download
            href={`/api/teacher/courses/${courseId}/syllabus/system-template`}
          >
            <Download aria-hidden="true" className="size-4" />
            下载系统模板
          </a>
          {syllabus ? (
            <a
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
              href={`/api/teacher/courses/${courseId}/syllabus/download`}
            >
              <Download className="size-4" />
              下载原文件
            </a>
          ) : null}
        </div>
      </div>

      <input
        accept=".pdf,.docx,.doc,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        disabled={isUploading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) handleSelectedFile(file);
        }}
        ref={fileInputRef}
        type="file"
      />

      {isLoading ? (
        <div className="mt-4 rounded-[8px] border border-dashed border-slate-200 p-5 text-sm text-slate-500">
          <RefreshCw className="mr-2 inline size-4 animate-spin text-sky-600" />
          正在读取教学大纲信息…
        </div>
      ) : syllabus ? (
        <div
          className={`mt-4 rounded-[10px] border p-4 transition-colors ${
            isDragging
              ? "border-dashed border-sky-400 bg-sky-50/75 ring-2 ring-sky-200/70"
              : isPreloadedFromShared
                ? "border-sky-200/90 bg-gradient-to-br from-sky-50/55 via-white to-white"
                : "border-slate-200/90 bg-slate-50/50"
          }`}
          onDragEnter={(event) => {
            event.preventDefault();
            if (!isUploading) setIsDragging(true);
          }}
          onDragLeave={(event) => {
            if (
              event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              return;
            setIsDragging(false);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!isUploading) setIsDragging(true);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            if (isUploading) return;
            const file = event.dataTransfer.files?.[0];
            if (file) handleSelectedFile(file);
          }}
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-[8px] border border-sky-100 bg-sky-50 text-sky-700">
              <FileText className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-slate-900">
                    {syllabus.originalName}
                  </h3>
                  {isPreloadedFromShared && sharedSyllabus ? (
                    <p className="mt-1 text-sm font-medium text-sky-800">
                      来源：同校共享 · {sharedSyllabus.teacherName}（
                      {sharedSyllabus.sourceTerm}）正式版 v
                      {sharedSyllabus.versionNumber}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <span className="text-xs text-slate-400">
                    {isDragging
                      ? "松开鼠标即可替换大纲文件"
                      : "可将新文件直接拖入此处替换"}
                  </span>
                  <button
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700 disabled:opacity-60"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                  >
                    {isUploading ? (
                      <RefreshCw className="size-4 animate-spin" />
                    ) : (
                      <Upload className="size-4" />
                    )}
                    {isUploading ? "上传中…" : "替换大纲文件"}
                  </button>
                </div>
              </div>
              <dl className="mt-3 grid gap-x-6 gap-y-2.5 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-xs text-slate-400">文件格式</dt>
                  <dd className="mt-0.5 font-medium text-slate-800">
                    {formatFileTypeLabel(
                      syllabus.mimeType,
                      syllabus.originalName,
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">文件大小</dt>
                  <dd className="mt-0.5 font-medium text-slate-800">
                    {formatFileSize(syllabus.sizeBytes)}
                  </dd>
                </div>
                {isPreloadedFromShared &&
                sharedSyllabus?.localLink?.matchesLatestShared ? (
                  <>
                    <div>
                      <dt className="text-xs text-slate-400">解析状态</dt>
                      <dd className="mt-0.5 font-medium text-emerald-700">
                        已就绪（免等待 AI）
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">结构摘要</dt>
                      <dd className="mt-0.5 font-medium text-slate-800 tabular-nums">
                        {sharedSyllabus.objectiveCount} 目标 ·{" "}
                        {sharedSyllabus.chapterCount} 章节 ·{" "}
                        {sharedSyllabus.assessmentCount} 考核
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt className="text-xs text-slate-400">上传时间</dt>
                      <dd className="mt-0.5 font-medium text-slate-800">
                        {new Date(syllabus.uploadedAt).toLocaleString("zh-CN")}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">上传教师</dt>
                      <dd className="mt-0.5 truncate font-medium text-slate-800">
                        {syllabus.uploadedBy.displayName ??
                          syllabus.uploadedBy.email ??
                          syllabus.uploadedBy.id}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {hasNewerSharedVersion && sharedSyllabus ? (
                <SharedCourseAssetBanner
                  asset={sharedSyllabus}
                  assetType="syllabus"
                  courseId={courseId}
                  hasExistingLocalContent
                  variant="inline"
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          {sharedSyllabus ? (
            <SharedCourseAssetBanner
              asset={sharedSyllabus}
              assetType="syllabus"
              courseId={courseId}
              hasExistingLocalContent={false}
              variant="inline"
            />
          ) : null}
          <div
            className={`mt-4 cursor-pointer rounded-[10px] border border-dashed p-6 transition-colors ${
              isDragging
                ? "border-sky-400 bg-sky-50/75 ring-2 ring-sky-200/70"
                : "border-slate-300/90 bg-slate-50/40 hover:border-sky-300"
            }`}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("button")) return;
              if (!isUploading) fileInputRef.current?.click();
            }}
            onDragEnter={(event) => {
              event.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDragLeave={(event) => {
              if (
                event.currentTarget.contains(event.relatedTarget as Node | null)
              )
                return;
              setIsDragging(false);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              if (isUploading) return;
              const file = event.dataTransfer.files?.[0];
              if (file) handleSelectedFile(file);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                if (!isUploading) fileInputRef.current?.click();
              }
            }}
            role="button"
            tabIndex={0}
          >
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-[8px] border border-sky-100 bg-sky-50 text-sky-700">
                  <Upload className="size-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isDragging
                      ? "松开鼠标即可上传教学大纲"
                      : "将教学大纲拖拽到此处，或点击选择文件"}
                  </h3>
                  <p className="text-muted-foreground mt-1 text-xs">
                    推荐上传文本型 PDF
                    以自动提取目标、章节与考核权重；扫描件请更换文本版或人工补充。
                  </p>
                </div>
              </div>
              <button
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                type="button"
              >
                {isUploading ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                {isUploading ? "上传中…" : "选择文件"}
              </button>
            </div>
          </div>
        </>
      )}

      {isUploading ? (
        <TaskProgressStrip
          className="sl-fade-slide mt-4"
          hint="正在校验文档格式并保存教学大纲文件，请勿关闭页面。"
          label="正在上传教学大纲…"
          tone="brand"
        />
      ) : null}

      {successMessage ? (
        <p
          className="mt-4 flex items-center gap-2 rounded-[8px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
          role="status"
        >
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
          {successMessage}
        </p>
      ) : null}

      {error ? (
        <div
          className="mt-4 flex flex-col gap-3 rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between"
          role="alert"
        >
          <p className="flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" />
            {error}
          </p>
          <button
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-red-200 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
            onClick={() => void loadSyllabus()}
            type="button"
          >
            <RefreshCw className="size-3.5" />
            重试
          </button>
        </div>
      ) : null}

      <ConfirmDialog
        busy={isUploading}
        busyLabel="正在上传替换…"
        cancelLabel="暂不替换"
        confirmLabel="确认替换"
        onCancel={() => setPendingReplaceFile(null)}
        onConfirm={() => {
          if (pendingReplaceFile) void executeUpload(pendingReplaceFile);
        }}
        open={pendingReplaceFile !== null}
        title="确认替换当前教学大纲？"
        tone="warning"
      >
        <p>
          即将上传新文件「
          <strong className="font-medium text-slate-900">
            {pendingReplaceFile?.name}
          </strong>
          」并替换当前大纲文件。
        </p>
        <p className="text-xs text-slate-500">
          已发布的正式版本会继续保留生效；新文件上传后需重新解析并发布才会覆盖正式版。
        </p>
      </ConfirmDialog>
    </section>
  );
}
