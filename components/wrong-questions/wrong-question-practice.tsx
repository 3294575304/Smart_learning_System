"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { GradingStatus, QuestionType } from "@prisma/client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  createEmptyQuestionAnswer,
  QuestionAnswerInput,
  type QuestionAnswerState,
} from "@/components/assignments/question-answer-input";
import { MasteryToggleButton } from "@/components/wrong-questions/mastery-toggle-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { publishStudentAiQuestionContext } from "@/components/student-assistant/assistant-events";
import { questionTypeLabel } from "@/components/recommendations/recommendation-presenters";
import { practiceWrongQuestionRequest } from "@/lib/api/wrong-questions";
import {
  wrongQuestionPracticeSchema,
  type WrongQuestionPracticeInput,
} from "@/services/wrong-questions/schemas";
import type {
  WrongQuestionDetail,
  WrongQuestionPracticeResult,
} from "@/services/wrong-questions/types";

function practiceInput(
  answer: QuestionAnswerState,
): WrongQuestionPracticeInput {
  if (answer.kind === "BOOLEAN") {
    if (answer.value === null) {
      return { answer: { kind: "TEXT", value: "" } };
    }
    return { answer: { kind: answer.kind, value: answer.value } };
  }
  if (answer.kind === "CODE") {
    return { answer: { kind: "TEXT", value: answer.value } };
  }
  return { answer };
}

const emptyQueue: string[] = [];
export function WrongQuestionPractice({
  question,
  studentId,
  queue = emptyQueue,
  run = "single",
  batch = false,
  returnTo = "/student/wrong-questions",
}: {
  studentId?: string;
  queue?: string[];
  run?: string;
  batch?: boolean;
  returnTo?: string;
  question: WrongQuestionDetail;
}) {
  const answerableQuestion = {
    id: question.questionId,
    type: question.type,
    options: question.options,
  };
  const [answer, setAnswer] = useState<QuestionAnswerState>(() =>
    createEmptyQuestionAnswer(answerableQuestion),
  );
  const [result, setResult] = useState<WrongQuestionPracticeResult | null>(
    null,
  );

  useEffect(() => {
    publishStudentAiQuestionContext({
      id: question.id,
      source: "wrong-question",
      courseId: question.course?.id,
      conceptName: question.knowledgePoints[0]?.name,
      questionTypeLabel: questionTypeLabel(question.type),
      title: question.title,
      content: question.content,
      options: question.options.map((opt) => ({
        label: opt.label,
        content: opt.content,
      })),
      isSubmitted: true,
      recentWrongAnswer: question.recentWrongAnswer || undefined,
    });
    return () => {
      publishStudentAiQuestionContext(null);
    };
  }, [
    question.id,
    question.course?.id,
    question.knowledgePoints,
    question.type,
    question.title,
    question.content,
    question.options,
    question.recentWrongAnswer,
  ]);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<
    z.input<typeof wrongQuestionPracticeSchema>,
    unknown,
    z.output<typeof wrongQuestionPracticeSchema>
  >({
    resolver: zodResolver(wrongQuestionPracticeSchema),
    defaultValues: practiceInput(createEmptyQuestionAnswer(answerableQuestion)),
  });

  const storageKey = "review-draft:" + studentId + ":" + question.id;
  const [full, setFull] = useState<string[] | null>(null);
  const [warning, setWarning] = useState("");
  const [pendingLink, setPendingLink] = useState<HTMLAnchorElement | null>(
    null,
  );
  const approvedLink = useRef<HTMLAnchorElement | null>(null);
  const [saved, setSaved] = useState(false);
  const [completed, setCompleted] = useState<string[]>([]);
  const ids = batch && !full ? emptyQueue : (full ?? queue);
  const index = ids.indexOf(question.id);
  const step = (id: string) =>
    "/student/wrong-questions/" +
    encodeURIComponent(id) +
    "?" +
    new URLSearchParams({
      mode: "retry",
      run,
      queue: queue.join(","),
      returnTo,
      ...(batch ? { batch: "1" } : {}),
    });
  const { reset } = form;
  useEffect(() => {
    if (!studentId) return;
    try {
      const savedQueue = batch
        ? JSON.parse(
            sessionStorage.getItem("review-queue:" + studentId + ":" + run) ??
              "null",
          )
        : null;
      const valid =
        batch &&
        Array.isArray(savedQueue) &&
        savedQueue.every(
          (id) => typeof id === "string" && /^c[a-z0-9]{8,50}$/i.test(id),
        ) &&
        savedQueue.includes(question.id);
      if (valid) setFull(savedQueue);
      if (batch && !valid) setWarning("本次队列已失效，请返回错题本重新选择。");
      const list: string[] = valid ? savedQueue : queue;
      setCompleted(
        list.filter(
          (id) =>
            sessionStorage.getItem(
              "review-done:" + run + ":" + studentId + ":" + id,
            ) === "1",
        ),
      );
      const draft = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      if (
        draft &&
        draft.kind === answer.kind &&
        (draft.kind === "CHOICE"
          ? Array.isArray(draft.optionIds) &&
            draft.optionIds.every((id: unknown) =>
              question.options.some((o) => o.id === id),
            )
          : draft.kind === "BOOLEAN"
            ? typeof draft.value === "boolean"
            : typeof draft.value === "string")
      ) {
        setAnswer(draft);
        reset(practiceInput(draft));
        setSaved(true);
      }
    } catch {
      setWarning("无法恢复本标签页的作答，请检查浏览器存储设置。");
    }
  }, [
    run,
    storageKey,
    studentId,
    question.id,
    question.options,
    answer.kind,
    reset,
    batch,
    queue,
  ]);
  useEffect(() => {
    if (!warning || !form.formState.isDirty || result) return;
    function protect(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function confirmLeave(event: MouseEvent) {
      if (
        !(event.target instanceof Element) ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = event.target.closest("a");
      if (
        !link?.href ||
        link === approvedLink.current ||
        link.hasAttribute("download") ||
        link.target === "_blank"
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setPendingLink(link);
    }
    window.addEventListener("beforeunload", protect);
    document.addEventListener("click", confirmLeave, true);
    return () => {
      window.removeEventListener("beforeunload", protect);
      document.removeEventListener("click", confirmLeave, true);
    };
  }, [warning, form.formState.isDirty, result]);
  if (question.type === QuestionType.PYTHON_PROGRAMMING) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        Python
        错题需要回到原作业，通过公开样例运行或正式提交重新判题；这里不会把代码当作普通文本答案评分。
      </div>
    );
  }

  async function submit(input: WrongQuestionPracticeInput) {
    setServerError(null);
    setResult(null);
    const response = await practiceWrongQuestionRequest(question.id, input);
    if (!response.success) {
      setServerError(response.error);
      return;
    }
    setResult(response.data);
    setSaved(false);
    setCompleted((prev) => [...new Set([...prev, question.id])]);
    try {
      sessionStorage.removeItem(storageKey);
      sessionStorage.setItem(
        "review-done:" + run + ":" + studentId + ":" + question.id,
        "1",
      );
    } catch {
      setWarning("已判分，浏览器未能更新暂存状态。");
    }
  }

  return (
    <section className="rounded-xl border bg-white p-5 sm:p-6">
      <div>
        <h2 className="text-lg font-semibold">重新练习</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          答案由服务端判定；本次练习不会创建新的作业或推荐记录。
        </p>
      </div>

      <form className="mt-5 space-y-4" onSubmit={form.handleSubmit(submit)}>
        <QuestionAnswerInput
          answer={answer}
          disabled={form.formState.isSubmitting}
          onChange={(nextAnswer) => {
            setAnswer(nextAnswer);
            setResult(null);
            setCompleted((prev) => prev.filter((id) => id !== question.id));
            try {
              sessionStorage.setItem(storageKey, JSON.stringify(nextAnswer));
              sessionStorage.removeItem(
                "review-done:" + run + ":" + studentId + ":" + question.id,
              );
              setSaved(true);
            } catch {
              setSaved(false);
              setWarning("答案无法暂存，请提交后再切题。");
            }
            form.setValue("answer", practiceInput(nextAnswer).answer, {
              shouldDirty: true,
              shouldValidate: true,
            });
          }}
          question={answerableQuestion}
        />
        {form.formState.errors.answer ? (
          <p className="text-sm text-red-700" role="alert">
            请完成当前题目后再提交。
          </p>
        ) : null}
        {serverError ? (
          <p className="text-sm text-red-700" role="alert">
            {serverError}
          </p>
        ) : null}
        {warning && <p role="alert">{warning}</p>}
        {saved && (
          <p role="status" className="study-meta">
            草稿已暂存于本标签页
          </p>
        )}
        {ids.length > 1 && completed.length === ids.length && (
          <p role="status" className="text-emerald-700">
            本组 {ids.length} 题已全部提交。
          </p>
        )}
        <div className="study-actions">
          {index >= 0 && ids.length > 1 && (
            <span className="mr-auto text-sm">
              第 {index + 1}/{ids.length} 题 · 已提交 {completed.length} 题
            </span>
          )}
          {index > 0 && !form.formState.isSubmitting && (
            <Link className="study-btn" href={step(ids[index - 1])}>
              上一题
            </Link>
          )}
          <button
            className="study-btn main"
            disabled={form.formState.isSubmitting}
            type="submit"
          >
            {form.formState.isSubmitting ? "正在判分..." : "提交练习"}
          </button>
          {index >= 0 && ids.length > 1 && !form.formState.isSubmitting && (
            <Link
              className="study-btn"
              href={ids[index + 1] ? step(ids[index + 1]) : returnTo}
            >
              {ids[index + 1]
                ? "下一题"
                : completed.length === ids.length
                  ? "完成巩固"
                  : "退出巩固"}
            </Link>
          )}
        </div>
      </form>

      <ConfirmDialog
        open={pendingLink !== null}
        title="答案未暂存，仍要离开吗？"
        tone="warning"
        confirmLabel="仍要离开"
        cancelLabel="继续作答"
        busy={false}
        onCancel={() => setPendingLink(null)}
        onConfirm={() => {
          setPendingLink(null);
          if (!pendingLink?.isConnected) return;
          // 让原链接继续处理路由和返回位置，只放行这一次点击。
          approvedLink.current = pendingLink;
          try {
            pendingLink.click();
          } finally {
            approvedLink.current = null;
          }
        }}
      >
        离开后可能丢失本题的作答。可以返回并先提交练习。
      </ConfirmDialog>
      {result ? (
        <div
          className={
            result.isCorrect === true
              ? "mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4"
              : result.gradingStatus === GradingStatus.MANUAL_REVIEW_REQUIRED
                ? "mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4"
                : "mt-5 rounded-lg border border-red-200 bg-red-50 p-4"
          }
          role="status"
        >
          <p className="font-medium">
            {result.isCorrect === true
              ? "回答正确"
              : result.gradingStatus === GradingStatus.MANUAL_REVIEW_REQUIRED
                ? "简答题无法自动判分"
                : "回答错误"}
          </p>
          <dl className="mt-3 grid gap-3 text-sm md:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">本次答案</dt>
              <dd className="mt-1 whitespace-pre-wrap">
                {result.studentAnswer}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">正确 / 参考答案</dt>
              <dd className="mt-1 whitespace-pre-wrap">
                {result.correctAnswer}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-sm whitespace-pre-wrap">
            解析：{result.explanation}
          </p>
          {result.canMarkMastered && !question.isMastered ? (
            <div className="mt-4">
              <MasteryToggleButton
                initialIsMastered={question.isMastered}
                wrongQuestionId={question.id}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
