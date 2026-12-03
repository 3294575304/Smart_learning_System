import { FieldRequirement } from "@/components/ui/field-requirement";
import { maxExamAttempts } from "@/services/exams/attempt-policy";

export function ExamAttemptFields({
  allowedAttempts,
  autoSubmitOnExit,
  setAllowedAttempts,
  setAutoSubmitOnExit,
  fieldClass,
  attemptsError,
}: {
  allowedAttempts: number;
  autoSubmitOnExit: boolean;
  setAllowedAttempts: (value: number) => void;
  setAutoSubmitOnExit: (value: boolean) => void;
  fieldClass: string;
  attemptsError?: string;
}) {
  return (
    <>
      <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
        <span>
          允许考试次数
          <FieldRequirement />
        </span>
        <input
          id="exam-field-attempts"
          className={fieldClass}
          type="number"
          min={1}
          max={maxExamAttempts}
          step={1}
          value={allowedAttempts}
          aria-invalid={attemptsError ? true : undefined}
          aria-describedby={attemptsError ? "exam-attempts-error" : undefined}
          onChange={(event) => setAllowedAttempts(Number(event.target.value))}
        />
        {attemptsError && (
          <span id="exam-attempts-error" className="field-validation-message">
            {attemptsError}
          </span>
        )}
      </label>
      <label className="grid min-w-0 content-start gap-1.5 text-sm font-medium">
        <span>
          考试期间退出
          <FieldRequirement />
        </span>
        <select
          id="exam-field-exit-policy"
          className={fieldClass}
          value={autoSubmitOnExit ? "submit" : "resume"}
          onChange={(event) =>
            setAutoSubmitOnExit(event.target.value === "submit")
          }
        >
          <option value="submit">自动交卷并计 1 次</option>
          <option value="resume">保留作答，可继续考试</option>
        </select>
      </label>
    </>
  );
}
