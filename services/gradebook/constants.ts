export const COURSE_GRADE_RULE_VERSION = "course-grade-v2";
export const CLASSROOM_PARTICIPATION_BONUS_SOURCE_KEY =
  "classroom-participation:bonus";
export const GRADE_TEMPLATE_VERSION = "python-final-grade-template-v1";
export const GRADEBOOK_TEMPLATE_VERSION = "course-gradebook-template-v2";
export const EXTERNAL_GRADE_WORKBOOK_VERSION = "external-grade-workbook-v1";
export const GRADE_TEMPLATE_MAX_BYTES = 5 * 1024 * 1024;

export function importedComponentSourceKey(componentId: string) {
  return `component:${componentId}:import-summary`;
}

export const GRADEBOOK_TEMPLATE_SHEETS = [
  "总评",
  "平时表现",
  "课程作业",
  "期中考试",
  "课程实验",
  "期末考试",
  "导出说明",
] as const;

export const GRADEBOOK_TOTAL_HEADERS = [
  "学号",
  "姓名",
  "平时表现（10%）",
  "课程作业（5%）",
  "期中考试（5%）",
  "课程实验（20%）",
  "期末考试（60%）",
  "总评成绩",
  "特殊状态",
  "加权计算参考",
  "总评说明",
] as const;

export const GRADEBOOK_COMPONENT_HEADERS: Record<
  (typeof GRADEBOOK_TEMPLATE_SHEETS)[1 | 2 | 3 | 4 | 5],
  readonly string[]
> = {
  平时表现: ["学号", "姓名", "平时表现（100分）", "状态"],
  课程作业: ["学号", "姓名", "课程作业（100分）", "状态"],
  期中考试: ["学号", "姓名", "期中考试（100分）", "状态"],
  课程实验: ["学号", "姓名", "课程实验（100分）", "状态"],
  期末考试: ["学号", "姓名", "期末考试（100分）", "状态"],
};

export const GRADE_TEMPLATE_HEADERS = [
  "学年学期(文本)",
  "课程号(文本)",
  "学号(文本)",
  "姓名(文本)",
  "班级(文本)",
  "成绩标识(文本)",
  "期末成绩(100.0%)(文本)",
  "特殊原因(文本)",
  "等级成绩类型(文本)",
  "备注(文本)",
] as const;

export function externalComponentSourceKey(componentId: string) {
  return "component:" + componentId + ":external-import";
}
