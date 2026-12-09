"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import type { CourseStatus } from "@prisma/client";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Plus,
  School,
  Settings,
  Upload,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";

import { ClassroomStatusBadge } from "@/components/classrooms/classroom-status-badge";
import { CourseRosterImportWizard } from "@/components/courses/course-roster-import-wizard";
import { CourseExistingClassroomBinding } from "@/components/courses/course-existing-classroom-binding";
import { CourseSetupCompletionToast } from "@/components/courses/course-setup-guide-controls";
import { requestApi } from "@/components/courses/request-api";
import { EmptyState } from "@/components/dashboard/empty-state";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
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
  const [importedToastInfo, setImportedToastInfo] = useState<{
    classroomName: string;
    count: number;
  } | null>(null);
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
  const classroomsOrigin = {
    type: "course-subpage" as const,
    courseId,
    subpage: "classrooms" as const,
  };

  useEffect(() => {
    if (!importClassroomId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setImportClassroomId(null);
        router.refresh();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [importClassroomId, router]);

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
    setImportedToastInfo(null);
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
              href={withTeacherReturnOrigin(
                `/teacher/classrooms/${boundClassroom.id}`,
                classroomsOrigin,
              )}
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
                  </span>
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
                  班级说明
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
        <div
          aria-labelledby="course-classroom-import-dialog-title"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onClick={closeImportWizard}
          role="dialog"
        >
          <div
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-5 py-4">
              <div>
                <h2
                  className="text-base font-semibold text-slate-900"
                  id="course-classroom-import-dialog-title"
                >
                  为「{importClassroom.name}」导入学生名单
                </h2>
                <p className="text-muted-foreground mt-0.5 text-xs">
                  导入时会为没有账号的学生自动注册账号并加入班级，完成后可关闭弹窗停留在原位置。
                </p>
              </div>
              <button
                aria-label="关闭导入学生名单弹窗"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                onClick={closeImportWizard}
                type="button"
              >
                <X className="size-3.5" />
                关闭
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <CourseRosterImportWizard
                key={importClassroom.id}
                courseId={courseId}
                initialClassroomId={importClassroom.id}
                lockedClassroomId={importClassroom.id}
                linkedClassrooms={[importClassroom]}
                onContinue={closeImportWizard}
                onImportCompleted={(info) => setImportedToastInfo(info)}
              />
            </div>
          </div>
        </div>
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
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {classrooms.map((classroom) => {
              const isActive = classroom.status === "ACTIVE";
              const showEmptyImportStrip =
                canCreate && isActive && classroom.studentCount === 0;
              const studentsHref = withTeacherReturnOrigin(
                `/teacher/courses/${courseId}/students?classroomId=${classroom.id}`,
                classroomsOrigin,
              );
              const classroomDetailHref = withTeacherReturnOrigin(
                `/teacher/classrooms/${classroom.id}`,
                classroomsOrigin,
              );
              return (
                <article
                  className="flex flex-col justify-between overflow-hidden rounded-[11px] border border-slate-200/90 bg-white transition-all hover:border-slate-300 hover:shadow-[0_8px_22px_-16px_rgba(15,23,42,0.2)]"
                  key={classroom.id}
                >
                  <div className="flex flex-1 flex-col p-5 pb-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-[15.5px] font-semibold text-slate-900">
                          {classroom.name}
                        </h3>
                        <p className="text-muted-foreground mt-1.5 line-clamp-2 text-[13px] leading-relaxed">
                          {classroom.description ?? "暂无班级说明"}
                        </p>
                      </div>
                      <ClassroomStatusBadge status={classroom.status} />
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2.5 text-[13px] text-slate-600">
                      <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800 tabular-nums">
                        <Users className="size-3.5 text-slate-500" />
                        {classroom.studentCount} 名成员
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-3 w-px bg-slate-200"
                      />
                      <span>
                        {classroom.allowStudentLeave
                          ? "允许学生主动退出"
                          : "禁止学生退出"}
                      </span>
                    </div>

                    {showEmptyImportStrip ? (
                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-dashed border-slate-300 bg-slate-50/80 px-3 py-2 text-xs text-slate-600">
                        <span>尚无学生成员，可上传 Excel / CSV 快速入班</span>
                        <button
                          className="inline-flex shrink-0 items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-semibold text-sky-700 transition-colors hover:bg-sky-100/70"
                          onClick={() => openImportWizard(classroom.id)}
                          type="button"
                        >
                          <Upload className="size-3.5" />
                          立即导入
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-4 py-2.5">
                    <Link
                      className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900"
                      href={studentsHref}
                    >
                      <Users className="size-3.5 text-slate-500" />
                      {isActive ? "管理名单" : "查看名单"}
                    </Link>
                    <Link
                      className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-transparent px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-200 hover:bg-white hover:text-sky-700"
                      href={classroomDetailHref}
                    >
                      <Settings className="size-3.5" />
                      {isActive ? "管理 / 确认结课" : "查看班级记录"}
                      <ChevronRight
                        aria-hidden="true"
                        className="size-3.5 opacity-60"
                      />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <CourseSetupCompletionToast
        description={
          importedToastInfo
            ? `已为班级「${importedToastInfo.classroomName}」导入 ${importedToastInfo.count} 名学生。可继续新建其他教学班，或进入下一步配置考核方案。`
            : "课程班级已绑定就绪。可继续导入本班名单，或进入下一步配置考核方案。"
        }
        onClose={() => {
          setCreatedToastName(null);
          setImportedToastInfo(null);
        }}
        open={
          (Boolean(createdToastName) || Boolean(importedToastInfo)) &&
          !importClassroom
        }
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
        title={
          importedToastInfo
            ? `班级「${importedToastInfo.classroomName}」名单已导入`
            : `班级「${createdToastName ?? ""}」已创建`
        }
      />
    </div>
  );
}
