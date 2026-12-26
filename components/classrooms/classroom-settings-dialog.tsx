"use client";

import { CheckCircle2, Settings2 } from "lucide-react";
import React, { useEffect, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { ClassroomForm } from "@/components/classrooms/classroom-form";
import { DeleteClassroomButton } from "@/components/classrooms/delete-classroom-button";
import { TeacherClassroomControls } from "@/components/classrooms/teacher-classroom-controls";
import type { ClassroomBindableCourseOption } from "@/services/classrooms/service";

export type ClassroomSettingsTabKey = "info" | "status" | "danger";

const SETTINGS_TABS: Array<{
  key: ClassroomSettingsTabKey;
  label: string;
  danger?: boolean;
}> = [
  { key: "info", label: "基础信息" },
  { key: "status", label: "邀请码与结课" },
  { key: "danger", label: "删除班级", danger: true },
];

interface ClassroomSettingsDialogProps {
  classroom: {
    id: string;
    name: string;
    description: string | null;
    allowStudentLeave: boolean;
    joinCode: string;
    status: string;
    course: {
      id: string;
      name: string;
      term?: string;
      status?: string;
    } | null;
    canChangeCourse: boolean;
    courseLockReason: string | null;
  };
  courses: ClassroomBindableCourseOption[];
  initialTab?: ClassroomSettingsTabKey;
  autoOpen?: boolean;
  initialHighlightComplete?: boolean;
}

export function ClassroomSettingsDialog({
  classroom,
  courses,
  initialTab = "info",
  autoOpen = false,
  initialHighlightComplete = false,
}: ClassroomSettingsDialogProps) {
  const [open, setOpen] = useState(autoOpen);
  const [activeTab, setActiveTab] =
    useState<ClassroomSettingsTabKey>(initialTab);
  const [highlightComplete, setHighlightComplete] = useState(
    initialHighlightComplete,
  );
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!autoOpen) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("settings") || url.searchParams.has("focus")) {
      url.searchParams.delete("settings");
      url.searchParams.delete("focus");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }, [autoOpen]);

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(false), 3200);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  function openDialog() {
    setActiveTab("info");
    setHighlightComplete(false);
    setOpen(true);
  }

  function closeDialog() {
    setOpen(false);
    setHighlightComplete(false);
  }

  return (
    <>
      <button
        type="button"
        className="tt-btn-line min-h-11"
        onClick={openDialog}
      >
        <Settings2 aria-hidden="true" className="size-4" />
        班级设置
      </button>

      {savedNotice ? (
        <span
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700"
        >
          <CheckCircle2 aria-hidden="true" className="size-3.5" />
          设置已保存
        </span>
      ) : null}

      <EditorDialog
        open={open}
        title="班级设置与管理"
        showCloseButton
        onClose={closeDialog}
      >
        <p className="mt-1 text-xs text-slate-500">
          {classroom.name} ·{" "}
          {classroom.course
            ? classroom.course.status === "ARCHIVED"
              ? `${classroom.course.name}（原课程已归档）`
              : classroom.course.name
            : "未关联课程"}
        </p>

        <div
          role="tablist"
          aria-label="班级设置分区"
          className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/90 p-1.5"
        >
          {SETTINGS_TABS.map((tab, index) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`classroom-settings-tab-${tab.key}`}
                aria-selected={selected}
                aria-controls={`classroom-settings-panel-${tab.key}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.key)}
                onKeyDown={(event) => {
                  const next =
                    event.key === "ArrowRight"
                      ? (index + 1) % SETTINGS_TABS.length
                      : event.key === "ArrowLeft"
                        ? (index + SETTINGS_TABS.length - 1) %
                          SETTINGS_TABS.length
                        : null;
                  if (next === null) return;
                  event.preventDefault();
                  const target = SETTINGS_TABS[next];
                  setActiveTab(target.key);
                  document
                    .getElementById(`classroom-settings-tab-${target.key}`)
                    ?.focus();
                }}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  selected
                    ? tab.danger
                      ? "bg-white text-rose-700 shadow-xs ring-1 ring-rose-200"
                      : "bg-white text-sky-800 shadow-xs ring-1 ring-sky-200"
                    : tab.danger
                      ? "text-slate-600 hover:bg-rose-50/70 hover:text-rose-700"
                      : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                }`}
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

        <div className="mt-4">
          <section
            role="tabpanel"
            id="classroom-settings-panel-info"
            aria-labelledby="classroom-settings-tab-info"
            hidden={activeTab !== "info"}
          >
            <ClassroomForm
              mode="edit"
              embedded
              classroomId={classroom.id}
              courses={courses}
              currentCourse={classroom.course}
              canChangeCourse={classroom.canChangeCourse}
              courseLockReason={classroom.courseLockReason}
              defaultValues={{
                name: classroom.name,
                description: classroom.description ?? "",
                allowStudentLeave: classroom.allowStudentLeave,
                courseId: classroom.course?.id ?? "",
              }}
              onSaved={() => {
                setOpen(false);
                setSavedNotice(true);
              }}
            />
          </section>

          <section
            role="tabpanel"
            id="classroom-settings-panel-status"
            aria-labelledby="classroom-settings-tab-status"
            hidden={activeTab !== "status"}
          >
            <TeacherClassroomControls
              embedded
              classroomId={classroom.id}
              initialJoinCode={classroom.joinCode}
              isClosed={classroom.status !== "ACTIVE"}
              isCourseArchived={classroom.course?.status === "ARCHIVED"}
              highlightComplete={
                open && activeTab === "status" && highlightComplete
              }
            />
          </section>

          <section
            role="tabpanel"
            id="classroom-settings-panel-danger"
            aria-labelledby="classroom-settings-tab-danger"
            hidden={activeTab !== "danger"}
          >
            <div className="rounded-xl border border-rose-200/90 bg-rose-50/45 p-4">
              <h3 className="text-sm font-semibold text-rose-900">
                删除班级（移出日常管理列表）
              </h3>
              <p className="mt-1.5 text-xs leading-6 text-slate-600">
                删除后班级将转入「已删除班级」仅作追溯，学生账号与历史教学记录均会保留。点击下方按钮将先核对班级当前状态与关联数据，确认无阻断后才执行删除。
              </p>
              <div className="mt-4">
                <DeleteClassroomButton
                  classroomId={classroom.id}
                  onGoToComplete={() => {
                    setActiveTab("status");
                    setHighlightComplete(true);
                  }}
                />
              </div>
            </div>
          </section>
        </div>
      </EditorDialog>
    </>
  );
}
