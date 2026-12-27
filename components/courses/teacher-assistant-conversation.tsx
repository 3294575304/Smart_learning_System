"use client";

import Link from "next/link";
import { ArrowUpRight, Check, Copy, Send, Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { TeacherAssistantShortcuts } from "./teacher-assistant-shortcuts";
import type { TeacherAssistantAlert } from "@/services/course-analytics/evaluation-state";
import { requestApi } from "@/components/courses/request-api";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import {
  assistantCatalog,
  type AssistantTopic,
} from "@/services/course-analytics/teacher-assistant-catalog";
import type {
  TeacherAssistantRequest,
  TeacherAssistantResult,
} from "@/services/course-analytics/teacher-assistant-schemas";
import type {
  EvaluationAssistantRequest,
  EvaluationAssistantResult,
} from "@/services/course-analytics/evaluation-assistant-schemas";

const questionLimit = 240;
const control =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus:border-sky-500 focus:outline-none";
const button =
  "inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-sm font-medium text-sky-800 transition hover:bg-sky-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-600 to-blue-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:brightness-95 disabled:opacity-50";

export function TeacherAssistantConversation({
  alerts,
  courseId,
  classroomId,
  area,
  onNavigate,
  onBusyChange,
}: {
  alerts: TeacherAssistantAlert[];
  courseId?: string;
  classroomId?: string;
  area?: AssistantTopic;
  onNavigate: () => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const questionId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const response = useRef<HTMLElement>(null);
  const thinkingRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState("");
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState("");
  const [history, setHistory] = useState<
    Array<{
      id: string;
      question: string;
      message: string;
      cards?: TeacherAssistantResult["cards"];
    }>
  >([]);
  const [reply, setReply] = useState<TeacherAssistantResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [courseChoice, setCourseChoice] = useState("");
  const [rememberedCourseId, setRememberedCourseId] = useState(courseId);
  const [classChoice, setClassChoice] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setRememberedCourseId(courseId);
  }, [courseId]);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    if (busy) {
      thinkingRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
    } else if (reply) {
      response.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [busy, reply]);

  async function plan(
    input: Pick<TeacherAssistantRequest, "text" | "topic" | "selectedCourseId">,
  ) {
    if (busy) return;
    if (!input.text.trim()) {
      setInvalid(true);
      setError("输入你想找的功能或遇到的问题。");
      field.current?.focus();
      return;
    }
    setError("");
    setInvalid(false);
    setPendingQuestion(input.text.trim());
    setBusy(true);
    setAnnouncement("正在查找合适的入口。");
    try {
      const result = await requestApi<TeacherAssistantResult>(
        "/api/teacher/assistant",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...input,
            area,
            courseId: rememberedCourseId,
            classroomId:
              rememberedCourseId === courseId ? classroomId : undefined,
            previousTopic: reply?.topic,
          }),
        },
      );
      if (!result.success) {
        setError(result.error);
        setAnnouncement("");
        return;
      }
      if (reply && question) {
        setHistory((prev) => [
          ...prev.slice(-5),
          {
            id: `${Date.now()}-${prev.length}`,
            question,
            message: reply.message,
            cards: reply.cards,
          },
        ]);
      }
      setQuestion(input.text);
      setDraft("");
      setCourseChoice("");
      setClassChoice("");
      setReply(result.data);
      const resolvedCourse =
        result.data.evaluation?.courseId ?? input.selectedCourseId;
      if (resolvedCourse) setRememberedCourseId(resolvedCourse);
      setAnnouncement(result.data.message);
    } finally {
      setBusy(false);
      setPendingQuestion("");
    }
  }

  async function continueEvaluation(input: EvaluationAssistantRequest) {
    const evaluation = reply?.evaluation;
    if (busy || !evaluation) return;
    setBusy(true);
    setError("");
    setAnnouncement("正在核对课程和教学班状态。");
    try {
      const result = await requestApi<EvaluationAssistantResult>(
        `/api/teacher/courses/${encodeURIComponent(evaluation.courseId)}/evaluation-assistant`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
      );
      if (!result.success) {
        setAnnouncement("");
        setError(result.error);
        if (result.status === 409 && reply)
          setReply({
            ...reply,
            evaluation: undefined,
            topics: reply.topic ? [reply.topic] : undefined,
          });
        return;
      }
      const state = result.data;
      if (state.status === "CONFIRMED") {
        onNavigate();
        window.location.assign(state.href);
      } else if (
        state.status === "REVIEW" ||
        state.status === "CHOOSE_CLASSROOM"
      ) {
        setReply({
          ...reply,
          message: "我找到了这个事项的下一步。",
          evaluation: { courseId: evaluation.courseId, state },
        });
        setAnnouncement("已找到下一步。");
      } else {
        setReply({
          ...reply,
          message: state.message,
          evaluation: undefined,
          cards: [
            {
              label: "查看课程教学班",
              href: `/teacher/courses/${encodeURIComponent(evaluation.courseId)}/classrooms`,
              detail: "核对教学班的关联和授课状态。",
            },
          ],
        });
        setAnnouncement(state.message);
      }
    } finally {
      setBusy(false);
    }
  }

  const state = reply?.evaluation?.state;
  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 pt-3.5 pb-4 [scrollbar-color:#cbd5e1_transparent] [scrollbar-width:thin] [&>*]:shrink-0">
        <TeacherAssistantShortcuts
          alerts={alerts}
          busy={busy}
          onNavigate={onNavigate}
          onAsk={(text) => void plan({ text })}
        />
        {history.length > 0 ? (
          <div className="space-y-3.5 pt-1 text-[13.5px] leading-6 text-slate-700">
            {history.map((turn) => (
              <div key={turn.id} className="space-y-3">
                <div className="flex justify-end">
                  <p className="ai-user-bubble max-w-[86%] rounded-2xl rounded-br-sm px-3.5 py-2 break-words text-white">
                    {turn.question}
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="ai-star-avatar mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                  >
                    ✦
                  </span>
                  <div className="min-w-0 flex-1 space-y-2.5 rounded-2xl rounded-tl-sm border border-slate-200/90 bg-slate-50/85 p-3.5">
                    <p className="text-slate-800">{turn.message}</p>
                    {turn.cards?.map((card) => (
                      <Link
                        href={card.href}
                        key={card.href}
                        onNavigate={onNavigate}
                        className="block rounded-xl border border-sky-200/90 bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50/60"
                      >
                        <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-sky-800">
                          {card.label}
                          <ArrowUpRight
                            className="size-3.5 shrink-0 text-sky-600"
                            aria-hidden="true"
                          />
                        </span>
                        <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                          {card.detail}
                        </span>
                      </Link>
                    ))}
                    <div className="flex items-center justify-end border-t border-dashed border-slate-200 pt-2">
                      <button
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                        onClick={() => {
                          void navigator.clipboard?.writeText(turn.message);
                          setCopiedId(turn.id);
                          window.setTimeout(
                            () =>
                              setCopiedId((prev) =>
                                prev === turn.id ? null : prev,
                              ),
                            1800,
                          );
                        }}
                        type="button"
                      >
                        {copiedId === turn.id ? (
                          <>
                            <Check
                              aria-hidden="true"
                              className="size-3 text-emerald-600"
                            />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy aria-hidden="true" className="size-3" />
                            复制答复
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {reply ? (
          <section
            ref={response}
            aria-label="助手回复"
            className="ai-bubble-pop scroll-mt-3 space-y-3 pt-1 text-[13.5px] leading-6 text-slate-700"
          >
            <div className="flex justify-end">
              <p className="ai-user-bubble max-w-[86%] rounded-2xl rounded-br-sm px-3.5 py-2 break-words text-white">
                {question}
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="ai-star-avatar mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
              >
                ✦
              </span>
              <div className="min-w-0 flex-1 space-y-2.5 rounded-2xl rounded-tl-sm border border-slate-200/90 bg-slate-50/85 p-3.5">
                <p className="text-slate-800">{reply.message}</p>
                {reply.cards?.map((card) => (
                  <Link
                    href={card.href}
                    key={card.href}
                    onNavigate={onNavigate}
                    className="block rounded-xl border border-sky-200/90 bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50/60"
                  >
                    <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-sky-800">
                      {card.label}
                      <ArrowUpRight
                        className="size-3.5 shrink-0 text-sky-600"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                      {card.detail}
                    </span>
                  </Link>
                ))}
                <div className="flex items-center justify-end gap-2 border-t border-dashed border-slate-200 pt-2">
                  <button
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                    onClick={() => {
                      void navigator.clipboard?.writeText(reply.message);
                      setCopiedId("latest");
                      window.setTimeout(
                        () =>
                          setCopiedId((prev) =>
                            prev === "latest" ? null : prev,
                          ),
                        1800,
                      );
                    }}
                    type="button"
                  >
                    {copiedId === "latest" ? (
                      <>
                        <Check aria-hidden="true" className="size-3 text-emerald-600" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy aria-hidden="true" className="size-3" />
                        复制答复
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
            {reply.topics?.length ? (
              <div className="flex flex-wrap gap-2">
                {reply.topics.map((topic) => (
                  <button
                    key={topic}
                    className={button}
                    disabled={busy}
                    type="button"
                    onClick={() => void plan({ text: question, topic })}
                  >
                    选择{assistantCatalog[topic].label}
                  </button>
                ))}
              </div>
            ) : null}
            {reply.courses ? (
              <div className="space-y-2">
                <label
                  htmlFor={`${questionId}-course`}
                  className="block font-medium"
                >
                  课程
                </label>
                <select
                  id={`${questionId}-course`}
                  className={control}
                  value={courseChoice}
                  disabled={busy}
                  onChange={(event) => setCourseChoice(event.target.value)}
                >
                  <option value="">选择课程</option>
                  {reply.courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.name} · {course.courseNo} · {course.term}
                    </option>
                  ))}
                </select>
                <button
                  className={button}
                  type="button"
                  disabled={busy || !courseChoice}
                  onClick={() =>
                    void plan({
                      text: question,
                      topic: reply.topic,
                      selectedCourseId: courseChoice,
                    })
                  }
                >
                  查看课程下一步
                </button>
              </div>
            ) : null}
            {state?.status === "CHOOSE_CLASSROOM" ? (
              <div className="space-y-2">
                <label
                  htmlFor={`${questionId}-classroom`}
                  className="block font-medium"
                >
                  教学班
                </label>
                <select
                  id={`${questionId}-classroom`}
                  className={control}
                  value={classChoice}
                  disabled={busy}
                  onChange={(event) => setClassChoice(event.target.value)}
                >
                  <option value="">选择教学班</option>
                  {state.classrooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                      {state.classrooms.some(
                        (other) =>
                          other.id !== room.id && other.name === room.name,
                      )
                        ? ` · 编号 ${room.id.slice(-6)}`
                        : ""}
                    </option>
                  ))}
                </select>
                <button
                  className={button}
                  type="button"
                  disabled={busy || !classChoice}
                  onClick={() =>
                    void continueEvaluation({
                      action: "select",
                      intent: state.intent,
                      classroomId: classChoice,
                    })
                  }
                >
                  查看班级下一步
                </button>
              </div>
            ) : null}
            {state?.status === "REVIEW" ? (
              <div className="space-y-2 rounded-xl border border-sky-200 bg-white p-3">
                <p className="font-semibold text-slate-900">
                  {state.courseName}
                  {state.classroom ? ` · ${state.classroom.name}` : ""}
                </p>
                {state.publicationVersion !== null ? (
                  <p className="text-xs">
                    正式成绩版本 v{state.publicationVersion}
                  </p>
                ) : null}
                <p>{state.detail}</p>
                <button
                  className={primary}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void continueEvaluation({
                      action: "confirm",
                      intent: state.intent,
                      classroomId: state.classroom?.id,
                      revision: state.revision,
                    })
                  }
                >
                  {state.label}
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </section>
        ) : null}
        {busy ? (
          <div
            ref={thinkingRef}
            className="ai-bubble-pop space-y-2.5 pt-1"
            role="status"
          >
            {pendingQuestion ? (
              <div className="flex justify-end">
                <p className="ai-user-bubble max-w-[86%] rounded-2xl rounded-br-sm px-3.5 py-2 text-[13.5px] break-words text-white">
                  {pendingQuestion}
                </p>
              </div>
            ) : null}
            <div className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="ai-star-avatar mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
              >
                ✦
              </span>
              <div className="min-w-0 flex-1 space-y-2 rounded-2xl rounded-tl-sm border border-sky-100 bg-gradient-to-b from-sky-50/60 to-white px-4 py-3">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Sparkles
                    aria-hidden="true"
                    className="size-3.5 animate-spin text-sky-600"
                  />
                  <span className="ai-shimmer-text">
                    正在结合当前课程与教务状态为您查找入口…
                  </span>
                </div>
                <div className="space-y-1.5 pt-0.5">
                  <div className="ai-shimmer-bar h-1.5 w-[88%] rounded-full" />
                  <div className="ai-shimmer-bar h-1.5 w-[64%] rounded-full" />
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
      <div role="status" className="sr-only">
        {announcement}
      </div>
      <form
        className="shrink-0 border-t border-slate-100 bg-white px-3.5 pt-2.5 pb-2"
        onSubmit={(event) => {
          event.preventDefault();
          void plan({ text: draft });
        }}
      >
        {error ? (
          <p
            id={`${questionId}-error`}
            className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-800"
            role="alert"
          >
            {error}
          </p>
        ) : null}
        <label className="sr-only" htmlFor={questionId}>
          你想做什么？
        </label>
        <div className="flex items-end gap-2 rounded-2xl border-[1.5px] border-slate-300/90 bg-slate-50/80 px-3 py-1.5 transition-all duration-150 focus-within:border-sky-500 focus-within:bg-white focus-within:ring-4 focus-within:ring-sky-500/12">
          <textarea
            ref={field}
            id={questionId}
            name="question"
            className="block min-w-0 flex-1 resize-none bg-transparent text-[13.5px] text-slate-900 placeholder:text-slate-400"
            data-teacher-assistant-input
            rows={5}
            maxLength={questionLimit}
            value={draft}
            disabled={busy}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${questionId}-error` : undefined}
            placeholder="输入问题或找页面…（Enter 发送）"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (draft.trim() && !busy) void plan({ text: draft });
                return;
              }
              completePlaceholderExampleOnTab(event, (example) => {
                setDraft(example);
                setInvalid(false);
                setError("");
              });
            }}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
              setError("");
            }}
          />
          <button
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-all duration-200 disabled:opacity-60 ${
              draft.trim() && !busy
                ? "ai-send-btn-ready scale-[1.02] text-white hover:brightness-105 active:scale-95"
                : "bg-slate-200 text-slate-500 hover:bg-slate-300/80"
            }`}
            disabled={busy}
            type="submit"
          >
            <Send className="size-3.5" aria-hidden="true" />
            <span>{busy ? "查找中" : "发送问题"}</span>
          </button>
        </div>
        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
          <span>Enter 发送 · Shift+Enter 换行 · Alt+A 唤起</span>
          <span className="tabular-nums">
            {draft.length} / {questionLimit}
          </span>
        </div>
      </form>
    </div>
  );
}
