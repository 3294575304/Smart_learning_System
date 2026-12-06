import { QuestionType } from "@prisma/client";

/** AI 出题接口每批最多 20 道、每题型最多 10 道。 */
export function planExamGenerationBatches(
  counts: Record<QuestionType, number>,
): Array<Record<QuestionType, number>> {
  const types = Object.values(QuestionType);
  const remaining = { ...counts };
  const batches: Array<Record<QuestionType, number>> = [];
  while (types.some((type) => remaining[type] > 0)) {
    let capacity = 20;
    const batch = Object.fromEntries(types.map((type) => [type, 0])) as Record<
      QuestionType,
      number
    >;
    for (const type of types) {
      const count = Math.min(remaining[type], 10, capacity);
      batch[type] = count;
      remaining[type] -= count;
      capacity -= count;
    }
    batches.push(batch);
  }
  return batches;
}
