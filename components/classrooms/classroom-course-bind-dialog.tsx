"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { BookOpen, Link2, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestApi } from "@/components/classrooms/request-api";
import type { ClassroomBindableCourseOption } from "@/services/classrooms/service";

export interface ClassroomCourseBindDialogProps {
  open: boolean;
  classroomId: string;
  classroomName: string;
  currentCourseId?: string | null;
  courses: ClassroomBindableCourseOption[];
  onClose: () => void;
  onBound: (course: { id: string; name: string; term?: string } | null) => void;
}

export function ClassroomCourseBindDialog({
  open,
  classroomId,
  classroomName,
  currentCourseId = null,
  courses,
  onClose,
  onBound,
}: ClassroomCourseBindDialogProps) {
  const [selectedCourseId, setSelectedCourseId] = useState(
    currentCourseId ?? courses[0]?.id ?? "",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedCourseId(currentCourseId ?? courses[0]?.id ?? "");
    setError(null);
  }, [open, currentCourseId, courses]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!selectedCourseId && !currentCourseId) {
      setError("请先选择一门启用中的课程");
      return;
    }
    setPending(true);
    setError(null);
    const result = await requestApi<{
      id: string;
      course: { id: string; name: string; term?: string } | null;
    }>(`/api/teacher/classrooms/${classroomId}/course`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ courseId: selectedCourseId || null }),
    });
    setPending(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    onBound(result.data.course);
    onClose();
  }

  return (
    <EditorDialog
      open={open}
      busy={pending}
      showCloseButton
      title={currentCourseId ? "调整关联课程" : "关联课程"}
      onClose={onClose}
    >
      <div className="mt-3 space-y-4">
        <p className="text-sm leading-6 text-slate-600">
          为班级「
          <span className="font-medium text-slate-900">{classroomName}</span>
          」绑定课程后，可使用课程级批量导入名单、待认领管理、教学进度、形成性评价数据与学情画像。
        </p>

        {courses.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
            <p className="font-medium">暂无可关联的启用中课程</p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              请先在「课程管理」创建或启用一门课程，再回来为该班级绑定。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link className="tt-btn" href="/teacher/courses">
                <BookOpen aria-hidden="true" className="size-3.5" />
                前往课程管理
              </Link>
              <button type="button" className="tt-btn-line" onClick={onClose}>
                稍后再说
              </button>
            </div>
          </div>
        ) : (
          <form
            data-validate-required=""
            className="space-y-4"
            onSubmit={handleSubmit}
          >
            <div>
              <label
                htmlFor={`bind-course-${classroomId}`}
                className="text-sm font-medium text-slate-800"
              >
                <span>
                  选择所属课程
                  <FieldRequirement />
                </span>
              </label>
              <select
                id={`bind-course-${classroomId}`}
                value={selectedCourseId}
                disabled={pending}
                onChange={(event) => setSelectedCourseId(event.target.value)}
                className="border-input mt-2 h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
              >
                {currentCourseId ? (
                  <option value="">暂不关联课程（解除绑定）</option>
                ) : (
                  <option value="" disabled>
                    请选择课程
                  </option>
                )}
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.name} · {course.term}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-slate-500">
                班级产生作业、名单导入、出勤或成绩等课程数据后，关联课程将自动锁定以保护历史记录归属。
              </p>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
              >
                {error}
              </p>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className="tt-btn-line"
                disabled={pending}
                onClick={onClose}
              >
                取消
              </button>
              <button
                type="submit"
                className="tt-btn"
                disabled={pending || (!selectedCourseId && !currentCourseId)}
              >
                {pending ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-3.5 animate-spin"
                    />
                    保存中…
                  </>
                ) : (
                  <>
                    <Link2 aria-hidden="true" className="size-3.5" />
                    确认关联
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </EditorDialog>
  );
}

export function ClassroomCourseBindTrigger({
  classroomId,
  classroomName,
  currentCourseId = null,
  courses,
  label,
  variant = "line",
}: {
  classroomId: string;
  classroomName: string;
  currentCourseId?: string | null;
  courses: ClassroomBindableCourseOption[];
  label?: string;
  variant?: "primary" | "line" | "chip";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const buttonClass =
    variant === "primary"
      ? "tt-btn"
      : variant === "chip"
        ? "inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 transition-colors hover:border-amber-400 hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
        : "tt-btn-line";

  return (
    <>
      <button
        type="button"
        className={buttonClass}
        onClick={() => setOpen(true)}
      >
        <Link2 aria-hidden="true" className="size-3.5" />
        {label ?? (currentCourseId ? "调整关联课程" : "关联课程")}
      </button>
      <ClassroomCourseBindDialog
        open={open}
        classroomId={classroomId}
        classroomName={classroomName}
        currentCourseId={currentCourseId}
        courses={courses}
        onClose={() => setOpen(false)}
        onBound={() => router.refresh()}
      />
    </>
  );
}
