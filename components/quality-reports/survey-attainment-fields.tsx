import type { SurveyTarget } from "@/services/quality-reports/manual-survey";

export function SurveyAttainmentFields({
  surveyTargets,
  onChange,
}: {
  surveyTargets: (SurveyTarget & { surveyValue?: string })[];
  onChange?: (index: number, value: string) => void;
}) {
  return (
    <fieldset
      data-standalone-field="survey"
      className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm"
    >
      {surveyTargets.length ? (
        <>
          <p className="text-slate-600">
            直接填写各课程目标的问卷达成度（0–1），例如 85% 填
            0.85。问卷不计入成绩。
          </p>
          {surveyTargets.map(({ code, title }, index) => (
            <label
              key={index}
              className="flex items-center justify-between gap-3 border-t pt-3"
            >
              <span className="break-words">
                <strong>{code}</strong> {title}
              </span>
              <input
                className="w-24 shrink-0 rounded border bg-white p-2"
                type="number"
                name={"surveyAttainment" + index}
                value={
                  onChange
                    ? (surveyTargets[index]?.surveyValue ?? "")
                    : undefined
                }
                onChange={
                  onChange
                    ? (event) => onChange(index, event.target.value)
                    : undefined
                }
                min={0}
                max={1}
                step="any"
                required
                placeholder="达成度"
                inputMode="decimal"
              />
            </label>
          ))}
        </>
      ) : (
        <p role="alert">
          未找到课程目标，请先核对大纲和课程目标，或选择其他问卷来源。
        </p>
      )}
    </fieldset>
  );
}
