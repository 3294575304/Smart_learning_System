"use client";

export const OPEN_STUDENT_AI_EVENT = "zhixue:open-student-ai-assistant";
export const STUDENT_AI_CONTEXT_EVENT = "zhixue:student-ai-context-change";

export interface OpenStudentAiDetail {
  courseId?: string;
  prompt?: string;
  expand?: boolean;
}

export interface StudentAiQuestionContext {
  id: string;
  source: "practice" | "wrong-question";
  courseId?: string;
  conceptName?: string;
  questionTypeLabel?: string;
  title: string;
  content: string;
  options?: Array<{ label: string; content: string }>;
  isSubmitted?: boolean;
  recentWrongAnswer?: string;
}

let currentQuestionContext: StudentAiQuestionContext | null = null;

export function openStudentAiAssistant(detail: OpenStudentAiDetail = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<OpenStudentAiDetail>(OPEN_STUDENT_AI_EVENT, { detail }),
  );
}

export function getStudentAiQuestionContext(): StudentAiQuestionContext | null {
  return currentQuestionContext;
}

export function publishStudentAiQuestionContext(
  ctx: StudentAiQuestionContext | null,
) {
  currentQuestionContext = ctx;
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<StudentAiQuestionContext | null>(STUDENT_AI_CONTEXT_EVENT, {
      detail: ctx,
    }),
  );
}

export function subscribeStudentAiQuestionContext(
  listener: (ctx: StudentAiQuestionContext | null) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    listener((event as CustomEvent<StudentAiQuestionContext | null>).detail);
  };
  window.addEventListener(STUDENT_AI_CONTEXT_EVENT, handler);
  return () => window.removeEventListener(STUDENT_AI_CONTEXT_EVENT, handler);
}
