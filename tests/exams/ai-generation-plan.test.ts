import assert from "node:assert/strict";
import test from "node:test";
import { QuestionType } from "@prisma/client";
import { planExamGenerationBatches } from "../../services/exams/ai-generation-plan";

test("splits exam AI requests within both batch limits without losing counts", () => {
  const requested: Record<QuestionType, number> = {
    SINGLE_CHOICE: 24,
    MULTIPLE_CHOICE: 11,
    TRUE_FALSE: 5,
    FILL_BLANK: 0,
    SHORT_ANSWER: 2,
    PYTHON_PROGRAMMING: 1,
  };
  const batches = planExamGenerationBatches(requested);
  assert.ok(batches.length > 1);
  for (const batch of batches) {
    assert.ok(Object.values(batch).every((count) => count <= 10));
    assert.ok(
      Object.values(batch).reduce((sum, count) => sum + count, 0) <= 20,
    );
  }
  for (const type of Object.values(QuestionType))
    assert.equal(
      batches.reduce((sum, batch) => sum + batch[type], 0),
      requested[type],
    );
});
