"use client";

import { CheckCircle2, Settings, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { CourseForm } from "@/components/courses/course-form";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import type { UpdateCourseInput } from "@/services/courses/schemas";
import type {
  TeacherCourseCategoryOption,
  TeacherCourseTemplateOption,
} from "@/services/courses/types";

export function CourseSettingsDialog({
  courseId,
  statusLabel,
  statusTone,
  courseNo,
  term,
  template,
  templates,
  categories,
  defaultValues,
  triggerLabel = "课程设置",
}: {
  courseId: string;
  statusLabel: string;
  statusTone: StatusTone;
  courseNo: string;
  term: string;
  template: TeacherCourseTemplateOption;
  templates: TeacherCourseTemplateOption[];
  categories: TeacherCourseCategoryOption[];
  defaultValues: UpdateCourseInput;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(false), 3600);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#course-basics") {
        setOpen(true);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) {
        trigger.focus();
      }
    };
  }, [open]);

  function close() {
    setOpen(false);
    if (
      typeof window !== "undefined" &&
      window.location.hash === "#course-basics"
    ) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }

  return (
    <div id="course-basics">
      <button
        className="tt-btn-line inline-flex items-center gap-1.5"
        onClick={() => setOpen(true)}
        type="button"
      >
        <Settings aria-hidden="true" className="size-3.5" />
        {triggerLabel}
      </button>

      <dialog
        aria-labelledby={titleId}
        className="bg-popover text-popover-foreground backdrop:bg-foreground/30 fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-[12px] border border-slate-200/90 p-5 shadow-[0_20px_50px_-18px_rgba(15,23,42,0.28)] backdrop:backdrop-blur-[1px] sm:p-6"
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        ref={dialogRef}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                className="text-base font-semibold text-slate-900"
                id={titleId}
              >
                课程信息与设置
              </h2>
              <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
            </div>
            <p className="text-muted-foreground text-xs">
              课程号 {courseNo} · {term} · 模板「{template.name}
              」· 修改基础信息不影响现有班级与成绩。
            </p>
          </div>
          <button
            aria-label="关闭课程设置"
            className="rounded-[8px] border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
            onClick={close}
            type="button"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="mt-4">
          <CourseForm
            categories={categories}
            courseId={courseId}
            defaultValues={defaultValues}
            mode="edit"
            onSaved={() => {
              close();
              setSavedNotice(true);
            }}
            template={template}
            templates={templates}
          />
        </div>
      </dialog>

      {savedNotice ? (
        <aside
          aria-live="polite"
          className="fixed right-5 bottom-5 z-40 flex items-center gap-2.5 rounded-[10px] border border-emerald-200 bg-white px-4 py-3 text-sm font-medium text-emerald-800 shadow-[0_14px_32px_-16px_rgba(15,23,42,0.28)]"
          role="status"
        >
          <CheckCircle2
            aria-hidden="true"
            className="size-4 shrink-0 text-emerald-600"
          />
          <span>课程基础信息已保存</span>
          <button
            aria-label="关闭保存提示"
            className="ml-1 rounded-md p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            onClick={() => setSavedNotice(false)}
            type="button"
          >
            <X className="size-3.5" />
          </button>
        </aside>
      ) : null}
    </div>
  );
}
