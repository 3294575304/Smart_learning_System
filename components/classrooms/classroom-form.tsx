"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  createClassroomSchema,
  type CreateClassroomData,
  type CreateClassroomInput,
} from "@/services/classrooms/schemas";
import type { ClassroomBindableCourseOption } from "@/services/classrooms/service";
import { requestApi } from "@/components/classrooms/request-api";

interface ClassroomFormProps {
  mode: "create" | "edit";
  classroomId?: string;
  defaultValues?: CreateClassroomInput;
  courses?: ClassroomBindableCourseOption[];
  currentCourse?: {
    id: string;
    name: string;
    term?: string;
    status?: string;
  } | null;
  canChangeCourse?: boolean;
  courseLockReason?: string | null;
  embedded?: boolean;
  onSaved?: () => void;
}

const formFields = [
  "name",
  "description",
  "allowStudentLeave",
  "courseId",
] as const;

export function ClassroomForm({
  mode,
  classroomId,
  defaultValues = {
    name: "",
    description: "",
    allowStudentLeave: true,
    courseId: "",
  },
  courses = [],
  currentCourse = null,
  canChangeCourse = true,
  courseLockReason = null,
  embedded = false,
  onSaved,
}: ClassroomFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateClassroomInput, unknown, CreateClassroomData>({
    resolver: zodResolver(createClassroomSchema),
    defaultValues: {
      ...defaultValues,
      courseId: defaultValues.courseId ?? currentCourse?.id ?? "",
    },
  });

  const showCourseField =
    mode === "create" || courses.length > 0 || Boolean(currentCourse);
  const courseDisabled = mode === "edit" && !canChangeCourse;

  const courseOptions = [...courses];
  if (
    currentCourse &&
    !courseOptions.some((option) => option.id === currentCourse.id)
  ) {
    courseOptions.unshift({
      id: currentCourse.id,
      name:
        currentCourse.status === "ARCHIVED"
          ? `${currentCourse.name}（已归档）`
          : currentCourse.name,
      term: currentCourse.term ?? "",
      courseNo: "",
    });
  }

  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const endpoint =
      mode === "create"
        ? "/api/teacher/classrooms"
        : `/api/teacher/classrooms/${classroomId}`;
    const payload = {
      name: input.name,
      description: input.description ?? "",
      allowStudentLeave: input.allowStudentLeave,
      ...(showCourseField && !courseDisabled
        ? { courseId: input.courseId ?? null }
        : {}),
    };
    const result = await requestApi<{ id: string }>(endpoint, {
      method: mode === "create" ? "POST" : "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!result.success) {
      setServerError(result.error);
      for (const field of formFields) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) {
          setError(field, { message });
        }
      }
      return;
    }

    if (mode === "create") {
      router.push(`/teacher/classrooms/${result.data.id}`);
    }
    onSaved?.();
    router.refresh();
  });

  return (
    <form
      data-validate-required=""
      className={
        mode === "create" || embedded
          ? "space-y-3.5"
          : "bg-card space-y-4 rounded-xl border border-slate-200 p-4"
      }
      onSubmit={onSubmit}
      noValidate
    >
      <div>
        <label
          className="text-sm font-medium text-slate-800"
          htmlFor={`${mode}-name`}
        >
          <span>
            班级名称
            <FieldRequirement />
          </span>
        </label>
        <input
          {...register("name")}
          className="border-input focus:ring-ring mt-1.5 w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2"
          id={`${mode}-name`}
          onKeyDown={(event) =>
            completePlaceholderExampleOnTab(event, (example) =>
              setValue("name", example, {
                shouldDirty: true,
                shouldValidate: true,
              }),
            )
          }
          placeholder="例如：Python 程序设计 1 班"
        />
        {errors.name ? (
          <p className="text-destructive mt-1 text-xs">{errors.name.message}</p>
        ) : null}
      </div>

      {showCourseField ? (
        <div>
          <label
            className="text-sm font-medium text-slate-800"
            htmlFor={`${mode}-courseId`}
          >
            <span>
              关联课程
              <FieldRequirement optional />
            </span>
          </label>
          <select
            {...register("courseId")}
            disabled={courseDisabled}
            id={`${mode}-courseId`}
            className="border-input focus:ring-ring mt-1.5 h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
          >
            <option value="">
              {courses.length === 0 && !currentCourse
                ? "暂不关联（当前无启用中课程）"
                : "暂不关联课程"}
            </option>
            {courseOptions.map((course) => (
              <option key={course.id} value={course.id}>
                {course.term ? `${course.name} · ${course.term}` : course.name}
              </option>
            ))}
          </select>
          {errors.courseId ? (
            <p className="text-destructive mt-1 text-xs">
              {errors.courseId.message}
            </p>
          ) : courseDisabled && courseLockReason ? (
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {courseLockReason}
            </p>
          ) : (
            <p className="mt-1 text-xs leading-5 text-slate-500">
              关联课程后可直接使用课程批量导入名单、教学进度、成绩台账与学情画像。
            </p>
          )}
        </div>
      ) : null}

      <div>
        <label
          className="text-sm font-medium text-slate-800"
          htmlFor={`${mode}-description`}
        >
          <span>
            班级描述
            <FieldRequirement optional />
          </span>
        </label>
        <textarea
          {...register("description")}
          className="border-input focus:ring-ring mt-1.5 min-h-20 w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2"
          id={`${mode}-description`}
          placeholder="可选，介绍授课时间、教室或学习要求"
        />
        {errors.description ? (
          <p className="text-destructive mt-1 text-xs">
            {errors.description.message}
          </p>
        ) : null}
      </div>

      {serverError ? (
        <p
          className="bg-destructive/10 text-destructive rounded-lg p-3 text-sm"
          role="alert"
        >
          {serverError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <label className="flex items-start gap-2.5 text-sm">
          <input
            {...register("allowStudentLeave")}
            className="mt-0.5 size-4"
            type="checkbox"
          />
          <span>
            <span className="font-medium text-slate-800">允许学生主动退出</span>
            <span className="text-muted-foreground block text-xs leading-5">
              主动退出的学生之后仍可使用有效邀请码重新加入。
            </span>
          </span>
        </label>

        <button
          className="tt-btn shrink-0"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting
            ? mode === "create"
              ? "正在创建…"
              : "正在保存…"
            : mode === "create"
              ? "创建班级"
              : "保存修改"}
        </button>
      </div>
    </form>
  );
}
