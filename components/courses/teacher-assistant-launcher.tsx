"use client";

import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { TeacherAssistantConversation } from "./teacher-assistant-conversation";
import { TeacherAssistantIntro } from "./teacher-assistant-intro";
import {
  StarlightOrbitRing,
  TeacherAssistantMascot,
} from "./teacher-assistant-mascot";
import mascotStyles from "./teacher-assistant-mascot.module.css";
import styles from "./teacher-assistant-panel.module.css";
import { ASSISTANT_SIZE, useAssistantPosition } from "./use-assistant-position";
import { useTeacherAssistantVisibility } from "./teacher-assistant-preferences";
import {
  assistantCatalog,
  assistantTopics,
  type AssistantTopic,
} from "@/services/course-analytics/teacher-assistant-catalog";
import type { TeacherAssistantAlert } from "@/services/course-analytics/evaluation-state";

type Course = { id: string; name: string; courseNo: string; term: string };
const introKey = "zhixue:teacher-assistant:intro:v1";
const reportGuideKeyPrefix = "zhixue:teacher-assistant:report-guide:v1:";
const proactiveBubbleKeyPrefix =
  "zhixue:teacher-assistant:proactive-bubble:v1:";

const pageTopics = assistantTopics
  .filter((topic) => topic !== "BOTH")
  .sort(
    (a, b) => assistantCatalog[b].path.length - assistantCatalog[a].path.length,
  );

function currentArea(pathname: string): AssistantTopic {
  return (
    pageTopics.find((topic) => {
      const { path, course } = assistantCatalog[topic];
      const area = course
        ? pathname.replace(/^\/teacher\/courses\/[^/]+/u, "")
        : pathname;
      return (
        area === path || (topic !== "WORKBENCH" && area.startsWith(`${path}/`))
      );
    }) ?? "WORKBENCH"
  );
}

export function TeacherAssistantLauncher({
  alerts = [],
  courses,
  teacherId,
}: {
  alerts?: TeacherAssistantAlert[];
  courses: Course[];
  teacherId: string;
}) {
  const pathname = usePathname();
  const query = useSearchParams();
  // 管理页没有独立的助手话题，会回退到 WORKBENCH。此时保留入口，避免教学提示遮挡审核区。
  const inManagement =
    pathname === "/teacher/accreditation" ||
    pathname.startsWith("/teacher/accreditation/") ||
    (pathname === "/teacher/settings" && query.get("from") === "accreditation");
  const { visible } = useTeacherAssistantVisibility(teacherId);
  const currentId =
    /^\/teacher\/courses\/([^/]+)/u.exec(pathname)?.[1] ??
    query.get("courseId");
  const rawClassroomId =
    query.get("classroomId") ??
    /^\/teacher\/classrooms\/([^/]+)/u.exec(pathname)?.[1];
  const classroomId =
    rawClassroomId && /^c[^\s-]{8,}$/iu.test(rawClassroomId)
      ? rawClassroomId
      : undefined;
  const currentCourse = courses.find((course) => course.id === currentId);
  if (!visible) return null;
  return (
    <AssistantPanel
      key={`${teacherId}:${pathname}:${currentCourse?.id ?? ""}:${classroomId ?? ""}`}
      alerts={alerts}
      courses={courses}
      teacherId={teacherId}
      currentCourse={currentCourse}
      classroomId={classroomId}
      area={currentArea(pathname)}
      inManagement={inManagement}
    />
  );
}

function AssistantPanel({
  alerts,
  courses,
  teacherId,
  currentCourse,
  classroomId,
  area,
  inManagement,
}: {
  alerts: TeacherAssistantAlert[];
  courses: Course[];
  teacherId: string;
  currentCourse?: Course;
  classroomId?: string;
  area: AssistantTopic;
  inManagement: boolean;
}) {
  const panelId = useId();
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [sessionKey, setSessionKey] = useState(0);
  const [selectedCourseId, setSelectedCourseId] = useState(
    currentCourse?.id ?? "",
  );
  const [intro, setIntro] = useState(false);
  const [showWorkbenchGuide, setShowWorkbenchGuide] = useState(false);
  const [showProactiveBubble, setShowProactiveBubble] = useState(false);
  const seenIntro = useRef(false);
  const position = useAssistantPosition(teacherId);
  const guideStorageKey = `${reportGuideKeyPrefix}${teacherId}`;
  const proactiveStorageKey = `${proactiveBubbleKeyPrefix}${teacherId}`;
  const activeCourse =
    courses.find((course) => course.id === selectedCourseId) ?? currentCourse;

  useEffect(() => {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && event.key.toLowerCase() === "a") {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", onGlobalKeyDown);
    return () => document.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (inManagement || !alerts.length) {
      setShowProactiveBubble(false);
      return;
    }
    try {
      setShowProactiveBubble(
        sessionStorage.getItem(proactiveStorageKey) !== "dismissed",
      );
    } catch {
      setShowProactiveBubble(true);
    }
  }, [alerts.length, inManagement, proactiveStorageKey]);

  function dismissProactiveBubble() {
    setShowProactiveBubble(false);
    try {
      sessionStorage.setItem(proactiveStorageKey, "dismissed");
    } catch {
      /* Ignore storage quota errors. */
    }
  }

  useEffect(() => {
    if (inManagement || area !== "WORKBENCH") {
      setShowWorkbenchGuide(false);
      return;
    }
    try {
      const dismissed = localStorage.getItem(guideStorageKey) === "done";
      if (!dismissed) {
        setShowWorkbenchGuide(true);
      }
    } catch {
      setShowWorkbenchGuide(true);
    }
  }, [area, inManagement, guideStorageKey]);

  function dismissWorkbenchGuide(persist = true) {
    setShowWorkbenchGuide(false);
    if (persist) {
      try {
        localStorage.setItem(guideStorageKey, "done");
      } catch {
        /* Ignore storage quota errors. */
      }
    }
  }

  function finishIntro() {
    seenIntro.current = true;
    try {
      localStorage.setItem(introKey, "done");
    } catch {
      /* Session-only dismissal remains available. */
    }
    setIntro(false);
  }

  function close() {
    if (intro) finishIntro();
    setOpen(false);
    trigger.current?.focus();
  }

  function toggle() {
    if (open) {
      close();
      return;
    }
    if (showWorkbenchGuide) {
      dismissWorkbenchGuide(false);
    }
    let completed = seenIntro.current;
    try {
      completed ||= localStorage.getItem(introKey) === "done";
    } catch {
      /* Show the guide on first use. */
    }
    setIntro(!completed);
    setOpen(true);
  }

  useEffect(() => {
    if (open && !intro)
      panel.current
        ?.querySelector<HTMLTextAreaElement>("[data-teacher-assistant-input]")
        ?.focus();
  }, [open, intro]);

  if (!position.layout) return null;
  const { position: point, viewport } = position.layout;
  const dock = open ? null : position.dock;
  const tabWidth = 28;
  const triggerX =
    dock === "left"
      ? viewport.left
      : dock === "right"
        ? viewport.left + viewport.width - tabWidth
        : point.x;
  const fitsRight =
    point.x + ASSISTANT_SIZE + 12 + 340 <= viewport.left + viewport.width - 12;
  return (
    <>
      <div
        aria-hidden={open || undefined}
        className={`fixed top-0 left-0 z-40 ${open ? "pointer-events-none" : ""}`}
        data-teacher-assistant-near-bottom={
          !open &&
          triggerX > viewport.left + viewport.width - 136 &&
          point.y > viewport.top + viewport.height - 220
            ? true
            : undefined
        }
        style={{
          transform: `translate3d(${triggerX}px, ${point.y}px, 0)`,
          width: dock ? tabWidth : ASSISTANT_SIZE,
          height: ASSISTANT_SIZE,
        }}
      >
        <button
          type="button"
          ref={trigger}
          data-teacher-assistant-mascot
          data-dragging={position.dragging || undefined}
          aria-label="教师 AI 助手"
          aria-expanded={open}
          aria-controls={panelId}
          aria-describedby={`${panelId}-movement`}
          tabIndex={open ? -1 : 0}
          title={
            dock
              ? "展开教师 AI 助手，也可拖出边缘"
              : "教师 AI 助手 · 点击提问，拖动换位置"
          }
          className={`relative flex h-full w-full touch-none items-center justify-center border select-none transition-all duration-250 ease-out focus-visible:outline-2 focus-visible:outline-sky-700 ${
            open ? "pointer-events-none scale-50 opacity-0" : "scale-100 opacity-100"
          } ${
            dock
              ? `${mascotStyles.dockButton} cursor-pointer border-transparent text-white hover:opacity-95 focus-visible:-outline-offset-2 ${dock === "left" ? "rounded-e-xl border-s-0" : "rounded-s-xl border-e-0"}`
              : `${mascotStyles.orbButton} ${position.dragging ? "cursor-grabbing border-white ring-4 ring-sky-300/60" : `${!open ? mascotStyles.float : ""} cursor-grab border-white/60`} rounded-full p-[3px] focus-visible:outline-offset-2`
          }`}
          onPointerDown={position.onPointerDown}
          onPointerMove={position.onPointerMove}
          onPointerUp={(event) => {
            if (position.onPointerUp(event)) toggle();
          }}
          onPointerCancel={position.onPointerCancel}
          onLostPointerCapture={position.onLostPointerCapture}
          onClick={(event) => {
            if (!position.consumeClick(event.detail)) toggle();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && open) {
              event.stopPropagation();
              close();
            } else position.onKeyDown(event);
          }}
        >
          {!dock && !position.dragging && !open ? (
            <span aria-hidden="true" className={mascotStyles.pulseRing} />
          ) : null}
          {dock ? (
            <span className="flex flex-col items-center gap-0.5">
              {dock === "left" ? (
                <ChevronRight className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronLeft className="size-3.5" aria-hidden="true" />
              )}
              <span aria-hidden="true" className="text-[10px] font-semibold">
                AI
              </span>
            </span>
          ) : (
            <>
              <StarlightOrbitRing />
              <TeacherAssistantMascot
                className="size-[52px] shrink-0"
                greeting={open && intro}
              />
              {showWorkbenchGuide && !open ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1.5 -right-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white shadow-sm"
                >
                  上新
                </span>
              ) : alerts.length > 0 && !open ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-rose-500 text-[11px] leading-none font-bold text-white tabular-nums shadow-sm"
                >
                  {alerts.length}
                </span>
              ) : null}
            </>
          )}
        </button>
      </div>
      {showWorkbenchGuide && !open ? (
        <aside
          aria-label="智学 AI 助手首次进入工作台引导"
          aria-live="polite"
          style={{
            left: Math.max(
              viewport.left + 12,
              Math.min(
                fitsRight
                  ? point.x + ASSISTANT_SIZE + 14
                  : point.x - Math.min(340, viewport.width - 24) - 14,
                viewport.left +
                  viewport.width -
                  Math.min(340, viewport.width - 24) -
                  12,
              ),
            ),
            top: Math.max(
              viewport.top + 12,
              Math.min(
                point.y + ASSISTANT_SIZE / 2 - 96,
                viewport.top + viewport.height - 204,
              ),
            ),
            width: Math.min(340, Math.max(240, viewport.width - 24)),
          }}
          className={`${mascotStyles.guideBubble} ${mascotStyles.intro} fixed z-40 rounded-2xl bg-white p-4 text-xs`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span
                className={`${mascotStyles.orbButton} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white`}
              >
                <Sparkles aria-hidden="true" className="size-3" />
                AI 上新引导
              </span>
              <span className="text-sm font-bold text-slate-900">
                老师您好！
              </span>
            </div>
            <button
              type="button"
              aria-label="关闭 AI 上新引导"
              onClick={() => dismissWorkbenchGuide(true)}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
          <p className="mt-2 leading-5 text-slate-700">
            智学系统新上线「
            <strong className="text-slate-900">
              AI 一键直接生成教学质量报告
            </strong>
            」，上传模板和成绩（问卷可选）即可成稿，快来试试吧！
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => dismissWorkbenchGuide(true)}
              className="text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
            >
              知道了，不再提示
            </button>
            <Link
              href="/teacher/quality-reports/standalone"
              onClick={() => dismissWorkbenchGuide(true)}
              className={`${mascotStyles.orbButton} inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-95`}
            >
              一键生成质量报告
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        </aside>
      ) : showProactiveBubble && alerts.length > 0 && !open ? (
        <aside
          aria-label="教师 AI 助手主动提醒"
          aria-live="polite"
          style={{
            left: Math.max(
              viewport.left + 12,
              Math.min(
                fitsRight
                  ? point.x + ASSISTANT_SIZE + 14
                  : point.x - Math.min(288, viewport.width - 24) - 14,
                viewport.left +
                  viewport.width -
                  Math.min(288, viewport.width - 24) -
                  12,
              ),
            ),
            top: Math.max(
              viewport.top + 12,
              Math.min(
                point.y + ASSISTANT_SIZE / 2 - 52,
                viewport.top + viewport.height - 120,
              ),
            ),
            width: Math.min(288, Math.max(220, viewport.width - 24)),
          }}
          className={`${mascotStyles.guideBubble} fixed z-40 rounded-2xl border border-sky-200/80 bg-white p-3 text-xs shadow-lg`}
        >
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                dismissProactiveBubble();
                setOpen(true);
              }}
              className="min-w-0 flex-1 text-left"
            >
              <p className="font-bold text-sky-800">AI 小助手提醒</p>
              <p className="mt-0.5 leading-5 text-slate-600">
                {alerts.map((a) => a.title).join(" · ")}，点我一键处理。
              </p>
            </button>
            <button
              type="button"
              aria-label="暂时关闭 AI 主动提醒"
              onClick={dismissProactiveBubble}
              className="shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </aside>
      ) : null}
      <span id={`${panelId}-movement`} className="sr-only">
        点击打开或收起助手，拖到左右边缘可收成标签。聚焦后可用方向键移动，按
        Shift 加快移动。
      </span>
      <div role="status" className="sr-only">
        {position.status}
      </div>
      {open && expanded ? (
        <div
          aria-hidden="true"
          className="ai-backdrop-fade fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[2px]"
          onClick={() => {
            setExpanded(false);
            close();
          }}
        />
      ) : null}
      {open ? (
        <aside
          id={panelId}
          ref={panel}
          aria-label="教师 AI 助手面板"
          data-teacher-assistant-panel
          data-chart-motion="true"
          role="dialog"
          style={{
            top: viewport.top + (expanded ? 24 : 12),
            height: viewport.height - (expanded ? 48 : 24),
            maxWidth: viewport.width - 24,
          }}
          className={`${styles.panel} ai-drawer-pop fixed z-50 flex flex-col overflow-hidden rounded-[24px] border border-slate-900/[0.08] shadow-[0_24px_60px_-16px_rgba(15,23,42,0.24),0_4px_16px_-4px_rgba(2,132,199,0.12)] transition-[width,right,left,top,height] duration-300 ease-out ${
            expanded
              ? "left-1/2 w-[min(920px,calc(100vw-2.5rem))] -translate-x-1/2"
              : "right-3 w-[432px]"
          }`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setExpanded(false);
              close();
            }
          }}
        >
          <header
            className={`${styles.header} flex shrink-0 items-center gap-2.5`}
          >
            <TeacherAssistantMascot
              className="size-9 shrink-0"
              thinking={assistantBusy}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h2 className="text-[15px] font-bold text-slate-950">
                  智学教师助手
                </h2>
                <span className="rounded-full bg-sky-100/85 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  {expanded ? "大窗工作台" : "侧边抽屉"}
                </span>
              </div>
              {courses.length > 0 ? (
                <div className="mt-0.5 flex items-center gap-0.5 text-[11.5px] text-slate-500">
                  <span className="shrink-0">当前课程 ·</span>
                  <select
                    aria-label="切换当前课程"
                    data-assistant-course-select
                    className="max-w-[165px] cursor-pointer truncate font-semibold text-sky-800 focus:outline-none"
                    onChange={(event) =>
                      setSelectedCourseId(event.target.value)
                    }
                    value={activeCourse?.id ?? ""}
                  >
                    <option value="">全部课程</option>
                    {courses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  找页面、办事项、排查问题
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                aria-label="新对话"
                onClick={() => {
                  setIntro(false);
                  setSessionKey((prev) => prev + 1);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-sky-800"
                title="清空当前记录，开启新对话"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                新对话
              </button>
              <button
                type="button"
                aria-label={expanded ? "收起为侧边抽屉" : "展开大窗工作台"}
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-sky-800"
                title={expanded ? "收起为侧边抽屉" : "展开大窗工作台"}
              >
                {expanded ? (
                  <>
                    <Minimize2 className="size-3.5" aria-hidden="true" />
                    收起
                  </>
                ) : (
                  <>
                    <Maximize2 className="size-3.5" aria-hidden="true" />
                    大窗
                  </>
                )}
              </button>
              <button
                type="button"
                aria-label="收起教师 AI 助手"
                onClick={() => {
                  setExpanded(false);
                  close();
                }}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-900"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {!intro ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/90 px-4 py-1.5 text-[11.5px] text-slate-600">
              <span className="truncate">
                当前教务上下文：
                <strong className="font-semibold text-slate-800">
                  {activeCourse ? activeCourse.name : "全部课程"}
                </strong>
              </span>
              <span className="shrink-0 font-semibold text-sky-700">
                可随时追问
              </span>
            </div>
          ) : null}

          {intro ? (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
              <TeacherAssistantIntro onFinish={finishIntro} />
            </div>
          ) : null}
          <div hidden={intro} className="min-h-0 flex-1">
            <TeacherAssistantConversation
              key={sessionKey}
              alerts={alerts}
              courseId={activeCourse?.id}
              classroomId={
                activeCourse?.id === currentCourse?.id ? classroomId : undefined
              }
              area={area}
              onBusyChange={setAssistantBusy}
              onNavigate={() => {
                setExpanded(false);
                close();
              }}
            />
          </div>

          {!intro ? (
            <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-white px-4 py-1.5">
              <button
                type="button"
                onClick={() => setIntro(true)}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <CircleHelp className="size-3" aria-hidden="true" />
                使用引导
              </button>
              <button
                type="button"
                onClick={position.reset}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                重置悬浮位置
              </button>
            </footer>
          ) : null}
        </aside>
      ) : null}
    </>
  );
}
