export const PROGRAMMING_JUDGE_RULE_VERSION = "python-basic-judge-v1";

export type JudgeLanguage = "PYTHON" | "C" | "CPP";
export function judgeRule(language: JudgeLanguage = "PYTHON") {
  return language === "PYTHON"
    ? PROGRAMMING_JUDGE_RULE_VERSION
    : language === "C"
      ? "c17-judge-v1"
      : "cpp17-judge-v1";
}
export function judgeLanguage(rule: string): JudgeLanguage {
  return rule === "c17-judge-v1"
    ? "C"
    : rule === "cpp17-judge-v1"
      ? "CPP"
      : "PYTHON";
}
