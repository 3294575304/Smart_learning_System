"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import type { CourseStatus } from "@prisma/client";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Plus,
  School,
  Upload,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { ClassroomStatusBadge } from "@/components/classrooms/classroom-status-badge";
import { CourseRosterImportWizard } from "@/components/courses/course-roster-import-wizard";
import { CourseExistingClassroomBinding } from "@/components/courses/course-existing-classroom-binding";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  createClassroomSchema,
  type CreateClassroomData,
  type CreateClassroomInput,
} from "@/services/classrooms/schemas";
import type { TeacherCourseClassroomView } from "@/services/courses/types";
import type { TeacherUnlinkedClassroomOption } from "@/services/classrooms/service";

const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: "草稿",
  ACTIVE: "开课中",
  ARCHIVED: "已归档",
};

export function parseClassroomCount(input: string): number | null {
  const count = Number(input);
  return /^\d+$/u.test(input) && Number.isSafeInteger(count) && count >= 1
    ? count
    : null;
}

export function CourseClassroomManager({
  courseId,
  courseName,
  courseNo,
  term,
  courseStatus,
  linkedClassrooms,
  availableClassrooms = [],
}: {
  courseId: string;
  courseName: string;
  courseNo: string;
  term: string;
  courseStatus: CourseStatus;
  linkedClassrooms: TeacherCourseClassroomView[];
  availableClassrooms?: TeacherUnlinkedClassroomOption[];
}) {
  const router = useRouter();
  const [created, setCreated] = useState<TeacherCourseClassroomView[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(
    linkedClassrooms.length === 0,
  );
  const [recentClassroomId, setRecentClassroomId] = useState<string | null>(
    null,
  );
  const [importClassroomId, setImportClassroomId] = useState<string | null>(
    null,
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdToastName, setCreatedToastName] = useState<string | null>(null);
  const [boundClassroom, setBoundClassroom] =
    useState<TeacherUnlinkedClassroomOption | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateClassroomInput, unknown, CreateClassroomData>({
    resolver: zodResolver(createClassroomSchema),
    defaultValues: { name: "", description: "", allowStudentLeave: true },
  });

  const classrooms = [
    ...linkedClassrooms,
    ...created.filter(
      (item) => !linkedClassrooms.some((linked) => linked.id === item.id),
    ),
  ];
  const recentClassroom =
    classrooms.find((item) => item.id === recentClassroomId) ?? null;
  const importClassroom =
    classrooms.find((item) => item.id === importClassroomId) ?? null;
  const canCreate = courseStatus === "ACTIVE";
  const suggestedClassroomName = `${term} 计科1班`;

  const nameField = register("name", {
    onChange: () => {
      if (serverError) setServerError(null);
    },
  });
  const descriptionField = register("description", {
    onChange: () => {
      if (serverError) setServerError(null);
    },
  });

  const submit = handleSubmit(async (input) => {
    setServerError(null);
    const isFirstCourseClassroom = classrooms.length === 0;
    const result = await requestApi<{ id: string; name: string }>(
      `/api/teacher/courses/${courseId}/classrooms`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    if (!result.success) {
      setServerError(result.error);
      for (const field of [
        "name",
        "description",
        "allowStudentLeave",
      ] as const) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) setError(field, { message });
      }
      return;
    }

    const now = new Date();
    const newClassroom: TeacherCourseClassroomView = {
      id: result.data.id,
      name: result.data.name,
      description: input.description,
      allowStudentLeave: input.allowStudentLeave,
      status: "ACTIVE",
      studentCount: 0,
      currentCourse: {
        id: courseId,
        name: courseName,
        courseNo,
        term,
        status: "ACTIVE",
      },
      createdAt: now,
      updatedAt: now,
    };

    setCreated((items) => [...items, newClassroom]);
    setRecentClassroomId(isFirstCourseClassroom ? result.data.id : null);
    setBoundClassroom(null);
    setCreatedToastName(isFirstCourseClassroom ? result.data.name : null);
    setShowCreateForm(false);
    reset({ name: "", description: "", allowStudentLeave: true });
    router.refresh();
  });

  function openCreateForm() {
    setServerError(null);
    setRecentClassroomId(null);
    setCreatedToastName(null);
    setBoundClassroom(null);
    setImportClassroomId(null);
    setShowCreateForm(true);
  }

  function openImportWizard(classroomId: string) {
    setShowCreateForm(false);
    setCreatedToastName(null);
    setImportClassroomId(classroomId);
  }

  function closeImportWizard() {
    setImportClassroomId(null);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {!canCreate ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-amber-200 bg-amber-50/80 px-5 py-4 text-sm text-amber-950">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-medium">
                当前课程状态为「{COURSE_STATUS_LABEL[courseStatus]}
                」，暂不支持新建班级
              </p>
              <p className="mt-1 text-xs text-amber-800">
                仅开课中的课程可新建并绑定教学班级，已有班级仍可查看历史记录与成绩。
              </p>
            </div>
          </div>
          <Link
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-50"
            href={`/teacher/courses/${courseId}`}
          >
            返回课程工作区
          </Link>
        </section>
      ) : null}

      {recentClassroom && !importClassroom ? (
        <section
          className="flex flex-wrap items-center justify-between gap-4 rounded-[10px] border border-emerald-200 bg-emerald-50/70 px-5 py-4"
          role="status"
        >
          <div className="flex items-start gap-2.5 text-sm text-emerald-950">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div>
              {recentClassroom.studentCount > 0 ? (
                <>
                  <p className="font-semibold">
                    班级「{recentClassroom.name}」名单已导入（共{" "}
                    {recentClassroom.studentCount} 名成员）
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    当前班级已完成建班与名单导入，可继续新建其他教学班，或进入下一步配置考核方案。
                  </p>
                </>
              ) : (
                <>
                  <p className="font-semibold">
                    班级「{recentClassroom.name}」已创建并绑定课程
                  </p>
                  <p className="mt-0.5 text-xs text-emerald-800">
                    班级已就绪，可立即导入名单，或继续下一步配置考核方案。
                  </p>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {recentClassroom.studentCount > 0 ? (
              <>
                <Link
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-800"
                  href={`/teacher/courses/${courseId}/assessment-scheme`}
                >
                  下一步：配置考核方案
                  <ArrowRight className="size-3.5" />
                </Link>
                {canCreate ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    onClick={openCreateForm}
                    type="button"
                  >
                    <Plus className="size-3.5" />
                    继续新建其他班级
                  </button>
                ) : null}
                {canCreate ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-emerald-300 bg-white px-3.5 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                    onClick={() => openImportWizard(recentClassroom.id)}
                    type="button"
                  >
                    <Upload className="size-3.5" />
                    补导名单
                  </button>
                ) : null}
              </>
            ) : (
              <>
                {canCreate ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-sky-800"
                    onClick={() => openImportWizard(recentClassroom.id)}
                    type="button"
                  >
                    <Upload className="size-3.5" />
                    导入本班名单
                  </button>
                ) : null}
                {canCreate ? (
                  <button
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    onClick={openCreateForm}
                    type="button"
                  >
                    <Plus className="size-3.5" />
                    继续新建班级
                  </button>
                ) : null}
                <Link
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-emerald-300 bg-white px-3.5 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                  href={`/teacher/courses/${courseId}/assessment-scheme`}
                >
                  下一步：考核方案
                  <ArrowRight className="size-3.5" />
                </Link>
              </>
            )}
            <button
              aria-label="关闭创建成功提示"
              className="rounded-[8px] p-1.5 text-emerald-700 transition-colors hover:bg-emerald-100/80"
              onClick={() => setRecentClassroomId(null)}
              type="button"
            >
              <X className="size-4" />
            </button>
          </div>
        </section>
      ) : null}

      {boundClassroom ? (
        <section
          className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-200 bg-emerald-50/70 px-5 py-4"
          role="status"
        >
          <div className="flex items-start gap-2.5 text-sm text-emerald-950">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">
                班级「{boundClassroom.name}」已绑定到课程
              </p>
              <p className="mt-0.5 text-xs text-emerald-800">
                原有学生名单和班级资料已保留，可在课程班级列表中继续管理。
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-emerald-300 bg-white px-3.5 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
              href={`/teacher/classrooms/${boundClassroom.id}`}
            >
              查看班级
              <ArrowRight className="size-3.5" />
            </Link>
            <button
              aria-label="关闭班级绑定成功提示"
              className="rounded-[8px] p-1.5 text-emerald-700 transition-colors hover:bg-emerald-100/80"
              onClick={() => setBoundClassroom(null)}
              type="button"
            >
              <X className="size-4" />
            </button>
          </div>
        </section>
      ) : null}

      {canCreate && showCreateForm ? (
        <section className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                创建课程班级
              </h2>
              <p className="text-muted-foreground mt-1 text-xs">
                填写班级名称即可立即创建并绑定到「{courseName}
                」，创建后可自由选择立即导入名单或继续新建其他班级。
              </p>
            </div>
            {classrooms.length > 0 ? (
              <button
                className="inline-flex items-center gap-1 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
                onClick={() => {
                  setShowCreateForm(false);
                  setServerError(null);
                }}
                type="button"
              >
                <X className="size-3.5" />
                收起表单
              </button>
            ) : null}
          </div>

          <form
            data-validate-required=""
            className="mt-4 space-y-4"
            noValidate
            onSubmit={submit}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  className="text-sm font-medium text-slate-800"
                  htmlFor="new-course-classroom-name"
                >
                  <span>
                    班级名称
                    <FieldRequirement />
                  </span>{" "}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  {...nameField}
                  className="border-input mt-1.5 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none"
                  id="new-course-classroom-name"
                  onKeyDown={(event) =>
                    completePlaceholderExampleOnTab(event, (example) => {
                      setValue("name", example, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    })
                  }
                  placeholder={`例如：${suggestedClassroomName}`}
                />
                {errors.name ? (
                  <p className="text-destructive mt-1 text-xs" role="alert">
                    {errors.name.message}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  className="text-sm font-medium text-slate-800"
                  htmlFor="new-course-classroom-description"
                >
                  班级说明{" "}
                  <span className="text-muted-foreground font-normal">
                    （选填）
                  </span>
                </label>
                <input
                  {...descriptionField}
                  className="border-input mt-1.5 w-full rounded-[8px] border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none"
                  id="new-course-classroom-description"
                  onKeyDown={(event) =>
                    completePlaceholderExampleOnTab(event, (example) =>
                      setValue("description", example, {
                        shouldDirty: true,
                        shouldValidate: true,
                      }),
                    )
                  }
                  placeholder="例如：周二 3-4 节 · 教三 201"
                />
                {errors.description ? (
                  <p className="text-destructive mt-1 text-xs" role="alert">
                    {errors.description.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <input
                  {...register("allowStudentLeave")}
                  className="size-4 rounded border-slate-300 text-sky-700"
                  type="checkbox"
                />
                <span>允许学生主动退出班级</span>
              </label>

              <div className="flex flex-wrap items-center gap-2.5">
                {classrooms.length > 0 ? (
                  <button
                    className="rounded-[8px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                    onClick={() => {
                      reset({
                        name: "",
                        description: "",
                        allowStudentLeave: true,
                      });
                      setServerError(null);
                      setShowCreateForm(false);
                    }}
                    type="button"
                  >
                    取消
                  </button>
                ) : null}
                <button
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
                  disabled={isSubmitting}
                  type="submit"
                >
                  <Plus className="size-4" />
                  {isSubmitting ? "正在创建..." : "创建班级并绑定课程"}
                </button>
              </div>
            </div>

            {serverError ? (
              <p
                className="flex items-center gap-2 rounded-[8px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                role="alert"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{serverError}</span>
              </p>
            ) : null}
          </form>
        </section>
      ) : null}

      {importClassroom ? (
        <section className="bg-card space-y-4 rounded-[10px] border border-sky-200/90 p-5 shadow-[var(--shadow-card)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                为「{importClassroom.name}」导入学生名单
              </h2>
              <p className="text-muted-foreground mt-0.5 text-xs">
                导入时会为没有账号的学生自动注册账号并加入班级，可随时收起并于后续补导。
              </p>
            </div>
            <button
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              onClick={closeImportWizard}
              type="button"
            >
              <X className="size-3.5" />
              稍后导入（收起）
            </button>
          </div>
          <CourseRosterImportWizard
            key={importClassroom.id}
            courseId={courseId}
            initialClassroomId={importClassroom.id}
            lockedClassroomId={importClassroom.id}
            linkedClassrooms={[importClassroom]}
            onContinue={closeImportWizard}
          />
        </section>
      ) : null}

      <section className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                课程班级列表
              </h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                {classrooms.length} 个
              </span>
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              每个班级独立维护学生名单、授课进度与作业批改记录。
            </p>
          </div>
          {canCreate ? (
            <div className="flex flex-wrap items-center gap-2">
              <CourseExistingClassroomBinding
                courseId={courseId}
                courseName={courseName}
                availableClassrooms={availableClassrooms}
                onBound={(classroom) => {
                  setCreatedToastName(null);
                  setRecentClassroomId(null);
                  setImportClassroomId(null);
                  setBoundClassroom(classroom);
                  router.refresh();
                }}
              />
              {!showCreateForm ? (
                <button
                  className="course-classroom-header-action rounded-[8px] border border-sky-700 bg-sky-700 text-white transition-colors hover:bg-sky-800"
                  onClick={openCreateForm}
                  type="button"
                >
                  <Plus className="size-3.5" />
                  新建班级
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {classrooms.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              compact
              description={
                canCreate
                  ? "填写上方班级名称即可创建本课程的第一个教学班级。"
                  : "当前课程尚未绑定教学班级。"
              }
              icon={School}
              title="暂无课程班级"
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-3.5 md:grid-cols-2">
            {classrooms.map((classroom) => {
              const isActive = classroom.status === "ACTIVE";
              return (
                <article
                  className="flex flex-col justify-between rounded-[10px] border border-slate-200/90 bg-slate-50/40 p-4 transition-colors hover:border-sky-200 hover:bg-white"
                  key={classroom.id}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-slate-900">
                          {classroom.name}
                        </h3>
                        <p className="text-muted-foreground mt-1 line-clamp-2 text-xs">
                          {classroom.description ?? "暂无班级说明"}
                        </p>
                      </div>
                      <ClassroomStatusBadge status={classroom.status} />
                    </div>

                    <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <Users className="size-3.5 text-slate-400" />
                        班级成员 {classroom.studentCount} 名
                      </span>
                      <span>
                        {classroom.allowStudentLeave
                          ? "允许学生退出"
                          : "禁止学生退出"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5 border-t border-slate-200/70 pt-3">
                    <div className="flex flex-wrap gap-2">
                      <Link
                        className="inline-flex items-center rounded-[8px] border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
                        href={`/teacher/courses/${courseId}/students?classroomId=${classroom.id}`}
                      >
                        管理名单
                      </Link>
                      {canCreate && isActive ? (
                        <button
                          className="inline-flex items-center gap-1 rounded-[8px] border border-sky-200 bg-sky-50/70 px-2.5 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:bg-sky-100/70"
                          onClick={() => openImportWizard(classroom.id)}
                          type="button"
                        >
                          <Upload className="size-3" />
                          快捷导名单
                        </button>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-500">
                      <Link
                        className="transition-colors hover:text-sky-700 hover:underline"
                        href={`/teacher/courses/${courseId}/profiles?classroomId=${classroom.id}`}
                      >
                        学生画像
                      </Link>
                      <Link
                        className="transition-colors hover:text-sky-700 hover:underline"
                        href={`/teacher/classrooms/${classroom.id}`}
                      >
                        {isActive ? "管理 / 确认结课" : "查看班级记录"}
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <CourseSetupCompletionToast
        description="课程班级已绑定就绪。可继续导入本班名单，或进入下一步配置考核方案。"
        onClose={() => setCreatedToastName(null)}
        open={Boolean(createdToastName) && !importClassroom}
        primaryAction={{
          label: "下一步：配置考核方案",
          href: `/teacher/courses/${courseId}/assessment-scheme`,
        }}
        progressPercent={50}
        secondaryAction={{
          label: "返回课程工作区",
          href: `/teacher/courses/${courseId}`,
        }}
        stepLabel="2 / 4"
        title={`班级「${createdToastName ?? ""}」已创建`}
      />
    </div>
  );
}
