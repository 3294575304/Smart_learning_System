"use client";

import { useState, type ReactNode } from "react";
import { PencilLine, Sparkles, UploadCloud, X } from "lucide-react";
import type { ReportUploadMode } from "@/services/accreditation/course-merge";
import { WizardFilePicker, WizardUploadArea } from "./wizard-upload-area";

const accept = ".pdf,.doc,.docx,.xlsx,.xls,.csv";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40";
const manualButton =
  "inline-flex items-center gap-1.5 rounded-md py-1 text-xs font-semibold text-sky-700 hover:underline disabled:opacity-50";

interface Props {
  total: number;
  submitted: number;
  missing: number;
  manualOnly: boolean;
  hasReports: boolean;
  locked: boolean;
  busy: boolean;
  retry: boolean;
  preloaded: boolean;
  reading?: { percent: number; detail: string };
  onUpload: (files: File[], mode: ReportUploadMode) => void;
  cancel: () => void;
  manual?: () => void;
  children?: ReactNode;
}

export function CourseReportUpload({
  total,
  submitted,
  missing,
  manualOnly,
  hasReports,
  locked,
  busy,
  retry,
  preloaded,
  reading,
  onUpload,
  cancel,
  manual,
  children,
}: Props) {
  const [drag, setDrag] = useState(false);
  const initial = !hasReports && !locked;
  const mode = manualOnly && missing > 0 ? "fill" : "replace";
  const repeat = hasReports && !manualOnly;
  const pick = (files: File[]) => onUpload(files, mode);
  const title =
    mode === "fill"
      ? "仅补传尚未录入的课程，保留已有达成值"
      : repeat
        ? "重新识别报告，核对并保存后生效"
        : "选择一份汇总表或多份单课报告";

  function picker(fill: boolean) {
    return (
      <WizardFilePicker
        className={secondary}
        title={fill ? "跳过已保存和待保存的课程" : title}
        label={
          fill
            ? `仅补传缺失课程（${missing} 门）`
            : repeat
              ? "重新上传课程质量报告"
              : "上传课程质量报告"
        }
        repeat={repeat && !fill}
        accept={accept}
        multiple
        disabled={busy}
        onFiles={(files) => onUpload(files, fill ? "fill" : mode)}
      />
    );
  }
  return (
    <div id="wizard-upload-3" className="space-y-4">
      {initial || reading ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                上传课程质量报告
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                自动匹配{" "}
                <strong className="font-semibold text-sky-700">
                  {total} 门支撑课程
                </strong>
                ，提取课程目标（OBJ）达成值。
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              <Sparkles aria-hidden className="size-3.5" />
              支持拖拽 · 批量识别
            </span>
          </div>
          {!reading && children}
          <WizardUploadArea
            prompt={
              reading
                ? "正在匹配课程并提取 OBJ 达成值"
                : "将课程质量报告拖到此处，或点击下方按钮上传"
            }
            hint={
              reading
                ? undefined
                : "支持 Excel、CSV、PDF、Word，可一次上传多份报告"
            }
            dragPrompt="松开文件，开始识别课程质量报告"
            accept={accept}
            multiple
            title={title}
            label={
              reading
                ? "正在识别…"
                : retry
                  ? "重新上传课程质量报告"
                  : "上传课程质量报告"
            }
            repeat={retry || repeat}
            disabled={busy || !!reading}
            onFiles={pick}
            actions={
              reading && (
                <button className={secondary} type="button" onClick={cancel}>
                  <X aria-hidden className="size-3.5" />
                  取消本次识别
                </button>
              )
            }
          >
            {reading && (
              <div className="mx-auto mt-4 max-w-xl text-left">
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 text-xs text-indigo-800"
                >
                  <span className="min-w-0 wrap-anywhere">
                    {reading.detail}
                  </span>
                  <strong>{Math.round(reading.percent)}%</strong>
                </div>
                <div
                  role="progressbar"
                  aria-label="报告识别进度"
                  aria-valuenow={Math.round(reading.percent)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100"
                >
                  <div
                    className="ai-progress-shimmer h-full rounded-full bg-indigo-600 transition-[width]"
                    style={{ width: reading.percent + "%" }}
                  />
                </div>
              </div>
            )}
          </WizardUploadArea>
          {!reading && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>可上传汇总表或单课报告</span>
              {manual && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  className={manualButton}
                  disabled={busy}
                  onClick={manual}
                >
                  <PencilLine aria-hidden className="size-3.5" />
                  手动录入 OBJ 达成值
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!locked && !busy) setDrag(true);
            }}
            onDragLeave={(e) => {
              if (!(
                e.relatedTarget instanceof Node &&
                e.currentTarget.contains(e.relatedTarget)
              ))
                setDrag(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const files = Array.from(e.dataTransfer.files);
              if (files.length && !busy && !locked) pick(files);
            }}
            className={
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 " +
              (drag
                ? "border-sky-500 bg-sky-50"
                : "border-slate-200 bg-slate-50")
            }
          >
            <div className="flex min-w-0 items-center gap-3">
              <UploadCloud
                aria-hidden
                className="size-6 shrink-0 text-sky-700"
              />
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {drag ? "松开文件，识别 OBJ 达成值" : "课程目标达成值"}
                </h2>
                <p className="mt-0.5 text-xs leading-5 text-slate-600">
                  {preloaded && "免重传模式 · "}课程数据已收齐 {submitted} /{" "}
                  {total} 门{locked && " · 当前批次只读"}
                </p>
              </div>
            </div>
            {!locked && (
              <div className="flex flex-wrap items-center gap-3">
                {manualOnly && manual && (
                  <button
                    type="button"
                    className={manualButton}
                    aria-haspopup="dialog"
                    disabled={busy}
                    onClick={manual}
                  >
                    <PencilLine aria-hidden className="size-3.5" />
                    继续录入
                  </button>
                )}
                {picker(false)}
                {!manualOnly && missing > 0 && picker(true)}
              </div>
            )}
          </div>
          {children}
        </>
      )}
    </div>
  );
}
