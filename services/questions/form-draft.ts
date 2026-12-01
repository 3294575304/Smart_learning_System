import { QuestionType } from "@prisma/client";
import type { QuestionUpsertData } from "./schemas";

export type QuestionAnswerDraft = Pick<
  QuestionUpsertData,
  "options" | "answer"
>;

export function defaultAnswerDraft(type: QuestionType): QuestionAnswerDraft {
  if (type === "SINGLE_CHOICE" || type === "MULTIPLE_CHOICE")
    return {
      options: ["A", "B", "C", "D"].map((label, index) => ({
        label,
        content: "",
        sortOrder: index + 1,
      })),
      answer: { kind: "CHOICE", correctOptionLabels: [] },
    };
  if (type === "TRUE_FALSE")
    return { options: [], answer: { kind: "BOOLEAN", value: true } };
  if (type === "FILL_BLANK")
    return {
      options: [],
      answer: { kind: "TEXT", acceptableAnswers: [""], caseSensitive: false },
    };
  if (type === "PYTHON_PROGRAMMING")
    return { options: [], answer: { kind: "PROGRAMMING" } };
  return { options: [], answer: { kind: "REFERENCE", value: "" } };
}

/** 按原选项身份保留答案，再重新编号，避免删除 B 后原 C 的答案指向其他内容。 */
export function removeChoiceOption(
  draft: QuestionAnswerDraft,
  index: number,
): QuestionAnswerDraft {
  if (draft.answer.kind !== "CHOICE" || draft.options.length <= 2) return draft;
  const correct = new Set(draft.answer.correctOptionLabels);
  const remaining = draft.options.filter((_, i) => i !== index);
  return {
    options: remaining.map((option, i) => ({
      ...option,
      label: String.fromCharCode(65 + i),
      sortOrder: i + 1,
    })),
    answer: {
      kind: "CHOICE",
      correctOptionLabels: remaining.flatMap((option, i) =>
        correct.has(option.label) ? [String.fromCharCode(65 + i)] : [],
      ),
    },
  };
}

/** 修改选项标签时同步更新正确答案列表，防止隐藏脏标签残留。 */
export function renameChoiceOptionLabel(
  draft: QuestionAnswerDraft,
  index: number,
  rawNextLabel: string,
): QuestionAnswerDraft {
  if (draft.answer.kind !== "CHOICE") return draft;
  const current = draft.options[index];
  if (!current) return draft;
  const nextLabel = rawNextLabel.trim().toUpperCase().slice(0, 8);
  const prevLabel = current.label;
  const nextOptions = draft.options.map((option, i) =>
    i === index ? { ...option, label: nextLabel } : option,
  );
  if (!nextLabel || nextLabel === prevLabel) {
    return { options: nextOptions, answer: draft.answer };
  }
  const nextCorrect = Array.from(
    new Set(
      draft.answer.correctOptionLabels.map((label) =>
        label === prevLabel ? nextLabel : label,
      ),
    ),
  );
  return {
    options: nextOptions,
    answer: { kind: "CHOICE", correctOptionLabels: nextCorrect },
  };
}

/** 移动选项顺序并重新按 A/B/C/D 编号，同时保持正确答案指向原选项内容。 */
export function moveChoiceOption(
  draft: QuestionAnswerDraft,
  fromIndex: number,
  toIndex: number,
): QuestionAnswerDraft {
  if (
    draft.answer.kind !== "CHOICE" ||
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= draft.options.length ||
    toIndex >= draft.options.length
  ) {
    return draft;
  }
  const correct = new Set(draft.answer.correctOptionLabels);
  const reordered = [...draft.options];
  const [moved] = reordered.splice(fromIndex, 1);
  if (!moved) return draft;
  reordered.splice(toIndex, 0, moved);
  return {
    options: reordered.map((option, i) => ({
      ...option,
      label: String.fromCharCode(65 + i),
      sortOrder: i + 1,
    })),
    answer: {
      kind: "CHOICE",
      correctOptionLabels: reordered.flatMap((option, i) =>
        correct.has(option.label) ? [String.fromCharCode(65 + i)] : [],
      ),
    },
  };
}

/** 统一解析填空题可接受答案：同时兼容换行与中英文分号分隔。 */
export function parseAcceptableAnswersText(raw: string): string[] {
  return raw
    .split(/[\r\n;；]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function questionValidationMessages(errors: unknown): string[] {
  const messages = new Set<string>();
  function visit(value: unknown) {
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (typeof record.message === "string") messages.add(record.message);
    for (const [key, child] of Object.entries(record))
      if (key !== "ref" && key !== "message") visit(child);
  }
  visit(errors);
  return [...messages];
}
