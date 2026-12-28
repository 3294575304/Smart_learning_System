import type { ComponentProps } from "react";

export function gradingPolicyLabel(open?: boolean, examType?: string) {
  if (examType && examType !== "REGULAR") return "教师审核批改后公布成绩";
  return open
    ? "自动出分，交卷后可看原卷、答案及解析"
    : "自动出分，交卷后仅显示分数";
}

export function PaperReviewSetting({
  examType,
  multipleAttempts,
  ...field
}: ComponentProps<"input"> & { examType?: string; multipleAttempts: boolean }) {
  if (examType && examType !== "REGULAR")
    return (
      <p className="text-sm text-slate-700">
        期中、期末考试须由教师逐份审核批改，交卷后不公开答案。教师审核并公布成绩后可查卷。
      </p>
    );
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input
        {...field}
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-sky-700"
      />
      <span className="min-w-0">
        <span className="block font-medium text-slate-900">
          允许学生交卷后立即查看原卷、答案及解析
        </span>
        <span className="mt-1 block text-xs leading-5 text-slate-600">
          交卷后自动批改，简答题由 AI
          对照参考答案评分。关闭查卷时，学生只能看到批改后的分数。
        </span>
        {multipleAttempts && (
          <span className="block text-xs leading-5 text-amber-800">
            允许多次提交时，开启查卷会让学生在下一次作答前看到答案。
          </span>
        )}
      </span>
    </label>
  );
}
