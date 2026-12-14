"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  FilePenLine,
  GitBranch,
  Megaphone,
  School,
  Users,
} from "lucide-react";
import Link from "next/link";
import { TeacherAssignmentProgress } from "@/components/dashboard/teacher-assignment-progress";
import { TeacherCardClassroomFilter } from "@/components/dashboard/teacher-card-classroom-filter";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import { filterDashboardClassroomItems } from "@/services/dashboard/teacher-dashboard-view";
import type { TeacherDashboardData } from "@/services/dashboard/teacher-dashboard";

import styles from "./teacher-workspace.module.css";

import { TEACHER_WORKSPACE_DIRTY } from "./teacher-workspace-refresh";

type Workspace = NonNullable<TeacherDashboardData["workspace"]>;
export function TeacherWorkspaceCards({
  renderedAt,
  workspace,
}: {
  renderedAt: number;
  workspace: Workspace;
}) {
  const [todoClass, setTodoClass] = useState("");
  const [activityClass, setActivityClass] = useState("");
  const [overviewClass, setOverviewClass] = useState("");
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  useEffect(() => {
    let stream: EventSource | undefined;
    let timer: number | undefined;
    let pending: number | undefined;
    const sync = () => {
      if (document.hidden || pending !== undefined) return;
      // Coalesce focus, visibility and bursts of submissions.
      pending = window.setTimeout(() => {
        pending = undefined;
        if (!document.hidden) refresh(() => router.refresh());
      }, 150);
    };
    const pause = () => {
      stream?.close();
      stream = undefined;
      window.clearInterval(timer);
      timer = undefined;
      window.clearTimeout(pending);
      pending = undefined;
    };
    const connect = () => {
      if (document.hidden) return;
      if (timer === undefined) {
        timer = window.setInterval(sync, 15000);
        if (typeof EventSource !== "undefined") {
          stream = new EventSource("/api/teacher/workspace/events");
          stream.onmessage = sync;
        }
      }
    };
    const resume = () => {
      connect();
      sync();
    };
    const visibility = () => (document.hidden ? pause() : resume());
    const check = () => {
      try {
        if (!localStorage.getItem(TEACHER_WORKSPACE_DIRTY)) return;
        localStorage.removeItem(TEACHER_WORKSPACE_DIRTY);
        sync();
      } catch {
        /* Optional cross-page refresh marker. */
      }
    };
    connect();
    check();
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", visibility);
    const onStorage = (event: StorageEvent) => {
      if (event.key === TEACHER_WORKSPACE_DIRTY && event.newValue) check();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      pause();
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("pagehide", pause);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("storage", onStorage);
    };
  }, [router]);
  const todo = filterDashboardClassroomItems(workspace.todo, todoClass, true);
  const recentAssignments = filterDashboardClassroomItems(
    workspace.recentAssignments,
    activityClass,
  ).slice(0, 4);
  const todoMetrics =
    workspace.classroomMetrics.find((item) => item.classroomId === todoClass) ??
    workspace.metrics;
  const overviewMetrics =
    workspace.classroomMetrics.find(
      (item) => item.classroomId === overviewClass,
    ) ?? workspace.metrics;
  function scopedAssignmentsHref(classroomId: string) {
    const params = new URLSearchParams({ courseId: workspace.course.id });
    if (classroomId) params.set("classroomId", classroomId);
    return `/teacher/assignments?${params.toString()}`;
  }
  const base = `/teacher/courses/${workspace.course.id}`;
  const workbenchOrigin = {
    type: "workbench" as const,
    courseId: workspace.course.id,
  };
  const assignmentParams = new URLSearchParams({
    courseId: workspace.course.id,
  });

  const assignmentsHref = `/teacher/assignments?${assignmentParams.toString()}`;
  const profilesHref = `${base}/profiles${overviewClass ? `?classroomId=${overviewClass}` : ""}`;
  const resultsParams = new URLSearchParams({ courseId: workspace.course.id });
  if (overviewClass) resultsParams.set("classroomId", overviewClass);
  const quickLinks = [
    {
      label: "作业管理",
      accent: {
        background: "#eff6ff",
        borderColor: "#dbeafe",
        color: "#1d4ed8",
      },
      description: "布置、批改与公布成绩",
      href: assignmentsHref,
      icon: ClipboardList,
    },
    {
      label: "班级管理",
      accent: {
        background: "#f5f3ff",
        borderColor: "#ede9fe",
        color: "#6d28d9",
      },
      description: "管理班级、成员与邀请码",
      href: "/teacher/classrooms",
      icon: School,
    },
    {
      label: "考试管理",
      accent: {
        background: "#eef2ff",
        borderColor: "#e0e7ff",
        color: "#4338ca",
      },
      description: "组卷、安排考试与查看详情",
      href: `/teacher/exams?courseId=${workspace.course.id}`,
      icon: FilePenLine,
    },
    {
      label: "课程题库",
      accent: {
        background: "#ecfdf5",
        borderColor: "#d1fae5",
        color: "#047857",
      },
      description: "查看当前课程题目",
      href: `/teacher/questions?courseId=${workspace.course.id}`,
      icon: BookOpenCheck,
    },
    {
      label: "学情分析",
      accent: {
        background: "#fffbeb",
        borderColor: "#fef3c7",
        color: "#b45309",
      },
      description: "学情分析与课程评价",
      href: `/teacher/results?${resultsParams.toString()}`,
      icon: BarChart3,
    },
    {
      label: "课程通知",
      accent: {
        background: "#fff1f2",
        borderColor: "#ffe4e6",
        color: "#be123c",
      },
      description: "发布通知与管理历史记录",
      href: `${base}/announcements`,
      icon: Megaphone,
    },
  ];
  const stats = [
    {
      label: "授课班级",
      value: overviewClass ? 1 : workspace.metrics.classroomCount,
      href: `${base}/classrooms`,
      icon: School,
    },
    {
      label: "在读学生",
      value: overviewMetrics.studentCount,
      href: profilesHref,
      icon: Users,
    },
    {
      label: "已发布作业",
      value: overviewMetrics.publishedAssignmentCount,
      href: scopedAssignmentsHref(overviewClass),
      icon: ClipboardList,
    },
    {
      label: "课程可用题目",
      value: workspace.metrics.questionCount,
      href: `/teacher/questions?courseId=${workspace.course.id}`,
      icon: BookOpenCheck,
    },
    {
      label: "正式知识点",
      value: workspace.metrics.conceptCount,
      href: `${base}/knowledge-graph`,
      icon: GitBranch,
    },
  ];
  // 指标卡在六列基准上铺满两行：五张时 3×2 + 2×3，六张时全部 2 列。
  const statFirstRow = Math.ceil(stats.length / 2);
  const statSpan = (index: number) =>
    stats.length % 2 === 0 || index < statFirstRow
      ? "sm:col-span-2"
      : "sm:col-span-3";
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:grid-rows-[auto_20rem_auto]">
      <section
        aria-labelledby="quick-actions-title"
        className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-4 xl:col-start-1 xl:row-start-1`}
      >
        <h2
          id="quick-actions-title"
          className={`${styles.heading} font-semibold`}
        >
          快捷入口
        </h2>
        <div
          aria-label="快捷入口列表"
          role="region"
          className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-3"
        >
          {quickLinks.map(
            ({ label, description, href, icon: Icon, accent }) => (
              <Link
                key={label}
                href={withTeacherReturnOrigin(href, workbenchOrigin)}
                className={`${styles.shortcut} group flex min-w-0 items-center gap-3 border p-3 focus-visible:outline-2 focus-visible:outline-sky-600 active:bg-teal-50`}
              >
                <span
                  className={`${styles.shortcutIcon} border p-2.5`}
                  style={accent}
                >
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="mt-1 hidden truncate text-[11px] leading-4 text-slate-500 sm:block">
                    {description}
                  </p>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="hidden size-3.5 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700 sm:block"
                />
              </Link>
            ),
          )}
        </div>
      </section>
      <section
        aria-labelledby="teacher-next-actions"
        className={`${styles.card} flex h-96 min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-white p-4 xl:col-start-1 xl:row-start-2 xl:h-80`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="teacher-next-actions"
              className={`${styles.heading} ${styles.todoHeading} font-semibold`}
            >
              当前待办{" "}
              <span className="rounded-full bg-rose-50 px-2 text-xs font-medium text-rose-700">
                {todo.length} 项
              </span>
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              只列需要你处理的事项，完成后自动移除。
            </p>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => refresh(() => router.refresh())}
            className="shrink-0 rounded-lg border px-2 py-1.5 text-xs text-sky-700 disabled:opacity-60"
          >
            {refreshing ? "刷新中…" : "刷新待办"}
          </button>
        </div>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          <TeacherCardClassroomFilter
            label="待办班级"
            classrooms={workspace.classrooms}
            value={todoClass}
            onChange={setTodoClass}
          />
          <span className="text-xs text-slate-500">
            待批改 {todoMetrics.pendingReviewCount} 份 · 待公布{" "}
            {todoMetrics.publishableCount} 份
          </span>
        </div>
        {refreshing ? (
          <p role="status" className="mt-2 text-xs text-slate-500">
            正在获取最新待办，班级筛选仍可使用。
          </p>
        ) : null}
        {!todo.length ? (
          <div className="mt-3 flex flex-1 items-center gap-3 rounded-lg bg-emerald-50 px-3 py-3">
            <CheckCircle2
              aria-hidden="true"
              className="size-5 shrink-0 text-emerald-600"
            />
            <div>
              <p className="text-sm font-medium text-emerald-900">
                当前没有需要处理的事项
              </p>
              <p className="mt-1 text-xs text-emerald-800">
                进行中的作业可在下方教学动态中查看。
              </p>
            </div>
          </div>
        ) : (
          <div
            className={`${styles.scrollArea} mt-3 min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto focus-visible:outline-2 focus-visible:outline-sky-700`}
            tabIndex={0}
            role="region"
            aria-label="当前待办列表，可在区域内滚动"
          >
            {todo.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600"
              >
                <span
                  className={`shrink-0 rounded-md px-2 py-1 text-xs ${item.kind === "recover" ? "bg-amber-50 text-amber-900" : item.kind === "publish" ? "bg-emerald-50 text-emerald-800" : "bg-sky-50 text-sky-800"}`}
                >
                  {item.kind === "recover"
                    ? "待恢复"
                    : item.kind === "publish"
                      ? "待公布"
                      : "待处理"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    {item.scope} · {item.detail}
                  </p>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-slate-400"
                />
              </Link>
            ))}
          </div>
        )}
      </section>
      <TeacherAssignmentProgress
        workspace={workspace}
        className="xl:col-start-2 xl:row-span-2 xl:row-start-1"
      />
      <section
        aria-labelledby="course-overview-title"
        className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-4 xl:col-start-2 xl:row-start-3`}
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="course-overview-title"
            className={`${styles.heading} font-semibold`}
          >
            教学概况
          </h2>
        </div>
        <div className="mt-3">
          <TeacherCardClassroomFilter
            label="教学概况班级"
            classrooms={workspace.classrooms}
            value={overviewClass}
            onChange={setOverviewClass}
          />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
          {stats.map(({ label, value, href, icon: Icon }, index) => (
            <Link
              key={label}
              href={withTeacherReturnOrigin(href, workbenchOrigin)}
              className={`${styles.metric} group flex min-w-0 flex-col gap-2 border p-3 ${statSpan(index)} ${
                index === stats.length - 1 && stats.length % 2 === 1
                  ? "col-span-2"
                  : ""
              }`}
            >
              <span className="flex items-center gap-1.5 text-xs text-slate-500">
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                {label}
              </span>
              <strong className="text-2xl font-semibold tracking-tight text-slate-800 tabular-nums">
                <AnimatedNumber
                  key={`${label}-${overviewClass || "all"}`}
                  value={value}
                />
              </strong>
            </Link>
          ))}
        </div>
        <p className="mt-auto border-t pt-3 text-xs leading-5 text-slate-500">
          题目与知识点为课程共用资源；人数按当前班级范围去重，作业按发布班次统计。
        </p>
      </section>
      <section
        aria-labelledby="teaching-activity-title"
        className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-4 xl:col-start-1 xl:row-start-3`}
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="teaching-activity-title"
            className={`${styles.heading} font-semibold`}
          >
            近期作业动态
          </h2>
          <Link
            className="inline-flex items-center gap-1 rounded-md border border-sky-200/80 bg-sky-50/70 px-2.5 py-1 text-xs font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-100/80"
            href={withTeacherReturnOrigin(
              scopedAssignmentsHref(activityClass),
              workbenchOrigin,
            )}
          >
            全部作业 →
          </Link>
        </div>
        <div className="mt-3">
          <TeacherCardClassroomFilter
            label="作业动态班级"
            classrooms={workspace.classrooms}
            value={activityClass}
            onChange={setActivityClass}
          />
        </div>
        {!recentAssignments.length ? (
          <p className="py-5 text-center text-sm text-slate-500">
            当前范围暂无作业。
          </p>
        ) : (
          <div
            className={`${styles.scrollArea} mt-3 min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto`}
          >
            {recentAssignments.map((item) => (
              <Link
                key={item.id}
                href={`/teacher/assignments/${item.id}`}
                className="group flex items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-slate-50 hover:text-teal-700"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {item.classroomName} · {item.submissionCount} 人已提交
                    {item.dueAt
                      ? ` · ${item.dueAt.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })} 截止`
                      : ""}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600">
                  {item.status === "DRAFT"
                    ? "草稿"
                    : item.status === "CLOSED"
                      ? "已关闭"
                      : item.dueAt && item.dueAt.getTime() <= renderedAt
                        ? "已截止"
                        : "已发布"}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
