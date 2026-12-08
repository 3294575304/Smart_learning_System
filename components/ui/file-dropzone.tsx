"use client";

import { Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { clearValidationError } from "@/lib/form-validation";

export function FileDropzone({
  accept,
  multiple = false,
  disabled = false,
  onFilesSelected,
  title = "将文件拖拽到此处，或点击选择文件",
  description,
  buttonLabel = "选择文件",
  selectedSummary,
  compact = false,
  id,
  ariaLabel,
  className = "",
  children,
  requirement,
}: {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  onFilesSelected: (files: FileList) => void;
  title?: string;
  description?: string;
  buttonLabel?: string;
  selectedSummary?: string | null;
  compact?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
  children?: ReactNode;
  requirement?: "required" | "optional";
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (selectedSummary && inputRef.current)
      clearValidationError(inputRef.current);
  }, [selectedSummary]);

  function triggerPick() {
    if (!disabled) inputRef.current?.click();
  }

  return (
    <div
      className={`rounded-[10px] border border-dashed transition-colors ${
        compact ? "p-3.5" : "p-5"
      } ${
        disabled
          ? "cursor-not-allowed border-slate-200 bg-slate-50/60 opacity-65"
          : dragging
            ? "cursor-copy border-sky-400 bg-sky-50/75 ring-2 ring-sky-200/70"
            : "cursor-pointer border-slate-300/90 bg-slate-50/40 hover:border-sky-300 hover:bg-sky-50/30"
      } ${className}`}
      data-file-dropzone="true"
      data-file-selected={selectedSummary ? "" : undefined}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a, button, input")) return;
        triggerPick();
      }}
      onDragEnter={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null))
          return;
        setDragging(false);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled && !dragging) setDragging(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        if (disabled) return;
        if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
          onFilesSelected(event.dataTransfer.files);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          triggerPick();
        }
      }}
      role="button"
      tabIndex={disabled ? -1 : 0}
    >
      <input
        accept={accept}
        aria-label={`${ariaLabel ?? title}${requirement === "required" ? "（必填）" : requirement === "optional" ? "（选填）" : ""}`}
        className="sr-only"
        disabled={disabled}
        id={id}
        multiple={multiple}
        onChange={(event) => {
          const files = event.target.files;
          if (files && files.length > 0) {
            onFilesSelected(files);
          }
          event.target.value = "";
        }}
        ref={inputRef}
        type="file"
      />
      {children ?? (
        <div
          className={`flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center`}
        >
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className={`grid shrink-0 place-items-center rounded-[8px] border ${
                compact ? "size-8" : "size-10"
              } ${
                dragging
                  ? "border-sky-300 bg-sky-100 text-sky-800"
                  : "border-sky-100 bg-sky-50 text-sky-700"
              }`}
            >
              <Upload className={compact ? "size-4" : "size-5"} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900">
                {dragging ? "松开鼠标即可上传文件" : title}
                {requirement ? (
                  <FieldRequirement optional={requirement === "optional"} />
                ) : null}
              </p>
              {description ? (
                <p className="text-muted-foreground mt-0.5 text-xs leading-5">
                  {description}
                </p>
              ) : null}
              {selectedSummary ? (
                <p
                  className="mt-1 truncate text-xs font-medium text-sky-800"
                  data-file-selection-summary
                  role="status"
                >
                  已选择：{selectedSummary}
                </p>
              ) : null}
            </div>
          </div>
          <button
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700 disabled:opacity-50"
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation();
              triggerPick();
            }}
            type="button"
          >
            <Upload className="size-3.5" />
            {buttonLabel}
          </button>
        </div>
      )}
    </div>
  );
}
