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
import React, { useState } from "react";
import { withClassroomQuery } from "@/lib/course-classroom";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";

const COLLAPSED_CLASSROOM_LIMIT = 5;
const CLASSROOM_COLLAPSE_THRESHOLD = 6;

type WorkspaceGroupTone = "sky" | "indigo" | "amber" | "emerald";

interface WorkspaceGroupItem {
  id?: string;
  title: string;
  description: string;
  path: string;
  icon: typeof Users;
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
        title: "成绩台账",
        description: "成绩录入与目标达成度",
        path: "gradebook",
        icon: ClipboardList,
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
    ],
  },
  {
    title: "评价分析",
    tone: "amber",
    classroomScoped: true,
    items: [
      {
        title: "学情分析",
        description: "教学进度与结课分析",
        path: "analytics",
        icon: BarChart3,
      },
      {
        title: "结课问卷",
        description: "发放问卷与反馈统计",
        path: "surveys",
        icon: MessageSquareText,
      },
      {
        title: "教学质量报告",
        description: "生成并导出本课程与班级待审查 DOCX 质量报告",
        path: "quality-report",
        icon: FileChartColumn,
      },
    ],
  },
  {
    title: "题目与题库",
    tone: "emerald",
    classroomScoped: false,
    items: [
      {
        title: "题目关联",
        description: "知识点批量关联确认",
        path: "question-mapping",
        icon: ListChecks,
      },
      {
        title: "题库管理",
        description: "维护本课程题库题目",
        path: "/teacher/questions",
        icon: BookOpenCheck,
      },
      {
        id: "course-content-coverage",
        title: "内容覆盖自检",
        description: "检查知识点绑题、考核方案与评分证据覆盖度",
        path: "content-coverage",
        icon: PackageOpen,
      },
    ],
  },
];

const CLASSROOM_ACTIVITY_GROUP: WorkspaceGroup = {
  title: "课堂活动",
  tone: "indigo",
  classroomScoped: true,
  items: [
    {
      title: "课堂签到",
      description: "发起与管理课堂签到",
      path: "check-in",
      icon: CalendarCheck,
    },
    {
      title: "发布作业",
      description: "创建并布置班级作业",
      path: "/teacher/assignments/new",
      icon: NotebookPen,
    },
    {
      title: "课程通知",
      description: "向本班发送课程通知",
      path: "announcements",
      icon: Megaphone,
    },
    {
      title: "考试管理",
      description: "组卷排考与监考分析",
      path: "/teacher/exams",
      icon: FilePenLine,
    },
    {
      title: "随机选人",
      description: "课堂随机点名互动",
      path: "random-picker",
      icon: Shuffle,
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
}: {
  courseId: string;
  classrooms: Array<{
    id: string;
    name: string;
    studentCount?: number;
    joinCode?: string;
  }>;
  initialClassroomId?: string;
}) {
  const query = useSearchParams();
  const [activeGroup, setActiveGroup] = useRememberedSelection<string>(
    "workspace-group",
    "教学管理",
    LEFT_TAB_GROUPS.map((group) => group.title),
  );
  const [rememberedClassroomId, setClassroomId] = useRememberedSelection(
    "workspace-classroom",
    classrooms[0]?.id ?? "",
    classrooms.map((classroom) => classroom.id),
  );
  const requestedClassroomId = query?.get("classroomId") ?? initialClassroomId;
  const classroomId = classrooms.some(
    (item) => item.id === requestedClassroomId,
  )
    ? (requestedClassroomId ?? "")
    : classrooms.some((item) => item.id === rememberedClassroomId)
      ? rememberedClassroomId
      : (classrooms[0]?.id ?? "");

  const activeClassroom =
    classrooms.find((item) => item.id === classroomId) ?? null;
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

  function selectClassroom(nextId: string) {
    setClassroomId(nextId);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("classroomId", nextId);
      window.history.replaceState(null, "", url);
    }
  }

  function resolveItemHref(group: WorkspaceGroup, path: string): string {
    if (!group.classroomScoped) {
      if (path === "/teacher/questions") {
        return `/teacher/questions?courseId=${encodeURIComponent(courseId)}`;
      }
      return `/teacher/courses/${courseId}/${path}`;
    }
    if (group.title === "评价分析" && path === "analytics") {
      return withClassroomQuery(
        `/teacher/results?courseId=${encodeURIComponent(courseId)}`,
        classroomId,
      );
    }
    if (group.title === "课堂活动" && !classroomId) {
      return `/teacher/courses/${courseId}/classrooms`;
    }
    const baseHref = path.startsWith("/")
      ? path === "/teacher/exams"
        ? `${path}?courseId=${encodeURIComponent(courseId)}&fromCourseId=${encodeURIComponent(courseId)}`
        : path
      : `/teacher/courses/${courseId}/${path}`;
    return withClassroomQuery(baseHref, classroomId);
  }

  return (
    <div className="space-y-4">
      {/* 方案 H：紧凑班级胶囊切换栏（消除单班大片留白，同时保留多班收敛与快速切换） */}
      <section
        aria-label="授课班级切换"
        className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-slate-200/90 px-4 py-3 shadow-[var(--shadow-card)]"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="shrink-0 text-xs font-semibold text-slate-600">
            当前授课班级：
          </span>
          {visibleClassrooms.map((classroom) => {
            const selected = classroom.id === classroomId;
            return (
              <button
                aria-pressed={selected}
                className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                  selected
                    ? "border-sky-600 bg-sky-50 text-sky-800 ring-1 ring-sky-200"
                    : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50/40 hover:text-sky-800"
                }`}
                key={classroom.id}
                onClick={() => selectClassroom(classroom.id)}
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
                onChange={(event) => selectClassroom(event.target.value)}
                value={classroomId}
              >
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

      {/* 方案 H3：左侧 3 Tab 统一 2 行短条 + 底部当前班级速览 ＋ 右侧常驻「课堂活动（5）」自然等高 */}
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
                  !activeTabMeta.classroomScoped
                    ? "bg-emerald-50 text-emerald-800"
                    : activeClassroom
                      ? "bg-sky-50 text-sky-800"
                      : "bg-amber-50 text-amber-800"
                }`}
              >
                {!activeTabMeta.classroomScoped
                  ? "课程级通用"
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
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {group.items.map(
                    ({ id, title, description, path, icon: Icon }, index) => {
                      const spanFullRow =
                        group.items.length === 3 && index === 2;
                      return (
                        <Link
                          className={`group flex min-w-0 items-center gap-3.5 rounded-[10px] border border-slate-200/90 bg-white px-4 py-3.5 transition-colors hover:border-sky-300 hover:bg-sky-50/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                            spanFullRow ? "sm:col-span-2" : ""
                          }`}
                          href={resolveItemHref(group, path)}
                          id={id}
                          key={path}
                        >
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

          {activeClassroom ? (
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

        {/* 右侧常驻：课堂活动（5 项高频动作零切换直达） */}
        <aside
          aria-label="课堂活动"
          className="bg-card flex flex-col rounded-[10px] border border-t-[3px] border-indigo-200/80 border-t-indigo-600 p-4 shadow-[var(--shadow-card)] sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100/80 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">
              {CLASSROOM_ACTIVITY_GROUP.title}
            </h2>
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${
                activeClassroom
                  ? "bg-indigo-50 text-indigo-800"
                  : "bg-amber-50 text-amber-800"
              }`}
            >
              {activeClassroom
                ? `${activeClassroom.name} · ${CLASSROOM_ACTIVITY_GROUP.items.length} 项`
                : "需先创建班级"}
            </span>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-2">
            {CLASSROOM_ACTIVITY_GROUP.items.map(
              ({ id, title, description, path, icon: Icon }) => (
                <Link
                  className="group flex min-w-0 items-center gap-3 rounded-[9px] border border-slate-200/90 bg-white px-3.5 py-2.5 transition-colors hover:border-indigo-300 hover:bg-indigo-50/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                  href={resolveItemHref(CLASSROOM_ACTIVITY_GROUP, path)}
                  id={id}
                  key={path}
                >
                  <span
                    className={`flex size-8 shrink-0 items-center justify-center rounded-[8px] border transition-colors ${ICON_TONE_CLASSES.indigo}`}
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
        </aside>
      </div>
    </div>
  );
}
