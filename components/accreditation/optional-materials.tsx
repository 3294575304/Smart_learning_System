import type { FiveStepSummary } from "@/services/accreditation/five-step-summary";

export function OptionalMaterials({
  items,
}: {
  items: FiveStepSummary["optionalMaterials"];
}) {
  if (!items.length) return null;
  return (
    <details className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">
      <summary className="cursor-pointer font-medium">
        {items.length}{" "}
        门非支撑课程材料不完整，仅作提示，不计入课程数据收集进度，不影响送审和发布
      </summary>
      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5">
        {items.map((item) => (
          <li key={item.course}>
            {item.course} · 缺少{item.missing.join("、")}
          </li>
        ))}
      </ul>
    </details>
  );
}
