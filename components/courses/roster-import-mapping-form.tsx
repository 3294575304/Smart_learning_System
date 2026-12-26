"use client";

import { FieldRequirement } from "@/components/ui/field-requirement";
import { TaskProgressStrip } from "@/components/ui/task-progress-strip";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, ArrowRight, RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";

import {
  studentImportMappingFormSchema,
  type StudentImportMappingFormData,
  type StudentImportMappingFormInput,
} from "@/services/student-imports/schemas";
import {
  requiredStudentImportFields,
  studentImportFields,
  studentImportFieldLabels,
  type StudentImportField,
  type StudentImportMappingConfig,
} from "@/services/student-imports/types";

const requiredFieldSet = new Set<StudentImportField>(
  requiredStudentImportFields,
);

function mappingDefaults(
  config: StudentImportMappingConfig,
): StudentImportMappingFormInput {
  const defaults = Object.fromEntries(
    studentImportFields.map((field) => [field, ""]),
  ) as StudentImportMappingFormInput;

  for (const mapping of config.fieldMappings) {
    if (requiredFieldSet.has(mapping.field)) {
      defaults[mapping.field] = String(mapping.sourceColumnIndex);
    }
  }
  return defaults;
}

export function RosterImportMappingForm({
  config,
  isSubmitting,
  onBack,
  onSubmit,
}: {
  config: StudentImportMappingConfig;
  isSubmitting: boolean;
  onBack: () => void;
  onSubmit: (data: StudentImportMappingFormData) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<
    StudentImportMappingFormInput,
    unknown,
    StudentImportMappingFormData
  >({
    resolver: zodResolver(studentImportMappingFormSchema),
    defaultValues: mappingDefaults(config),
  });

  useEffect(() => {
    reset(mappingDefaults(config));
  }, [config, reset]);

  return (
    <form
      data-validate-required=""
      className="space-y-5"
      noValidate
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="overflow-hidden rounded-lg border">
        <div className="hidden grid-cols-[minmax(170px,0.8fr)_minmax(240px,1.2fr)_120px] gap-4 bg-sky-50/70 px-4 py-3 text-xs font-medium text-gray-600 md:grid">
          <span>平台字段</span>
          <span>源文件列</span>
          <span>识别状态</span>
        </div>
        <div className="divide-y">
          {requiredStudentImportFields.map((field) => {
            const current = config.fieldMappings.find(
              (mapping) => mapping.field === field,
            );
            return (
              <div
                className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(170px,0.8fr)_minmax(240px,1.2fr)_120px] md:items-center md:gap-4"
                key={field}
              >
                <label
                  className="text-sm font-medium"
                  htmlFor={`roster-mapping-${field}`}
                >
                  {studentImportFieldLabels[field]}
                  <FieldRequirement />
                </label>
                <div>
                  <select
                    {...register(field)}
                    required
                    aria-invalid={errors[field] ? true : undefined}
                    className="border-input focus:ring-ring w-full rounded-md border bg-white px-3 py-2 text-sm outline-none focus:ring-2"
                    id={`roster-mapping-${field}`}
                  >
                    <option value="">请选择源文件列</option>
                    {config.sourceColumns.map((column) => (
                      <option
                        disabled={column.isBlank}
                        key={column.columnIndex}
                        value={column.columnIndex}
                      >
                        {column.columnName} 列 · {column.header || "空表头"}
                      </option>
                    ))}
                  </select>
                  {errors[field] ? (
                    <p className="mt-1 text-xs text-red-600">
                      {errors[field]?.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  {current ? (
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-xs ${
                        current.autoDetected
                          ? "bg-blue-50 text-blue-700"
                          : "bg-violet-50 text-violet-700"
                      }`}
                    >
                      {current.autoDetected
                        ? `自动识别 ${Math.round(current.confidence * 100)}%`
                        : "人工调整"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-sky-100/70 px-2.5 py-1 text-xs text-gray-600">
                      未映射
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <p className="rounded-md bg-blue-50 px-4 py-3 text-sm text-blue-800">
        名单仅导入学号和姓名。学号按文本处理，请核对两列是否对应。
      </p>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <button
          className="inline-flex items-center justify-center gap-2 rounded-md border bg-white px-4 py-2 text-sm font-medium hover:bg-sky-50/70 disabled:opacity-60"
          disabled={isSubmitting}
          onClick={onBack}
          type="button"
        >
          <ArrowLeft className="h-4 w-4" />
          返回上传
        </button>
        <button
          className="inline-flex items-center justify-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-60"
          disabled={isSubmitting}
          type="submit"
        >
          {isSubmitting ? (
            <RefreshCw className="h-4 w-4 animate-spin" />
          ) : (
            <ArrowRight className="h-4 w-4" />
          )}
          {isSubmitting ? "正在生成预览" : "确认映射并预览"}
        </button>
      </div>
      {isSubmitting ? (
        <TaskProgressStrip
          className="sl-fade-slide"
          hint="正在按列映射解析全部学生行并校验学号重复与格式异常…"
          label="正在生成名单导入预览…"
          tone="brand"
        />
      ) : null}
    </form>
  );
}

export function mappingSelectionForField(
  config: StudentImportMappingConfig,
  field: StudentImportField,
): number | null {
  return (
    config.fieldMappings.find((mapping) => mapping.field === field)
      ?.sourceColumnIndex ?? null
  );
}
