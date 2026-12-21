import test from "node:test";
import assert from "node:assert/strict";
import {
  objectiveSources,
  objectiveEvidence,
  computeDistributionBuckets,
  objectivePassRate,
  objectiveRollup,
} from "@/services/course-analytics/objective-calculations";
import { isFinalSubmission } from "@/services/course-analytics/assignment-statistics";
import {
  resolveGenerationSelection,
  maxGenerationConcepts,
} from "@/services/ai-question-generation/selection";
import { questionGenerationRequestSchema } from "@/services/ai-question-generation/schemas";

test("形成性零分优先，过程零分可补充，缺失和无效成绩不补零", () => {
  assert.deepEqual(objectiveEvidence(0, 0.8), {
    formal: 0,
    process: 0.8,
    blended: 0,
  });
  assert.equal(objectiveEvidence(null, 0).blended, 0);
  assert.equal(objectiveEvidence(undefined, undefined).blended, null);
  assert.equal(objectiveEvidence(NaN, -1).blended, null);
});
test("同一学生跨班仅计一次，同一目标只取一种来源", () => {
  const formal = new Map([["a", new Map([["A", 0]])]]);
  const process = new Map([
    [
      "a",
      new Map([
        ["A", 0.9],
        ["B", 0.6],
      ]),
    ],
    ["b", new Map([["A", 0]])],
  ]);
  const roster = ["a", "a", "b", "c"];
  assert.deepEqual(objectiveSources(roster, "A", formal, process), {
    formal: 1,
    supplement: 1,
    blended: 2,
    unassessed: 1,
  });
  assert.deepEqual(objectiveSources(roster, "B", formal, process), {
    formal: 0,
    supplement: 1,
    blended: 1,
    unassessed: 2,
  });
});
test("待批改和仅提交的任务不计入过程达成", () => {
  for (const status of [
    "SUBMITTED",
    "PENDING_REVIEW",
    "WITHDRAWN",
    "IN_PROGRESS",
  ])
    assert.equal(isFinalSubmission(status), false);
  for (const status of ["GRADED", "PUBLISHED"])
    assert.equal(isFinalSubmission(status), true);
});
test("恰好达标计入达标，未参评不入分母，零分保留权重", () => {
  assert.equal(
    objectivePassRate(computeDistributionBuckets([0.6, 0, null, NaN], 0.6)),
    50,
  );
  assert.equal(objectivePassRate(computeDistributionBuckets([], 0.6)), null);
  assert.equal(
    objectiveRollup([
      { value: 0, weight: 25 },
      { value: 1, weight: 25 },
      { value: null, weight: 50 },
    ]).value,
    0.5,
  );
});
const ids = Array.from(
  { length: maxGenerationConcepts + 1 },
  (_, i) => "c" + String(i).padStart(24, "0"),
);
for (const count of [8, 9, 12, maxGenerationConcepts]) {
  test(
    "学情分析选中 " + count + " 项知识点，出题接收和请求校验完整保留",
    () => {
      const selected = ids.slice(0, count);
      const query = new URLSearchParams({
        conceptIds: [...selected, selected[0]].join(","),
      });
      const result = resolveGenerationSelection(
        query.get("conceptIds")!,
        new Set(ids),
      );
      assert.equal(result.error, null);
      assert.deepEqual(result.ids, selected);
      const data = questionGenerationRequestSchema.parse({
        courseId: ids[0],
        mode: "RANGE",
        conceptIds: result.ids,
        counts: { SINGLE_CHOICE: 3 },
        singleChoiceOptions: 4,
        multipleChoiceOptions: 4,
        idempotencyKey: "12345678-1234-4321-8123-123456789abc",
      });
      assert.deepEqual(data.conceptIds, selected);
    },
  );
}
test("知识点超限或失效明确报错", () => {
  assert.ok(resolveGenerationSelection(ids.join(","), new Set(ids)).error);
  assert.ok(resolveGenerationSelection("stale", new Set(ids)).error);
  assert.deepEqual(resolveGenerationSelection(undefined, new Set()), {
    ids: [],
    error: null,
  });
});
