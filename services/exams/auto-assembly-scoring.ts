import type { QuestionType } from "@prisma/client";
import {
  distributeEvenPoints,
  groupQuestionsByType,
} from "@/services/questions/score-distribution";

export const AUTO_EXAM_TOTAL_POINTS = 100;
export type ExamTypeSubtotals = Partial<Record<QuestionType, number>>;

export const DEFAULT_EXAM_TYPE_WEIGHTS: Record<QuestionType, number> = {
  SINGLE_CHOICE: 2,
  MULTIPLE_CHOICE: 4,
  TRUE_FALSE: 2,
  FILL_BLANK: 3,
  SHORT_ANSWER: 10,
  PYTHON_PROGRAMMING: 20,
};

/**
 * 按题型权重把 `target` 分（默认 100）分配到每道题。
 * 余数按「小数部分最大、同值按原序」逐分补齐，保证合计精确等于 target。
 */
export function distributeExamPoints<T extends { type: QuestionType }>(
  questions: T[],
  weights: Record<QuestionType, number>,
  target = AUTO_EXAM_TOTAL_POINTS,
): Array<T & { points: number }> {
  if (!questions.length) return [];
  const totalCents = Math.round(target * 100);
  if (!Number.isFinite(target) || totalCents <= 0)
    throw new Error("目标总分必须大于零");
  const totalWeight = questions.reduce(
    (sum, item) => sum + weights[item.type],
    0,
  );
  if (totalWeight <= 0) throw new Error("题型权重总和必须大于零");
  const raw = questions.map((item, index) => {
    const exact = (totalCents * weights[item.type]) / totalWeight;
    return {
      item,
      index,
      cents: Math.floor(exact),
      remainder: exact - Math.floor(exact),
    };
  });
  let remaining = totalCents - raw.reduce((sum, item) => sum + item.cents, 0);
  for (const item of [...raw].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  )) {
    if (remaining <= 0) break;
    item.cents += 1;
    remaining -= 1;
  }
  return raw.map(({ item, cents }) => ({ ...item, points: cents / 100 }));
}

export function sumExamPointsByType(
  questions: readonly { type: QuestionType; points: number }[],
): ExamTypeSubtotals {
  return Object.fromEntries(
    [...groupQuestionsByType(questions)].map(([type, group]) => [
      type,
      group.reduce(
        (sum, question) => sum + Math.round(question.points * 100),
        0,
      ) / 100,
    ]),
  );
}

export function applyExamTypeSubtotals<
  T extends { type: QuestionType; points: number },
>(questions: T[], subtotals: ExamTypeSubtotals): T[] {
  const scores = new Map<T, number>();
  for (const [type, group] of groupQuestionsByType(questions)) {
    const subtotal = subtotals[type] ?? 0;
    // A new type or an insufficient subtotal stays unscored until the teacher reallocates it.
    if (group.length > 200 || Math.round(subtotal * 100) < group.length)
      continue;
    const points = distributeEvenPoints(group.length, subtotal);
    group.forEach((question, index) => scores.set(question, points[index]));
  }
  return questions.map((question) => ({
    ...question,
    points: scores.get(question) ?? 0,
  }));
}

/**
 * 整数配分：按题型权重将整数目标总分分配到每道题（每题至少 1 分、无小数），
 * 合计精确等于 Math.round(target)。
 */
export function distributeIntegerExamPoints<T extends { type: QuestionType }>(
  questions: T[],
  weights: Record<QuestionType, number>,
  target = AUTO_EXAM_TOTAL_POINTS,
): number[] {
  const n = questions.length;
  if (!n) return [];
  const goal = Math.round(target);
  if (!Number.isFinite(target) || goal < n) {
    throw new Error(`整数配分目标总分须至少为 ${n} 分`);
  }
  const totalWeight = questions.reduce(
    (sum, item) => sum + Math.max(1, weights[item.type] ?? 1),
    0,
  );
  const raw = questions.map((item, index) => {
    const exact = (goal * Math.max(1, weights[item.type] ?? 1)) / totalWeight;
    const base = Math.max(1, Math.floor(exact));
    return { index, base, remainder: exact - Math.floor(exact) };
  });
  let diff = goal - raw.reduce((sum, item) => sum + item.base, 0);
  if (diff > 0) {
    for (const item of [...raw].sort(
      (a, b) => b.remainder - a.remainder || a.index - b.index,
    )) {
      if (diff <= 0) break;
      item.base += 1;
      diff -= 1;
    }
  } else if (diff < 0) {
    for (const item of [...raw].sort(
      (a, b) => a.remainder - b.remainder || b.index - a.index,
    )) {
      if (diff >= 0) break;
      if (item.base > 1) {
        item.base -= 1;
        diff += 1;
      }
    }
  }
  return raw.map((item) => item.base);
}

/** 整数全卷均分：每题为整数分，余数顺次 +1，合计精确等于 Math.round(target)。 */
export function distributeIntegerEvenPoints(
  count: number,
  target = AUTO_EXAM_TOTAL_POINTS,
): number[] {
  if (!count) return [];
  const goal = Math.round(target);
  if (!Number.isFinite(target) || goal < count) {
    throw new Error(`整数均分目标总分须至少为 ${count} 分`);
  }
  const base = Math.floor(goal / count);
  const rem = goal - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < rem ? 1 : 0));
}

/** 整数各题型等额：各题型尽量平分整数总分，题型内部再整数均分。 */
export function distributeIntegerByTypePoints<T extends { type: QuestionType }>(
  questions: T[],
  target = AUTO_EXAM_TOTAL_POINTS,
): number[] {
  const n = questions.length;
  if (!n) return [];
  const goal = Math.round(target);
  if (!Number.isFinite(target) || goal < n) {
    throw new Error(`整数配分目标总分须至少为 ${n} 分`);
  }
  const groups = [...groupQuestionsByType(questions)];
  const typeCount = groups.length;
  const subtotals = groups.map(([, group]) =>
    Math.max(group.length, Math.floor(goal / typeCount)),
  );
  let diff = goal - subtotals.reduce((sum, val) => sum + val, 0);
  let idx = 0;
  while (diff > 0) {
    subtotals[idx % typeCount] += 1;
    diff -= 1;
    idx += 1;
  }
  idx = typeCount - 1;
  while (diff < 0) {
    if (subtotals[idx] > groups[idx][1].length) {
      subtotals[idx] -= 1;
      diff += 1;
    }
    idx = (idx - 1 + typeCount) % typeCount;
  }
  const scoreMap = new Map<T, number>();
  groups.forEach(([, group], groupIdx) => {
    const pts = distributeIntegerEvenPoints(group.length, subtotals[groupIdx]);
    group.forEach((item, i) => scoreMap.set(item, pts[i]));
  });
  return questions.map((item) => scoreMap.get(item) ?? 1);
}
