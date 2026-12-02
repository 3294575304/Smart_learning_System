"use client";

import { AlertCircle, Link2, LoaderCircle, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import { EditorDialog } from "@/components/assignments/editor-dialog";
import { requestApi } from "@/components/courses/request-api";
import type { TeacherUnlinkedClassroomOption } from "@/services/classrooms/service";

export function CourseExistingClassroomBinding({
  courseId,
  courseName,
  availableClassrooms,
  onBound,
}: {
  courseId: string;
  courseName: string;
  availableClassrooms: TeacherUnlinkedClassroomOption[];
  onBound: (classroom: TeacherUnlinkedClassroomOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selectedClassroomId, setSelectedClassroomId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedClassroom = availableClassrooms.find(
    (classroom) => classroom.id === selectedClassroomId,
  );

  useEffect(() => {
    if (!open) return;
    setSelectedClassroomId(availableClassrooms[0]?.id ?? "");
    setError(null);
  }, [open, availableClassrooms]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const selectedClassroom = availableClassrooms.find(
      (classroom) => classroom.id === selectedClassroomId,
    );
    if (!selectedClassroom) {
      setError("请选择一个可绑定的班级。");
      return;
    }

    setPending(true);
    setError(null);
    const result = await requestApi<{ id: string; name: string }>(
      `/api/teacher/classrooms/${selectedClassroom.id}/course`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId }),
      },
    );
    setPending(false);

    if (!result.success) {
      setError(result.error);
      return;
    }

    setOpen(false);
    onBound(selectedClassroom);
  }

  return (
    <>
      <button
        type="button"
        className="course-classroom-header-action rounded-[8px] border border-sky-200 bg-white text-sky-700 transition-colors hover:bg-sky-50"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        <Link2 aria-hidden="true" className="size-3.5" />
        绑定已有班级
      </button>
      <EditorDialog
        open={open}
        busy={pending}
        showCloseButton
        title="绑定已有班级"
        onClose={() => setOpen(false)}
      >
        <form className="mt-3 space-y-4" onSubmit={handleSubmit}>
          <p className="text-sm leading-6 text-slate-600">
            选择你名下尚未关联课程的授课中班级，绑定到「
            <span className="font-medium text-slate-900">{courseName}</span>
            」。原有学生和班级资料会保留，不会重复导入。
          </p>

          {availableClassrooms.length === 0 ? (
            <div className="rounded-[8px] border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
              <p className="font-medium">暂无可绑定的班级</p>
              <p className="mt-1 text-xs leading-5 text-amber-800">
                可绑定班级需由当前教师创建、处于授课中且尚未关联其他课程。
              </p>
              <Link className="tt-btn mt-3" href="/teacher/classrooms">
                前往班级管理
              </Link>
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor={`bind-existing-classroom-${courseId}`}
                  className="text-sm font-medium text-slate-800"
                >
                  选择班级
                </label>
                <select
                  id={`bind-existing-classroom-${courseId}`}
                  value={selectedClassroomId}
                  disabled={pending}
                  onChange={(event) =>
                    setSelectedClassroomId(event.target.value)
                  }
                  className="border-input mt-2 h-10 w-full rounded-[8px] border bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  {availableClassrooms.map((classroom) => (
                    <option key={classroom.id} value={classroom.id}>
                      {classroom.name} · {classroom.studentCount} 名成员
                    </option>
                  ))}
                </select>
              </div>

              {selectedClassroom ? (
                <div className="flex items-start gap-2 rounded-[8px] border border-sky-100 bg-sky-50/70 px-3.5 py-3 text-xs leading-5 text-sky-900">
                  <Users
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-sky-700"
                  />
                  <span>
                    当前班级已有 {selectedClassroom.studentCount}{" "}
                    名成员。绑定仅建立课程关联，不会改动成员名单。
                  </span>
                </div>
              ) : null}
            </>
          )}

          {error ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-[8px] border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700"
            >
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              className="tt-btn-line"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              取消
            </button>
            {availableClassrooms.length > 0 ? (
              <button
                type="submit"
                className="tt-btn"
                disabled={pending || !selectedClassroomId}
              >
                {pending ? (
                  <>
                    <LoaderCircle
                      aria-hidden="true"
                      className="size-3.5 animate-spin"
                    />
                    正在绑定…
                  </>
                ) : (
                  <>
                    <Link2 aria-hidden="true" className="size-3.5" />
                    确认绑定
                  </>
                )}
              </button>
            ) : null}
          </div>
        </form>
      </EditorDialog>
    </>
  );
}
