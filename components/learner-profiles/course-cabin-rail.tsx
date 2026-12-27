"use client";

import {
  Award,
  ClipboardList,
  Compass,
  NotebookPen,
  Sparkles,
  Target,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";
import {
  StudentPageLink,
  useCourseHref,
} from "@/components/dashboard/student-page-link";
import {
  useCourseWorkspaceDeck,
} from "@/components/learner-profiles/course-workspace-deck";
import {
  panelKeyFromLocation,
  parseStudentCourseLocation,
  studentCourseTabHref,
  type StudentCourseLocation,
  type StudentGrowthSection,
  type WorkspacePanelKey,
} from "@/services/courses/student-workspace";

type CabinKey = "overview" | "tasks" | "knowledge" | "results";

interface CabinNavItem {
  key: CabinKey;
  panelKey: WorkspacePanelKey;
  title: string;
  subtitle: string;
  href: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  iconClass: string;
  activeClass: string;
}

function cabinFromPanelKey(panelKey: WorkspacePanelKey): CabinKey {
  if (panelKey === "overview") return "overview";
  if (panelKey === "tasks") return "tasks";
  if (panelKey === "growth:knowledge") return "knowledge";
  return "results";
}

function PendingDot({ forcePending = false }: { forcePending?: boolean }) {
  const { pending } = useLinkStatus();
  if (!pending && !forcePending) return null;
  return (
    <span role="status" className="ml-auto inline-flex items-center">
      <span className="sr-only">加载中…</span>
      <span
        aria-hidden="true"
        className="size-3 rounded-full border-2 border-sky-600 border-e-transparent motion-safe:animate-spin"
      />
    </span>
  );
}

function CabinLink({
  item,
  active,
  shouldPrefetch,
  pending,
  onIntent,
  onNavigate,
}: {
  item: CabinNavItem;
  active: boolean;
  shouldPrefetch: boolean;
  pending: boolean;
  onIntent: () => void;
  onNavigate?: (href: string) => boolean;
}) {
  const href = useCourseHref(item.href);
  const Icon = item.icon;
  return (
    <Link
      href={href}
      scroll={false}
      prefetch={shouldPrefetch ? true : false}
      aria-current={active ? "page" : undefined}
      onMouseEnter={onIntent}
      onFocus={onIntent}
      onNavigate={
        onNavigate
          ? (event) => {
              if (onNavigate(href)) {
                event.preventDefault();
              }
            }
          : undefined
      }
      className={`group flex shrink-0 items-start gap-3 rounded-xl border-[1.5px] px-3.5 py-3 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
        active
          ? item.activeClass
          : "border-transparent bg-transparent hover:border-slate-200/70 hover:bg-slate-50"
      }`}
    >
      <span
        className={`mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] transition-transform duration-150 group-hover:scale-105 ${item.iconClass}`}
      >
        <Icon aria-hidden={true} className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span
            className={`truncate text-[14px] leading-snug font-bold ${
              active
                ? "text-slate-900"
                : "text-slate-700 group-hover:text-slate-900"
            }`}
          >
            {item.title}
          </span>
          <PendingDot forcePending={pending} />
        </span>
        <span className="mt-0.5 block truncate text-[11.5px] leading-tight text-slate-500">
          {item.subtitle}
        </span>
      </span>
    </Link>
  );
}

export function CourseCabinRail({
  courseId,
  classroomId,
  location,
  readOnly,
}: {
  courseId: string;
  classroomId: string;
  location: StudentCourseLocation;
  readOnly: boolean;
}) {
  const deck = useCourseWorkspaceDeck();
  const scoped = new URLSearchParams({ courseId, classroomId }).toString();
  const wrongHref = `/student/wrong-questions?${new URLSearchParams({
    courseId,
    backCourseId: courseId,
    backClassroomId: classroomId,
  }).toString()}`;

  const currentPanelKey =
    deck?.activePanelKey ?? panelKeyFromLocation(location);
  const activeCabin = cabinFromPanelKey(currentPanelKey);

  const [prefetchedKeys, setPrefetchedKeys] = useState<
    Partial<Record<WorkspacePanelKey, true>>
  >({});

  const markPrefetch = useCallback((key: WorkspacePanelKey) => {
    setPrefetchedKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);

  // 首屏稳定后错峰预取其余 3 个大工作区，保证首次点击也几乎秒开
  useEffect(() => {
    const order: WorkspacePanelKey[] = [
      "overview",
      "tasks",
      "growth:knowledge",
      "growth:profile",
    ].filter((key) => key !== currentPanelKey) as WorkspacePanelKey[];
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    order.forEach((key, index) => {
      timers.push(
        setTimeout(() => {
          setPrefetchedKeys((prev) =>
            prev[key] ? prev : { ...prev, [key]: true },
          );
        }, 650 + index * 260),
      );
    });
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
    // 仅在切换课程/教学班后重新安排一次错峰预取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, classroomId]);

  const items: CabinNavItem[] = [
    {
      key: "overview",
      panelKey: "overview",
      title: "课程总览",
      subtitle: "今日焦点与关键状态",
      href: studentCourseTabHref(courseId, classroomId, "overview"),
      icon: Sparkles,
      iconClass: "bg-sky-50 text-sky-700",
      activeClass:
        "border-sky-200 bg-sky-50/75 shadow-[0_1px_3px_rgba(3,105,161,0.06)]",
    },
    {
      key: "tasks",
      panelKey: "tasks",
      title: "任务与记录",
      subtitle: "签到 · 作业 · 考试 · 问卷",
      href: studentCourseTabHref(courseId, classroomId, "tasks"),
      icon: ClipboardList,
      iconClass: "bg-blue-50 text-blue-700",
      activeClass:
        "border-blue-200 bg-blue-50/70 shadow-[0_1px_3px_rgba(29,78,216,0.06)]",
    },
    {
      key: "knowledge",
      panelKey: "growth:knowledge",
      title: "章节与图谱",
      subtitle: "章节掌握 · 交互图谱",
      href: studentCourseTabHref(courseId, classroomId, "growth", "knowledge"),
      icon: Compass,
      iconClass: "bg-emerald-50 text-emerald-700",
      activeClass:
        "border-emerald-200 bg-emerald-50/70 shadow-[0_1px_3px_rgba(4,120,87,0.06)]",
    },
    {
      key: "results",
      panelKey: "growth:profile",
      title: "成绩与画像",
      subtitle: "总评构成 · 趋势 · 雷达",
      href: studentCourseTabHref(courseId, classroomId, "growth", "profile"),
      icon: Award,
      iconClass: "bg-indigo-50 text-indigo-700",
      activeClass:
        "border-indigo-200 bg-indigo-50/70 shadow-[0_1px_3px_rgba(67,56,202,0.06)]",
    },
  ];

  return (
    <aside
      aria-label="课程工作区导航"
      className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.03),0_4px_16px_rgba(15,23,42,0.02)] lg:sticky lg:top-6 lg:p-4"
    >
      <p className="hidden px-2.5 pb-2.5 text-[11.5px] font-bold tracking-wider text-slate-400 lg:block">
        选择工作区
      </p>
      <nav
        aria-label="课程学习中心工作区切换"
        className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0"
      >
        {items.map((item) => {
          const isCached = deck?.isCached(item.panelKey) ?? false;
          return (
            <CabinLink
              key={item.key}
              item={item}
              active={activeCabin === item.key}
              shouldPrefetch={!isCached && Boolean(prefetchedKeys[item.panelKey])}
              pending={deck?.pendingKey === item.panelKey}
              onIntent={() => markPrefetch(item.panelKey)}
              onNavigate={
                deck
                  ? (href) => deck.tryInstantSwitch(item.panelKey, href)
                  : undefined
              }
            />
          );
        })}
      </nav>

      <div className="mt-3 border-t border-slate-100 pt-3 lg:mt-4 lg:pt-4">
        <p className="hidden px-2.5 pb-2.5 text-[11.5px] font-bold tracking-wider text-slate-400 lg:block">
          快捷行动
        </p>
        <div className="flex flex-wrap gap-2 lg:flex-col">
          {!readOnly && (
            <StudentPageLink
              href={`/student/recommendations?view=generate&${scoped}`}
              className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-sky-700 px-3.5 py-2 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(3,105,161,0.18)] transition hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 lg:w-full"
            >
              <Target aria-hidden="true" className="size-4 shrink-0" />
              发起自主练习
            </StudentPageLink>
          )}
          <StudentPageLink
            href={wrongHref}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 lg:w-full"
          >
            <NotebookPen
              aria-hidden="true"
              className="size-4 shrink-0 text-slate-500"
            />
            查看本课程错题
          </StudentPageLink>
        </div>
      </div>
    </aside>
  );
}

function SubPillLink({
  href: path,
  active,
  label,
  shouldPrefetch = false,
  pending = false,
  onIntent,
  onNavigate,
}: {
  href: string;
  active: boolean;
  label: string;
  shouldPrefetch?: boolean;
  pending?: boolean;
  onIntent?: () => void;
  onNavigate?: (href: string) => boolean;
}) {
  const href = useCourseHref(path);
  return (
    <Link
      href={href}
      scroll={false}
      prefetch={shouldPrefetch ? true : false}
      aria-current={active ? "page" : undefined}
      onMouseEnter={onIntent}
      onFocus={onIntent}
      onNavigate={
        onNavigate
          ? (event) => {
              if (onNavigate(href)) {
                event.preventDefault();
              }
            }
          : undefined
      }
      className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 ${
        active
          ? "bg-white text-sky-800 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
          : "text-slate-600 hover:text-slate-900"
      }`}
    >
      <span>{label}</span>
      <PendingDot forcePending={pending} />
    </Link>
  );
}

export function CourseCabinSubTabs({
  courseId,
  classroomId,
  group,
  initialSection,
}: {
  courseId: string;
  classroomId: string;
  group: "knowledge" | "results";
  initialSection: StudentGrowthSection;
}) {
  const deck = useCourseWorkspaceDeck();
  const query = useSearchParams();
  const parsed = parseStudentCourseLocation(
    query.get("tab") ?? undefined,
    query.get("section") ?? undefined,
  );
  const isKnowledgeGroup = group === "knowledge";
  const [prefetchSibling, setPrefetchSibling] = useState(false);

  // 进入「成绩与画像」后空闲预取另一个子视图（能力画像 <-> 成绩趋势与记录）
  useEffect(() => {
    if (isKnowledgeGroup) return;
    const timer = setTimeout(() => setPrefetchSibling(true), 450);
    return () => clearTimeout(timer);
  }, [isKnowledgeGroup]);

  const activeSection: StudentGrowthSection = isKnowledgeGroup
    ? parsed?.tab === "growth" &&
      (parsed.section === "knowledge" || parsed.section === "path")
      ? parsed.section
      : initialSection
    : deck?.activePanelKey === "growth:trends"
      ? "trends"
      : deck?.activePanelKey === "growth:profile"
        ? "profile"
        : initialSection;

  const tabs: Array<{ id: StudentGrowthSection; label: string }> =
    isKnowledgeGroup
      ? [
          { id: "knowledge", label: "章节掌握" },
          { id: "path", label: "知识图谱" },
        ]
      : [
          { id: "profile", label: "能力画像" },
          { id: "trends", label: "成绩趋势与记录" },
        ];

  return (
    <nav
      aria-label={
        isKnowledgeGroup ? "章节与图谱视图切换" : "成绩与画像视图切换"
      }
      className="inline-flex rounded-xl bg-slate-100 p-1"
    >
      {tabs.map((tab) => {
        const targetPanelKey: WorkspacePanelKey =
          tab.id === "profile"
            ? "growth:profile"
            : tab.id === "trends"
              ? "growth:trends"
              : "growth:knowledge";
        const isCached = deck?.isCached(targetPanelKey) ?? false;
        return (
          <SubPillLink
            key={tab.id}
            href={studentCourseTabHref(courseId, classroomId, "growth", tab.id)}
            active={activeSection === tab.id}
            label={tab.label}
            shouldPrefetch={!isKnowledgeGroup && !isCached && prefetchSibling}
            pending={!isKnowledgeGroup && deck?.pendingKey === targetPanelKey}
            onIntent={
              isKnowledgeGroup ? undefined : () => setPrefetchSibling(true)
            }
            onNavigate={
              isKnowledgeGroup
                ? (href) => {
                    if (tab.id !== activeSection) {
                      window.history.pushState(null, "", href);
                    }
                    return true;
                  }
                : deck
                  ? (href) => deck.tryInstantSwitch(targetPanelKey, href)
                  : undefined
            }
          />
        );
      })}
    </nav>
  );
}
