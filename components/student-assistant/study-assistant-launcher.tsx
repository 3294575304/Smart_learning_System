"use client";

import {
  ArrowRight,
  ArrowUp,
  CalendarClock,
  Globe,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { usePathname } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";

import { requestApi } from "@/components/courses/request-api";
import { useAssistantPosition } from "@/components/courses/use-assistant-position";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import { completePlaceholderExampleOnTab } from "@/components/ui/complete-placeholder-example";
import { studentTaskDate } from "@/services/dashboard/student-task-overview";
import type { StudyAssistantReply } from "@/services/student-assistant/rules";
import { useStudentAssistantAvailability } from "./use-availability";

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

const SUGGESTION_PILLS = [
  {
    label: "查看我今天有哪些待办任务",
    action: "today" as const,
    query: "",
  },
  {
    label: "快速定位错题本与我的收藏",
    action: "find" as const,
    query: "错题",
  },
  {
    label: "去生成一组针对性巩固练习",
    action: "find" as const,
    query: "自主练习",
  },
  {
    label: "查看我的课程总评与成绩构成",
    action: "find" as const,
    query: "成绩",
  },
];

function pageLabelFor(pathname: string): string {
  if (PAGE_LABELS[pathname]) return PAGE_LABELS[pathname];
  const matched = Object.entries(PAGE_LABELS).find(
    ([prefix]) => prefix !== "/student" && pathname.startsWith(`${prefix}/`),
  );
  return matched ? matched[1] : "智学课堂";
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
  // 正式考试作答页及考试进行期间自动隐藏锁闭
  const isExamTakingPage = /^\/student\/exams\/[^/]+/u.test(pathname);
  const available = useStudentAssistantAvailability(!isExamTakingPage);
  if (!available) return null;
  return (
    <FloatingStudentAssistant
      key={pathname}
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
}: {
  pathname: string;
  studentId: string;
  studentName: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  const [reply, setReply] = useState<StudyAssistantReply>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const active = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const drag = useAssistantPosition(`student:${studentId}`);
  const { layout, dragging } = drag;

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 140);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function resetChat() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setReply(undefined);
    setLastPrompt("");
    setError("");
    setText("");
  }

  function close() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    setOpen(false);
  }

  async function ask(
    action: "find" | "today",
    query = text,
    displayLabel?: string,
  ) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setReply(undefined);
    setError("");
    setLastPrompt(
      displayLabel ?? (action === "today" ? "查看今天有哪些待办任务" : query),
    );
    const result = await requestApi<StudyAssistantReply>(
      "/api/student/study-assistant",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "today" ? { action } : { action, text: query },
        ),
        signal: controller.signal,
      },
    );
    if (controller.signal.aborted) return;
    active.current = null;
    setPending(false);
    setText("");
    if (result.success) setReply(result.data);
    else if (result.code === "EXAM_IN_PROGRESS") close();
    else setError(result.error);
  }

  const areaLabel = pageLabelFor(pathname);
  const hasConversation = Boolean(lastPrompt || pending || reply || error);
  const posStyle = layout
    ? { left: `${layout.position.x}px`, top: `${layout.position.y}px` }
    : { right: "24px", bottom: "24px" };

  return (
    <>
      {/* 展开态：右侧通高沉浸式柔光侧边面板（无遮挡悬浮球重叠） */}
      {open ? (
        <aside
          aria-label="智学 AI 伴学助手"
          className="fixed inset-y-3 right-3 z-50 flex w-[400px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-[24px] border border-slate-900/[0.08] shadow-[0_24px_60px_-16px_rgba(15,23,42,0.24),0_4px_16px_-4px_rgba(2,132,199,0.12)]"
          data-chart-motion="true"
          role="dialog"
          style={{
            background:
              "linear-gradient(180deg, #ffffff 0%, #ffffff 50%, #ebf5ff 80%, #d8ecff 100%)",
            animation: "stDrawerIn 240ms cubic-bezier(0.22, 1, 0.36, 1) both",
          }}
        >
          {/* 极简顶部控制栏 */}
          <header className="flex shrink-0 items-center justify-between px-4 pt-3.5 pb-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400">
              <Sparkles aria-hidden="true" className="size-3.5 text-sky-500" />
              智学伴学
            </span>
            <div className="flex items-center gap-1">
              {hasConversation ? (
                <button
                  aria-label="新对话"
                  className="inline-flex size-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                  onClick={resetChat}
                  title="开始新对话"
                  type="button"
                >
                  <RotateCcw aria-hidden="true" className="size-4" />
                </button>
              ) : null}
              <button
                aria-label="收起 AI 伴学助手"
                className="inline-flex size-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
                onClick={close}
                title="收起"
                type="button"
              >
                <X aria-hidden="true" className="size-4.5" />
              </button>
            </div>
          </header>

          {/* 主内容区：欢迎态居中星标问候 / 对话态清晰消息流 */}
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-3">
            {!hasConversation ? (
              <div className="flex flex-1 flex-col justify-between pt-8">
                <div className="my-auto flex flex-col items-center px-2 text-center">
                  <FourPointStar className="size-10 drop-shadow-[0_4px_12px_rgba(2,132,199,0.28)]" />
                  <h2 className="mt-4 text-[21px] font-semibold tracking-[-0.02em] text-slate-900">
                    {studentName}，你好！想聊点什么？
                  </h2>
                  <p className="mt-1.5 text-xs text-slate-500">
                    查待办、找功能或进入课程分步答疑，一句话就能直达
                  </p>
                </div>

                {/* 浮白胶囊建议条（叠放在输入框上方） */}
                <div className="mt-6 flex flex-col items-start gap-2">
                  {SUGGESTION_PILLS.map((pill) => (
                    <button
                      className="rounded-full border border-white/90 bg-white/95 px-4 py-2 text-left text-[13px] font-medium text-slate-800 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.12)] transition hover:-translate-y-0.5 hover:border-sky-200 hover:bg-white hover:text-sky-800 hover:shadow-[0_6px_16px_-6px_rgba(2,132,199,0.22)]"
                      key={pill.label}
                      onClick={() => void ask(pill.action, pill.query, pill.label)}
                      type="button"
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div aria-busy={pending} className="space-y-3 pt-3">
                {lastPrompt ? (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-sky-600 px-3.5 py-2.5 text-[13px] font-medium text-white shadow-xs">
                      {lastPrompt}
                    </div>
                  </div>
                ) : null}

                {pending ? (
                  <div
                    className="flex items-center gap-2 rounded-2xl border border-white/80 bg-white/90 px-4 py-3 text-xs font-medium text-sky-700 shadow-xs"
                    role="status"
                  >
                    <Sparkles
                      aria-hidden="true"
                      className="size-3.5 animate-pulse"
                    />
                    正在为你整理结果…
                  </div>
                ) : null}

                {error ? (
                  <div
                    className="rounded-2xl border border-rose-200 bg-rose-50/95 px-4 py-3 text-xs text-rose-700"
                    role="alert"
                  >
                    {error}
                  </div>
                ) : null}

                {reply?.kind === "navigation" ? (
                  <div
                    className="space-y-2.5 rounded-2xl border border-white/90 bg-white/95 p-4 shadow-[0_4px_16px_-8px_rgba(15,23,42,0.12)]"
                    style={{
                      animation:
                        "slStateSwap 200ms cubic-bezier(0.22, 1, 0.36, 1) both",
                    }}
                  >
                    <p
                      className="text-[13px] leading-6 text-slate-700"
                      role="status"
                    >
                      {reply.message}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {reply.links.map((link) => (
                        <StudentPageLink
                          className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                          href={link.href}
                          key={link.href}
                          onClick={close}
                        >
                          {link.label}
                          <ArrowRight aria-hidden="true" className="size-3" />
                        </StudentPageLink>
                      ))}
                    </div>
                  </div>
                ) : null}

                {reply?.kind === "today" ? (
                  <div
                    className="space-y-2.5 rounded-2xl border border-white/90 bg-white/95 p-4 shadow-[0_4px_16px_-8px_rgba(15,23,42,0.12)]"
                    style={{
                      animation:
                        "slStateSwap 200ms cubic-bezier(0.22, 1, 0.36, 1) both",
                    }}
                  >
                    <p
                      className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900"
                      role="status"
                    >
                      <CalendarClock
                        aria-hidden="true"
                        className="size-4 text-sky-600"
                      />
                      {reply.total
                        ? `今天有 ${reply.total} 项任务截止`
                        : "今天没有待处理的截止事项"}
                    </p>
                    {reply.items.length > 0 ? (
                      <ul className="divide-y divide-slate-100">
                        {reply.items.map((item) => (
                          <li
                            className="flex items-center justify-between gap-2 py-2.5"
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
                              className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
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
              </div>
            )}
          </div>

          {/* 底部悬浮白色输入卡片（还原参考图结构） */}
          <div className="shrink-0 px-3.5 pb-3.5">
            <form
              className="rounded-[20px] border border-white/95 bg-white/95 p-3 shadow-[0_8px_28px_-10px_rgba(15,23,42,0.16)]"
              onSubmit={(event) => {
                event.preventDefault();
                if (text.trim()) void ask("find", text.trim(), text.trim());
              }}
            >
              <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs text-slate-600">
                <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                  <Globe
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-slate-500"
                  />
                  <span className="truncate">当前位于“{areaLabel}”</span>
                </span>
                <StudentPageLink
                  className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-sky-700 hover:text-sky-800 hover:underline"
                  href="/student/recommendations?view=assistant"
                  onClick={close}
                >
                  课程答疑
                  <ArrowRight aria-hidden="true" className="size-3" />
                </StudentPageLink>
              </div>
              <div className="flex items-center gap-2">
                <input
                  aria-label="输入功能名称或学习疑问"
                  className="h-9 min-w-0 flex-1 bg-transparent px-1 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  maxLength={120}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) =>
                    completePlaceholderExampleOnTab(event, setText)
                  }
                  placeholder="输入想找的功能、待办或课程问题..."
                  ref={inputRef}
                  value={text}
                />
                <button
                  aria-label="发送"
                  className="inline-flex size-8.5 shrink-0 items-center justify-center rounded-full bg-sky-600 text-white shadow-xs transition hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400"
                  disabled={!text.trim() || pending}
                  type="submit"
                >
                  <ArrowUp aria-hidden="true" className="size-4" />
                </button>
              </div>
            </form>
          </div>
        </aside>
      ) : null}

      {/* 收起态：可拖拽右下角悬浮球（展开后自动隐藏避免遮挡弹窗） */}
      {!open ? (
        <div className="fixed z-50" style={posStyle}>
          <button
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label="打开 AI 伴学小助手"
            className={`group relative flex size-14 shrink-0 flex-col items-center justify-center rounded-full border-2 border-white/90 text-white shadow-[0_12px_28px_-8px_rgba(2,132,199,0.6),0_0_0_4px_rgba(14,165,233,0.16)] transition hover:-translate-y-0.5 hover:scale-105 hover:shadow-[0_16px_32px_-8px_rgba(2,132,199,0.7),0_0_0_6px_rgba(14,165,233,0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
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
            style={{
              background:
                "radial-gradient(circle at 30% 25%, #38bdf8 0%, #0284c7 55%, #0369a1 100%)",
              touchAction: "none",
            }}
            title="AI 伴学小助手（可拖动位置）"
            type="button"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-[66px] rounded-full bg-slate-900 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100"
            >
              AI 伴学助手
            </span>
            <span
              aria-hidden="true"
              className="absolute top-0.5 right-0.5 size-2.5 rounded-full border-2 border-white bg-emerald-400"
            />
            <Sparkles aria-hidden="true" className="size-4.5" />
            <span className="mt-0.5 text-[10px] leading-none font-bold">
              AI
            </span>
          </button>
        </div>
      ) : null}
    </>
  );
}
