import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { submissionGradeStatus } from "@/services/assignments/grading";
import {
  scoreShortAnswer,
  shortAnswerInput,
} from "@/services/assignments/short-answer-grading";
import { assignmentUpsertSchema } from "@/services/assignments/schemas";
import { examCreateSchema, examScheduleSchema } from "@/services/exams/schemas";

const assignment = {
  questions: [{ typeSnapshot: "SHORT_ANSWER" as const }],
  examSession: null,
  allowPaperReview: false,
  autoPublishOnGraded: true,
};
const graded = [{ score: 3, gradingStatus: "AUTO_GRADED" as const }];
test("作业和平时考试不受查卷开关影响，每份全部批完立即出分", () => {
  for (const examSession of [null, { type: "REGULAR" }])
    for (const allowPaperReview of [true, false]) {
      const paper = { ...assignment, examSession, allowPaperReview };
      assert.equal(submissionGradeStatus(paper, graded), "PUBLISHED");
      for (const gradingStatus of [
        "UNGRADED",
        "MANUAL_REVIEW_REQUIRED",
      ] as const) {
        assert.equal(
          submissionGradeStatus(paper, [{ score: null, gradingStatus }]),
          "PENDING_REVIEW",
        );
      }
      assert.equal(submissionGradeStatus(paper, []), "PENDING_REVIEW");
    }
});
test("期中期末即使全为客观题仍需教师确认，历史作业保留原策略", () => {
  for (const type of ["MIDTERM", "FINAL"]) {
    assert.equal(
      submissionGradeStatus(
        {
          ...assignment,
          examSession: { type },
          allowPaperReview: true,
          questions: [{ typeSnapshot: "TRUE_FALSE" }],
        },
        graded,
      ),
      "PENDING_REVIEW",
    );
  }
  const legacy = { ...assignment, allowPaperReview: null };
  assert.equal(submissionGradeStatus(legacy, graded), "GRADED");
  assert.equal(
    submissionGradeStatus(
      { ...legacy, questions: [{ typeSnapshot: "TRUE_FALSE" }] },
      graded,
    ),
    "PUBLISHED",
  );
  assert.equal(
    submissionGradeStatus(
      {
        ...legacy,
        autoPublishOnGraded: false,
        questions: [{ typeSnapshot: "TRUE_FALSE" }],
      },
      graded,
    ),
    "GRADED",
  );
});
test("简答题按权重换算并四舍五入，拒绝越界评分与伪造总分", () => {
  const raw = {
    confidence: 0.9,
    criteria: [
      { point: "定义", weight: 1, coverage: 1 },
      { point: "应用", weight: 2, coverage: 0.5 },
    ],
  };
  const max = new Prisma.Decimal(10);
  assert.equal(scoreShortAnswer(raw, max).score.toNumber(), 6.67);
  for (const bad of [
    { ...raw, score: 10 },
    { ...raw, confidence: 2 },
    { ...raw, criteria: [] },
    { ...raw, criteria: [{ point: "定义", weight: 1, coverage: 1.1 }] },
  ]) {
    assert.throws(() => scoreShortAnswer(bad, max));
  }
  const input = shortAnswerInput(
    {
      titleSnapshot: "题目",
      contentSnapshot: "内容",
      referenceAnswerSnapshot: "标准答案",
    },
    "张同学 12345678 test@example.org 13800000000 具体回答",
    ["张同学"],
  );
  assert.doesNotMatch(
    input.studentAnswer,
    /张同学|12345678|example|13800000000/,
  );
  assert.match(input.studentAnswer, /具体回答/);
  assert.equal(input.referenceAnswer, "标准答案");
});
test("作业与考试 Schema 正确校验并传递 allowPaperReview 布尔项", () => {
  const assignmentTrue = assignmentUpsertSchema.parse({
    title: "第一章测验",
    classroomId: "ck12345678901234567890124",
    allowPaperReview: true,
    questions: [],
  });
  assert.equal(assignmentTrue.allowPaperReview, true);

  const assignmentFalse = assignmentUpsertSchema.parse({
    title: "第一章测验",
    classroomId: "ck12345678901234567890124",
    allowPaperReview: false,
    questions: [],
  });
  assert.equal(assignmentFalse.allowPaperReview, false);

  const baseExam = {
    courseId: "ck12345678901234567890123",
    classroomIds: ["ck12345678901234567890124"],
    type: "MIDTERM" as const,
    title: "期中考试",
    startsAt: "2099-12-12T18:00:00+08:00",
    endsAt: "2099-12-12T20:00:00+08:00",
    allowedSwitches: 2,
    allowedAttempts: 1,
    autoSubmitOnExit: true,
    allowPaperReview: true,
  };
  assert.equal(examScheduleSchema.parse(baseExam).allowPaperReview, true);
  assert.equal(
    examCreateSchema.parse({
      ...baseExam,
      allowPaperReview: false,
      requestId: "10b7b923-a16d-43c0-ae9a-eaf45671c005",
      questions: [{ questionId: "ck12345678901234567890125", points: 100 }],
    }).allowPaperReview,
    false,
  );
});
