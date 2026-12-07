import { FieldRequirement } from "@/components/ui/field-requirement";
import { maxGenerationObjectives } from "@/services/ai-question-generation/selection";

export function AIObjectivePicker({
  options,
  value,
  hasSyllabus,
  required = false,
  hint,
  onChange,
}: {
  options: readonly { code: string; title: string }[];
  value: readonly string[];
  hasSyllabus: boolean;
  required?: boolean;
  hint?: string;
  onChange: (codes: string[]) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">
        {hasSyllabus ? "课程目标" : "通用目标分类"}
        {required ? <FieldRequirement /> : null}
      </legend>
      {hasSyllabus ? (
        <>
          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span>
              {required
                ? "勾选本题实际考查的目标，至少选 1 项。"
                : (hint ??
                  "限制本批题目的目标范围。留空时 AI 从正式大纲选择。")}
            </span>
            <span role="status">
              已选 {value.length} / {maxGenerationObjectives}
            </span>
            {value.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-sky-700 underline underline-offset-2"
              >
                清空选择
              </button>
            ) : null}
          </div>
          <div className="border-border grid max-h-56 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
            {options.map(({ code, title }) => {
              const checked = value.includes(code);
              return (
                <label
                  key={code}
                  className="hover:bg-accent flex items-start gap-2 rounded-md px-2 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 shrink-0 accent-sky-700"
                    checked={checked}
                    disabled={
                      !checked && value.length >= maxGenerationObjectives
                    }
                    onChange={() =>
                      onChange(
                        checked
                          ? value.filter((item) => item !== code)
                          : [...value, code],
                      )
                    }
                  />
                  <span className="min-w-0 wrap-anywhere">
                    {code} · {title}
                  </span>
                </label>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">
            课程尚无正式大纲，通用分类可选一项。
          </p>
          <select
            aria-label="通用目标分类"
            className="w-full max-w-sm rounded-lg border p-2 text-sm"
            value={value[0] ?? ""}
            onChange={(event) =>
              onChange(event.target.value ? [event.target.value] : [])
            }
            required={required}
          >
            <option value="">
              {required ? "请选择通用分类" : "AI 自动选择"}
            </option>
            {options.map(({ code, title }) => (
              <option key={code} value={code}>
                {title}
              </option>
            ))}
          </select>
        </>
      )}
    </fieldset>
  );
}
