"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { zodResolver } from "@hookform/resolvers/zod";
import { Layers, Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";

import { requestApi } from "@/components/courses/request-api";
import { CourseCatalogSelect } from "@/components/courses/course-catalog-select";
import { CourseCover } from "@/components/courses/course-cover";
import { courseCoverOf } from "@/lib/course-covers";
import { normalizeCourseNo } from "@/lib/course-no";
import {
  createCourseSchema,
  updateCourseSchema,
  type CreateCourseData,
  type CreateCourseInput,
  type UpdateCourseData,
  type UpdateCourseInput,
} from "@/services/courses/schemas";
import type { CourseCategorySharedSummary } from "@/services/courses/shared-baseline-types";
import type {
  TeacherCourseCategoryOption,
  TeacherCourseTemplateOption,
} from "@/services/courses/types";

type QuestionCategoryOption = TeacherCourseCategoryOption;

interface CreateCourseFormProps {
  mode: "create";
  templates: TeacherCourseTemplateOption[];
  categories: QuestionCategoryOption[];
  defaultTemplateId?: string;
  defaultValues?: CreateCourseInput;
}

interface EditCourseFormProps {
  mode: "edit";
  courseId: string;
  template: TeacherCourseTemplateOption;
  templates: TeacherCourseTemplateOption[];
  categories: QuestionCategoryOption[];
  defaultValues: UpdateCourseInput;
  onSaved?: () => void;
  onCancel?: () => void;
}

type Props = CreateCourseFormProps | EditCourseFormProps;

const FIELD_ORDER = [
  "templateId",
  "questionCategoryId",
  "courseNo",
  "term",
  "name",
  "description",
] as const;

const inputClass =
  "mt-1.5 min-h-10 w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-100";
const lockedInputClass =
  "mt-1.5 min-h-10 w-full cursor-default rounded-[8px] border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-600 outline-none";

function buildTemplateDefaults(
  templates: TeacherCourseTemplateOption[],
  defaultTemplateId?: string,
) {
  const selected =
    templates.find((template) => template.id === defaultTemplateId) ??
    templates[0] ??
    null;
  return {
    templateId: selected?.id ?? "",
    // 课程目录必须由教师显式选择，避免默认选中一门与本次开课无关的课程。
    questionCategoryId: "",
    createNewCategory: false,
    courseNo: "",
    term: "",
    name: selected?.name ?? "",
    description: "",
  };
}

interface CatalogFieldProps {
  categories: QuestionCategoryOption[];
  value: string;
  onSelect: (option: QuestionCategoryOption) => void;
  error?: string;
  hint?: string;
  compact?: boolean;
}

function CatalogField({
  categories,
  value,
  onSelect,
  error,
  hint,
  compact = false,
}: CatalogFieldProps) {
  return (
    <div className="min-w-0">
      <label
        className="text-xs font-semibold text-slate-700"
        htmlFor="course-category"
      >
        <span>
          课程分类
          <FieldRequirement />
        </span>
      </label>
      <div className="mt-1.5">
        <CourseCatalogSelect
          describedBy={compact ? undefined : "course-category-hint"}
          id="course-category"
          onSelect={onSelect}
          options={categories}
          value={value}
        />
      </div>
      {!compact ? (
        <p
          className="text-muted-foreground mt-1 text-xs"
          id="course-category-hint"
        >
          {hint ?? "按课程号或课程名称搜索，选中后自动带出课程名称与课程号。"}
        </p>
      ) : null}
      {error ? <p className="text-destructive mt-1 text-xs">{error}</p> : null}
    </div>
  );
}

function CourseNoField({
  registration,
  lockedCourseNo,
  categorySelected,
  error,
  compact = false,
}: {
  registration: UseFormRegisterReturn;
  lockedCourseNo: string | null;
  categorySelected: boolean;
  error?: string;
  compact?: boolean;
}) {
  const hint = !categorySelected
    ? "选择课程目录后会自动带出课程号；目录未维护课程号时可手动填写。"
    : lockedCourseNo
      ? "课程号由课程目录决定；如需调整，请联系管理员修改课程分类。"
      : "该课程在目录中未设置课程号，可手动填写。";
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label
          className="text-xs font-semibold text-slate-700"
          htmlFor="course-no"
        >
          <span>
            课程号
            <FieldRequirement />
          </span>
        </label>
        {lockedCourseNo ? (
          <span
            className="inline-flex items-center gap-1 rounded-[5px] border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-500"
            title={hint}
          >
            <Lock aria-hidden="true" className="size-3" />
            目录同步
          </span>
        ) : null}
      </div>
      <input
        {...registration}
        aria-describedby="course-no-hint"
        className={lockedCourseNo ? lockedInputClass : inputClass}
        id="course-no"
        placeholder="PYTHON-2026"
        readOnly={Boolean(lockedCourseNo)}
      />
      <p
        className={
          compact && lockedCourseNo
            ? "sr-only"
            : "text-muted-foreground mt-1 text-xs"
        }
        id="course-no-hint"
      >
        {compact && !lockedCourseNo ? "目录未设课程号，可手动填写。" : hint}
      </p>
      {error ? <p className="text-destructive mt-1 text-xs">{error}</p> : null}
    </div>
  );
}

function CourseTermField({
  registration,
  existingTerm,
  error,
}: {
  registration: UseFormRegisterReturn;
  existingTerm?: string;
  error?: string;
}) {
  const [month, year] = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    year: "numeric",
  })
    .format(new Date())
    .split("/")
    .map(Number);
  const academicYear = month >= 8 ? year : year - 1;
  const terms = Array.from({ length: 7 }, (_, index) => {
    const startYear = academicYear + 1 - index;
    return [2, 1].map((semester) => ({
      value: `${startYear}-${startYear + 1}-${semester}`,
      label: `${startYear}–${startYear + 1} 学年 第 ${semester} 学期`,
    }));
  }).flat();

  if (existingTerm && !terms.some(({ value }) => value === existingTerm)) {
    terms.unshift({ value: existingTerm, label: existingTerm });
  }

  return (
    <div>
      <label className="text-sm font-medium" htmlFor="course-term">
        <span>
          学期
          <FieldRequirement />
        </span>
      </label>
      <select
        {...registration}
        aria-describedby={error ? "course-term-error" : undefined}
        aria-invalid={Boolean(error)}
        className={`${inputClass} bg-white`}
        defaultValue={existingTerm ?? ""}
        id="course-term"
      >
        <option disabled value="">
          请选择学期
        </option>
        {terms.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      {error ? (
        <p className="text-destructive mt-1 text-sm" id="course-term-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CreateCourseForm({
  templates,
  categories,
  defaultTemplateId,
  defaultValues,
}: CreateCourseFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [sharedSummary, setSharedSummary] =
    useState<CourseCategorySharedSummary | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateCourseInput, unknown, CreateCourseData>({
    resolver: zodResolver(createCourseSchema),
    defaultValues:
      defaultValues ?? buildTemplateDefaults(templates, defaultTemplateId),
  });

  const categoryId = watch("questionCategoryId") ?? "";
  const selectedCategory =
    categories.find((category) => category.id === categoryId) ?? null;
  const lockedCourseNo = selectedCategory?.courseNo ?? null;
  // 本校只有一种可用模板时不展示选择器，直接沿用默认模板；多模板时才让教师选。
  const hasTemplateChoice = templates.length > 1;

  useEffect(() => {
    if (!categoryId) {
      setSharedSummary(null);
      return;
    }
    let active = true;
    const controller = new AbortController();
    void requestApi<CourseCategorySharedSummary>(
      `/api/teacher/course-categories/${encodeURIComponent(categoryId)}/shared-summary`,
      { signal: controller.signal },
    ).then((result) => {
      if (!active) return;
      setSharedSummary(result.success ? result.data : null);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [categoryId]);

  const hasSharedBaselineAssets = Boolean(
    sharedSummary &&
    (sharedSummary.syllabus ||
      sharedSummary.assessment ||
      sharedSummary.knowledgeGraph),
  );
  const primarySharedSource =
    sharedSummary?.syllabus ??
    sharedSummary?.assessment ??
    sharedSummary?.knowledgeGraph ??
    null;

  function chooseCategory(option: QuestionCategoryOption) {
    setServerError(null);
    setValue("questionCategoryId", option.id, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue("name", option.name, { shouldDirty: true, shouldValidate: true });
    setValue("courseNo", option.courseNo ?? "", {
      shouldDirty: true,
      shouldValidate: true,
    });
  }

  function toggleNewCategory(next: boolean) {
    setCreatingCategory(next);
    setServerError(null);
    setSharedSummary(null);
    setValue("createNewCategory", next, { shouldDirty: true });
    setValue("questionCategoryId", "", { shouldDirty: true });
    setValue("name", "", { shouldDirty: true });
    setValue("courseNo", "", { shouldDirty: true });
  }

  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const result = await requestApi<{ id: string }>("/api/teacher/courses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...input, description: input.description ?? "" }),
    });

    if (!result.success) {
      setServerError(result.error);
      for (const field of FIELD_ORDER) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) {
          setError(field, { message });
        }
      }
      return;
    }

    router.push(`/teacher/courses/${result.data.id}`);
    router.refresh();
  });

  return (
    <form
      data-validate-required=""
      className="space-y-4"
      onSubmit={onSubmit}
      noValidate
    >
      {hasTemplateChoice ? (
        <div>
          <label className="text-sm font-medium" htmlFor="course-template">
            <span>
              课程模板
              <FieldRequirement />
            </span>
          </label>
          <select
            {...register("templateId")}
            className="border-input focus:ring-ring mt-2 w-full rounded-md border bg-white px-3 py-2 outline-none focus:ring-2"
            id="course-template"
          >
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name} ({template.code})
              </option>
            ))}
          </select>
          {errors.templateId ? (
            <p className="text-destructive mt-1 text-sm">
              {errors.templateId.message}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          className={!creatingCategory ? "tt-btn" : "tt-btn-line"}
          onClick={() => toggleNewCategory(false)}
          type="button"
        >
          选择已有课程分类
        </button>
        <button
          className={creatingCategory ? "tt-btn" : "tt-btn-line"}
          onClick={() => toggleNewCategory(true)}
          type="button"
        >
          新建本校课程分类
        </button>
      </div>
      {creatingCategory ? (
        <p className="text-muted-foreground text-xs">
          填写课程号和课程名称后，创建课程时会同时保存到本校课程分类目录。
        </p>
      ) : (
        <CatalogField
          categories={categories}
          error={errors.questionCategoryId?.message}
          onSelect={chooseCategory}
          value={categoryId}
        />
      )}
      {hasSharedBaselineAssets && sharedSummary ? (
        <div
          aria-live="polite"
          className="rounded-[6px] border border-sky-200/90 bg-sky-50/60 px-3.5 py-2.5 text-xs text-slate-700"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Layers
              aria-hidden="true"
              className="size-3.5 shrink-0 text-sky-700"
            />
            <span className="font-semibold text-sky-900">
              本校已有共享课程资产
            </span>
            {sharedSummary.syllabus ? (
              <span className="rounded-[3px] border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                教学大纲 v{sharedSummary.syllabus.versionNumber}
              </span>
            ) : null}
            {sharedSummary.assessment ? (
              <span className="rounded-[3px] border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                考核方案 v{sharedSummary.assessment.versionNumber}
              </span>
            ) : null}
            {sharedSummary.knowledgeGraph ? (
              <span className="rounded-[3px] border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
                知识图谱 v{sharedSummary.knowledgeGraph.versionNumber}
              </span>
            ) : null}
            {sharedSummary.sharedQuestionCount > 0 ? (
              <span className="rounded-[3px] border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                共享题库 {sharedSummary.sharedQuestionCount} 题
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 leading-5 text-slate-600">
            {primarySharedSource
              ? `${primarySharedSource.teacherName}（${primarySharedSource.sourceTerm}）等教师已发布可复用的课程建设内容。`
              : ""}
            创建课程后可在对应步骤载入上方标出的大纲、考核方案或知识图谱；未标出的类型暂时没有可载入版本。班级与学生名单保持独立管理。
          </p>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <CourseNoField
          categorySelected={Boolean(selectedCategory)}
          error={errors.courseNo?.message}
          lockedCourseNo={lockedCourseNo}
          registration={register("courseNo")}
        />
        <CourseTermField
          error={errors.term?.message}
          existingTerm={defaultValues?.term}
          registration={register("term")}
        />
      </div>
      <div>
        <label className="text-sm font-medium" htmlFor="course-name">
          <span>
            课程名称
            <FieldRequirement />
          </span>
        </label>
        <input {...register("name")} className={inputClass} id="course-name" />
        {errors.name ? (
          <p className="text-destructive mt-1 text-sm">{errors.name.message}</p>
        ) : null}
      </div>
      <div>
        <label className="text-sm font-medium" htmlFor="course-description">
          <span>
            课程描述
            <FieldRequirement optional />
          </span>
        </label>
        <textarea
          {...register("description")}
          className="border-input focus:ring-ring mt-2 min-h-24 w-full rounded-md border px-3 py-2 outline-none focus:ring-2"
          id="course-description"
        />
        {errors.description ? (
          <p className="text-destructive mt-1 text-sm">
            {errors.description.message}
          </p>
        ) : null}
      </div>
      {serverError ? (
        <p className="bg-destructive/10 text-destructive rounded-md p-3 text-sm">
          {serverError}
        </p>
      ) : null}
      <button
        className="tt-btn-cta bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "创建中..." : "创建课程"}
      </button>
      {hasTemplateChoice ? null : (
        <input type="hidden" {...register("templateId")} />
      )}
    </form>
  );
}

function EditCourseForm({
  courseId,
  template,
  templates,
  categories,
  defaultValues,
  onSaved,
  onCancel,
}: EditCourseFormProps) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<UpdateCourseInput, unknown, UpdateCourseData>({
    resolver: zodResolver(updateCourseSchema),
    defaultValues: { ...defaultValues, templateId: template.id },
  });

  const templateId = watch("templateId") ?? template.id;
  const selectedTemplate =
    templates.find((item) => item.id === templateId) ?? template;
  const hasTemplateChoice = templates.length > 1;
  const templatePalette = courseCoverOf(selectedTemplate.coverKey).palette;
  const courseNo = watch("courseNo") ?? "";
  const categoryId = watch("questionCategoryId") ?? "";
  const selectedCategory =
    categories.find((category) => category.id === categoryId) ?? null;
  const catalogCourseNo = selectedCategory?.courseNo ?? null;
  const courseNoMismatch =
    Boolean(catalogCourseNo) && normalizeCourseNo(courseNo) !== catalogCourseNo;

  function chooseCategory(option: QuestionCategoryOption) {
    setServerError(null);
    setValue("questionCategoryId", option.id, {
      shouldDirty: true,
      shouldValidate: true,
    });
    // 教师主动选择目录课程时带出课程号；仅在目录维护了课程号时覆盖。
    if (option.courseNo) {
      setValue("courseNo", option.courseNo, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  }

  const onSubmit = handleSubmit(async (input) => {
    setServerError(null);
    const result = await requestApi<{ id: string }>(
      `/api/teacher/courses/${courseId}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      },
    );

    if (!result.success) {
      setServerError(result.error);
      for (const field of FIELD_ORDER) {
        const message = result.fieldErrors?.[field]?.[0];
        if (message) {
          setError(field, { message });
        }
      }
      return;
    }

    router.refresh();
    onSaved?.();
  });

  return (
    <form
      data-validate-required=""
      className="space-y-4"
      onSubmit={onSubmit}
      noValidate
    >
      {/* 分组 1：教师高频可编辑的课程展示信息，置顶首屏 */}
      <div className="space-y-3">
        <p className="text-xs font-semibold tracking-wide text-slate-500">
          基本信息
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <label
              className="text-xs font-semibold text-slate-700"
              htmlFor="course-name"
            >
              <span>
                课程名称
                <FieldRequirement />
              </span>
            </label>
            <input
              {...register("name")}
              className={inputClass}
              id="course-name"
              placeholder="如 Python 程序设计"
            />
            {errors.name ? (
              <p className="text-destructive mt-1 text-xs">
                {errors.name.message}
              </p>
            ) : null}
          </div>
          <CourseTermField
            error={errors.term?.message}
            existingTerm={defaultValues?.term}
            registration={register("term")}
          />
        </div>
        <div>
          <label
            className="text-xs font-semibold text-slate-700"
            htmlFor="course-description"
          >
            <span>
              课程描述
              <FieldRequirement optional />
            </span>
          </label>
          <textarea
            {...register("description")}
            className="mt-1.5 min-h-[76px] w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 transition-colors outline-none placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            id="course-description"
            placeholder="简要介绍授课内容、教学目标或考核说明"
            rows={3}
          />
          {errors.description ? (
            <p className="text-destructive mt-1 text-xs">
              {errors.description.message}
            </p>
          ) : null}
        </div>
      </div>

      {/* 分组 2：目录归属与课程模板 */}
      <div className="space-y-3 border-t border-slate-100 pt-4">
        <p className="text-xs font-semibold tracking-wide text-slate-500">
          目录归属与模板
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <CatalogField
            categories={categories}
            compact
            error={errors.questionCategoryId?.message}
            onSelect={chooseCategory}
            value={categoryId}
          />
          <CourseNoField
            categorySelected={Boolean(selectedCategory)}
            compact
            error={errors.courseNo?.message}
            lockedCourseNo={catalogCourseNo}
            registration={register("courseNo")}
          />
        </div>

        {courseNoMismatch ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <p className="min-w-0 flex-1 leading-5">
              当前课程号与目录课程号{" "}
              <span className="font-mono font-semibold">{catalogCourseNo}</span>{" "}
              不一致，系统不会自动覆盖，可一键对齐后再保存。
            </p>
            <button
              className="shrink-0 rounded-[7px] border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
              onClick={() => {
                if (!catalogCourseNo) return;
                setValue("courseNo", catalogCourseNo, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
              type="button"
            >
              一键对齐目录课程号
            </button>
          </div>
        ) : null}

        {hasTemplateChoice ? (
          <div>
            <label
              className="text-xs font-semibold text-slate-700"
              htmlFor="course-template"
            >
              <span>
                课程模板
                <FieldRequirement optional />
              </span>
            </label>
            <div className="mt-1.5 grid grid-cols-1 items-stretch gap-2.5 sm:grid-cols-[minmax(0,1fr)_10.5rem]">
              <select
                {...register("templateId")}
                className="min-h-10 w-full rounded-[8px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 transition-colors outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                id="course-template"
              >
                {templates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}（{item.code}）
                  </option>
                ))}
              </select>
              <div className="overflow-hidden rounded-[8px] border border-slate-200">
                <CourseCover
                  className="border-b-0"
                  courseNo={courseNo}
                  coverKey={selectedTemplate.coverKey}
                  height={40}
                  showLabel={false}
                />
              </div>
            </div>
            {errors.templateId ? (
              <p className="text-destructive mt-1 text-xs">
                {errors.templateId.message}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-[8px] border border-slate-200/90 bg-slate-50/90 px-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-5 w-8 shrink-0 rounded-[5px]"
                style={{
                  background: `linear-gradient(125deg, ${templatePalette.s1}, ${templatePalette.s2})`,
                }}
              />
              <span className="truncate font-medium text-slate-800">
                课程模板：{selectedTemplate.name}
              </span>
              <span className="hidden shrink-0 text-slate-400 sm:inline">
                本校当前仅 1 套模板
              </span>
            </div>
            <span className="shrink-0 rounded-md bg-slate-200/70 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
              v{selectedTemplate.version}
            </span>
            <input type="hidden" {...register("templateId")} />
          </div>
        )}
      </div>

      {serverError ? (
        <p className="bg-destructive/10 text-destructive rounded-[8px] px-3 py-2 text-xs">
          {serverError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <span
          className={`text-xs ${
            isDirty ? "font-semibold text-sky-700" : "text-slate-500"
          }`}
        >
          {isDirty ? "有未保存的修改" : "修改基础信息不影响现有班级与成绩"}
        </span>
        <div className="ms-auto flex items-center gap-2">
          {onCancel ? (
            <button
              className="tt-btn-line"
              disabled={isSubmitting}
              onClick={onCancel}
              type="button"
            >
              取消
            </button>
          ) : null}
          <button
            className="tt-btn disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSubmitting || !isDirty}
            type="submit"
          >
            {isSubmitting ? "保存中..." : "保存修改"}
          </button>
        </div>
      </div>
    </form>
  );
}

export function CourseForm(props: Props) {
  return props.mode === "create" ? (
    <CreateCourseForm {...props} />
  ) : (
    <EditCourseForm {...props} />
  );
}
