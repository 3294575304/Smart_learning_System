import type { SurveyTarget } from "@/services/quality-reports/manual-survey";

const DEFAULT_SURVEY_ATTAINMENT = "0.6";

type SurveyField = SurveyTarget & { surveyValue?: string };

export function buildManualSurvey(targets: SurveyField[]) {
  return {
    outcomes: targets.map(
      ({ code, surveyValue = DEFAULT_SURVEY_ATTAINMENT }) => ({
        code: code.trim(),
        attainment: Number(surveyValue || NaN),
      }),
    ),
  };
}

export function SurveyAttainmentFields({
  surveyTargets,
  onChange,
  active = true,
}: {
  surveyTargets: SurveyField[];
  onChange?: (index: number, value: string) => void;
  active?: boolean;
}) {
  return (
    <fieldset
      hidden={!active}
      disabled={!active}
      data-standalone-field="survey"
      className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-sm"
    >
      {surveyTargets.length ? (
        <>
          <p className="text-slate-600">
            各课程目标的问卷达成度（0–1）默认填入 {DEFAULT_SURVEY_ATTAINMENT}
            ，请按实际问卷结果核对或修改。问卷不计入成绩。
          </p>
          {surveyTargets.map(
            (
              { code, title, surveyValue = DEFAULT_SURVEY_ATTAINMENT },
              index,
            ) => (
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
                  defaultValue={onChange ? undefined : surveyValue}
                  value={onChange ? surveyValue : undefined}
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
            ),
          )}
        </>
      ) : (
        <p role="alert">
          未找到课程目标，请先核对大纲和课程目标，或选择其他问卷来源。
        </p>
      )}
    </fieldset>
  );
}
