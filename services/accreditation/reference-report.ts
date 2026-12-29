import type { Report } from "./calculation.mjs";
import type { Plan } from "./schemas";

export const referenceTolerance = 0.002;

// 只持久化原稿。以毕业要求编号配对，实时结果和偏差均从最新报告推导。
export function compareRequirements(
  requirements: Report["requirements"],
  referenceReport: Plan["referenceReport"],
) {
  const originals = new Map(referenceReport?.map((row) => [row.id, row.value]));
  return requirements.map((req) => {
    const original = originals.get(req.id);
    const difference =
      original === undefined || req.value === null
        ? null
        : Number((req.value - original).toFixed(12));
    const status =
      original === undefined
        ? "missing"
        : difference === null
          ? "pending"
          : Math.abs(difference) <= referenceTolerance
            ? "matched"
            : "different";
    return { req, original, difference, status };
  });
}
