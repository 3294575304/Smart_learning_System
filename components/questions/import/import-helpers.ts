import type {
  QuestionImportDraft,
  QuestionImportObjectiveCourse,
} from "@/services/question-import/types";
import type { QuestionAnswer } from "@/services/questions/types";

import { maxGenerationObjectives } from "@/services/ai-question-generation/selection";
import { questionImportCommitItemSchema } from "@/services/question-import/schemas";
import { questionUpsertSchema } from "@/services/questions/schemas";

export function importObjectiveText(question: QuestionImportDraft) {
  return [question.title, question.content].join("\n");
}

export function importObjectiveSelection(
  question: QuestionImportDraft,
  course: QuestionImportObjectiveCourse | undefined,
) {
  const accepted = question.acceptedObjectiveSuggestion;
  return accepted &&
    course?.id === accepted.courseId &&
    course.syllabusStructureId === accepted.syllabusStructureId &&
    course.graphVersionId === accepted.graphVersionId &&
    importObjectiveText(question) === accepted.text
    ? {
        objectiveCodes: accepted.objectiveCodes,
        objectiveConceptId: accepted.conceptId,
      }
    : {
        objectiveCodes: question.objectiveCodes ?? [],
        objectiveConceptId: undefined,
      };
}

export const IMPORT_TYPE_OPTIONS = [
  ["SINGLE_CHOICE", "单选题"],
  ["MULTIPLE_CHOICE", "多选题"],
  ["TRUE_FALSE", "判断题"],
  ["FILL_BLANK", "填空题"],
  ["SHORT_ANSWER", "简答题"],
  ["PYTHON_PROGRAMMING", "编程题"],
] as const;

export const IMPORT_TYPE_LABELS: Record<QuestionImportDraft["type"], string> = {
  SINGLE_CHOICE: "单选题",
  MULTIPLE_CHOICE: "多选题",
  TRUE_FALSE: "判断题",
  FILL_BLANK: "填空题",
  SHORT_ANSWER: "简答题",
  PYTHON_PROGRAMMING: "编程题",
};

export function currentImportIssues(question: QuestionImportDraft): string[] {
  const issues: string[] = question.issues.filter((issue) =>
    issue.startsWith("判题配置无效"),
  );
  if (question.title.trim().length < 2)
    issues.push("题目标题至少需要 2 个字符");
  if (!question.content.trim()) issues.push("题干不能为空");
  if (!question.answer) issues.push("请补充标准答案");
  if (
    question.type === "SINGLE_CHOICE" ||
    question.type === "MULTIPLE_CHOICE"
  ) {
    if (question.options.length < 2) issues.push("选择题至少需要两个选项");
    if (
      question.answer?.kind !== "CHOICE" ||
      question.answer.correctOptionLabels.length === 0
    ) {
      issues.push("请选择正确选项");
    }
    if (
      question.type === "SINGLE_CHOICE" &&
      question.answer?.kind === "CHOICE" &&
      question.answer.correctOptionLabels.length !== 1
    ) {
      issues.push("单选题只能有一个正确选项");
    }
    if (
      question.type === "MULTIPLE_CHOICE" &&
      question.answer?.kind === "CHOICE" &&
      question.answer.correctOptionLabels.length < 2
    ) {
      issues.push("多选题至少有两个正确选项");
    }
  }
  if (question.type === "TRUE_FALSE" && question.answer?.kind !== "BOOLEAN")
    issues.push("请选择判断题答案");
  if (
    question.type === "FILL_BLANK" &&
    (question.answer?.kind !== "TEXT" ||
      question.answer.acceptableAnswers.length === 0)
  )
    issues.push("请填写至少一个可接受答案");
  if (
    question.type === "SHORT_ANSWER" &&
    (question.answer?.kind !== "REFERENCE" || !question.answer.value.trim())
  )
    issues.push("请填写参考答案");
  return [...new Set(issues)];
}

export function issuesForImportQuestion(
  question: QuestionImportDraft,
  isAdmin: boolean,
  objectiveCourse: QuestionImportObjectiveCourse | undefined,
  categoryId: string,
): string[] {
  const issues = currentImportIssues(question);
  const selection = importObjectiveSelection(question, objectiveCourse);
  const commitItem = questionImportCommitItemSchema.safeParse({
    ...question,
    ...selection,
  });
  const bankItem = questionUpsertSchema.safeParse({
    ...question,
    questionCategoryId: categoryId,
    knowledgePointIds: [],
    tags: question.tags.length ? question.tags : ["题库导入"],
  });
  for (const parsed of [commitItem, bankItem]) {
    if (parsed.success) continue;
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === "questionCategoryId") continue;
      if (issue.path[0] === "answer" && !question.answer) continue;
      issues.push(issue.message);
    }
  }
  const codes = selection.objectiveCodes;
  if (isAdmin || !codes.length) return [...new Set(issues)];
  const objectiveLabels = objectiveCourse?.objectives ?? [];
  if (!objectiveCourse) {
    issues.push("有目标编码时须先选择本人课程");
  } else if (
    codes.some((code) => !objectiveLabels.some((item) => item.code === code))
  ) {
    issues.push("目标编码不属于所选正式大纲");
  }
  if (
    codes.length > maxGenerationObjectives ||
    new Set(codes).size !== codes.length
  ) {
    issues.push(`每题最多填写 ${maxGenerationObjectives} 个不同的目标编码`);
  }
  return [...new Set(issues)];
}

export function emptyImportAnswer(
  type: QuestionImportDraft["type"],
): QuestionAnswer | null {
  if (type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE")
    return { kind: "CHOICE", correctOptionLabels: [] };
  if (type === "TRUE_FALSE") return { kind: "BOOLEAN", value: true };
  if (type === "FILL_BLANK")
    return { kind: "TEXT", acceptableAnswers: [], caseSensitive: false };
  if (type === "PYTHON_PROGRAMMING") return { kind: "PROGRAMMING" };
  if (type === "SHORT_ANSWER") return { kind: "REFERENCE", value: "" };
  return null;
}

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: string;
}

export async function requestQuestionImportApi<T>(
  url: string,
  init: RequestInit,
): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response
    .json()
    .catch(() => null)) as ApiEnvelope<T> | null;
  if (!response.ok || !payload?.success) {
    throw new Error(
      typeof payload?.error === "string" && payload.error
        ? payload.error
        : `请求失败（HTTP ${response.status}），请稍后重试。`,
    );
  }
  return payload.data as T;
}
