"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldRequirement } from "@/components/ui/field-requirement";
import { CourseSurveyMode, CourseSurveyQuestionType } from "@prisma/client";
import { CheckCircle2, Lock } from "lucide-react";
import { useMemo, useState } from "react";

import { requestCourseSurveyApi } from "@/components/course-surveys/request";
import { cn } from "@/lib/utils";
import { COURSE_SURVEY_LIKERT_LABELS } from "@/services/course-surveys/constants";

interface Question {
  id: string;
  type: CourseSurveyQuestionType;
  prompt: string;
  required: boolean;
  sortOrder: number;
  outcomeCode: string | null;
  outcomeTitle: string | null;
}

const OPEN_QUICK_CHIPS = [
  "讲解清晰易懂",
  "案例很实用",
  "希望增加上机编程练习",
  "部分章节节奏略快",
  "作业反馈很及时",
] as const;

/** 将较长的学习目标题干按冒号与分号拆解为主句 + 要点标签，方便学生 2 秒扫读。 */
function parseGoalPrompt(prompt: string): { lead: string; skills: string[] } {
  const colonIdx = prompt.indexOf("：");
  if (colonIdx === -1) return { lead: prompt, skills: [] };
  const lead = prompt.slice(0, colonIdx).trim();
  const rest = prompt
    .slice(colonIdx + 1)
    .replace(/[。.]$/, "")
    .trim();
  const parts = rest
    .split(/[；;]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (parts.length < 2) return { lead: prompt, skills: [] };
  return { lead, skills: parts };
}

function likertSelectedClass(score: number) {
  if (score <= 2) {
    return "border-rose-300 bg-rose-50 text-rose-700 ring-2 ring-rose-500/15";
  }
  if (score === 3) {
    return "border-slate-400 bg-slate-100 text-slate-800 ring-2 ring-slate-400/15";
  }
  if (score === 4) {
    return "border-sky-700 bg-sky-50 text-sky-700 ring-2 ring-sky-600/15";
  }
  return "border-emerald-600 bg-emerald-50 text-emerald-700 ring-2 ring-emerald-500/15";
}

function formatGoalBadge(outcomeTitle: string | null): string {
  const cleaned = outcomeTitle?.trim();
  if (!cleaned) return "学习目标";
  if (cleaned.endsWith("目标") || cleaned.endsWith("收获")) return cleaned;
  return `${cleaned}收获`;
}

export function StudentSurveyForm({
  surveyId,
  mode,
  questions,
  instructions,
  description,
}: {
  surveyId: string;
  mode: CourseSurveyMode;
  questions: Question[];
  instructions?: string | null;
  description?: string | null;
}) {
  const [answers, setAnswers] = useState<Record<string, number | string>>({});
  const [pulseId, setPulseId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedAt, setSubmittedAt] = useState<Date | null>(null);

  const { goalQuestions, experienceQuestions, openQuestions } = useMemo(() => {
    const goals: Question[] = [];
    const exp: Question[] = [];
    const open: Question[] = [];
    for (const q of questions) {
      if (q.type === "OPEN_TEXT") open.push(q);
      else if (q.outcomeCode || q.outcomeTitle) goals.push(q);
      else exp.push(q);
    }
    return {
      goalQuestions: goals,
      experienceQuestions: exp,
      openQuestions: open,
    };
  }, [questions]);

  const requiredQuestions = useMemo(
    () => questions.filter((q) => q.required),
    [questions],
  );
  const answeredRequiredCount = useMemo(
    () =>
      requiredQuestions.filter((q) => {
        const val = answers[q.id];
        return val !== undefined && String(val).trim() !== "";
      }).length,
    [answers, requiredQuestions],
  );
  const progressPct =
    requiredQuestions.length > 0
      ? Math.round((answeredRequiredCount / requiredQuestions.length) * 100)
      : 100;

  const goalsDone =
    goalQuestions.length > 0 &&
    goalQuestions
      .filter((q) => q.required)
      .every((q) => answers[q.id] !== undefined);
  const expDone =
    experienceQuestions.length > 0 &&
    experienceQuestions
      .filter((q) => q.required)
      .every((q) => answers[q.id] !== undefined);

  const mergedNote = useMemo(() => {
    const rawParts = [instructions, description]
      .map((s) => s?.trim())
      .filter((s): s is string => Boolean(s));
    const unique: string[] = [];
    for (const part of rawParts) {
      if (!unique.some((u) => u.includes(part) || part.includes(u))) {
        unique.push(part);
      }
    }
    return unique.join(" ");
  }, [description, instructions]);

  function scrollToQuestion(questionId: string) {
    const el = document.getElementById(`survey-q-${questionId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setPulseId(questionId);
    window.setTimeout(() => {
      setPulseId((curr) => (curr === questionId ? null : curr));
    }, 1200);
  }

  function jumpToFirstUnanswered() {
    const next = requiredQuestions.find((q) => {
      const val = answers[q.id];
      return val === undefined || String(val).trim() === "";
    });
    if (next) scrollToQuestion(next.id);
  }

  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function appendQuickChip(questionId: string, chip: string) {
    setAnswers((prev) => {
      const current = String(prev[questionId] ?? "").trim();
      if (current.includes(chip)) return prev;
      return {
        ...prev,
        [questionId]: current ? `${current}；${chip}` : chip,
      };
    });
  }

  function requestSubmit() {
    if (busy) return;
    const firstMissing = requiredQuestions.find((question) => {
      const val = answers[question.id];
      return val === undefined || String(val).trim() === "";
    });
    if (firstMissing) {
      setError(`还有未完成的必答题（第 ${firstMissing.sortOrder} 题），已为你定位。`);
      scrollToQuestion(firstMissing.id);
      return;
    }
    setError(null);
    setConfirming(true);
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await requestCourseSurveyApi<{
        submittedAt: string;
        reused: boolean;
      }>(`/api/student/surveys/${surveyId}/responses`, {
        method: "POST",
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          answers: questions.flatMap((question) => {
            const value = answers[question.id];
            if (value === undefined || value === "") return [];
            return [
              {
                questionId: question.id,
                kind: question.type === "LIKERT_5" ? "SCALE" : "TEXT",
                value,
              },
            ];
          }),
        }),
      });
      setSubmittedAt(new Date(result.submittedAt));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "提交失败，请重试。");
    } finally {
      setConfirming(false);
      setBusy(false);
    }
  }

  if (submittedAt) {
    return (
      <div className="mx-auto max-w-[840px] rounded-2xl border border-emerald-200 bg-emerald-50/80 p-8 text-center">
        <CheckCircle2
          aria-hidden="true"
          className="mx-auto size-10 text-emerald-600"
        />
        <h2 className="mt-3 text-lg font-bold text-emerald-900">问卷已提交</h2>
        <p className="mt-1.5 text-sm text-emerald-800">
          提交时间：{submittedAt.toLocaleString("zh-CN")}。感谢你的真实反馈！
        </p>
      </div>
    );
  }

  const sections = [
    goalQuestions.length > 0
      ? { id: "survey-sec-goals", label: "一 · 学习收获", done: goalsDone }
      : null,
    experienceQuestions.length > 0
      ? {
          id: "survey-sec-exp",
          label: `${goalQuestions.length > 0 ? "二" : "一"} · 教学体验`,
          done: expDone,
        }
      : null,
    openQuestions.length > 0
      ? {
          id: "survey-sec-open",
          label: `${
            goalQuestions.length > 0 && experienceQuestions.length > 0
              ? "三"
              : goalQuestions.length > 0 || experienceQuestions.length > 0
                ? "二"
                : "一"
          } · 开放建议`,
          done: false,
        }
      : null,
  ].filter(Boolean) as Array<{ id: string; label: string; done: boolean }>;

  return (
    <form
      className="mx-auto max-w-[840px] space-y-4"
      data-validate-required=""
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        requestSubmit();
      }}
    >
      {/* 合并后的单张顶部隐私与说明卡（彻底消除重复三遍） */}
      <div className="rounded-2xl border border-slate-200/90 bg-gradient-to-br from-white to-sky-50/40 px-5 py-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <Lock aria-hidden="true" className="size-3.5" />
            {mode === "ANONYMOUS"
              ? "匿名保护 · 本问卷不计入课程成绩"
              : "实名收集 · 本问卷不计入课程成绩"}
          </span>
          <span className="text-xs text-slate-500">
            共 {questions.length} 题 · 约需 2 分钟
          </span>
        </div>
        <p className="mt-2.5 text-xs leading-5 text-slate-600">
          {mode === "ANONYMOUS"
            ? "匿名回答不保存学生标识，教师仅可查看达到小样本阈值后的班级汇总。"
            : "教学质量报告仅使用班级聚合结果，不会公开个人填写明细。"}
          {mergedNote && !mergedNote.includes("不计入课程成绩")
            ? ` ${mergedNote}`
            : ""}
        </p>
      </div>

      {/* 吸顶分段导航 + 实时填写进度 + 一键定位未答题 */}
      <div className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-[0_8px_24px_-14px_rgba(15,23,42,0.18)] backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-1.5">
          {sections.map((sec) => (
            <button
              key={sec.id}
              className={cn(
                "rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors",
                sec.done
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-700",
              )}
              onClick={() => scrollToSection(sec.id)}
              type="button"
            >
              {sec.done ? `✓ ${sec.label}` : sec.label}
            </button>
          ))}
        </div>
        <div className="flex flex-1 items-center justify-end gap-2.5">
          <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-slate-200 sm:block">
            <div
              className="h-full rounded-full bg-sky-600 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-xs font-bold text-slate-700 tabular-nums">
            {answeredRequiredCount} / {requiredQuestions.length} 必答
          </span>
          {answeredRequiredCount < requiredQuestions.length ? (
            <button
              className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100"
              onClick={jumpToFirstUnanswered}
              type="button"
            >
              定位未答题 ↓
            </button>
          ) : (
            <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              ✓ 必答已完成
            </span>
          )}
        </div>
      </div>

      {/* 一、学习目标达成自评（面向学生完全隐藏 OBJ 编号，拆解技能要点标签） */}
      {goalQuestions.length > 0 ? (
        <section
          className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
          id="survey-sec-goals"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#FAFBFD] px-5 py-3.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <span className="inline-flex size-6 items-center justify-center rounded-lg bg-sky-100 text-xs font-extrabold text-sky-700">
                一
              </span>
              学习目标达成自评
            </h3>
            <span className="text-xs text-slate-500">
              结合本学期学习收获如实评分
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {goalQuestions.map((question) => {
              const parsed = parseGoalPrompt(question.prompt);
              const val = answers[question.id];
              const isPulsing = pulseId === question.id;
              return (
                <div
                  className={cn(
                    "p-5 transition-colors duration-200",
                    isPulsing
                      ? "bg-sky-50/90 ring-2 ring-sky-400 ring-inset"
                      : val !== undefined
                        ? "bg-sky-50/15"
                        : "bg-white",
                  )}
                  data-required-group=""
                  id={`survey-q-${question.id}`}
                  key={question.id}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700 tabular-nums">
                      {String(question.sortOrder).padStart(2, "0")}
                    </span>
                    <span className="rounded-md border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                      {formatGoalBadge(question.outcomeTitle)}
                    </span>
                    <p className="text-sm font-semibold text-slate-900">
                      {parsed.lead}
                      <FieldRequirement optional={!question.required} />
                    </p>
                  </div>
                  {parsed.skills.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {parsed.skills.map((skill) => (
                        <span
                          className="rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-xs text-slate-600"
                          key={skill}
                        >
                          · {skill}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div
                    aria-label={question.prompt}
                    className="mt-3.5 grid grid-cols-5 gap-2"
                    role="radiogroup"
                  >
                    {COURSE_SURVEY_LIKERT_LABELS.map((label, index) => {
                      const score = index + 1;
                      const selected = val === score;
                      return (
                        <label
                          className={cn(
                            "flex min-h-13 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-2 text-center transition-all",
                            "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-sky-600",
                            selected
                              ? likertSelectedClass(score)
                              : "border-slate-200 bg-white text-slate-600 hover:-translate-y-0.5 hover:border-slate-300 hover:bg-slate-50",
                          )}
                          key={label}
                        >
                          <input
                            checked={selected}
                            className="sr-only"
                            name={question.id}
                            onChange={() =>
                              setAnswers((prev) => ({
                                ...prev,
                                [question.id]: score,
                              }))
                            }
                            required={question.required}
                            type="radio"
                            value={score}
                          />
                          <span className="text-sm font-extrabold tabular-nums">
                            {score}
                          </span>
                          <span className="text-[11px] font-medium">
                            {label}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 二、教学体验与支持评价（桌面端矩阵速填 + 移动端卡片） */}
      {experienceQuestions.length > 0 ? (
        <section
          className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
          id="survey-sec-exp"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#FAFBFD] px-5 py-3.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <span className="inline-flex size-6 items-center justify-center rounded-lg bg-sky-100 text-xs font-extrabold text-sky-700">
                {goalQuestions.length > 0 ? "二" : "一"}
              </span>
              教学体验与支持评价
            </h3>
            <span className="text-xs text-slate-500">
              1 非常不同意 ~ 5 非常同意
            </span>
          </div>

          {/* 桌面端专业矩阵速填表 */}
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                  <th className="w-[48%] py-2.5 pr-3 pl-5 text-left">评价项</th>
                  {COURSE_SURVEY_LIKERT_LABELS.map((label, idx) => (
                    <th className="px-1.5 py-2.5 text-center" key={label}>
                      <div className="font-bold text-slate-700">{idx + 1}</div>
                      <div className="text-[11px] font-medium text-slate-500">
                        {label}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {experienceQuestions.map((question) => {
                  const val = answers[question.id];
                  const isPulsing = pulseId === question.id;
                  return (
                    <tr
                      className={cn(
                        "transition-colors hover:bg-sky-50/40",
                        isPulsing ? "bg-sky-50/90" : "",
                      )}
                      data-required-group=""
                      id={`survey-q-${question.id}`}
                      key={question.id}
                    >
                      <td className="py-3.5 pr-3 pl-5 text-left text-[13.5px] font-medium text-slate-800">
                        <span className="mr-2 font-bold text-sky-700 tabular-nums">
                          {String(question.sortOrder).padStart(2, "0")}
                        </span>
                        {question.prompt}
                        <FieldRequirement optional={!question.required} />
                      </td>
                      {COURSE_SURVEY_LIKERT_LABELS.map((label, idx) => {
                        const score = idx + 1;
                        const selected = val === score;
                        return (
                          <td
                            className="px-1.5 py-3.5 text-center"
                            key={label}
                          >
                            <label className="inline-flex cursor-pointer items-center justify-center p-1">
                              <input
                                aria-label={`${question.prompt}：${score} ${label}`}
                                checked={selected}
                                className="sr-only"
                                name={question.id}
                                onChange={() =>
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [question.id]: score,
                                  }))
                                }
                                required={question.required}
                                type="radio"
                                value={score}
                              />
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "inline-flex size-6 items-center justify-center rounded-full border-2 transition-all",
                                  selected
                                    ? "border-sky-700 bg-sky-700 ring-4 ring-sky-600/15"
                                    : "border-slate-300 bg-white hover:border-sky-500 hover:bg-sky-50",
                                )}
                              >
                                {selected ? (
                                  <span className="size-2 rounded-full bg-white" />
                                ) : null}
                              </span>
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 移动端自适应评分按钮 */}
          <div className="divide-y divide-slate-100 sm:hidden">
            {experienceQuestions.map((question) => {
              const val = answers[question.id];
              return (
                <div
                  className="p-4"
                  data-required-group=""
                  key={`m-${question.id}`}
                >
                  <p className="text-sm font-medium text-slate-900">
                    <span className="mr-1.5 font-bold text-sky-700 tabular-nums">
                      {String(question.sortOrder).padStart(2, "0")}
                    </span>
                    {question.prompt}
                    <FieldRequirement optional={!question.required} />
                  </p>
                  <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                    {COURSE_SURVEY_LIKERT_LABELS.map((label, idx) => {
                      const score = idx + 1;
                      const selected = val === score;
                      return (
                        <button
                          className={cn(
                            "flex min-h-12 flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center transition-colors",
                            selected
                              ? likertSelectedClass(score)
                              : "border-slate-200 bg-white text-slate-600",
                          )}
                          key={label}
                          onClick={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [question.id]: score,
                            }))
                          }
                          type="button"
                        >
                          <span className="text-xs font-bold">{score}</span>
                          <span className="text-[10px]">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* 三、开放建议（带快捷输入标签） */}
      {openQuestions.length > 0 ? (
        <section
          className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
          id="survey-sec-open"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#FAFBFD] px-5 py-3.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <span className="inline-flex size-6 items-center justify-center rounded-lg bg-sky-100 text-xs font-extrabold text-sky-700">
                {goalQuestions.length > 0 && experienceQuestions.length > 0
                  ? "三"
                  : goalQuestions.length > 0 || experienceQuestions.length > 0
                    ? "二"
                    : "一"}
              </span>
              开放建议与教学反馈
            </h3>
            <span className="text-xs text-slate-500">
              可点选快捷标签快速补充，请勿填写个人身份信息
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {openQuestions.map((question) => {
              const isPulsing = pulseId === question.id;
              return (
                <div
                  className={cn(
                    "p-5 transition-colors",
                    isPulsing ? "bg-sky-50/90 ring-2 ring-sky-400 ring-inset" : "",
                  )}
                  data-required-group=""
                  id={`survey-q-${question.id}`}
                  key={question.id}
                >
                  <p className="text-sm font-semibold text-slate-900">
                    <span className="mr-2 rounded-md bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-700 tabular-nums">
                      {String(question.sortOrder).padStart(2, "0")}
                    </span>
                    {question.prompt}
                    <FieldRequirement optional={!question.required} />
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {OPEN_QUICK_CHIPS.map((chip) => (
                      <button
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
                        key={chip}
                        onClick={() => appendQuickChip(question.id, chip)}
                        type="button"
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>
                  <textarea
                    aria-label={question.prompt}
                    className="mt-2.5 min-h-24 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-600 focus:ring-2 focus:ring-sky-600/15 focus:outline-none"
                    maxLength={5000}
                    onChange={(event) =>
                      setAnswers((prev) => ({
                        ...prev,
                        [question.id]: event.target.value,
                      }))
                    }
                    placeholder="点击上方快捷标签或输入你的真实感受（请勿填写姓名、学号、手机号等个人信息）"
                    required={question.required}
                    value={(answers[question.id] as string | undefined) ?? ""}
                  />
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {error ? (
        <p
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-5 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <span className="text-xs text-slate-500">
          提交前会进行一次二次确认，提交后不可修改。
        </span>
        <button
          className="st-btn-cta inline-flex h-10 items-center justify-center rounded-xl bg-sky-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          {busy ? "提交中…" : "提交问卷"}
        </button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="确认提交问卷？"
        confirmLabel="提交问卷"
        busy={busy}
        busyLabel="提交中…"
        onCancel={() => setConfirming(false)}
        onConfirm={() => void submit()}
      >
        本问卷不计入课程成绩。每人只能提交一次，提交后不能修改。
      </ConfirmDialog>
    </form>
  );
}
