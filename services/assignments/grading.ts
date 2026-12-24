import { GradingStatus, QuestionType } from "@prisma/client";

import type { SavedAnswerInput } from "@/services/assignments/schemas";

export interface GradingQuestion {
  type: QuestionType;
  points: number;
  correctBoolean: boolean | null;
  acceptableAnswers: string[];
  isCaseSensitive: boolean;
  options: Array<{ id: string; isCorrect: boolean }>;
}

export interface GradingResult {
  gradingStatus: GradingStatus;
  score: number | null;
  isCorrect: boolean | null;
}

export const AUTO_GRADABLE_QUESTION_TYPES: QuestionType[] = [
  QuestionType.SINGLE_CHOICE,
  QuestionType.MULTIPLE_CHOICE,
  QuestionType.TRUE_FALSE,
  QuestionType.FILL_BLANK,
];

export function isAutoGradableQuestionType(type: QuestionType): boolean {
  return AUTO_GRADABLE_QUESTION_TYPES.includes(type);
}

/**
 * 判断一次作业提交是否满足「批改完成自动发布」条件：
 * 1. 作业已开启 autoPublishOnGraded，且非考试（考试须受考后统一公布窗口约束）；
 * 2. 作业不含任何简答题（SHORT_ANSWER 无论是否勾选都必须保留教师人工审阅）；
 * 3. 所有题目均已完成自动批改或判题（无 UNGRADED / MANUAL_REVIEW_REQUIRED）。
 */
export function canAutoPublishSubmission(params: {
  autoPublishOnGraded: boolean;
  isExam: boolean;
  questionTypes: readonly QuestionType[];
  answerStatuses: readonly GradingStatus[];
}): boolean {
  if (!params.autoPublishOnGraded || params.isExam) return false;
  if (params.questionTypes.includes(QuestionType.SHORT_ANSWER)) return false;
  return params.answerStatuses.every(
    (status) =>
      status === GradingStatus.AUTO_GRADED || status === GradingStatus.GRADED,
  );
}

/**
 * 判断一场考试是否可在创建时启用「批改完成自动发布（ExamResultPublication.WHEN_READY）」：
 * 仅对不含简答题（纯客观题/可自动判题）的考试生效；含简答题时须保留教师人工审阅与手动发布。
 */
export function canAutoPublishExamSession(params: {
  autoPublishOnGraded: boolean;
  questionTypes: readonly QuestionType[];
}): boolean {
  if (!params.autoPublishOnGraded) return false;
  return !params.questionTypes.includes(QuestionType.SHORT_ANSWER);
}

export interface StoredGradingAnswer {
  textAnswer: string | null;
  booleanAnswer: boolean | null;
  selectedOptions: Array<{ assignmentQuestionOptionId: string }>;
}

export function savedAnswerInput(
  question: { id: string; type: QuestionType },
  answer: StoredGradingAnswer | undefined,
): SavedAnswerInput {
  if (!answer) return { assignmentQuestionId: question.id, kind: "EMPTY" };
  if (
    question.type === QuestionType.SINGLE_CHOICE ||
    question.type === QuestionType.MULTIPLE_CHOICE
  ) {
    return {
      assignmentQuestionId: question.id,
      kind: "CHOICE",
      optionIds: answer.selectedOptions.map(
        (selection) => selection.assignmentQuestionOptionId,
      ),
    };
  }
  if (question.type === QuestionType.TRUE_FALSE) {
    return answer.booleanAnswer === null
      ? { assignmentQuestionId: question.id, kind: "EMPTY" }
      : {
          assignmentQuestionId: question.id,
          kind: "BOOLEAN",
          value: answer.booleanAnswer,
        };
  }
  if (question.type === QuestionType.PYTHON_PROGRAMMING) {
    return answer.textAnswer === null
      ? { assignmentQuestionId: question.id, kind: "EMPTY" }
      : {
          assignmentQuestionId: question.id,
          kind: "CODE",
          value: answer.textAnswer,
        };
  }
  return answer.textAnswer === null
    ? { assignmentQuestionId: question.id, kind: "EMPTY" }
    : {
        assignmentQuestionId: question.id,
        kind: "TEXT",
        value: answer.textAnswer,
      };
}

export function normalizeFillBlank(
  value: string,
  caseSensitive: boolean,
): string {
  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ");
  return caseSensitive ? normalized : normalized.toLocaleLowerCase();
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((item) => rightSet.has(item));
}

export function gradeAnswer(
  question: GradingQuestion,
  answer: SavedAnswerInput,
): GradingResult {
  if (question.type === QuestionType.PYTHON_PROGRAMMING) {
    return {
      gradingStatus: GradingStatus.UNGRADED,
      score: null,
      isCorrect: null,
    };
  }
  if (question.type === QuestionType.SHORT_ANSWER) {
    return {
      gradingStatus: GradingStatus.MANUAL_REVIEW_REQUIRED,
      score: null,
      isCorrect: null,
    };
  }

  let isCorrect = false;
  if (
    (question.type === QuestionType.SINGLE_CHOICE ||
      question.type === QuestionType.MULTIPLE_CHOICE) &&
    answer.kind === "CHOICE"
  ) {
    const correctIds = question.options
      .filter((option) => option.isCorrect)
      .map((option) => option.id);
    isCorrect = sameSet(answer.optionIds, correctIds);
  } else if (
    question.type === QuestionType.TRUE_FALSE &&
    answer.kind === "BOOLEAN"
  ) {
    isCorrect = answer.value === question.correctBoolean;
  } else if (
    question.type === QuestionType.FILL_BLANK &&
    answer.kind === "TEXT"
  ) {
    const actual = normalizeFillBlank(answer.value, question.isCaseSensitive);
    isCorrect = question.acceptableAnswers.some(
      (acceptable) =>
        normalizeFillBlank(acceptable, question.isCaseSensitive) === actual,
    );
  }

  return {
    gradingStatus: GradingStatus.AUTO_GRADED,
    score: isCorrect ? question.points : 0,
    isCorrect,
  };
}
