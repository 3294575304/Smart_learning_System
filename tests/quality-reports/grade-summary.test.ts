import assert from "node:assert/strict";
import test from "node:test";
import { weightedTotal } from "@/services/quality-reports/grade-summary";

test("独立报告按原分加权，总评四舍五入保留两位", () => {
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
    92.76,
  );
  for (const [regular, assignment, midterm, lab, final, expected] of [
    [97, 11.33, 87, 98.44, 78.5, 81.4],
    [95, 96.83, 40, 97.92, 73.8, 80.21],
    [100, 97, 79, 100, 90, 92.8],
    [100, 96.1, 79, 100, 90, 92.76],
    [100, 96.099, 79, 100, 90, 92.75],
  ] as const) {
    assert.equal(
      weightedTotal(components, { regular, assignment, midterm, lab, final }),
      expected,
    );
  }
  assert.equal(weightedTotal(components, { regular: 100 }), null);
});
