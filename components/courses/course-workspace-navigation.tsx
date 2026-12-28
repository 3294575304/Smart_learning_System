"use client";

import { CopyJoinCodeButton } from "@/components/classrooms/copy-join-code-button";
import { useRememberedSelection } from "@/components/dashboard/navigation-memory";
import {
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  FileChartColumn,
  FilePenLine,
  ListChecks,
  Megaphone,
  MessageSquareText,
  NotebookPen,
  PackageOpen,
  Plus,
  Shuffle,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { useEffect, useState } from "react";
import { withClassroomQuery } from "@/lib/course-classroom";
import { rememberCourseEntryKind } from "@/lib/course-entry-transition";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { courseQuestionWorkbenchHref } from "@/lib/teacher-workbench-course";

const COLLAPSED_CLASSROOM_LIMIT = 5;
const CLASSROOM_COLLAPSE_THRESHOLD = 6;
const ALL_CLASSROOMS_SCOPE = "__ALL__";

type WorkspaceGroupTone = "sky" | "indigo" | "amber" | "emerald";

interface WorkspaceGroupItem {
  id?: string;
  title: string;
  description: string;
  path: string;
  icon: typeof Users;
  tag?: string;
  highlight?: boolean;
}

interface WorkspaceGroup {
  title: string;
  tone: WorkspaceGroupTone;
  classroomScoped: boolean;
  items: WorkspaceGroupItem[];
}

const LEFT_TAB_GROUPS: WorkspaceGroup[] = [
  {
    title: "教学管理",
    tone: "sky",
    classroomScoped: true,
    items: [
      {
        title: "学生名单",
        description: "维护名单与认领状态",
        path: "students",
        icon: Users,
      },
      {
        title: "出勤台账",
        description: "签到记录与出勤汇总",
        path: "attendance",
        icon: CalendarCheck,
      },
      {
        title: "课程画像",
        description: "班级与学生学情画像",
        path: "profiles",
        icon: Users,
      },
      {
        title: "学情分析",
        description: "班级学习情况、章节掌握度与目标达成分析",
        path: "analytics",
        icon: BarChart3,
      },
    ],
  },
  {
    title: "评价分析",
    tone: "amber",
    classroomScoped: true,
    items: [
      {
        title: "形成性评价数据",
        description: "录入、核对并发布平时与考试成绩及目标达成度",
        path: "gradebook",
        icon: ClipboardList,
        tag: "01 核对评价数据",
      },
      {
        title: "结课问卷",
        description: "发放结课问卷并汇总学生自评达成反馈",
        path: "surveys",
        icon: MessageSquareText,
        tag: "02 收集问卷",
      },
      {
        title: "教学质量报告",
        description: "基于本班形成性评价数据与问卷，生成并导出正式 DOCX 报告",
        path: "quality-report",
        icon: FileChartColumn,
        tag: "03 出具报告",
        highlight: true,
      },
    ],
  },
  {
    title: "题目与题库",
    tone: "emerald",
    classroomScoped: false,
    items: [
      {
        title: "题库管理",
        description: "创建、导入或 AI 生成本课程题目",
        path: "/teacher/questions",
        icon: BookOpenCheck,
        tag: "01 建设题库",
      },
      {
        title: "题目关联",
        description: "将题目批量关联到章节与知识点",
        path: "question-mapping",
        icon: ListChecks,
        tag: "02 关联知识点",
      },
      {
        id: "course-content-coverage",
        title: "内容覆盖检查",
        description: "检查知识点绑题、考核方案与评分覆盖度",
        path: "content-coverage",
        icon: PackageOpen,
        tag: "03 覆盖自检",
      },
    ],
  },
];

const CLASSROOM_ACTIVITY_GROUP: WorkspaceGroup = {
  title: "课堂活动",
  tone: "sky",
  classroomScoped: true,
  items: [
    {
      title: "课堂签到",
      description: "发起与管理课堂签到",
      path: "check-in",
      icon: CalendarCheck,
    },
    {
      title: "随机选人",
      description: "课堂随机点名互动",
      path: "random-picker",
      icon: Shuffle,
    },
  ],
};

const TEACHING_ACTIONS_GROUP: WorkspaceGroup = {
  title: "课程任务",
  tone: "indigo",
  classroomScoped: true,
  items: [
    {
      title: "发布作业",
      description: "创建并布置班级作业",
      path: "/teacher/assignments/new",
      icon: NotebookPen,
    },
    {
      title: "发布考试",
      description: "新建考试并安排班级考试时间",
      path: "/teacher/exams/new",
      icon: FilePenLine,
    },
    {
      title: "课程通知",
      description: "向本班发送课程通知",
      path: "announcements",
      icon: Megaphone,
    },
  ],
};

const ICON_TONE_CLASSES: Record<WorkspaceGroupTone, string> = {
  sky: "border-sky-100 bg-sky-50/80 text-sky-700 group-hover:border-sky-200 group-hover:bg-sky-100/70",
  indigo:
    "border-indigo-100 bg-indigo-50/80 text-indigo-700 group-hover:border-indigo-200 group-hover:bg-indigo-100/70",
  amber:
    "border-amber-100 bg-amber-50/80 text-amber-700 group-hover:border-amber-200 group-hover:bg-amber-100/70",
  emerald:
    "border-emerald-100 bg-emerald-50/80 text-emerald-700 group-hover:border-emerald-200 group-hover:bg-emerald-100/70",
};

export function CourseWorkspaceNavigation({
  courseId,
  classrooms,
  initialClassroomId,
  totalStudentCount,
}: {
  courseId: string;
  classrooms: Array<{
    id: string;
    name: string;
    studentCount?: number;
    joinCode?: string;
  }>;
  initialClassroomId?: string;
  totalStudentCount?: number;
}) {
  const query = useSearchParams();

  useEffect(() => {
    rememberCourseEntryKind(courseId, "ready");
  }, [courseId]);

  const supportsAllScope = classrooms.length > 1;
  const resolvedTotalStudents =
    typeof totalStudentCount === "number"
      ? totalStudentCount
      : classrooms.reduce((sum, item) => sum + (item.studentCount ?? 0), 0);

  const [activeGroup, setActiveGroup] = useRememberedSelection<string>(
    "workspace-group",
    "教学管理",
    LEFT_TAB_GROUPS.map((group) => group.title),
  );
  const allowedScopeValues = supportsAllScope
    ? [ALL_CLASSROOMS_SCOPE, ...classrooms.map((classroom) => classroom.id)]
    : classrooms.map((classroom) => classroom.id);
  const defaultScope = supportsAllScope
    ? ALL_CLASSROOMS_SCOPE
    : (classrooms[0]?.id ?? "");

  const [rememberedScope, setRememberedScope] = useRememberedSelection(
    "workspace-classroom",
    defaultScope,
    allowedScopeValues,
  );
  const [rememberedActivityClassId, setRememberedActivityClassId] =
    useRememberedSelection(
      "workspace-activity-classroom",
      classrooms[0]?.id ?? "",
      classrooms.map((classroom) => classroom.id),
    );

  // A cleared URL is intentional after switching back to all classrooms.
  const requestedClassroomId = query
    ? query.get("classroomId")
    : initialClassroomId;
  const selectedScope = classrooms.some(
    (item) => item.id === requestedClassroomId,
  )
    ? (requestedClassroomId ?? "")
    : rememberedScope === ALL_CLASSROOMS_SCOPE && supportsAllScope
      ? ALL_CLASSROOMS_SCOPE
      : classrooms.some((item) => item.id === rememberedScope)
        ? rememberedScope
        : defaultScope;

  const isAllScope = supportsAllScope && selectedScope === ALL_CLASSROOMS_SCOPE;
  const activeClassroom = isAllScope
    ? null
    : (classrooms.find((item) => item.id === selectedScope) ?? null);
  const effectiveActivityClassroomId = activeClassroom
    ? activeClassroom.id
    : classrooms.some((item) => item.id === rememberedActivityClassId)
      ? rememberedActivityClassId
      : (classrooms[0]?.id ?? "");
  const effectiveActivityClassroom =
    classrooms.find((item) => item.id === effectiveActivityClassroomId) ?? null;

  const activeTabMeta =
    LEFT_TAB_GROUPS.find((group) => group.title === activeGroup) ??
    LEFT_TAB_GROUPS[0];
  const [showAllClassrooms, setShowAllClassrooms] = useState(false);
  const canCollapseClassrooms =
    classrooms.length > CLASSROOM_COLLAPSE_THRESHOLD;
  const visibleClassrooms =
    canCollapseClassrooms && !showAllClassrooms
      ? (() => {
          const initial = classrooms.slice(0, COLLAPSED_CLASSROOM_LIMIT);
          if (
            activeClassroom &&
            !initial.some((item) => item.id === activeClassroom.id)
          ) {
            return [
              activeClassroom,
              ...classrooms
                .filter((item) => item.id !== activeClassroom.id)
                .slice(0, COLLAPSED_CLASSROOM_LIMIT - 1),
            ];
          }
          return initial;
        })()
      : classrooms;

  function selectScope(nextScope: string) {
    setRememberedScope(nextScope);
    if (nextScope !== ALL_CLASSROOMS_SCOPE) {
      setRememberedActivityClassId(nextScope);
    }
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextScope === ALL_CLASSROOMS_SCOPE) {
        url.searchParams.delete("classroomId");
      } else {
        url.searchParams.set("classroomId", nextScope);
      }
      window.history.replaceState(null, "", url);
    }
  }

  function resolveItemHref(group: WorkspaceGroup, path: string): string {
    const returnOrigin = {
      type: "course" as const,
      courseId,
      classroomId: activeClassroom?.id ?? null,
    };
    if (!group.classroomScoped) {
      if (path === "/teacher/questions") {
        return withTeacherReturnOrigin(
          courseQuestionWorkbenchHref(courseId),
          returnOrigin,
        );
      }
      return withTeacherReturnOrigin(
        `/teacher/courses/${courseId}/${path}`,
        returnOrigin,
      );
    }
    if (group.title === "教学管理" && path === "analytics") {
      return withTeacherReturnOrigin(
        `/teacher/results?courseId=${encodeURIComponent(courseId)}`,
        returnOrigin,
      );
    }
    if (
      group === CLASSROOM_ACTIVITY_GROUP ||
      group === TEACHING_ACTIONS_GROUP
    ) {
      if (classrooms.length === 0) {
        return `/teacher/courses/${courseId}/classrooms`;
      }
      if (path === "/teacher/exams/new") {
        return withTeacherReturnOrigin(
          withClassroomQuery(
            `${path}?courseId=${encodeURIComponent(courseId)}&fromCourseId=${encodeURIComponent(courseId)}`,
            activeClassroom?.id ?? "",
          ),
          returnOrigin,
        );
      }
      const activityTargetId = effectiveActivityClassroomId;
      const baseHref = path.startsWith("/")
        ? path
        : `/teacher/courses/${courseId}/${path}`;
      return withTeacherReturnOrigin(
        withClassroomQuery(baseHref, activityTargetId),
        returnOrigin,
      );
    }
    const baseHref = path.startsWith("/")
      ? path
      : `/teacher/courses/${courseId}/${path}`;
    return withTeacherReturnOrigin(
      withClassroomQuery(baseHref, activeClassroom?.id ?? ""),
      returnOrigin,
    );
  }

  return (
    <div className="space-y-4">
      {/* 方案 A：支持「全部班级」与单班自由切换（≥2 班自动展示全部班级，单班无冗余） */}
      <section
        aria-label="授课班级切换"
        style={{ animationDelay: "55ms" }}
        className="bg-card tt-ws-col-in flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 px-4 py-3 shadow-[var(--shadow-card)]"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="shrink-0 text-xs font-semibold text-slate-600">
            {supportsAllScope ? "当前查看范围：" : "当前授课班级："}
          </span>
          {supportsAllScope ? (
            <>
              <button
                aria-pressed={isAllScope}
                className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${
                  isAllScope
                    ? "border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/40 hover:text-emerald-800"
                }`}
                onClick={() => selectScope(ALL_CLASSROOMS_SCOPE)}
                type="button"
              >
                <span>全部班级</span>
                <span
                  className={`shrink-0 font-normal tabular-nums ${
                    isAllScope ? "text-emerald-700/90" : "text-slate-400"
                  }`}
                >
                  {classrooms.length}班 · {resolvedTotalStudents}人
                </span>
                {isAllScope ? <span className="sr-only">当前选中</span> : null}
              </button>
              <span
                aria-hidden="true"
                className="mx-0.5 hidden h-5 w-px bg-slate-200 sm:inline-block"
              />
            </>
          ) : null}
          {visibleClassrooms.map((classroom) => {
            const selected = !isAllScope && classroom.id === selectedScope;
            return (
              <button
                aria-pressed={selected}
                className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  selected
                    ? "border-sky-600 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/40 hover:text-sky-800"
                }`}
                key={classroom.id}
                onClick={() => selectScope(classroom.id)}
                type="button"
              >
                <span className="truncate">{classroom.name}</span>
                {typeof classroom.studentCount === "number" ? (
                  <span
                    className={`shrink-0 font-normal tabular-nums ${
                      selected ? "text-sky-700/90" : "text-slate-400"
                    }`}
                  >
                    {classroom.studentCount}人
                  </span>
                ) : null}
                {selected ? <span className="sr-only">当前选中</span> : null}
              </button>
            );
          })}

          <Link
            className="inline-flex min-h-9 items-center gap-1 rounded-[8px] border border-dashed border-slate-300 bg-slate-50/60 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-400 hover:bg-sky-50/50 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
            href={`/teacher/courses/${courseId}/classrooms`}
            id="course-classrooms"
          >
            <Plus aria-hidden="true" className="size-3.5" />
            {classrooms.length === 0 ? "创建课程班级" : "新建 / 管理班级"}
          </Link>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canCollapseClassrooms ? (
            <button
              aria-expanded={showAllClassrooms}
              className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:text-sky-700"
              onClick={() => setShowAllClassrooms((prev) => !prev)}
              type="button"
            >
              {showAllClassrooms ? (
                <>
                  收起部分班级
                  <ChevronUp aria-hidden="true" className="size-3.5" />
                </>
              ) : (
                <>
                  展开全部 {classrooms.length} 个班
                  <ChevronDown aria-hidden="true" className="size-3.5" />
                </>
              )}
            </button>
          ) : null}
          {classrooms.length > 5 ? (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className="shrink-0">快速切换</span>
              <select
                aria-label="选择课程关联班级"
                className="min-h-8 rounded-[8px] border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900"
                onChange={(event) => selectScope(event.target.value)}
                value={selectedScope}
              >
                {supportsAllScope ? (
                  <option value={ALL_CLASSROOMS_SCOPE}>
                    全部班级（{classrooms.length} 个班）
                  </option>
                ) : null}
                {classrooms.map((classroom) => (
                  <option key={classroom.id} value={classroom.id}>
                    {classroom.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </section>

      {/* 方案 H3 + A：左侧 3 Tab 短条 + 底部自适应总览/速览 ＋ 右侧常驻「课堂活动（5）」 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(18.5rem,1fr)] xl:items-stretch">
        <div className="flex min-w-0 flex-col gap-4">
          <nav
            aria-label="课程功能"
            className="bg-card rounded-[10px] border border-slate-200/90 p-5 shadow-[var(--shadow-card)]"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div
                aria-label="课程管理分类"
                className="flex min-w-0 flex-wrap gap-2"
                role="tablist"
              >
                {LEFT_TAB_GROUPS.map((group) => (
                  <button
                    aria-controls={`course-workspace-${group.title}`}
                    aria-selected={activeGroup === group.title}
                    className={`min-h-9 rounded-[8px] px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                      activeGroup === group.title
                        ? "bg-sky-700 text-white"
                        : "bg-slate-100/80 text-slate-600 hover:bg-sky-50 hover:text-sky-800"
                    }`}
                    id={`course-workspace-tab-${group.title}`}
                    key={group.title}
                    onClick={() => setActiveGroup(group.title)}
                    onKeyDown={(event) => {
                      const index = LEFT_TAB_GROUPS.findIndex(
                        (item) => item.title === group.title,
                      );
                      const next =
                        event.key === "ArrowRight"
                          ? (index + 1) % LEFT_TAB_GROUPS.length
                          : event.key === "ArrowLeft"
                            ? (index + LEFT_TAB_GROUPS.length - 1) %
                              LEFT_TAB_GROUPS.length
                            : event.key === "Home"
                              ? 0
                              : event.key === "End"
                                ? LEFT_TAB_GROUPS.length - 1
                                : null;
                      if (next === null) return;
                      event.preventDefault();
                      const target = LEFT_TAB_GROUPS[next];
                      setActiveGroup(target.title);
                      document
                        .getElementById(`course-workspace-tab-${target.title}`)
                        ?.focus();
                    }}
                    role="tab"
                    tabIndex={activeGroup === group.title ? 0 : -1}
                    type="button"
                  >
                    {group.title}
                    <span
                      className={`ml-1.5 text-xs ${
                        activeGroup === group.title
                          ? "text-sky-100"
                          : "text-slate-400"
                      }`}
                    >
                      {group.items.length}
                    </span>
                  </button>
                ))}
              </div>

              <span
                className={`inline-flex items-center rounded-md px-2.5 py-1 text-xs font-medium ${
                  !activeTabMeta.classroomScoped || isAllScope
                    ? "bg-emerald-50 text-emerald-800"
                    : activeClassroom
                      ? "bg-sky-50 text-sky-800"
                      : "bg-amber-50 text-amber-800"
                }`}
              >
                {!activeTabMeta.classroomScoped
                  ? "课程级通用"
                  : isAllScope
                    ? "当前作用于：全部班级（全课汇总）"
                    : activeClassroom
                      ? `当前作用于：${activeClassroom.name}`
                      : "请先创建课程班级"}
              </span>
            </div>

            {LEFT_TAB_GROUPS.map((group) => (
              <section
                key={group.title}
                role="tabpanel"
                id={`course-workspace-${group.title}`}
                aria-labelledby={`course-workspace-tab-${group.title}`}
                hidden={activeGroup !== group.title}
              >
                <div
                  className={`grid grid-cols-1 gap-3 ${
                    group.items.length === 3
                      ? "md:grid-cols-3"
                      : "sm:grid-cols-2"
                  }`}
                >
                  {group.items.map(
                    ({
                      id,
                      title,
                      description,
                      path,
                      icon: Icon,
                      tag,
                      highlight,
                    }) => {
                      const isThreeCol = group.items.length === 3;
                      return (
                        <Link
                          className={`group flex min-w-0 rounded-[10px] border px-4 py-3.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                            isThreeCol
                              ? "flex-col items-start gap-2.5"
                              : "items-center gap-3.5"
                          } ${
                            highlight
                              ? "border-sky-200 bg-sky-50/60 hover:border-sky-400 hover:bg-sky-50"
                              : "border-slate-200/90 bg-white hover:border-sky-300 hover:bg-sky-50/35"
                          }`}
                          href={resolveItemHref(group, path)}
                          id={id}
                          key={path}
                        >
                          {isThreeCol ? (
                            <>
                              <div className="flex w-full items-center justify-between gap-2">
                                {tag ? (
                                  <span className="rounded-full bg-sky-100/80 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                                    {tag}
                                  </span>
                                ) : (
                                  <span />
                                )}
                                <ChevronRight
                                  aria-hidden="true"
                                  className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700"
                                />
                              </div>
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={`flex size-9 shrink-0 items-center justify-center rounded-[9px] border transition-colors ${ICON_TONE_CLASSES[group.tone]}`}
                                >
                                  <Icon aria-hidden="true" className="size-4" />
                                </span>
                                <div className="text-sm font-semibold text-slate-900">
                                  {title}
                                </div>
                              </div>
                              <p className="text-muted-foreground text-xs leading-relaxed">
                                {description}
                              </p>
                            </>
                          ) : (
                            <>
                              <span
                                className={`flex size-9 shrink-0 items-center justify-center rounded-[9px] border transition-colors ${ICON_TONE_CLASSES[group.tone]}`}
                              >
                                <Icon aria-hidden="true" className="size-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-semibold text-slate-900">
                                  {title}
                                </div>
                                <p className="text-muted-foreground mt-0.5 truncate text-xs">
                                  {description}
                                </p>
                              </div>
                              <ChevronRight
                                aria-hidden="true"
                                className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700"
                              />
                            </>
                          )}
                        </Link>
                      );
                    },
                  )}
                </div>
              </section>
            ))}

            {classrooms.length === 0 ? (
              <p className="text-muted-foreground mt-4 text-xs">
                请先创建课程班级，随后可直接发起签到、布置作业、安排考试与管理名单。
              </p>
            ) : null}
          </nav>

          {isAllScope ? (
            <section
              aria-label="全课班级总览"
              className="flex min-w-0 flex-1 flex-col justify-between gap-4 rounded-[10px] border border-emerald-200/80 bg-gradient-to-br from-emerald-50/55 via-white to-white px-4 py-4 shadow-[var(--shadow-card)]"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold tracking-wide text-emerald-700">
                    全课班级总览
                  </span>
                  <span className="text-sm font-semibold text-slate-900 tabular-nums">
                    {classrooms.length} 个授课中班级
                  </span>
                  <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums">
                    共 {resolvedTotalStudents} 名在读学生
                  </span>
                </div>
                <p className="text-xs leading-5 text-slate-500">
                  当前处于「全部班级」视角，进入评价分析或教学管理将默认汇总整门课程；点击上方任意单个班级可查看加入码或进入单班详情。
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link
                  className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  href={withTeacherReturnOrigin(
                    `/teacher/courses/${courseId}/students/import`,
                    { type: "course", courseId },
                  )}
                >
                  批量导入名单
                </Link>
                <Link
                  className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:border-emerald-300 hover:bg-emerald-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  href={`/teacher/courses/${courseId}/classrooms`}
                >
                  管理全部班级
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </section>
          ) : activeClassroom ? (
            <section
              aria-label="当前班级速览"
              className="flex min-w-0 flex-1 flex-col justify-between gap-5 rounded-[10px] border border-sky-200/80 bg-gradient-to-br from-sky-50/60 via-white to-white px-4 py-4 shadow-[var(--shadow-card)]"
            >
              <div className="min-w-0 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold tracking-wide text-sky-700">
                    当前班级速览
                  </span>
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {activeClassroom.name}
                  </span>
                  <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    授课中
                  </span>
                </div>
                <p className="text-xs leading-5 text-slate-500">
                  可在这里查看班级人数、复制加入码，或快速管理名单并进入班级详情。
                </p>
                <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600">
                  {typeof activeClassroom.studentCount === "number" ? (
                    <span className="tabular-nums">
                      在读学生{" "}
                      <strong className="font-semibold text-slate-900">
                        {activeClassroom.studentCount}
                      </strong>{" "}
                      人
                    </span>
                  ) : null}
                  {activeClassroom.joinCode ? (
                    <CopyJoinCodeButton
                      compact
                      joinCode={activeClassroom.joinCode}
                      labelPrefix="加入码"
                    />
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link
                  className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50/50 hover:text-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                  href={withTeacherReturnOrigin(
                    withClassroomQuery(
                      `/teacher/courses/${courseId}/students/import`,
                      activeClassroom.id,
                    ),
                    {
                      type: "course",
                      courseId,
                      classroomId: activeClassroom.id,
                    },
                  )}
                >
                  导入本班名单
                </Link>
                <Link
                  className="inline-flex min-h-8 items-center gap-1 rounded-[8px] border border-sky-200 bg-sky-50/80 px-3 py-1.5 text-xs font-semibold text-sky-800 transition-colors hover:border-sky-300 hover:bg-sky-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                  href={withTeacherReturnOrigin(
                    `/teacher/classrooms/${activeClassroom.id}`,
                    {
                      type: "course",
                      courseId,
                      classroomId: activeClassroom.id,
                    },
                  )}
                >
                  进入班级详情
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </Link>
              </div>
            </section>
          ) : null}
        </div>

        <aside
          aria-label="班级快捷操作"
          className="bg-card space-y-4 rounded-[10px] border border-slate-200 p-4 shadow-[var(--shadow-card)] sm:p-5"
        >
          {[CLASSROOM_ACTIVITY_GROUP, TEACHING_ACTIONS_GROUP].map((group) => {
            const isActivity = group === CLASSROOM_ACTIVITY_GROUP;
            return (
              <section key={group.title} aria-label={group.title}>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-2">
                  <h2
                    className={`text-xs font-semibold ${isActivity ? "text-sky-700" : "text-indigo-700"}`}
                  >
                    {group.title}
                  </h2>
                  {isActivity &&
                    (isAllScope && classrooms.length > 1 ? (
                      <label className="flex items-center gap-1.5 text-xs text-indigo-800">
                        <span className="shrink-0 font-medium">上课班级</span>
                        <select
                          aria-label="课堂活动目标班级"
                          className="max-w-[11rem] rounded-[7px] border border-indigo-200 bg-indigo-50/75 px-2 py-1 text-xs font-semibold text-indigo-900 outline-none focus:border-indigo-400"
                          onChange={(event) =>
                            setRememberedActivityClassId(event.target.value)
                          }
                          value={effectiveActivityClassroomId}
                        >
                          {classrooms.map((classroom) => (
                            <option key={classroom.id} value={classroom.id}>
                              {classroom.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${
                          effectiveActivityClassroom
                            ? "bg-indigo-50 text-indigo-800"
                            : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {effectiveActivityClassroom
                          ? effectiveActivityClassroom.name
                          : "需先创建班级"}
                      </span>
                    ))}
                </div>

                <div className="space-y-2">
                  {group.items.map(
                    ({ id, title, description, path, icon: Icon }) => (
                      <Link
                        className={`group flex min-w-0 items-center gap-3 rounded-[7px] border px-2 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${isActivity ? "border-sky-200 hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-sky-600" : "border-indigo-200 hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-indigo-600"}`}
                        href={resolveItemHref(group, path)}
                        id={id}
                        key={path}
                      >
                        <span
                          className={`flex size-8 shrink-0 items-center justify-center rounded-[8px] border transition-colors ${ICON_TONE_CLASSES[group.tone]}`}
                        >
                          <Icon aria-hidden="true" className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900">
                            {title}
                          </div>
                          <p className="text-muted-foreground truncate text-xs">
                            {description}
                          </p>
                        </div>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-700"
                        />
                      </Link>
                    ),
                  )}
                </div>
              </section>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
