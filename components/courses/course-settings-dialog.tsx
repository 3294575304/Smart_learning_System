"use client";

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { CourseForm } from "@/components/courses/course-form";
import { requestApi } from "@/components/courses/request-api";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { UpdateCourseInput } from "@/services/courses/schemas";
import type {
  TeacherCourseCategoryOption,
  TeacherCourseDeletionResult,
  TeacherCourseTemplateOption,
} from "@/services/courses/types";

type CourseSettingsTabKey = "info" | "danger";

const SETTINGS_TABS: Array<{
  key: CourseSettingsTabKey;
  label: string;
  danger?: boolean;
}> = [
  { key: "info", label: "基础信息" },
  { key: "danger", label: "删除课程", danger: true },
];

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
  activeClassroomCount,
  isArchived = false,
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
  activeClassroomCount?: number;
  isArchived?: boolean;
  triggerLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<CourseSettingsTabKey>("info");
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [verifiedClassrooms, setVerifiedClassrooms] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const hasActiveClassrooms = (activeClassroomCount ?? 0) > 0;
  const classroomCheckHref = withTeacherReturnOrigin(
    `/teacher/classrooms?courseId=${encodeURIComponent(courseId)}`,
    { type: "course", courseId },
  );

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(false), 3600);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  useEffect(() => {
    const syncHash = () => {
      if (window.location.hash === "#course-basics") {
        setActiveTab("info");
        setOpen(true);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  function openDialog() {
    setActiveTab("info");
    setConfirmingDelete(false);
    setVerifiedClassrooms(false);
    setDeleteError(null);
    setOpen(true);
  }

  function close() {
    if (isDeleting) return;
    setOpen(false);
    setConfirmingDelete(false);
    setVerifiedClassrooms(false);
    setDeleteError(null);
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

  async function confirmDeleteCourse() {
    if (isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    const result = await requestApi<TeacherCourseDeletionResult>(
      `/api/teacher/courses/${courseId}`,
      { method: "DELETE" },
    );
    if (!result.success) {
      setDeleteError(result.error);
      setIsDeleting(false);
      return;
    }
    setIsDeleting(false);
    setOpen(false);
    router.push("/teacher/courses");
    router.refresh();
  }

  const tabs = isArchived
    ? SETTINGS_TABS.filter((tab) => !tab.danger)
    : SETTINGS_TABS;

  return (
    <div id="course-basics">
      <button
        className="tt-btn-line inline-flex items-center gap-1.5"
        onClick={openDialog}
        type="button"
      >
        <Settings aria-hidden="true" className="size-3.5" />
        {triggerLabel}
      </button>

      <EditorDialog
        busy={isDeleting}
        onClose={close}
        open={open}
        panelClassName="max-w-2xl"
        showCloseButton
        title="课程设置与管理"
      >
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <StatusBadge tone={statusTone}>{statusLabel}</StatusBadge>
          <span className="font-mono text-slate-600">{courseNo}</span>
          <span aria-hidden="true">·</span>
          <span>{term}</span>
        </div>

        {tabs.length > 1 ? (
          <div
            aria-label="课程设置分区"
            className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 p-1.5"
            role="tablist"
          >
            {tabs.map((tab, index) => {
              const selected = activeTab === tab.key;
              return (
                <button
                  aria-controls={`course-settings-panel-${tab.key}`}
                  aria-selected={selected}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                    selected
                      ? tab.danger
                        ? "bg-white text-rose-700 shadow-xs ring-1 ring-rose-200"
                        : "bg-white text-sky-800 shadow-xs ring-1 ring-sky-200"
                      : tab.danger
                        ? "text-slate-600 hover:bg-rose-50/70 hover:text-rose-700"
                        : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                  }`}
                  id={`course-settings-tab-${tab.key}`}
                  key={tab.key}
                  onClick={() => {
                    setActiveTab(tab.key);
                    setConfirmingDelete(false);
                    setDeleteError(null);
                  }}
                  onKeyDown={(event) => {
                    const next =
                      event.key === "ArrowRight"
                        ? (index + 1) % tabs.length
                        : event.key === "ArrowLeft"
                          ? (index + tabs.length - 1) % tabs.length
                          : null;
                    if (next === null) return;
                    event.preventDefault();
                    const target = tabs[next];
                    setActiveTab(target.key);
                    document
                      .getElementById(`course-settings-tab-${target.key}`)
                      ?.focus();
                  }}
                  role="tab"
                  tabIndex={selected ? 0 : -1}
                  type="button"
                >
                  {tab.danger ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full bg-rose-600"
                    />
                  ) : null}
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-4">
          <section
            aria-labelledby={
              tabs.length > 1 ? "course-settings-tab-info" : undefined
            }
            hidden={activeTab !== "info"}
            id="course-settings-panel-info"
            role={tabs.length > 1 ? "tabpanel" : undefined}
          >
            <CourseForm
              categories={categories}
              courseId={courseId}
              defaultValues={defaultValues}
              key={`${courseId}:${defaultValues.name}:${defaultValues.term}:${defaultValues.courseNo}:${defaultValues.questionCategoryId}:${template.id}:${open ? "open" : "closed"}`}
              mode="edit"
              onCancel={close}
              onSaved={() => {
                close();
                setSavedNotice(true);
              }}
              template={template}
              templates={templates}
            />
          </section>

          {!isArchived ? (
            <section
              aria-labelledby="course-settings-tab-danger"
              hidden={activeTab !== "danger"}
              id="course-settings-panel-danger"
              role="tabpanel"
            >
              <div className="rounded-xl border border-rose-200/90 bg-rose-50/45 p-4">
                <h3 className="text-sm font-semibold text-rose-900">
                  删除课程（归档并移出日常课程管理列表）
                </h3>
                <p className="mt-1.5 text-xs leading-6 text-slate-600">
                  归档后本课程将从「我的课程」日常列表中移除，名下仍在授课的班级将自动转为「已结课」并停用加入码；历史班级名单、作业、考试成绩及其他教学数据均会完整保留。
                </p>

                {hasActiveClassrooms ? (
                  <div
                    className="mt-3 rounded-lg border border-amber-300/90 bg-amber-50/90 p-3 text-xs text-amber-950"
                    role="note"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-amber-700"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-semibold">
                          归档前请先核对授课中班级（当前共{" "}
                          {activeClassroomCount} 个）
                        </p>
                        <p className="leading-5 text-amber-900/90">
                          归档后上述班级将自动结课并停止新学生加入、新作业与签到。建议先前往班级管理核对名单、待批改作业与未结束考试，确认无误后再执行归档。
                        </p>
                        <div className="pt-0.5">
                          <Link
                            className="inline-flex items-center gap-1 rounded-[7px] border border-amber-400/90 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
                            href={classroomCheckHref}
                            onClick={close}
                          >
                            前往班级管理核对
                            <ArrowRight
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 rounded-lg border border-rose-100 bg-white px-3 py-2.5 text-xs text-slate-600">
                  <span>
                    课程名称：
                    <strong className="font-semibold text-slate-900">
                      {defaultValues.name}
                    </strong>
                  </span>
                  <span>
                    课程号：
                    <strong className="font-mono font-semibold text-slate-900">
                      {courseNo}
                    </strong>
                  </span>
                  {typeof activeClassroomCount === "number" ? (
                    <span>
                      授课中班级：
                      <strong className="font-semibold text-slate-900 tabular-nums">
                        {activeClassroomCount} 个
                      </strong>
                    </span>
                  ) : null}
                </div>

                {deleteError ? (
                  <p
                    className="mt-3 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-rose-700"
                    role="alert"
                  >
                    {deleteError}
                  </p>
                ) : null}

                {!confirmingDelete ? (
                  <div className="mt-4">
                    <button
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-rose-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:border-rose-300 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
                      onClick={() => {
                        setDeleteError(null);
                        setVerifiedClassrooms(false);
                        setConfirmingDelete(true);
                      }}
                      type="button"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      删除课程...
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3 border-t border-rose-200/80 pt-3.5">
                    <p className="text-xs font-semibold text-rose-900">
                      确认归档并移出课程「{defaultValues.name}
                      」？移除后将返回「我的课程」列表。
                    </p>
                    {hasActiveClassrooms ? (
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-rose-200/80 bg-white px-3 py-2 text-xs text-slate-700">
                        <input
                          checked={verifiedClassrooms}
                          className="mt-0.5 size-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                          onChange={(event) =>
                            setVerifiedClassrooms(event.target.checked)
                          }
                          type="checkbox"
                        />
                        <span>
                          我已核对名下 {activeClassroomCount}{" "}
                          个授课中班级，确认归档课程并将这些班级自动转为已结课。
                        </span>
                      </label>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        className="tt-btn-line"
                        disabled={isDeleting}
                        onClick={() => {
                          setConfirmingDelete(false);
                          setVerifiedClassrooms(false);
                        }}
                        type="button"
                      >
                        暂不删除
                      </button>
                      <button
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-[8px] border border-rose-600 bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={
                          isDeleting ||
                          (hasActiveClassrooms && !verifiedClassrooms)
                        }
                        onClick={() => void confirmDeleteCourse()}
                        type="button"
                      >
                        {isDeleting ? "删除中..." : "确认删除课程"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <span className="text-xs text-slate-500">
                  历史教学与成绩数据不会丢失
                </span>
                <button
                  className="tt-btn-line"
                  disabled={isDeleting}
                  onClick={() => {
                    setConfirmingDelete(false);
                    setActiveTab("info");
                  }}
                  type="button"
                >
                  返回基础信息
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </EditorDialog>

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
