import assert from "node:assert/strict";
import { test } from "node:test";
import { GradingStatus, QuestionType } from "@prisma/client";
import {
  canAutoPublishExamSession,
  canAutoPublishSubmission,
} from "@/services/assignments/grading";
import { assignmentUpsertSchema } from "@/services/assignments/schemas";
import { examCreateSchema, examScheduleSchema } from "@/services/exams/schemas";

test("作业批改完成自动发布：纯客观题/自动判题在勾选时自动发布，取消勾选时不自动发布", () => {
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: false,
      questionTypes: [QuestionType.SINGLE_CHOICE, QuestionType.FILL_BLANK],
      answerStatuses: [GradingStatus.AUTO_GRADED, GradingStatus.AUTO_GRADED],
    }),
    true,
  );
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: false,
      questionTypes: [
        QuestionType.SINGLE_CHOICE,
        QuestionType.PYTHON_PROGRAMMING,
      ],
      answerStatuses: [GradingStatus.AUTO_GRADED, GradingStatus.AUTO_GRADED],
    }),
    true,
  );
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: false,
      isExam: false,
      questionTypes: [QuestionType.SINGLE_CHOICE],
      answerStatuses: [GradingStatus.AUTO_GRADED],
    }),
    false,
  );
});

test("作业含简答题或未完成判题时，无论是否勾选自动发布都必须保留人工审阅", () => {
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: false,
      questionTypes: [QuestionType.SINGLE_CHOICE, QuestionType.SHORT_ANSWER],
      answerStatuses: [
        GradingStatus.AUTO_GRADED,
        GradingStatus.MANUAL_REVIEW_REQUIRED,
      ],
    }),
    false,
  );
  // 即使简答题已完成人工评分，也不走自动发布规则，由教师确认发布
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: false,
      questionTypes: [QuestionType.SHORT_ANSWER],
      answerStatuses: [GradingStatus.GRADED],
    }),
    false,
  );
  // 编程题仍在判题队列中
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: false,
      questionTypes: [QuestionType.PYTHON_PROGRAMMING],
      answerStatuses: [GradingStatus.UNGRADED],
    }),
    false,
  );
  // 考试提交不在交卷瞬间直接发布（须等考后收卷并按 ExamResultPublication 公布）
  assert.equal(
    canAutoPublishSubmission({
      autoPublishOnGraded: true,
      isExam: true,
      questionTypes: [QuestionType.SINGLE_CHOICE],
      answerStatuses: [GradingStatus.AUTO_GRADED],
    }),
    false,
  );
});

test("考试批改完成自动发布策略：仅对不含简答题的考试启用自动公布，含简答题一律保留人工审阅", () => {
  assert.equal(
    canAutoPublishExamSession({
      autoPublishOnGraded: true,
      questionTypes: [
        QuestionType.SINGLE_CHOICE,
        QuestionType.MULTIPLE_CHOICE,
        QuestionType.PYTHON_PROGRAMMING,
      ],
    }),
    true,
  );
  assert.equal(
    canAutoPublishExamSession({
      autoPublishOnGraded: false,
      questionTypes: [QuestionType.SINGLE_CHOICE],
    }),
    false,
  );
  assert.equal(
    canAutoPublishExamSession({
      autoPublishOnGraded: true,
      questionTypes: [QuestionType.SINGLE_CHOICE, QuestionType.SHORT_ANSWER],
    }),
    false,
  );
});

test("作业与考试 Schema 正确校验并传递 autoPublishOnGraded 布尔项", () => {
  const assignmentTrue = assignmentUpsertSchema.parse({
    title: "第一章测验",
    classroomId: "ck12345678901234567890124",
    autoPublishOnGraded: true,
    questions: [],
  });
  assert.equal(assignmentTrue.autoPublishOnGraded, true);

  const assignmentFalse = assignmentUpsertSchema.parse({
    title: "第一章测验",
    classroomId: "ck12345678901234567890124",
    autoPublishOnGraded: false,
    questions: [],
  });
  assert.equal(assignmentFalse.autoPublishOnGraded, false);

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
    autoPublishOnGraded: true,
  };
  assert.equal(examScheduleSchema.parse(baseExam).autoPublishOnGraded, true);
  assert.equal(
    examCreateSchema.parse({
      ...baseExam,
      autoPublishOnGraded: false,
      requestId: "10b7b923-a16d-43c0-ae9a-eaf45671c005",
      questions: [{ questionId: "ck12345678901234567890125", points: 100 }],
    }).autoPublishOnGraded,
    false,
  );
});
