import assert from "node:assert/strict";
import test from "node:test";
import { weightedTotal } from "@/services/quality-reports/grade-summary";

test("独立报告总评使用与形成性评价一致的向上取整分项", () => {
  const components = [
    { code: "regular", weight: 0.1 },
    { code: "assignment", weight: 0.05 },
    { code: "midterm", weight: 0.05 },
    { code: "lab", weight: 0.2 },
    { code: "final", weight: 0.6 },
  ];
  assert.equal(
    weightedTotal(components, {
      regular: 100,
      assignment: 96.25,
      midterm: 79,
      lab: 100,
      final: 90,
    }),
    92.8,
  );
  assert.equal(weightedTotal(components, { regular: 100 }), null);
});
