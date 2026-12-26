"use client";
import { QuestionText } from "@/components/assignments/question-text";
import { PracticeHistoryQuestion } from "./practice-history-question";
import { PracticeChoiceReview } from "./practice-choice-review";
import { StudentBackLink } from "@/components/dashboard/student-back-link";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

import { studentScoreLabel } from "@/services/recommendations/scoring";
import { FavoriteButton } from "@/components/question-favorites/favorite-button";
import { requestApi } from "@/components/courses/request-api";
import { recommendationDetailApiPath } from "@/lib/api/recommendations";
import { zodResolver } from "@hookform/resolvers/zod";
import { QuestionType, RecommendationStatus } from "@prisma/client";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  QuestionAnswerInput,
  type QuestionAnswerState,
} from "@/components/assignments/question-answer-input";
import { ProgrammingAttemptStatus } from "@/components/assignments/programming-attempt-status";
import { PythonCodeEditor } from "@/components/programming/code-editor";
import { ProgrammingStatement } from "@/components/programming/programming-statement";
import {
  AnswerQuestionHeading,
  ProgrammingAnswerLayout,
} from "@/components/assignments/student-answer-workspace";
import { questionTypeLabel } from "@/components/recommendations/recommendation-presenters";
import { publishStudentAiQuestionContext } from "@/components/student-assistant/assistant-events";
import {
  submitRecommendationPracticeRequest,
  submitRecommendationProgrammingRequest,
} from "@/lib/api/recommendations";
import {
  type RecommendationPracticeAnswerInput,
  type RecommendationPracticeSubmitData,
} from "@/services/recommendations/schemas";
import type {
  RecommendationDetailView,
  RecommendationPracticeResultView,
} from "@/services/recommendations/types";

interface Props {
  recommendation: RecommendationDetailView;
  embedded?: boolean;
  onCompleted?: (id: string) => void;
  onProgrammingQueued?: (
    id: string,
    attempt: NonNullable<RecommendationDetailView["programmingAttempt"]>,
  ) => void;
  onDraftChange?: (id: string, answer: QuestionAnswerState) => void;
  initialAnswer?: QuestionAnswerState;
  batchBusy?: boolean;
  onSubmissionStateChange?: (id: string, pending: boolean) => void;
}

const clientPracticeFormSchema = z.object({
  answer: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("CHOICE"),
      optionIds: z.array(z.string()).min(1, "请至少选择一个选项"),
    }),
    z.object({ kind: z.literal("BOOLEAN"), value: z.boolean() }),
    z.object({
      kind: z.literal("TEXT"),
      value: z.string().max(10000, "答案不能超过 10000 个字符"),
    }),
  ]),
});

type ClientPracticeFormData = z.output<typeof clientPracticeFormSchema>;

function withQuestionId(
  questionId: string,
  answer: QuestionAnswerState,
): RecommendationPracticeAnswerInput {
  if (answer.kind === "CHOICE") {
    return { questionId, kind: answer.kind, optionIds: answer.optionIds };
  }
  if (answer.kind === "BOOLEAN") {
    if (answer.value === null) {
      throw new Error("布尔题尚未作答");
    }
    return { questionId, kind: answer.kind, value: answer.value };
  }
  if (answer.kind === "CODE") {
    throw new Error("推荐练习暂不直接执行编程题，请进入原作业完成判题");
  }
  return { questionId, kind: answer.kind, value: answer.value };
}

function PracticeResult({
  result,
  recommendation,
}: {
  result: RecommendationPracticeResultView;
  recommendation: RecommendationDetailView;
}) {
  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
        <p className="font-medium text-emerald-900">推荐练习已完成</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-emerald-700">正确题数</dt>
            <dd className="mt-1 text-lg font-semibold">
              {result.correctCount} / {result.totalCount}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-700">本题得分率</dt>
            <dd className="mt-1 text-lg font-semibold">
              {result.percentage === null
                ? "缺少完整成绩"
                : `${result.percentage}%`}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-700">本题成绩（百分制）</dt>
            <dd className="mt-1 text-lg font-semibold">
              {studentScoreLabel(result.score, result.maxScore)}
            </dd>
          </div>
          <div>
            <dt className="text-emerald-700">完成时间</dt>
            <dd className="mt-1">
              {new Date(result.completedAt).toLocaleString("zh-CN")}
            </dd>
          </div>
        </dl>
      </div>

      {result.answers.map((answer) => (
        <article
          className="rounded-xl border bg-white p-5"
          key={answer.questionId}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="font-semibold">{answer.title}</h2>
            <span
              className={
                answer.isCorrect
                  ? "rounded-full bg-emerald-100 px-3 py-1 text-xs text-emerald-800"
                  : "rounded-full bg-red-100 px-3 py-1 text-xs text-red-800"
              }
            >
              {answer.isCorrect ? "回答正确" : "回答错误"} · {answer.score}/
              {answer.maxScore}
            </span>
          </div>
          <div className="mt-3 space-y-3">
            <QuestionText text={recommendation.content} />
            {recommendation.options.length > 0 && (
              <PracticeChoiceReview
                options={recommendation.options}
                feedback={answer.choiceFeedback}
              />
            )}
          </div>
          <dl className="mt-4 grid gap-3 text-sm md:grid-cols-2">
            <div className="rounded-md bg-sky-50/70 p-3">
              <dt className="text-gray-500">你的答案</dt>
              <dd className="mt-1 whitespace-pre-wrap">
                {answer.studentAnswer}
              </dd>
            </div>
            <div className="rounded-md bg-sky-50/70 p-3">
              <dt className="text-gray-500">正确答案</dt>
              <dd className="mt-1 whitespace-pre-wrap">
                {answer.correctAnswer}
              </dd>
            </div>
          </dl>
          <div className="mt-4 rounded-md border-l-4 border-blue-300 bg-blue-50 p-3 text-sm">
            <p className="font-medium">答案解析</p>
            <QuestionText text={answer.explanation} />
          </div>
          <div className="mt-3 rounded-md border-l-4 border-amber-300 bg-amber-50 p-3 text-sm">
            <p className="font-medium">推荐理由</p>
            <p className="mt-1 whitespace-pre-wrap">
              {answer.recommendationReason}
            </p>
          </div>
        </article>
      ))}
    </section>
  );
}

export function RecommendationPractice({
  recommendation,
  embedded,
  onCompleted,
  onProgrammingQueued,
  onDraftChange,
  initialAnswer,
  batchBusy,
  onSubmissionStateChange,
}: Props) {
  const question = {
    id: recommendation.questionId,
    type: recommendation.type,
    options: recommendation.options,
  };
  const [result, setResult] = useState<RecommendationPracticeResultView | null>(
    recommendation.practiceResult,
  );
  const [serverError, setServerError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => globalThis.crypto.randomUUID());
  const [programmingAttemptId, setProgrammingAttemptId] = useState(
    recommendation.programmingAttempt?.id ?? null,
  );
  const [code, setCode] = useState(
    recommendation.programmingAttempt && recommendation.savedAnswer != null
      ? recommendation.savedAnswer
      : initialAnswer?.kind === "CODE"
        ? initialAnswer.value
        : (recommendation.starterCode ?? ""),
  );
  const [programmingPending, setProgrammingPending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const form = useForm<
    z.input<typeof clientPracticeFormSchema>,
    unknown,
    ClientPracticeFormData
  >({
    resolver: zodResolver(clientPracticeFormSchema),
    mode: "onChange",
    defaultValues:
      !initialAnswer &&
      (recommendation.type === "FILL_BLANK" ||
        recommendation.type === "SHORT_ANSWER")
        ? { answer: { kind: "TEXT", value: "" } }
        : initialAnswer &&
            initialAnswer.kind !== "CODE" &&
            !(initialAnswer.kind === "BOOLEAN" && initialAnswer.value === null)
          ? { answer: initialAnswer as ClientPracticeFormData["answer"] }
          : undefined,
  });
  useEffect(() => {
    if (
      recommendation.type === "PYTHON_PROGRAMMING" &&
      !recommendation.programmingAttempt &&
      !initialAnswer &&
      recommendation.starterCode
    ) {
      onDraftChange?.(recommendation.id, {
        kind: "CODE",
        value: recommendation.starterCode,
      });
    }
  }, [
    recommendation.id,
    recommendation.type,
    recommendation.starterCode,
    recommendation.programmingAttempt,
    initialAnswer,
    onDraftChange,
  ]);
  const submitting = form.formState.isSubmitting || programmingPending;
  useEffect(() => {
    onSubmissionStateChange?.(recommendation.id, submitting);
    return () => onSubmissionStateChange?.(recommendation.id, false);
  }, [onSubmissionStateChange, recommendation.id, submitting]);

  useEffect(() => {
    const isDone = Boolean(
      result ||
      recommendation.practiceResult ||
      recommendation.status === RecommendationStatus.COMPLETED,
    );
    publishStudentAiQuestionContext({
      id: recommendation.id,
      source: "practice",
      conceptName: recommendation.knowledgePoints[0]?.name,
      questionTypeLabel: questionTypeLabel(recommendation.type),
      title: recommendation.title,
      content: recommendation.content,
      options: recommendation.options.map((opt) => ({
        label: opt.label,
        content: opt.content,
      })),
      isSubmitted: isDone,
    });
    return () => {
      publishStudentAiQuestionContext(null);
    };
  }, [
    recommendation.id,
    recommendation.title,
    recommendation.content,
    recommendation.type,
    recommendation.knowledgePoints,
    recommendation.options,
    recommendation.status,
    recommendation.practiceResult,
    result,
  ]);
  const watchedAnswer =
    form.watch("answer") ??
    (recommendation.type === QuestionType.SINGLE_CHOICE ||
    recommendation.type === QuestionType.MULTIPLE_CHOICE
      ? { kind: "CHOICE" as const, optionIds: [] }
      : recommendation.type === QuestionType.TRUE_FALSE
        ? { kind: "BOOLEAN" as const, value: null }
        : { kind: "TEXT" as const, value: "" });

  async function submit(input: ClientPracticeFormData) {
    setServerError(null);
    const payload: RecommendationPracticeSubmitData = {
      idempotencyKey,
      answers: [withQuestionId(recommendation.questionId, input.answer)],
    };
    const response = await submitRecommendationPracticeRequest(
      recommendation.id,
      payload,
    );
    if (!response.success) {
      setServerError(
        response.status === 409
          ? "练习状态已变化或已完成，请刷新页面查看最新结果。"
          : response.error,
      );
      return;
    }
    setResult(response.data);
    onCompleted?.(recommendation.id);
  }

  async function submitProgramming() {
    if (!code.trim() || programmingPending) return;
    setProgrammingPending(true);
    setServerError(null);
    const response = await submitRecommendationProgrammingRequest(
      recommendation.id,
      { sourceCode: code, idempotencyKey },
    );
    setProgrammingPending(false);
    if (!response.success) {
      setServerError(response.error);
      return;
    }
    setProgrammingAttemptId(response.data.attemptId);
    onProgrammingQueued?.(recommendation.id, {
      id: response.data.attemptId,
      status: response.data.status,
      progress: 0,
    });
  }

  const favorite = (
    <FavoriteButton
      questionId={recommendation.questionId}
      source={{ kind: "RECOMMENDATION", id: recommendation.id }}
    />
  );
  const questionClass = embedded
    ? "min-w-0"
    : "min-w-0 rounded-xl border bg-white p-4 sm:p-6";
  const embeddedHeading = (
    <AnswerQuestionHeading
      title={recommendation.title}
      type={questionTypeLabel(recommendation.type)}
      points={recommendation.assignedPoints}
      detail={
        recommendation.knowledgePoints.length > 0 && (
          <span className="[overflow-wrap:anywhere]">
            知识点 ·{" "}
            {recommendation.knowledgePoints
              .map((point) => point.name)
              .join("、")}
          </span>
        )
      }
      actions={favorite}
    />
  );
  const codeEditor = (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-3">
      <PythonCodeEditor
        language={recommendation.language}
        fillHeight
        disabled={programmingPending || Boolean(programmingAttemptId)}
        muteWhenDisabled={false}
        onChange={(next) => {
          setCode(next);
          onDraftChange?.(recommendation.id, {
            kind: "CODE",
            value: next,
          });
        }}
        value={code}
        toolbar={
          !programmingAttemptId ? (
            <button
              className="inline-flex h-9 items-center rounded-md bg-sky-500 px-3 text-xs font-semibold text-slate-900 hover:bg-sky-400 disabled:opacity-50"
              disabled={programmingPending || batchBusy || !code.trim()}
              onClick={() => void submitProgramming()}
              type="button"
            >
              {programmingPending ? "正在提交判题…" : "提交本题判题"}
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-300">
              已提交 · 只读
            </span>
          )
        }
      />
    </div>
  );
  return (
    <section className="min-w-0 space-y-6" aria-busy={batchBusy}>
      {!embedded && (
        <header className="min-w-0">
          <StudentBackLink
            href={`/student/recommendations/${recommendation.id}`}
          >
            返回推荐详情
          </StudentBackLink>
          <h1 className="mt-2 text-2xl font-semibold break-words">推荐练习</h1>
          <p className="mt-2 text-sm text-gray-600">
            作答结果由服务端判分，并同步更新错题与知识掌握度。
          </p>
        </header>
      )}

      {!embedded && recommendation.type !== QuestionType.PYTHON_PROGRAMMING && (
        <div className="flex justify-end">{favorite}</div>
      )}
      {result ? (
        recommendation.type === QuestionType.PYTHON_PROGRAMMING ? (
          <PracticeHistoryQuestion
            embedded={embedded}
            item={{
              ...recommendation,
              status: RecommendationStatus.COMPLETED,
              practiceResult: result,
              savedAnswer: code,
              programmingAttempt: programmingAttemptId
                ? {
                    id: programmingAttemptId,
                    status: "SUCCEEDED",
                    progress: 100,
                  }
                : recommendation.programmingAttempt,
            }}
          />
        ) : (
          <PracticeResult result={result} recommendation={recommendation} />
        )
      ) : recommendation.status === RecommendationStatus.COMPLETED ? (
        <div
          className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"
          role="status"
        >
          该推荐已完成，但历史记录没有可展示的答案明细；为避免重复更新掌握度，不能再次提交。
        </div>
      ) : recommendation.type === QuestionType.PYTHON_PROGRAMMING ? (
        <div className="space-y-5">
          <article className={questionClass}>
            {embeddedHeading}
            <ProgrammingAnswerLayout
              prompt={
                <ProgrammingStatement
                  text={recommendation.content}
                  samples={recommendation.programmingSamples}
                />
              }
            >
              {codeEditor}
            </ProgrammingAnswerLayout>
          </article>
          {programmingAttemptId ? (
            <ProgrammingAttemptStatus
              assignmentQuestionId={recommendation.questionId}
              attemptId={programmingAttemptId}
              displayMaxScore={recommendation.assignedPoints}
              onComplete={() => {
                void requestApi<RecommendationDetailView>(
                  recommendationDetailApiPath(recommendation.id),
                  { method: "GET" },
                ).then((response) => {
                  if (
                    response.success &&
                    response.data.status === "COMPLETED"
                  ) {
                    setResult(response.data.practiceResult);
                    onCompleted?.(recommendation.id);
                  }
                });
              }}
            />
          ) : null}
          {serverError ? (
            <p className="text-sm text-red-700" role="alert">
              {serverError}
            </p>
          ) : null}
          <p className="text-sm text-gray-500">
            隐藏用例异步执行；系统故障不会记为零分，完成后刷新可查看结果。
          </p>
        </div>
      ) : (
        <form
          className="min-w-0 space-y-5"
          onSubmit={form.handleSubmit(() => setConfirming(true))}
        >
          <article className={questionClass}>
            {embedded ? (
              embeddedHeading
            ) : (
              <div className="flex min-w-0 items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold [overflow-wrap:anywhere]">
                    {recommendation.title}
                  </h2>
                  <p className="mt-2 text-sm text-gray-500">
                    {questionTypeLabel(recommendation.type)}
                  </p>
                </div>
                <span className="w-fit shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-700">
                  进行中
                </span>
              </div>
            )}
            <div className="border-line-soft mt-4 min-w-0 border-t pt-5">
              <QuestionText text={recommendation.content} />
            </div>
            <QuestionAnswerInput
              answer={watchedAnswer}
              disabled={form.formState.isSubmitting}
              onChange={(answer) => {
                onDraftChange?.(recommendation.id, answer);
                if (answer.kind === "BOOLEAN") {
                  if (answer.value === null) return;
                  form.setValue(
                    "answer",
                    { kind: answer.kind, value: answer.value },
                    { shouldDirty: true, shouldValidate: true },
                  );
                  return;
                }
                if (answer.kind === "CODE") return;
                form.setValue("answer", answer, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
              question={question}
            />
          </article>

          {form.formState.isSubmitted && !form.formState.isValid ? (
            <p className="text-sm text-red-700" role="alert">
              请完成当前题目后再提交。
            </p>
          ) : null}
          {serverError ? (
            <p className="text-sm text-red-700" role="alert">
              {serverError}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <span className="text-xs text-slate-400">
              {embedded
                ? "可先提交本题即时查看解析，或全部作答后在右下角统一提交整卷"
                : "提交后将立即判分并展示解析"}
            </span>
            <button
              className="inline-flex h-9 items-center justify-center rounded-xl border border-sky-300 bg-sky-50/90 px-4 text-xs font-semibold text-sky-800 shadow-xs transition hover:border-sky-400 hover:bg-sky-100 disabled:opacity-50"
              disabled={form.formState.isSubmitting}
              type="submit"
            >
              {form.formState.isSubmitting
                ? "正在提交并判分…"
                : embedded
                  ? "提交本题并看解析"
                  : "提交当前题"}
            </button>
          </div>
          <ConfirmDialog
            open={confirming}
            title="确认提交当前题目？"
            confirmLabel="提交本题"
            cancelLabel="继续作答"
            busy={submitting || Boolean(batchBusy)}
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              setConfirming(false);
              void form.handleSubmit(submit)();
            }}
          >
            空白文字答案记 0 分。提交后会更新学习记录，答案不可修改。
          </ConfirmDialog>
        </form>
      )}
    </section>
  );
}
