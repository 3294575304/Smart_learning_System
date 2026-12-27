"use client";

import {
  ArrowRight,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Check,
  Clock,
  Copy,
  History,
  Maximize2,
  Minimize2,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import {
  StarlightOrbitRing,
  TeacherAssistantMascot,
} from "@/components/courses/teacher-assistant-mascot";
import mascotStyles from "@/components/courses/teacher-assistant-mascot.module.css";
import { useAssistantPosition } from "@/components/courses/use-assistant-position";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import { requestLearningAnswer } from "@/components/recommendations/learning-assistant-request";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { studentTaskDate } from "@/services/dashboard/student-task-overview";
import type {
  LearningAssistantReply,
  LearningConversationDetail,
  LearningConversationSummary,
} from "@/services/learning-assistant/schemas";
import type { StudyAssistantReply } from "@/services/student-assistant/rules";
import { AiRichMessage } from "./ai-rich-message";
import {
  getStudentAiQuestionContext,
  OPEN_STUDENT_AI_EVENT,
  subscribeStudentAiQuestionContext,
  type OpenStudentAiDetail,
  type StudentAiQuestionContext,
} from "./assistant-events";
import {
  useStudentAssistantSession,
  type StudentAssistantCourseOption,
} from "./use-availability";

const PAGE_LABELS: Record<string, string> = {
  "/student": "学习主页",
  "/student/courses": "我的课程",
  "/student/tasks": "学习任务",
  "/student/assignments": "作业列表",
  "/student/exams": "考试列表",
  "/student/attendance": "课堂考勤",
  "/student/surveys": "课程问卷",
  "/student/recommendations": "自主练习",
  "/student/wrong-questions": "我的题库",
  "/student/course-grades": "课程总评",
  "/student/analytics": "学习分析",
};

function pageLabelFor(pathname: string): string {
  if (/^\/student\/courses\/[^/]+\/knowledge-graph/u.test(pathname)) {
    return "知识图谱";
  }
  if (/^\/student\/courses\/[^/]+\/learning-center/u.test(pathname)) {
    return "课程学习中心";
  }
  if (/^\/student\/submissions\/[^/]+/u.test(pathname)) {
    return "作业答卷";
  }
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  const matched = Object.entries(PAGE_LABELS).find(
    ([prefix]) => prefix !== "/student" && pathname.startsWith(`${prefix}/`),
  );
  return matched ? matched[1] : "智学课堂";
}

function sceneSuggestionsFor(pathname: string, courseName?: string): string[] {
  const prefix = courseName ? `结合《${courseName}》，` : "";
  if (pathname.startsWith("/student/wrong-questions")) {
    return [
      `${prefix}帮我梳理近期高频错题的常见易错点`,
      `${prefix}如何针对错题举一反三并避免再错？`,
      `${prefix}请给我一套 20 分钟的错题巩固复习步骤`,
    ];
  }
  if (/knowledge-graph/u.test(pathname)) {
    return [
      `${prefix}帮我串联核心知识点之间的前置依赖关系`,
      `${prefix}哪些核心概念最容易在考试中综合考查？`,
      `${prefix}用通俗例子帮我理解当前课程的重难点`,
    ];
  }
  if (pathname.startsWith("/student/analytics")) {
    return [
      `${prefix}根据我最近的学习表现，应该优先补强哪些章节？`,
      `${prefix}帮我制定一份本周 3 天的提分复习计划`,
      `${prefix}如何把薄弱知识点转化为稳定的考试得分？`,
    ];
  }
  if (pathname.startsWith("/student/recommendations")) {
    return [
      `${prefix}帮我讲解本课程最常考的核心概念与思路`,
      `${prefix}做编程/计算题时怎么快速拆解题意与边界条件？`,
      `${prefix}帮我总结一份考前高频易错点自查清单`,
    ];
  }
  return [
    `${prefix}帮我梳理当前课程的核心知识框架`,
    `${prefix}最近复习效率不高，给我一份高效学习建议`,
    `${prefix}请用一个生活化例子讲清本课程的关键难点`,
  ];
}

function extractCourseIdFromPath(pathname: string): string | undefined {
  const match = pathname.match(/^\/student\/courses\/([^/]+)/u);
  return match?.[1];
}

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  observation?: string;
  advice?: string[];
  practiceUrl?: string;
  savedReflection?: boolean;
}

interface SavedReflectionItem {
  id: string;
  summary: string;
  createdAt: string;
}

function FourPointStar({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 36 36"
    >
      <defs>
        <linearGradient id="stAiStarGrad" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="48%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#6366f1" />
        </linearGradient>
      </defs>
      <path
        d="M18 2C19.6 10.6 25.4 16.4 34 18C25.4 19.6 19.6 25.4 18 34C16.4 25.4 10.6 19.6 2 18C10.6 16.4 16.4 10.6 18 2Z"
        fill="url(#stAiStarGrad)"
      />
    </svg>
  );
}

export function StudyAssistantLauncher({
  studentId = "student",
  studentName = "同学",
}: {
  studentId?: string;
  studentName?: string;
}) {
  const pathname = usePathname();
  // 正式考试页、正式作答页及考试进行期间自动隐藏并彻底卸载 AI 助手
  const isExamOrAnswerPage =
    /^\/student\/exams\/[^/]+/u.test(pathname) ||
    /^\/student\/submissions\/[^/]+\/answer/u.test(pathname);
  const { available, courses } = useStudentAssistantSession(!isExamOrAnswerPage);
  if (!available) return null;
  return (
    <FloatingStudentAssistant
      courses={courses}
      pathname={pathname}
      studentId={studentId}
      studentName={studentName}
    />
  );
}

function FloatingStudentAssistant({
  pathname,
  studentId,
  studentName,
  courses,
}: {
  pathname: string;
  studentId: string;
  studentName: string;
  courses: StudentAssistantCourseOption[];
}) {
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [questionCtx, setQuestionCtx] =
    useState<StudentAiQuestionContext | null>(() =>
      getStudentAiQuestionContext(),
    );
  const [contextLinked, setContextLinked] = useState(true);

  useEffect(() => {
    setQuestionCtx(getStudentAiQuestionContext());
    return subscribeStudentAiQuestionContext((next) => {
      setQuestionCtx(next);
      if (next) setContextLinked(true);
    });
  }, [pathname]);

  const activeQuestion = contextLinked ? questionCtx : null;

  const detectedCourseId = useMemo(() => {
    if (
      questionCtx?.courseId &&
      courses.some((c) => c.id === questionCtx.courseId)
    ) {
      return questionCtx.courseId;
    }
    const fromPath = extractCourseIdFromPath(pathname);
    if (fromPath && courses.some((c) => c.id === fromPath)) return fromPath;
    const fromQuery = searchParams.get("courseId");
    if (fromQuery && courses.some((c) => c.id === fromQuery)) return fromQuery;
    return courses[0]?.id ?? "";
  }, [questionCtx?.courseId, pathname, searchParams, courses]);

  const [selectedCourseId, setSelectedCourseId] = useState(detectedCourseId);
  useEffect(() => {
    if (detectedCourseId) setSelectedCourseId(detectedCourseId);
  }, [detectedCourseId]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId],
  );

  // Conversation state (preserved seamlessly across Drawer <-> Wide Workbench)
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [streamingPreview, setStreamingPreview] = useState("");
  const [todayReply, setTodayReply] = useState<StudyAssistantReply | null>(
    null,
  );
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [savingReflectionId, setSavingReflectionId] = useState<string | null>(
    null,
  );
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState("");

  // History & Reflections
  const [historyItems, setHistoryItems] = useState<
    LearningConversationSummary[]
  >([]);
  const [reflections, setReflections] = useState<SavedReflectionItem[]>([]);
  const [loadingSidebar, setLoadingSidebar] = useState(false);

  const active = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useAssistantPosition(`student:${studentId}`);
  const { layout, dragging } = drag;

  const showNotice = useCallback((message: string) => {
    setToastMsg(message);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === message ? "" : prev));
    }, 2400);
  }, []);

  const loadCourseSidebarData = useCallback(async (courseId: string) => {
    if (!courseId) return;
    setLoadingSidebar(true);
    const [convRes, refRes] = await Promise.all([
      requestApi<{ items: LearningConversationSummary[] }>(
        `/api/student/courses/${courseId}/learning-assistant?page=1`,
        { cache: "no-store" },
      ),
      requestApi<SavedReflectionItem[]>(
        `/api/student/courses/${courseId}/self-reflections`,
        { cache: "no-store" },
      ),
    ]);
    setLoadingSidebar(false);
    if (convRes.success && Array.isArray(convRes.data.items)) {
      setHistoryItems(convRes.data.items);
    }
    if (refRes.success && Array.isArray(refRes.data)) {
      setReflections(refRes.data);
    }
  }, []);

  useEffect(() => {
    if (!open || !selectedCourseId) return;
    void loadCourseSidebarData(selectedCourseId);
  }, [open, selectedCourseId, loadCourseSidebarData]);

  useEffect(() => {
    return () => active.current?.abort();
  }, []);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [turns, streamingPreview, todayReply, pending]);

  const sendCourseQuestion = useCallback(
    async (question: string, overrideCourseId?: string) => {
      const trimmed = question.trim();
      if (!trimmed || trimmed.length < 2) {
        setError("请输入至少 2 个字的问题内容。");
        return;
      }
      const targetCourseId = overrideCourseId ?? selectedCourseId;
      if (!targetCourseId) {
        // Fallback to study guide navigation when student has no enrolled course yet
        setPending(true);
        setError("");
        const result = await requestApi<StudyAssistantReply>(
          "/api/student/study-assistant",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "find", text: trimmed.slice(0, 120) }),
          },
        );
        setPending(false);
        if (result.success) setTodayReply(result.data);
        else setError(result.error);
        return;
      }

      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;

      const userTurn: ChatTurn = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
      };
      const recentHistory = turns.slice(-6).map((item) => ({
        role: item.role,
        content: item.content,
      }));

      setTurns((prev) => [...prev, userTurn]);
      setTodayReply(null);
      setText("");
      setError("");
      setStreamingPreview("");
      setPending(true);

      const buildPayloadText = (rawQuestion: string): string => {
        if (!activeQuestion) return rawQuestion;
        const lines: string[] = [
          `【当前页面题目上下文】`,
          `标题：${activeQuestion.title}`,
        ];
        if (activeQuestion.questionTypeLabel || activeQuestion.conceptName) {
          lines.push(
            `题型与知识点：${[activeQuestion.questionTypeLabel, activeQuestion.conceptName].filter(Boolean).join(" · ")}`,
          );
        }
        lines.push(`题干：${activeQuestion.content.slice(0, 750)}`);
        if (activeQuestion.options && activeQuestion.options.length > 0) {
          lines.push(
            `选项：${activeQuestion.options
              .map((o) => `${o.label}. ${o.content}`)
              .join("；")
              .slice(0, 420)}`,
          );
        }
        if (activeQuestion.recentWrongAnswer) {
          lines.push(
            `学生曾错答：${activeQuestion.recentWrongAnswer.slice(0, 180)}`,
          );
        }
        if (activeQuestion.source === "practice" && !activeQuestion.isSubmitted) {
          lines.push(
            `引导要求：本题尚未提交，请优先分步拆解题意与核心原理，启发学生自己得出答案。`,
          );
        }
        lines.push(`【学生提问】${rawQuestion}`);
        return lines.join("\n").slice(0, 1980);
      };

      try {
        const reply: LearningAssistantReply = await requestLearningAnswer(
          `/api/student/courses/${targetCourseId}/learning-assistant`,
          {
            topic: { kind: "COURSE", id: targetCourseId },
            conversationId,
            text: buildPayloadText(trimmed),
            phase: "QUESTION",
            history: recentHistory,
          },
          controller.signal,
          (event) => {
            if (event.type === "preview") {
              setStreamingPreview(event.text);
            }
          },
        );
        if (controller.signal.aborted) return;
        active.current = null;
        setPending(false);
        setStreamingPreview("");
        if (reply.conversationId) setConversationId(reply.conversationId);
        setTurns((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: reply.answer,
            observation: reply.learningObservation || undefined,
            advice: reply.advice?.length ? reply.advice : undefined,
            practiceUrl: reply.practiceSuggestion?.practiceUrl,
          },
        ]);
        void loadCourseSidebarData(targetCourseId);
      } catch (err) {
        if (controller.signal.aborted) return;
        active.current = null;
        setPending(false);
        setStreamingPreview("");
        const message =
          err instanceof Error ? err.message : "学习助手暂时无法回答，请稍后重试";
        if (message.includes("考试作答期间")) {
          setOpen(false);
          setExpanded(false);
          return;
        }
        setError(message);
      }
    },
    [
      selectedCourseId,
      conversationId,
      turns,
      loadCourseSidebarData,
      activeQuestion,
    ],
  );

  // Listen to global open events (e.g., PracticeCenterTabs "✦ AI 答疑" button) & Alt+A shortcut
  useEffect(() => {
    const onOpenEvent = (event: Event) => {
      const detail = (event as CustomEvent<OpenStudentAiDetail>).detail ?? {};
      if (detail.courseId && courses.some((c) => c.id === detail.courseId)) {
        setSelectedCourseId(detail.courseId);
      }
      setOpen(true);
      if (typeof detail.expand === "boolean") setExpanded(detail.expand);
      setShowHistory(false);
      if (detail.prompt) {
        void sendCourseQuestion(detail.prompt, detail.courseId);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener(OPEN_STUDENT_AI_EVENT, onOpenEvent);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener(OPEN_STUDENT_AI_EVENT, onOpenEvent);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [courses, open, sendCourseQuestion]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 140);
    return () => window.clearTimeout(timer);
  }, [open, expanded]);

  function startNewChat() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setStreamingPreview("");
    setConversationId(undefined);
    setTurns([]);
    setTodayReply(null);
    setError("");
    setShowHistory(false);
  }

  function close() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setOpen(false);
    setExpanded(false);
    setShowHistory(false);
  }

  async function askTodayTasks() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setError("");
    setTodayReply(null);
    const result = await requestApi<StudyAssistantReply>(
      "/api/student/study-assistant",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "today" }),
        signal: controller.signal,
      },
    );
    if (controller.signal.aborted) return;
    active.current = null;
    setPending(false);
    if (result.success) setTodayReply(result.data);
    else if (result.code === "EXAM_IN_PROGRESS") close();
    else setError(result.error);
  }

  async function loadConversation(id: string) {
    if (!selectedCourseId) return;
    setShowHistory(false);
    setPending(true);
    setError("");
    setTodayReply(null);
    const res = await requestApi<LearningConversationDetail>(
      `/api/student/courses/${selectedCourseId}/learning-assistant/conversations/${id}`,
      { cache: "no-store" },
    );
    setPending(false);
    if (res.success) {
      setConversationId(res.data.id);
      const restored: ChatTurn[] = [];
      for (const item of res.data.turns) {
        restored.push({
          id: `${item.requestId}-u`,
          role: "user",
          content: item.question,
        });
        restored.push({
          id: `${item.requestId}-a`,
          role: "assistant",
          content: item.reply.answer,
          observation: item.reply.learningObservation || undefined,
          advice: item.reply.advice?.length ? item.reply.advice : undefined,
          practiceUrl: item.reply.practiceSuggestion?.practiceUrl,
        });
      }
      setTurns(restored);
    } else {
      setError(res.error);
    }
  }

  async function saveTurnAsReflection(turn: ChatTurn) {
    if (!selectedCourseId || turn.savedReflection || savingReflectionId) return;
    setSavingReflectionId(turn.id);
    const res = await requestApi<SavedReflectionItem>(
      `/api/student/courses/${selectedCourseId}/self-reflections`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: turn.content.slice(0, 3800),
        }),
      },
    );
    setSavingReflectionId(null);
    if (res.success) {
      setTurns((prev) =>
        prev.map((item) =>
          item.id === turn.id ? { ...item, savedReflection: true } : item,
        ),
      );
      showNotice("已保存到「我的学习反思」");
      void loadCourseSidebarData(selectedCourseId);
    } else {
      setError(res.error);
    }
  }

  const areaLabel = pageLabelFor(pathname);
  const suggestions = useMemo(() => {
    if (activeQuestion) {
      const shortTitle =
        activeQuestion.title.length > 18
          ? `${activeQuestion.title.slice(0, 18)}…`
          : activeQuestion.title;
      if (activeQuestion.source === "wrong-question" || activeQuestion.isSubmitted) {
        return [
          `帮我分析「${shortTitle}」这道题为什么容易做错`,
          `讲解这道题背后的核心知识点${activeQuestion.conceptName ? `（${activeQuestion.conceptName}）` : ""}`,
          `用类似思路再给我出一道巩固变形例题`,
        ];
      }
      return [
        `帮我拆解「${shortTitle}」的题意和解题思路（先不直接给答案）`,
        `讲解这道题涉及的核心知识点${activeQuestion.conceptName ? `（${activeQuestion.conceptName}）` : ""}`,
        `用更简单的例子解释题干里的代码或概念`,
      ];
    }
    return sceneSuggestionsFor(pathname, selectedCourse?.name);
  }, [activeQuestion, pathname, selectedCourse?.name]);
  const hasConversation = Boolean(
    turns.length > 0 || pending || streamingPreview || todayReply || error,
  );
  const posStyle = layout
    ? { left: `${layout.position.x}px`, top: `${layout.position.y}px` }
    : { right: "24px", bottom: "24px" };

  return (
    <>
      {open && expanded ? (
        <div
          aria-hidden="true"
          className="ai-backdrop-fade fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-[2px]"
          onClick={close}
        />
      ) : null}

      {open ? (
        <aside
          aria-label="智学 AI 学习助手"
          className={`ai-drawer-pop fixed z-50 flex flex-col overflow-hidden border border-slate-200/90 bg-white transition-[width,right,left,top,bottom] duration-300 ease-out ${
            expanded
              ? "inset-y-6 left-1/2 w-[min(1040px,calc(100vw-2.5rem))] -translate-x-1/2 rounded-[22px] shadow-[0_24px_64px_-12px_rgba(15,23,42,0.22)]"
              : "inset-y-3 right-3 w-[440px] max-w-[calc(100vw-1.5rem)] rounded-[22px] shadow-[0_24px_60px_-16px_rgba(15,23,42,0.22),0_4px_16px_-4px_rgba(2,132,199,0.12)]"
          }`}
          role="dialog"
        >
          {/* 顶部标题栏：模式切换 + 历史 + 展开大窗 + 关闭 */}
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-sky-100 bg-gradient-to-br from-sky-50/85 via-slate-50/70 to-white px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <TeacherAssistantMascot
                className="size-8 shrink-0"
                thinking={pending}
              />
              <span className="truncate text-sm font-bold text-slate-900">
                AI 学习助手
              </span>
              <span className="rounded-full bg-sky-100/80 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                {expanded ? "大窗工作台" : "侧边抽屉"}
              </span>
            </div>

            <div className="flex items-center gap-1">
              {!expanded ? (
                <button
                  aria-pressed={showHistory}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition ${
                    showHistory
                      ? "bg-sky-50 text-sky-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                  onClick={() => setShowHistory((prev) => !prev)}
                  title="查看历史对话与学习反思"
                  type="button"
                >
                  <History aria-hidden="true" className="size-3.5" />
                  历史
                </button>
              ) : null}
              <button
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                onClick={() => {
                  setExpanded((prev) => !prev);
                  setShowHistory(false);
                }}
                title={expanded ? "收起为侧边抽屉" : "展开双栏大窗工作台"}
                type="button"
              >
                {expanded ? (
                  <>
                    <Minimize2 aria-hidden="true" className="size-3.5" />
                    收起
                  </>
                ) : (
                  <>
                    <Maximize2 aria-hidden="true" className="size-3.5" />
                    展开大窗
                  </>
                )}
              </button>
              <button
                aria-label="收起 AI 学习助手"
                className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                onClick={close}
                title="关闭 (Esc)"
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </header>

          {/* 主体：大窗模式下左右双栏，抽屉模式下按需切换历史/对话 */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {expanded || showHistory ? (
              <div
                className={`flex shrink-0 flex-col overflow-y-auto border-r border-slate-200/80 bg-slate-50/80 p-3 ${
                  expanded ? "w-[256px]" : "w-full border-r-0"
                }`}
              >
                <button
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-700"
                  onClick={startNewChat}
                  type="button"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  新建对话
                </button>

                <div className="mt-4 mb-1.5 px-1 text-[11px] font-bold tracking-wide text-slate-400">
                  课程历史对话
                </div>
                {loadingSidebar ? (
                  <p className="px-2 py-2 text-xs text-slate-400">
                    正在同步记录…
                  </p>
                ) : historyItems.length > 0 ? (
                  <ul className="space-y-1">
                    {historyItems.slice(0, 10).map((item) => (
                      <li key={item.id}>
                        <button
                          className={`w-full rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                            conversationId === item.id
                              ? "border-sky-200 bg-white font-semibold text-sky-800 shadow-xs"
                              : "border-transparent text-slate-600 hover:border-slate-200 hover:bg-white hover:text-slate-900"
                          }`}
                          onClick={() => void loadConversation(item.id)}
                          type="button"
                        >
                          <div className="truncate">{item.title}</div>
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] font-normal text-slate-400">
                            <Clock aria-hidden="true" className="size-3" />
                            {item.topic.name} · {item.turnCount} 轮
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-2 py-2 text-xs text-slate-400">
                    暂无历史对话，发一条提问即可自动保存。
                  </p>
                )}

                <div className="mt-4 mb-1.5 px-1 text-[11px] font-bold tracking-wide text-slate-400">
                  已保存的学习反思 ({reflections.length})
                </div>
                {reflections.length > 0 ? (
                  <ul className="space-y-1.5">
                    {reflections.slice(0, 6).map((refItem) => (
                      <li
                        key={refItem.id}
                        className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-xs text-slate-700"
                      >
                        <p className="line-clamp-2 font-medium">
                          {refItem.summary}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-2 py-2 text-xs text-slate-400">
                    答疑后点击「整理为学习反思」即可保存在这里。
                  </p>
                )}
              </div>
            ) : null}

            {/* 右侧 / 主对话区 */}
            {expanded || !showHistory ? (
              <div className="flex min-w-0 flex-1 flex-col bg-white">
                {/* 场景感知上下文条 + 课程切换 */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-sky-100 bg-sky-50/75 px-4 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                      <BookOpen aria-hidden="true" className="size-3" />
                      {areaLabel}
                    </span>
                    {courses.length > 0 ? (
                      <select
                        aria-label="选择答疑课程"
                        className="max-w-[190px] truncate rounded-md border border-sky-200/90 bg-white px-2 py-0.5 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none"
                        onChange={(event) => {
                          setSelectedCourseId(event.target.value);
                          setConversationId(undefined);
                          setTurns([]);
                          setTodayReply(null);
                        }}
                        value={selectedCourseId}
                      >
                        {courses.map((course) => (
                          <option key={course.id} value={course.id}>
                            {course.name}
                            {course.archived ? "（已归档）" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="truncate text-slate-600">
                        自由伴学模式
                      </span>
                    )}
                  </div>
                  <button
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-semibold text-sky-700 transition hover:bg-sky-100/80"
                    onClick={() => void askTodayTasks()}
                    type="button"
                  >
                    <CalendarClock aria-hidden="true" className="size-3" />
                    今日待办
                  </button>
                </div>

                {/* 题目级实时感知条（在练习/错题页自动亮起） */}
                {questionCtx ? (
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/70 px-4 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-1.5 text-indigo-950">
                      <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-indigo-700 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                        {contextLinked ? "🎯 已识别当前题目" : "已解除题目关联"}
                      </span>
                      <span
                        className={`truncate font-medium ${
                          contextLinked
                            ? "text-indigo-900"
                            : "text-slate-400 line-through"
                        }`}
                        title={questionCtx.title}
                      >
                        {questionCtx.title}
                      </span>
                    </div>
                    <button
                      className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100/80"
                      onClick={() => setContextLinked((prev) => !prev)}
                      type="button"
                    >
                      {contextLinked ? "解除关联" : "重新关联"}
                    </button>
                  </div>
                ) : null}

                {/* 消息流 */}
                <div
                  ref={scrollRef}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 [scrollbar-color:#cbd5e1_transparent] [scrollbar-width:thin]"
                >
                  {!hasConversation ? (
                    <div className="flex h-full flex-col justify-between pt-3">
                      <div className="my-auto flex flex-col items-center px-2 text-center">
                        <FourPointStar className="size-9 drop-shadow-[0_4px_12px_rgba(2,132,199,0.26)]" />
                        <h2 className="mt-3 text-[18px] font-bold tracking-[-0.02em] text-slate-900">
                          {studentName}，你好！有什么学习问题？
                        </h2>
                        <p className="mt-1 text-xs text-slate-500">
                          已自动识别当前学习场景，支持深度课程答疑、今日待办与学习反思整理
                        </p>

                        <div className="mt-5 w-full space-y-2 text-left">
                          <div className="text-[11px] font-semibold text-slate-400">
                            {activeQuestion
                              ? "你可能想问（已关联当前页面题目）"
                              : `你可能想问（已按「${areaLabel}」推荐）`}
                          </div>
                          {suggestions.map((item, idx) => (
                            <button
                              key={item}
                              style={
                                {
                                  "--ai-stagger": idx + 1,
                                } as React.CSSProperties
                              }
                              className="ai-stagger-item group flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/75 px-3.5 py-2.5 text-left text-[12.5px] font-medium text-slate-700 transition-all duration-150 hover:translate-x-0.5 hover:border-sky-300 hover:bg-sky-50/70 hover:text-sky-800"
                              onClick={() => void sendCourseQuestion(item)}
                              type="button"
                            >
                              <span className="min-w-0 flex-1">{item}</span>
                              <ArrowRight
                                aria-hidden="true"
                                className="size-3.5 shrink-0 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-sky-600"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {turns.map((turn) => (
                        <div
                          key={turn.id}
                          className={`${mascotStyles.bubblePop} flex gap-2.5 ${
                            turn.role === "user"
                              ? "justify-end"
                              : "items-start justify-start"
                          }`}
                        >
                          {turn.role === "user" ? (
                            <div className="ai-user-bubble max-w-[85%] rounded-2xl rounded-br-sm px-3.5 py-2.5 text-[13px] font-medium whitespace-pre-wrap text-white">
                              {turn.content}
                            </div>
                          ) : (
                            <>
                              <span
                                aria-hidden="true"
                                className="ai-star-avatar mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              >
                                ✦
                              </span>
                              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-slate-200/90 bg-slate-50/85 p-3.5 text-[13px] leading-6 text-slate-800">
                                <AiRichMessage content={turn.content} />
                                {turn.observation ? (
                                  <p className="mt-2 rounded-lg bg-sky-50/90 px-2.5 py-1.5 text-xs text-sky-900">
                                    {turn.observation}
                                  </p>
                                ) : null}
                                {turn.advice && turn.advice.length > 0 ? (
                                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-600">
                                    {turn.advice.map((tip) => (
                                      <li key={tip}>{tip}</li>
                                    ))}
                                  </ul>
                                ) : null}
                                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-dashed border-slate-200 pt-2.5">
                                  {selectedCourseId ? (
                                    <button
                                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition ${
                                        turn.savedReflection
                                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                          : "border-slate-200 bg-white text-slate-600 hover:border-sky-300 hover:text-sky-700"
                                      }`}
                                      disabled={
                                        turn.savedReflection ||
                                        savingReflectionId === turn.id
                                      }
                                      onClick={() =>
                                        void saveTurnAsReflection(turn)
                                      }
                                      type="button"
                                    >
                                      {turn.savedReflection ? (
                                        <>
                                          <Check
                                            aria-hidden="true"
                                            className="size-3"
                                          />
                                          已存为学习反思
                                        </>
                                      ) : savingReflectionId === turn.id ? (
                                        "正在保存…"
                                      ) : (
                                        "✨ 整理为学习反思"
                                      )}
                                    </button>
                                  ) : null}
                                  <StudentPageLink
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                                    href={
                                      turn.practiceUrl ??
                                      `/student/recommendations?view=generate${selectedCourseId ? `&courseId=${selectedCourseId}` : ""}`
                                    }
                                    onClick={close}
                                  >
                                    ⚡ 生成同类练习
                                  </StudentPageLink>
                                  <button
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
                                    onClick={() =>
                                      void sendCourseQuestion(
                                        "请换一个更通俗简单的例子帮我再讲一遍刚才的内容",
                                      )
                                    }
                                    type="button"
                                  >
                                    换个例子解释
                                  </button>
                                  <button
                                    className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-slate-500 transition hover:bg-white hover:text-sky-700"
                                    onClick={() => {
                                      void navigator.clipboard?.writeText(
                                        turn.content,
                                      );
                                      setCopiedTurnId(turn.id);
                                      window.setTimeout(
                                        () =>
                                          setCopiedTurnId((prev) =>
                                            prev === turn.id ? null : prev,
                                          ),
                                        1800,
                                      );
                                    }}
                                    type="button"
                                  >
                                    {copiedTurnId === turn.id ? (
                                      <>
                                        <Check
                                          aria-hidden="true"
                                          className="size-3 text-emerald-600"
                                        />
                                        已复制
                                      </>
                                    ) : (
                                      <>
                                        <Copy
                                          aria-hidden="true"
                                          className="size-3"
                                        />
                                        复制
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      ))}

                      {streamingPreview ? (
                        <div
                          className={`${mascotStyles.bubblePop} flex items-start gap-2.5`}
                        >
                          <span
                            aria-hidden="true"
                            className="ai-star-avatar mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                          >
                            ✦
                          </span>
                          <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-sky-200/80 bg-sky-50/40 p-3.5 text-[13px] leading-6 whitespace-pre-wrap text-slate-800">
                            <span>{streamingPreview}</span>
                            <span
                              aria-hidden="true"
                              className={mascotStyles.streamCursor}
                            />
                          </div>
                        </div>
                      ) : null}

                      {pending && !streamingPreview ? (
                        <div
                          className={`${mascotStyles.bubblePop} flex items-start gap-2.5`}
                          role="status"
                        >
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
                              <span className={mascotStyles.shimmerText}>
                                正在结合当前课程与学习上下文整理回答…
                              </span>
                            </div>
                            <div className="space-y-1.5 pt-0.5">
                              <div
                                className={`${mascotStyles.shimmerBar} h-1.5 w-[90%] rounded-full`}
                              />
                              <div
                                className={`${mascotStyles.shimmerBar} h-1.5 w-[72%] rounded-full`}
                              />
                              <div
                                className={`${mascotStyles.shimmerBar} h-1.5 w-[52%] rounded-full`}
                              />
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {todayReply?.kind === "today" ? (
                        <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/85 p-4">
                          <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
                            <CalendarClock
                              aria-hidden="true"
                              className="size-4 text-sky-600"
                            />
                            {todayReply.total
                              ? `今天有 ${todayReply.total} 项任务截止`
                              : "今天没有待处理的截止事项"}
                          </p>
                          {todayReply.items.length > 0 ? (
                            <ul className="divide-y divide-slate-200/70">
                              {todayReply.items.map((item) => (
                                <li
                                  className="flex items-center justify-between gap-2 py-2"
                                  key={item.id}
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold text-slate-800">
                                      {item.title}
                                    </p>
                                    <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                      {[
                                        item.courseName,
                                        studentTaskDate(new Date(item.dueAt)),
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </p>
                                  </div>
                                  <StudentPageLink
                                    className="shrink-0 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50"
                                    href={item.href}
                                    onClick={close}
                                  >
                                    {item.action}
                                  </StudentPageLink>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          <StudentPageLink
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
                            href="/student/tasks"
                            onClick={close}
                          >
                            查看全部学习任务
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </StudentPageLink>
                        </div>
                      ) : null}

                      {todayReply?.kind === "navigation" ? (
                        <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/85 p-4">
                          <p className="text-[13px] leading-6 text-slate-700">
                            {todayReply.message}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {todayReply.links.map((link) => (
                              <StudentPageLink
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                                href={link.href}
                                key={link.href}
                                onClick={close}
                              >
                                {link.label}
                                <ArrowRight
                                  aria-hidden="true"
                                  className="size-3"
                                />
                              </StudentPageLink>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {error ? (
                        <div
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                          role="alert"
                        >
                          {error}
                        </div>
                      ) : null}
                    </>
                  )}
                </div>

                {toastMsg ? (
                  <div className="mx-4 mb-2 rounded-lg bg-slate-900 px-3 py-1.5 text-center text-xs font-medium text-white">
                    {toastMsg}
                  </div>
                ) : null}

                {/* 底部输入框 */}
                <div className="shrink-0 border-t border-slate-200/80 bg-white px-3.5 py-3">
                  <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
                    <span>对话自动保存 · 快捷键 Alt + A 随时唤起</span>
                    {hasConversation ? (
                      <button
                        className="font-semibold text-sky-700 hover:underline"
                        onClick={startNewChat}
                        type="button"
                      >
                        ＋ 新对话
                      </button>
                    ) : null}
                  </div>
                  <form
                    className="flex items-end gap-2 rounded-2xl border-[1.5px] border-slate-300/90 bg-slate-50/75 px-3 py-2 transition-all duration-150 focus-within:border-sky-500 focus-within:bg-white focus-within:ring-4 focus-within:ring-sky-500/12"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (text.trim()) void sendCourseQuestion(text);
                    }}
                  >
                    <textarea
                      aria-label="输入你的学习问题或粘贴代码"
                      className="max-h-24 min-h-[24px] flex-1 resize-none bg-transparent text-[13px] leading-6 text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      maxLength={2000}
                      onChange={(event) => setText(event.target.value)}
                      onKeyDown={(event) => {
                        if(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)return;
if (event.key === "Tab") {
                          completePlaceholderExampleOnTab(event, setText);
                          return;
                        }
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          if (text.trim() && !pending) {
                            void sendCourseQuestion(text);
                          }
                        }
                      }}
                      placeholder="例如：请举例讲解本章重点（Tab 补全）"
title="输入学习问题或粘贴代码，回车发送，Shift + 回车换行"
                      ref={inputRef}
                      rows={1}
                      value={text}
                    />
                    <button
                      aria-label="发送"
                      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-xl transition-all duration-200 ${
                        text.trim() && !pending
                          ? "ai-send-btn-ready scale-105 text-white hover:scale-110 active:scale-95"
                          : "bg-slate-200 text-slate-400"
                      }`}
                      disabled={!text.trim() || pending}
                      type="submit"
                    >
                      <ArrowUp aria-hidden="true" className="size-4" />
                    </button>
                  </form>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      ) : null}

      {/* 收起态：与教师端完全对齐的「进化 3 智学星辉光球」（展开时丝滑缩隐） */}
      <div
        aria-hidden={open || undefined}
        className={`${!dragging && !open ? mascotStyles.float : ""} fixed z-50 transition-all duration-250 ease-out ${
          open
            ? "pointer-events-none scale-50 opacity-0"
            : "scale-100 opacity-100"
        }`}
        style={posStyle}
      >
        <button
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label="打开 AI 学习助手"
          className={`${mascotStyles.orbButton} group relative flex size-14 shrink-0 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
            dragging ? "scale-105 cursor-grabbing" : "cursor-grab"
          }`}
          onClick={(event) => {
            if (drag.consumeClick(event.detail)) return;
            setOpen(true);
          }}
          onKeyDown={drag.onKeyDown}
          onLostPointerCapture={drag.onLostPointerCapture}
          onPointerCancel={drag.onPointerCancel}
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          style={{ touchAction: "none" }}
          tabIndex={open ? -1 : 0}
          title="AI 学习助手（可拖动位置 · Alt+A）"
          type="button"
        >
          {!dragging ? (
            <span aria-hidden="true" className={mascotStyles.pulseRing} />
          ) : null}
          <StarlightOrbitRing />
          <TeacherAssistantMascot className="size-[52px] shrink-0" />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-[68px] rounded-full bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-white opacity-0 shadow-md backdrop-blur-xs transition-opacity duration-150 group-hover:opacity-100"
          >
            AI 学习助手 · {areaLabel}
          </span>
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 size-3 rounded-full border-2 border-white bg-emerald-500 shadow-xs"
          />
        </button>
      </div>
    </>
  );
}
