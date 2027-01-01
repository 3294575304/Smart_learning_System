export const QUALITY_REPORT_TEMPLATE_VERSION = "2024.4";
/** 未选择自定义模板时，报告列表里展示的模板名称。 */
export const DEFAULT_REPORT_TEMPLATE_NAME = "系统默认 · 2024 版";
export const QUALITY_REPORT_TEMPLATE_CHECKSUM =
  "8f2ea85760498007433a79383b9197ab2217a3b9efb77945de2d90af0c7b8541";
export const QUALITY_REPORT_RULE_VERSION = "quality-report-v16";
export const QUALITY_REPORT_PROMPT_VERSION = "quality-report-analysis-v24";
export const QUALITY_REPORT_JOB_TYPE = "QUALITY_REPORT_GENERATION";
export const QUALITY_REPORT_MAX_SOURCE_BYTES = 10 * 1024 * 1024;
export const QUALITY_REPORT_MAX_ROWS = 2000;
export const REPORT_GRADE_STATUS_LABELS: Record<string, string> = {
  SCORED: "正常",
  NOT_ENTERED: "未录入",
  ABSENT: "缺考",
  DEFERRED: "缓考",
  CHEATING: "作弊",
  EXEMPT: "免修",
  LEAVE: "请假",
  OTHER: "其他",
};
export const QUALITY_REPORT_MAX_AI_ATTEMPTS = 3;
export const QUALITY_REPORT_AI_TIMEOUT_MS = 120_000;
export const QUALITY_REPORT_MAX_AI_TIMEOUT_MS = 600_000;
