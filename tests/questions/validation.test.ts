import assert from "node:assert/strict";
import test from "node:test";
import { QuestionType } from "@prisma/client";

import { adminQuestionListQuerySchema } from "@/services/admin/questions/schemas";
import {
  courseTemplateIdSchema,
  createCourseSchema,
} from "@/services/courses/schemas";
import { questionCourseCategoryIdSchema } from "@/services/question-course-categories/schemas";
import { questionImportCommitSchema } from "@/services/question-import/schemas";
import {
  questionListQuerySchema,
  questionUpsertSchema,
} from "@/services/questions/schemas";

const knowledgePointId = "cmath00000000000000000001";
const migratedCategoryId = `qc_${"a".repeat(24)}`;

function baseInput() {
  return {
    title: "基础选择题",
    content: "2 + 3 等于多少？",
    type: QuestionType.SINGLE_CHOICE,
    questionCategoryId: "ccategory00000000000000001",
    defaultObjectiveKind: "KNOWLEDGE" as const,
    options: [
      { label: "A", content: "4", sortOrder: 1 },
      { label: "B", content: "5", sortOrder: 2 },
    ],
    answer: { kind: "CHOICE" as const, correctOptionLabels: ["B"] },
    explanation: "2 与 3 相加等于 5。",
    knowledgePointIds: [knowledgePointId],
    tags: ["计算"],
  };
}

test("六种题型的有效答案结构均可通过校验", () => {
  const inputs = [
    baseInput(),
    {
      ...baseInput(),
      type: QuestionType.MULTIPLE_CHOICE,
      answer: { kind: "CHOICE" as const, correctOptionLabels: ["A", "B"] },
    },
    {
      ...baseInput(),
      type: QuestionType.TRUE_FALSE,
      options: [],
      answer: { kind: "BOOLEAN" as const, value: true },
    },
    {
      ...baseInput(),
      type: QuestionType.FILL_BLANK,
      options: [],
      answer: {
        kind: "TEXT" as const,
        acceptableAnswers: ["5", "5.0"],
        caseSensitive: false,
      },
    },
    {
      ...baseInput(),
      type: QuestionType.SHORT_ANSWER,
      options: [],
      answer: { kind: "REFERENCE" as const, value: "参考答案" },
    },
    {
      ...baseInput(),
      type: QuestionType.PYTHON_PROGRAMMING,
      options: [],
      answer: { kind: "PROGRAMMING" as const },
    },
  ];
  for (const input of inputs) {
    assert.equal(questionUpsertSchema.safeParse(input).success, true);
  }
});

test("单选题只能有一个正确答案，多选题至少有两个", () => {
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      answer: { kind: "CHOICE", correctOptionLabels: ["A", "B"] },
    }).success,
    false,
  );
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      type: QuestionType.MULTIPLE_CHOICE,
      answer: { kind: "CHOICE", correctOptionLabels: ["A"] },
    }).success,
    false,
  );
});

test("非选择题拒绝选项和错误的答案类型", () => {
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      type: QuestionType.TRUE_FALSE,
      answer: { kind: "BOOLEAN", value: true },
    }).success,
    false,
  );
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      type: QuestionType.SHORT_ANSWER,
      options: [],
      answer: {
        kind: "TEXT",
        acceptableAnswers: ["答案"],
        caseSensitive: false,
      },
    }).success,
    false,
  );
});

test("课程目标、知识点、标签和填空答案执行边界校验", () => {
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      defaultObjectiveKind: "INVALID",
    }).success,
    false,
  );
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      knowledgePointIds: [],
      tags: [],
    }).success,
    false,
  );
  assert.equal(
    questionUpsertSchema.safeParse({ ...baseInput(), tags: ["重复", "重复"] })
      .success,
    false,
  );
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      type: QuestionType.FILL_BLANK,
      options: [],
      answer: {
        kind: "TEXT",
        acceptableAnswers: ["Answer", "answer"],
        caseSensitive: false,
      },
    }).success,
    false,
  );
});

test("题库查询支持关键词并限制搜索长度", () => {
  const valid = questionListQuerySchema.safeParse({ keyword: "  方程  " });
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.keyword, "方程");
  assert.equal(
    questionListQuerySchema.safeParse({ keyword: "题".repeat(121) }).success,
    false,
  );
});

test("迁移生成的课程分类 ID 可用于题库、课程、导入及管理入口", () => {
  assert.equal(
    questionCourseCategoryIdSchema.safeParse(migratedCategoryId).success,
    true,
  );
  assert.equal(
    questionUpsertSchema.safeParse({
      ...baseInput(),
      questionCategoryId: migratedCategoryId,
    }).success,
    true,
  );
  assert.equal(
    questionListQuerySchema.safeParse({ categoryId: migratedCategoryId })
      .success,
    true,
  );
  assert.equal(
    adminQuestionListQuerySchema.safeParse({ categoryId: migratedCategoryId })
      .success,
    true,
  );
  assert.equal(
    createCourseSchema.safeParse({
      questionCategoryId: migratedCategoryId,
      courseNo: "PYTHON-2026",
      term: "2026",
      name: "Python 程序设计",
      description: "",
    }).success,
    true,
  );
  assert.equal(
    createCourseSchema.safeParse({
      templateId: `ct_${"b".repeat(24)}`,
      questionCategoryId: migratedCategoryId,
      courseNo: "PYTHON-2026",
      term: "2026",
      name: "Python 程序设计",
      description: "",
    }).success,
    true,
  );
  assert.equal(
    courseTemplateIdSchema.safeParse(`ct_${"b".repeat(24)}`).success,
    true,
  );
  assert.equal(courseTemplateIdSchema.safeParse("ct_invalid").success, false);
  assert.equal(
    questionImportCommitSchema.safeParse({
      source: { fileName: "questions.csv", checksum: "a".repeat(64) },
      categoryId: migratedCategoryId,
      questions: [{ ...baseInput(), rowKey: "1" }],
    }).success,
    true,
  );
  for (const id of [
    "qc_abc",
    `qc_${"g".repeat(24)}`,
    "",
    "qc_" + "a".repeat(25),
  ]) {
    assert.equal(questionCourseCategoryIdSchema.safeParse(id).success, false);
  }
});
