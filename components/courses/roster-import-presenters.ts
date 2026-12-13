import {
  StudentImportBatchStatus,
  StudentImportPreviewStatus,
} from "@prisma/client";

import type {
  StudentImportExecutionAction,
  StudentImportExecutionSummary,
  StudentImportSummary,
} from "@/services/student-imports/types";

export const ROSTER_IMPORT_STEPS = [
  { number: 1, label: "上传文件", description: "选择班级与名单版本" },
  { number: 2, label: "字段映射", description: "核对自动识别结果" },
  { number: 3, label: "数据预览", description: "检查错误与导入范围" },
  { number: 4, label: "确认导入", description: "查看结果并通知学生登录" },
] as const;

export const PREVIEW_STATUS_LABELS: Record<StudentImportPreviewStatus, string> =
  {
    PENDING: "待处理",
    NEW_USER: "将预创建账号（待学生改密认领）",
    EXISTING_USER: "已有账号，将加入班级",
    ALREADY_ENROLLED: "已在班级",
    COURSE_MISMATCH: "课程或学期不匹配",
    INVALID: "数据错误",
    DUPLICATE: "文件内重复",
  };

export const PREVIEW_STATUS_STYLES: Record<StudentImportPreviewStatus, string> =
  {
    PENDING: "bg-sky-100/70 text-gray-700",
    NEW_USER: "bg-blue-50 text-blue-700",
    EXISTING_USER: "bg-emerald-50 text-emerald-700",
    ALREADY_ENROLLED: "bg-sky-100/70 text-slate-700",
    COURSE_MISMATCH: "bg-amber-50 text-amber-800",
    INVALID: "bg-red-50 text-red-700",
    DUPLICATE: "bg-orange-50 text-orange-800",
  };

export const EXECUTION_ACTION_LABELS: Record<
  StudentImportExecutionAction,
  string
> = {
  CREATED_ACCOUNT: "已预创建账号（待改密认领）",
  CREATED_IDENTITY: "已创建待认领身份并预分配班级",
  MATCHED_EXISTING_USER: "已有账号已入班",
  ALREADY_ENROLLED: "原本已在班级",
  SKIPPED: "已跳过",
  FAILED: "未导入",
};

export const EXECUTION_ACTION_STYLES: Record<
  StudentImportExecutionAction,
  string
> = {
  CREATED_ACCOUNT: "bg-amber-50 text-amber-800 border border-amber-200",
  CREATED_IDENTITY: "bg-amber-50 text-amber-800 border border-amber-200",
  MATCHED_EXISTING_USER:
    "bg-emerald-50 text-emerald-700 border border-emerald-200",
  ALREADY_ENROLLED: "bg-slate-100 text-slate-700 border border-slate-200",
  SKIPPED: "bg-slate-100 text-slate-600 border border-slate-200",
  FAILED: "bg-red-50 text-red-700 border border-red-200",
};

export function executionRowGuidance(
  action: StudentImportExecutionAction,
  errorCode?: string | null,
): string {
  if (errorCode) {
    const friendlyErrors: Record<string, string> = {
      STUDENT_IDENTITY_DISABLED: "该学号对应身份已停用，请联系管理员核对",
      STUDENT_IDENTITY_ALREADY_ACTIVATED:
        "该学号已绑定其他账号，请核对学号与姓名是否一致",
      STUDENT_IDENTITY_NAME_CONFLICT:
        "该学号在系统中对应的姓名不一致，请核对名单",
      STUDENT_IDENTITY_SCHOOL_CONFLICT: "该学号归属其他学校，无法导入当前班级",
      STUDENT_ACCOUNT_CHANGED_REPREVIEW:
        "该学生账号状态已变化，建议重新预览后导入",
      STUDENT_SCHOOL_UNAVAILABLE: "当前班级未关联学校，暂无法创建账号",
      EMAIL_CONFLICT: "邮箱已被其他账号使用，请核对或留空",
    };
    return (
      friendlyErrors[errorCode] ??
      "该条记录未能导入，请核对源文件学号与姓名后重试"
    );
  }
  switch (action) {
    case "CREATED_ACCOUNT":
      return "已预创建账号，请通知学生使用学号+学号后四位登录并修改初始密码完成认领";
    case "CREATED_IDENTITY":
      return "已预分配班级，待学生激活认领后即可查看课程";
    case "MATCHED_EXISTING_USER":
      return "学生已有系统账号，可直接进入本班学习";
    case "ALREADY_ENROLLED":
      return "该学生原本已在本班中，无需重复操作";
    case "SKIPPED":
      return "已按预览结果跳过此条记录";
    case "FAILED":
      return "该条记录未能导入，请核对学号与姓名后重试";
  }
}

export const BATCH_STATUS_LABELS: Record<StudentImportBatchStatus, string> = {
  UPLOADED: "文件已上传",
  PREVIEW_READY: "预览待处理",
  CONFIRMED: "映射已确认",
  PROCESSING: "正在导入",
  SUCCEEDED: "导入成功",
  PARTIAL_FAILED: "部分失败",
  FAILED: "导入失败",
  CANCELLED: "已取消",
};

export function previewBlockingReason(
  summary: StudentImportSummary,
): string | null {
  if (summary.canImport) return null;
  if (summary.errorRows > 0 || summary.errorCount > 0) {
    return `存在 ${summary.errorRows} 条错误记录、${summary.errorCount} 个阻断问题。请修正源文件或字段映射后重新预览。`;
  }
  return "当前预览未通过导入校验，请检查批次问题后重新预览。";
}

export function executionSummaryItems(summary: StudentImportExecutionSummary) {
  return [
    { label: "新建待认领账号", value: summary.createdUserRows },
    { label: "待认领身份", value: summary.createdIdentityRows ?? 0 },
    { label: "已有账号入班", value: summary.matchedExistingUserRows },
    { label: "原本已在班级", value: summary.alreadyEnrolledRows },
    { label: "跳过", value: summary.skippedRows },
    { label: "未导入", value: summary.failedRows },
  ] as const;
}
