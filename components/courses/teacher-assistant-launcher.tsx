"use client";

import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { TeacherAssistantConversation } from "./teacher-assistant-conversation";
import { TeacherAssistantIntro } from "./teacher-assistant-intro";
import { TeacherAssistantMascot } from "./teacher-assistant-mascot";
import mascotStyles from "./teacher-assistant-mascot.module.css";
import { ASSISTANT_SIZE, useAssistantPosition } from "./use-assistant-position";
import { useTeacherAssistantVisibility } from "./teacher-assistant-preferences";
import {
  assistantCatalog,
  assistantTopics,
  type AssistantTopic,
} from "@/services/course-analytics/teacher-assistant-catalog";

type Course = { id: string; name: string; courseNo: string; term: string };
const introKey = "zhixue:teacher-assistant:intro:v1";
const reportGuideKeyPrefix = "zhixue:teacher-assistant:report-guide:v1:";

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
  courses,
  teacherId,
}: {
  courses: Course[];
  teacherId: string;
}) {
  const pathname = usePathname();
  const query = useSearchParams();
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
      teacherId={teacherId}
      currentCourse={currentCourse}
      classroomId={classroomId}
      area={currentArea(pathname)}
    />
  );
}

function AssistantPanel({
  teacherId,
  currentCourse,
  classroomId,
  area,
}: {
  teacherId: string;
  currentCourse?: Course;
  classroomId?: string;
  area: AssistantTopic;
}) {
  const panelId = useId();
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [intro, setIntro] = useState(false);
  const [showWorkbenchGuide, setShowWorkbenchGuide] = useState(false);
  const [panelHeight, setPanelHeight] = useState(480);
  const seenIntro = useRef(false);
  const position = useAssistantPosition(teacherId);
  const guideStorageKey = `${reportGuideKeyPrefix}${teacherId}`;

  useEffect(() => {
    if (area !== "WORKBENCH") {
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
  }, [area, guideStorageKey]);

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
    if (!open || !panel.current) return;
    const measure = () =>
      setPanelHeight(panel.current?.getBoundingClientRect().height ?? 480);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, [open]);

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
  const panelWidth = Math.min(400, Math.max(0, viewport.width - 24));
  const fitsRight =
    point.x + ASSISTANT_SIZE + 12 + panelWidth <=
    viewport.left + viewport.width - 12;
  const fitsLeft = point.x - panelWidth - 12 >= viewport.left + 12;
  const stacked = !fitsRight && !fitsLeft;
  const above = Math.max(0, point.y - viewport.top - 24);
  const below = Math.max(
    0,
    viewport.top + viewport.height - point.y - ASSISTANT_SIZE - 24,
  );
  const maxHeight = Math.max(
    64,
    stacked ? Math.max(above, below) : viewport.height - 24,
  );
  const visibleHeight = Math.min(panelHeight, maxHeight);
  const idealLeft = fitsRight
    ? point.x + ASSISTANT_SIZE + 12
    : point.x - panelWidth - 12;
  const left = Math.max(
    viewport.left + 12,
    Math.min(idealLeft, viewport.left + viewport.width - panelWidth - 12),
  );
  const top = Math.max(
    viewport.top + 12,
    Math.min(
      stacked
        ? above >= below
          ? point.y - visibleHeight - 12
          : point.y + ASSISTANT_SIZE + 12
        : point.y + ASSISTANT_SIZE / 2 - visibleHeight / 2,
      viewport.top + viewport.height - visibleHeight - 12,
    ),
  );
  return (
    <>
      <div
        className="fixed top-0 left-0 z-40"
        data-teacher-assistant-near-bottom={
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
          title={
            dock
              ? "展开教师 AI 助手，也可拖出边缘"
              : "教师 AI 助手 · 点击提问，拖动换位置"
          }
          className={`relative flex h-full w-full touch-none items-center justify-center border select-none focus-visible:outline-2 focus-visible:outline-violet-700 ${
            dock
              ? `${mascotStyles.dockButton} cursor-pointer border-transparent text-white hover:opacity-95 focus-visible:-outline-offset-2 ${dock === "left" ? "rounded-e-xl border-s-0" : "rounded-s-xl border-e-0"}`
              : `${mascotStyles.orbButton} ${position.dragging ? "cursor-grabbing border-white ring-4 ring-indigo-300/60" : `${mascotStyles.float} cursor-grab border-white/60`} rounded-full p-[3px] focus-visible:outline-offset-2`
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
              <TeacherAssistantMascot greeting={open && intro} />
              {showWorkbenchGuide && !open ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1.5 -right-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white shadow-sm"
                >
                  上新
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
      ) : null}
      <span id={`${panelId}-movement`} className="sr-only">
        点击打开或收起助手，拖到左右边缘可收成标签。聚焦后可用方向键移动，按
        Shift 加快移动。
      </span>
      <div role="status" className="sr-only">
        {position.status}
      </div>
      {open ? (
        <section
          id={panelId}
          ref={panel}
          aria-label="教师 AI 助手面板"
          data-teacher-assistant-panel
          style={{
            left,
            top,
            width: panelWidth,
            maxHeight,
          }}
          className="fixed z-40 overflow-y-auto overscroll-contain rounded-2xl border border-violet-100 bg-white p-4 shadow-xl"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              close();
            }
          }}
        >
          <div className="mb-3 flex items-start justify-between gap-2">
            <div>
              <h2 className="font-semibold text-slate-950">教师 AI 助手</h2>
              <p className="mt-1 text-sm text-slate-600">
                想找页面、办事项，还是排查问题？直接告诉我。
              </p>
            </div>
            <button
              type="button"
              aria-label="收起教师 AI 助手"
              onClick={close}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {intro ? <TeacherAssistantIntro onFinish={finishIntro} /> : null}
          <div hidden={intro}>
            <TeacherAssistantConversation
              courseId={currentCourse?.id}
              courseName={currentCourse?.name}
              classroomId={classroomId}
              area={area}
              onNavigate={close}
            />
          </div>
          {!intro ? (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => setIntro(true)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100"
              >
                <CircleHelp className="size-3.5" aria-hidden="true" />
                使用引导
              </button>
              <button
                type="button"
                onClick={position.reset}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                重置悬浮位置
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
