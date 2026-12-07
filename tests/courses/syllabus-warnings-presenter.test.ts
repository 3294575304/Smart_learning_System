import assert from "node:assert/strict";
import test from "node:test";

import { presentSyllabusWarnings } from "../../components/courses/syllabus-warnings-presenter";
import type { SyllabusParseOutput } from "../../services/syllabus-parsing/schemas";

function baseStructure(
  overrides?: Partial<SyllabusParseOutput["courseInfo"]>,
): SyllabusParseOutput {
  return {
    courseInfo: {
      courseName: "Python 程序设计",
      courseCode: "110125193",
      description: "课程简介",
      credits: null,
      totalHours: 48,
      theoryHours: 32,
      practiceHours: 16,
      courseCategory: "学科基础课",
      courseNature: "必修",
      teachingLanguage: "中文",
      offeredTerm: "2025-2026-2",
      applicableMajors: "计算机类",
      teachingCollege: "计算机学院",
      sourceRefs: [],
      ...overrides,
    },
    objectives: [],
    chapters: [],
    practiceItems: [],
    prerequisites: [],
    keyTopics: [],
    difficultTopics: [],
    assessments: [],
    objectiveAssessmentMappings: [],
    assessmentMethod: "REVERSE_MATRIX",
    materials: [],
    warnings: [],
  };
}

test("将程序黑话解析提示翻译为自然中文、合并重复项并按需处理/非阻塞分级", () => {
  const raw = [
    "课程基本信息中“学分”数值缺失，已置为 null。",
    "原文未提供先修课程对应的知识点依赖关系，prerequisites 为空数组。",
    "原文未单独列出课程重点与难点，keyTopics 与 difficultTopics 为空数组。",
    "第 3 章原文编号存在重复（3.5 出现两次），知识点按原文顺序提取。",
    "未提取到学分；生成教学质量报告前请对照大纲补充并发布审核修订。",
  ];

  const { actionItems, infoItems } = presentSyllabusWarnings(
    raw,
    baseStructure({ credits: null }),
  );

  // 两条重复的“学分缺失”合并为 1 条，加上“第 3 章编号重复”共 2 条建议关注
  assert.equal(actionItems.length, 2);
  assert.equal(actionItems[0]?.badge, "需手动补充");
  assert.equal(actionItems[0]?.targetSectionId, "syllabus-info");
  assert.equal(actionItems[0]?.actionLabel, "去第 1 节补充");
  assert.match(actionItems[0]?.text ?? "", /未从大纲中提取到「学分」/);

  assert.equal(actionItems[1]?.badge, "建议核对");
  assert.equal(actionItems[1]?.targetSectionId, "syllabus-chapters");
  assert.equal(actionItems[1]?.actionLabel, "去第 3 节核对");
  assert.match(actionItems[1]?.text ?? "", /第 3 章原文编号存在重复/);

  // 两条非阻塞说明（先修关系、重点难点）归入 infoItems
  assert.equal(infoItems.length, 2);
  assert.match(infoItems[0]?.text ?? "", /知识点先后修关系/);
  assert.match(infoItems[1]?.text ?? "", /课程重点与难点/);

  // 全部结果均不含技术黑话
  const allText = [...actionItems, ...infoItems]
    .map((item) => item.text)
    .join("\n");
  assert.doesNotMatch(
    allText,
    /\bnull\b|\bundefined\b|空数组|prerequisites|keyTopics|difficultTopics/i,
  );
});

test("教师在表单中补填学分后，学分缺失提示自动消除", () => {
  const raw = [
    "课程基本信息中“学分”数值缺失，已置为 null。",
    "未提取到学分；生成教学质量报告前请对照大纲补充并发布审核修订。",
    "原文未单独列出课程重点与难点，keyTopics 与 difficultTopics 为空数组。",
  ];

  const { actionItems, infoItems } = presentSyllabusWarnings(
    raw,
    baseStructure({ credits: 3 }),
  );
  assert.equal(actionItems.length, 0);
  assert.equal(infoItems.length, 1);
});

test("兜底清洗未知提示中的英文字段名与 null/空数组表述", () => {
  const { actionItems } = presentSyllabusWarnings(
    ["courseCode 数值异常已置为 null，请检查"],
    baseStructure({ credits: 3 }),
  );
  assert.equal(actionItems.length, 1);
  assert.doesNotMatch(actionItems[0]?.text ?? "", /courseCode|null/i);
  assert.match(actionItems[0]?.text ?? "", /课程代码/);
});
