import assert from "node:assert/strict";
import test from "node:test";
import {
  suggestTemplateMappings,
  getTemplateSelection,
  missingNarrativeFields,
} from "@/services/quality-reports/template-matching";
import type { TemplateManifest } from "@/services/quality-reports/template-schema";

test("明确字段自动配置，保留审批空白，普通空白单元格无需强制设置", () => {
  const manifest: TemplateManifest = {
    slots: [
      { id: "course", label: "课程名称", kind: "TOKEN" },
      { id: "weight", label: "课程总评成绩构成", kind: "TOKEN" },
      { id: "signature", label: "签名（位置 4）", kind: "CELL" },
      { id: "optional", label: "其他备注", kind: "CELL" },
    ],
  };
  const values = suggestTemplateMappings(manifest);
  assert.deepEqual(values, {
    course: "courseName",
    weight: "gradeComposition",
    signature: "BLANK",
    optional: "",
  });
  const selection = getTemplateSelection(
    "cm0000000000000000000001",
    manifest,
    values,
  );
  assert.equal(selection.templateMappingConfirmed, true);
  assert.equal(selection.templateMappings?.length, 3);
});
test("标题行包含字段名时命中，过短标签不做包含匹配避免误判", () => {
  const manifest: TemplateManifest = {
    slots: [
      // 教务模板常见版式：标题在上、填写格在下，扫描时标签来自上一行
      {
        id: "evaluation",
        label:
          "（一）学生评价（学生对教学内容、教学方法、考核方式等方面的总体评价）（位置 119）",
        kind: "CELL",
      },
      { id: "headcount", label: "学生人数（位置 16）", kind: "CELL" },
      // 「人数」只有两个字，不能因为包含「有效成绩人数」的子串而被误判
      { id: "number", label: "人数（位置 26）", kind: "CELL" },
    ],
  };
  const values = suggestTemplateMappings(manifest);
  assert.equal(values.evaluation, "studentEvaluation");
  assert.equal(values.headcount, "participantCount");
  assert.equal(values.number, "");
});

test("正文类字段全部缺失时给出提示，避免生成结果是模板原文", () => {
  assert.deepEqual(missingNarrativeFields({ a: "courseName", b: "mean" }), [
    "gradeAnalysis",
    "outcomeAnalysis",
    "outcomeDetails",
    "studentEvaluation",
    "courseSummary",
    "improvementMeasures",
  ]);
  assert.deepEqual(
    missingNarrativeFields({
      a: "courseName",
      b: "gradeAnalysis",
      c: "studentEvaluation",
      d: "courseSummary",
      e: "improvementMeasures",
      f: "outcomeAnalysis",
      g: "outcomeDetails",
    }),
    [],
  );
});

test("封面标签、正文段落、结构化表格与逐目标段落按类型自动对应", () => {
  const manifest: TemplateManifest = {
    slots: [
      { id: "cover", label: "学    院（封面标签）", kind: "LABEL" },
      { id: "objectives", label: "课程目标1：（正文段落）", kind: "SECTION" },
      {
        id: "composition",
        label:
          "1.课程总评成绩构成（考核方式及所占权重，与教学大纲保持一致）（正文段落）",
        kind: "SECTION",
      },
      {
        id: "summary",
        label: "1.课程总结（内容包括但不限于所列）：（正文段落）",
        kind: "SECTION",
      },
      {
        id: "improve",
        label:
          "2.持续改进措施（结合课程多维评价及总结给出下一阶段改进措施）：（正文段落）",
        kind: "SECTION",
      },
      {
        id: "distribution",
        label: "成绩分布表（按分数段自动生成）",
        kind: "TABLE",
      },
      {
        id: "attainment",
        label: "课程目标达成度表（按目标自动生成）",
        kind: "TABLE",
      },
      {
        id: "outcome",
        label: "课程目标1达成情况分析（按目标自动填写）",
        kind: "OUTCOME",
      },
      { id: "teacher", label: "教师姓名（位置 4）", kind: "CELL" },
    ],
  };
  const values = suggestTemplateMappings(manifest);
  assert.deepEqual(values, {
    cover: "college",
    objectives: "objectiveLabels",
    composition: "gradeComposition",
    summary: "courseSummary",
    improve: "improvementMeasures",
    distribution: "gradeDistribution",
    attainment: "outcomeSummary",
    outcome: "outcomeAnalysis",
    teacher: "teacherName",
  });
  // 只有 TOKEN 需要逐项确认；其余类型已按语义落位，不应阻塞生成。
  assert.equal(
    getTemplateSelection("template", manifest, values).templateMappingConfirmed,
    true,
  );
});

test("不猜测未知占位符，处理后才允许生成；修改或切换模板重新验证", () => {
  const manifest: TemplateManifest = {
    slots: [
      { id: "a", label: "成绩分析", kind: "TOKEN" },
      { id: "b", label: "学校特殊指标", kind: "TOKEN" },
    ],
  };
  const values = suggestTemplateMappings(manifest);
  assert.equal(
    getTemplateSelection("one", manifest, values).templateMappingConfirmed,
    false,
  );
  assert.equal(
    getTemplateSelection("one", manifest, { ...values, b: "BLANK" })
      .templateMappingConfirmed,
    true,
  );
  assert.equal(
    getTemplateSelection("one", manifest, { a: "", b: "BLANK" })
      .templateMappingConfirmed,
    false,
  );
  assert.equal(
    getTemplateSelection(
      "two",
      { slots: [{ id: "c", label: "课程名称", kind: "TOKEN" }] },
      values,
    ).templateMappingConfirmed,
    false,
  );
  assert.equal(
    getTemplateSelection("one", manifest, { a: "secret", b: "BLANK" })
      .templateMappingConfirmed,
    false,
  );
});
