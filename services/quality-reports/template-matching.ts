import {
  reportTemplateFields,
  validateTemplateMappings,
  type TemplateManifest,
  type TemplateSelection,
} from "./template-schema";

const normalize = (value: string) =>
  value
    .replace(/（位置 \d+）$/, "")
    .replace(/（正文段落）$|（封面标签）$/, "")
    .replace(/[\s、，,：:（）()_\-]/g, "")
    .toLowerCase();
const aliases: Record<string, keyof typeof reportTemplateFields> = {
  总评成绩构成: "gradeComposition",
  课程总评成绩构成: "gradeComposition",
  成绩构成及权重: "gradeComposition",
  课程名称: "courseName",
  学年学期: "term",
  任课教师: "teacherName",
  教师姓名: "teacherName",
  授课班级: "classroomName",
  平均成绩: "mean",
  学生人数: "participantCount",
  学生总数: "participantCount",
  修读人数: "participantCount",
  成绩分布情况: "gradeDistribution",
  持续改进措施: "improvementMeasures",
  课程目标达成分析: "outcomeAnalysis",
  学生评价概括: "studentEvaluation",
};
const blankLabels = new Set(
  [
    "签名",
    "签字",
    "日期",
    "审核日期",
    "审批日期",
    "审批意见",
    "审核意见",
    "学院意见",
    "课程评价小组意见",
  ].map(normalize),
);
export function suggestTemplateMappings(
  manifest: TemplateManifest,
): Record<string, string> {
  return Object.fromEntries(
    manifest.slots.map((slot) => {
      const name = normalize(slot.label);
      // 结构化槽位按类型直接落字段：逐目标分析、成绩分布表、达成度表都有固定语义。
      if (slot.kind === "OUTCOME") return [slot.id, "outcomeAnalysis"];
      if (slot.kind === "TABLE")
        return [
          slot.id,
          name.includes("分布") ? "gradeDistribution" : "outcomeSummary",
        ];
      const exact = Object.entries(reportTemplateFields).find(
        ([key, label]) => normalize(key) === name || normalize(label) === name,
      )?.[0];
      const alias = Object.entries(aliases).find(
        ([label]) => normalize(label) === name,
      )?.[1];
      return [
        slot.id,
        blankLabels.has(name)
          ? "BLANK"
          : (exact ?? alias ?? containedField(name) ?? prefixField(name) ?? ""),
      ];
    }),
  );
}
/** 「课程目标1：」「课程目标2：」这类逐条标题归到课程目标条目。 */
function prefixField(name: string) {
  if (/^课程目标\d/.test(name) && !/达成|分析|统计|定量/.test(name))
    return "objectiveLabels" satisfies keyof typeof reportTemplateFields;
  return undefined;
}
/** 标题行文字（如「（一）学生评价（学生对教学内容…）」）包含字段名时也算命中，取最长匹配。 */
function containedField(name: string) {
  if (name.length < 3) return undefined;
  return Object.keys(reportTemplateFields)
    .map((key) => ({
      key,
      label: normalize(
        reportTemplateFields[key as keyof typeof reportTemplateFields],
      ),
    }))
    .filter((item) => item.label.length >= 3 && name.includes(item.label))
    .sort((left, right) => right.label.length - left.label.length)[0]?.key;
}
/** 叙述类字段：模板若全都没有落点，生成的报告正文会是模板原文而非本次分析。 */
export const narrativeFieldKeys = [
  "gradeAnalysis",
  "outcomeAnalysis",
  "outcomeDetails",
  "studentEvaluation",
  "courseSummary",
  "improvementMeasures",
] as const;
export function missingNarrativeFields(values: Record<string, string>) {
  const used = new Set(Object.values(values));
  return narrativeFieldKeys.filter((key) => !used.has(key));
}
export function getTemplateSelection(
  id: string,
  manifest: TemplateManifest,
  values: Record<string, string>,
): TemplateSelection {
  const mappings = Object.entries(values)
    .filter(([, field]) => field)
    .map(([slotId, field]) => ({ slotId, field }));
  try {
    validateTemplateMappings(manifest, mappings);
  } catch {
    return { templateFileVersionId: id, templateMappingConfirmed: false };
  }
  return {
    templateFileVersionId: id,
    templateMappingConfirmed: true,
    templateMappings: mappings,
  };
}
