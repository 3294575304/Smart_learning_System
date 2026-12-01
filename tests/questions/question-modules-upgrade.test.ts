import assert from "node:assert/strict";
import test from "node:test";

import { QuestionType } from "@prisma/client";

import {
  isAiBatchTerminalStatus,
  presentAiBatchStatus,
  presentAiCandidateStatus,
} from "@/services/ai-question-generation/presenters";
import { buildQuestionGenerationMessages } from "@/services/ai/prompts/question-generation";
import { MockAIProvider } from "@/services/ai/mock-provider";
import { QUESTION_IMPORT_MAX_QUESTIONS } from "@/services/question-import/parser";
import {
  QUESTION_IMPORT_ASYNC_THRESHOLD,
  QUESTION_IMPORT_JOB_TYPE,
  questionImportCommitSchema,
} from "@/services/question-import/schemas";
import {
  moveChoiceOption,
  parseAcceptableAnswersText,
  removeChoiceOption,
  renameChoiceOptionLabel,
} from "@/services/questions/form-draft";

test("choice option rename/move/remove keeps correctOptionLabels synchronized", () => {
  const draft = {
    options: [
      { label: "A", content: "One", sortOrder: 1 },
      { label: "B", content: "Two", sortOrder: 2 },
      { label: "C", content: "Three", sortOrder: 3 },
    ],
    answer: { kind: "CHOICE" as const, correctOptionLabels: ["B"] },
  };

  const renamed = renameChoiceOptionLabel(draft, 1, "x");
  assert.equal(renamed.options[1]?.label, "X");
  assert.deepEqual(renamed.answer, {
    kind: "CHOICE",
    correctOptionLabels: ["X"],
  });

  const moved = moveChoiceOption(draft, 1, 0);
  assert.deepEqual(
    moved.options.map((o) => [o.label, o.content]),
    [
      ["A", "Two"],
      ["B", "One"],
      ["C", "Three"],
    ],
  );
  assert.deepEqual(moved.answer, {
    kind: "CHOICE",
    correctOptionLabels: ["A"],
  });

  const removed = removeChoiceOption(draft, 0);
  assert.deepEqual(
    removed.options.map((o) => [o.label, o.content]),
    [
      ["A", "Two"],
      ["B", "Three"],
    ],
  );
  assert.deepEqual(removed.answer, {
    kind: "CHOICE",
    correctOptionLabels: ["A"],
  });
});

test("parseAcceptableAnswersText handles both newlines and Chinese/English semicolons", () => {
  assert.deepEqual(
    parseAcceptableAnswersText("O(n log n); O(nlogn)；\nO(n*log n) "),
    ["O(n log n)", "O(nlogn)", "O(n*log n)"],
  );
});

test("AI presenters map statuses to Chinese and stop polling on terminal statuses", () => {
  assert.equal(presentAiBatchStatus("PENDING").label, "排队中");
  assert.equal(presentAiBatchStatus("RUNNING").label, "生成中");
  assert.equal(presentAiBatchStatus("READY").label, "待审核");
  assert.equal(presentAiBatchStatus("PARTIAL").label, "部分成功");
  assert.equal(presentAiCandidateStatus("REVIEW").label, "待审核");
  assert.equal(presentAiCandidateStatus("CONFIRMED").label, "已入库");
  assert.equal(presentAiCandidateStatus("DISCARDED").label, "已丢弃");

  assert.equal(isAiBatchTerminalStatus("PENDING"), false);
  assert.equal(isAiBatchTerminalStatus("RUNNING"), false);
  assert.equal(isAiBatchTerminalStatus("READY"), true);
  assert.equal(isAiBatchTerminalStatus("FAILED"), true);
  assert.equal(isAiBatchTerminalStatus("PARTIAL"), true);
});

test("bulk import schema accepts >500 questions up to 3000 and skipDuplicates flag", () => {
  assert.equal(QUESTION_IMPORT_MAX_QUESTIONS, 3000);
  assert.equal(QUESTION_IMPORT_ASYNC_THRESHOLD, 500);
  assert.equal(QUESTION_IMPORT_JOB_TYPE, "QUESTION_BULK_IMPORT_COMMIT");

  const sampleQuestions = Array.from({ length: 600 }, (_, i) => ({
    rowKey: `row-${i + 1}`,
    title: `测试题目 ${i + 1}`,
    content: `题干内容 ${i + 1}`,
    type: QuestionType.TRUE_FALSE,
    options: [],
    answer: { kind: "BOOLEAN" as const, value: true },
    explanation: "解析说明",
    tags: ["批量导入"],
  }));

  const parsed = questionImportCommitSchema.safeParse({
    source: {
      fileName: "large-bank.txt",
      checksum: "a".repeat(64),
    },
    categoryId: "clx1234567890abcdef123456",
    skipDuplicates: true,
    questions: sampleQuestions,
  });

  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.questions.length, 600);
    assert.equal(parsed.data.skipDuplicates, true);
  }
});

test("AI question generation prompt and mock provider distribute multiple selected objectives", async () => {
  const objectives = [
    { code: "OBJ-1", title: "知识", description: "掌握基础语法" },
    { code: "OBJ-2", title: "能力", description: "能够设计算法" },
    { code: "OBJ-3", title: "素养", description: "具备工程规范意识" },
  ];
  const messages = buildQuestionGenerationMessages(
    {
      mode: "RANGE",
      courseName: "Python 程序设计",
      type: QuestionType.SINGLE_CHOICE,
      count: 1,
      sequence: 2,
      objectives,
      targetObjectiveCode: "OBJ-2",
      maxObjectiveCodes: 3,
      optionCount: 4,
      evidence: [{ id: "GRAPH:1", locator: "第1章", text: "列表与函数" }],
      sourceQuestion: null,
      concepts: [],
    },
    {},
  );
  assert.match(messages[0]?.content ?? "", /重点考查课程目标 OBJ-2/);
  assert.match(messages[0]?.content ?? "", /必须包含 "OBJ-2"/);

  const provider = new MockAIProvider();
  const producedCodes: string[] = [];
  for (let seq = 1; seq <= 5; seq += 1) {
    const target = objectives[(seq - 1) % objectives.length]!;
    const out = (await provider.generateQuestions(
      {
        mode: "RANGE",
        courseName: "Python 程序设计",
        type: QuestionType.SINGLE_CHOICE,
        count: 1,
        sequence: seq,
        objectives,
        targetObjectiveCode: target.code,
        maxObjectiveCodes: 3,
        optionCount: 4,
        evidence: [{ id: "GRAPH:1", locator: "第1章", text: "列表与函数" }],
        sourceQuestion: null,
        concepts: [],
      },
      { signal: AbortSignal.timeout(5_000) },
    )) as { questions: Array<{ question: { objectiveCodes?: string[] } }> };
    const q = out.questions[0]?.question;
    producedCodes.push(q?.objectiveCodes?.[0] ?? "");
  }
  assert.deepEqual(producedCodes, [
    "OBJ-1",
    "OBJ-2",
    "OBJ-3",
    "OBJ-1",
    "OBJ-2",
  ]);
});
