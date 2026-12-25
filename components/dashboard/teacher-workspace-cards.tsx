"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  FilePenLine,
  Megaphone,
} from "lucide-react";
import Link from "next/link";
import { TeacherAssignmentProgress } from "@/components/dashboard/teacher-assignment-progress";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { TeacherDashboardData } from "@/services/dashboard/teacher-dashboard";

import { TeacherWorkbenchBrief } from "./teacher-workbench-brief";
import styles from "./teacher-workspace.module.css";
import { TEACHER_WORKSPACE_DIRTY } from "./teacher-workspace-refresh";

type Workspace = NonNullable<TeacherDashboardData["workspace"]>;

export function TeacherWorkspaceCards({
  renderedAt,
  teacherName,
  workspace,
}: {
  renderedAt: number;
  teacherName?: string;
  workspace: Workspace;
}) {
  const router = useRouter();
  const [refreshing, refresh] = useTransition();

  useEffect(() => {
    let stream: EventSource | undefined;
    let fallbackTimer: number | undefined;
    let pending: number | undefined;
    const FALLBACK_POLL_MS = 30000;
    const sync = () => {
      if (document.hidden || pending !== undefined) return;
      pending = window.setTimeout(() => {
        pending = undefined;
        if (!document.hidden) refresh(() => router.refresh());
      }, 150);
    };
    const stopFallbackPolling = () => {
      if (fallbackTimer !== undefined) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = undefined;
      }
    };
    const startFallbackPolling = () => {
      if (document.hidden || fallbackTimer !== undefined) return;
      fallbackTimer = window.setInterval(sync, FALLBACK_POLL_MS);
    };
    const pause = () => {
      stream?.close();
      stream = undefined;
      stopFallbackPolling();
      window.clearTimeout(pending);
      pending = undefined;
    };
    const connect = () => {
      if (document.hidden) return;
      if (typeof EventSource === "undefined") {
        startFallbackPolling();
        return;
      }
      if (!stream) {
        const source = new EventSource("/api/teacher/workspace/events");
        source.onopen = () => {
          stopFallbackPolling();
        };
        source.onmessage = sync;
        source.onerror = () => {
          // Only fall back to low-frequency polling while SSE is degraded.
          startFallbackPolling();
        };
        stream = source;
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

  const base = `/teacher/courses/${workspace.course.id}`;
  const workbenchOrigin = {
    type: "workbench" as const,
    courseId: workspace.course.id,
  };
  const assignmentsHref = `/teacher/assignments?courseId=${encodeURIComponent(workspace.course.id)}`;
  const recentAssignments = workspace.recentAssignments.slice(0, 3);

  const quickLinks = [
    {
      label: "课堂签到",
      accent: {
        background: "#ecfeff",
        borderColor: "#a5f3fc",
        color: "#0e7490",
      },
      description: "点名与出勤汇总",
      href: `${base}/check-in`,
      icon: CalendarCheck,
    },
    {
      label: "课程通知",
      accent: {
        background: "#fff1f2",
        borderColor: "#ffe4e6",
        color: "#be123c",
      },
      description: "发布公告与提醒",
      href: `${base}/announcements`,
      icon: Megaphone,
    },
    {
      label: "课程题库",
      accent: {
        background: "#ecfdf5",
        borderColor: "#d1fae5",
        color: "#047857",
      },
      description: "建题与 AI 出题",
      href: `/teacher/questions?courseId=${encodeURIComponent(workspace.course.id)}`,
      icon: BookOpenCheck,
    },
    {
      label: "作业管理",
      accent: {
        background: "#eff6ff",
        borderColor: "#dbeafe",
        color: "#1d4ed8",
      },
      description: "布置、批改与公布",
      href: assignmentsHref,
      icon: ClipboardList,
    },
    {
      label: "考试管理",
      accent: {
        background: "#eef2ff",
        borderColor: "#e0e7ff",
        color: "#4338ca",
      },
      description: "组卷、考试与核分",
      href: `/teacher/exams?courseId=${encodeURIComponent(workspace.course.id)}`,
      icon: FilePenLine,
    },
    {
      label: "学情分析",
      accent: {
        background: "#fffbeb",
        borderColor: "#fef3c7",
        color: "#b45309",
      },
      description: "掌握度与薄弱诊断",
      href: `/teacher/results?courseId=${encodeURIComponent(workspace.course.id)}`,
      icon: BarChart3,
    },
  ];

  const setup = !workspace.metrics.classroomCount
    ? { title: "先关联授课班级", href: base + "/classrooms" }
    : !workspace.metrics.studentCount
      ? { title: "添加课程学生", href: base + "/students" }
      : !workspace.metrics.publishedAssignmentCount
        ? { title: "查看作业与草稿", href: assignmentsHref }
        : null;
  const stats = [
    {
      label: "授课班级",
      value: workspace.metrics.classroomCount,
      href: `${base}/classrooms`,
    },
    {
      label: "当前/累计学生",
      value: workspace.metrics.studentCount,
      href: `${base}/profiles`,
    },
    {
      label: "共享教师",
      value: workspace.metrics.sharedTeacherCount,
      href: base,
    },
    {
      label: "已发布作业",
      value: workspace.metrics.publishedAssignmentCount,
      href: assignmentsHref,
    },
    {
      label: "课程可用题目",
      value: workspace.metrics.questionCount,
      href: `/teacher/questions?courseId=${encodeURIComponent(workspace.course.id)}`,
    },
    {
      label: "知识点",
      value: workspace.metrics.conceptCount,
      href: `${base}/knowledge-graph`,
    },
  ];

  const evaluationItems = [
    {
      title: "教学大纲",
      detail: workspace.evaluationReadiness.syllabus.detail,
      ready: workspace.evaluationReadiness.syllabus.ready,
      href: `${base}/syllabus`,
    },
    {
      title: "形成性评价数据",
      detail: workspace.evaluationReadiness.gradebook.detail,
      ready: workspace.evaluationReadiness.gradebook.ready,
      href: `${base}/gradebook`,
    },
    {
      title: "结课问卷",
      detail: workspace.evaluationReadiness.survey.detail,
      ready: workspace.evaluationReadiness.survey.ready,
      href: `${base}/surveys`,
    },
    {
      title: "教学质量报告",
      detail: workspace.evaluationReadiness.qualityReport.detail,
      ready: workspace.evaluationReadiness.qualityReport.ready,
      href: `${base}/quality-report`,
    },
  ];

  const isEmptyCourse =
    !workspace.metrics.classroomCount &&
    !workspace.metrics.studentCount &&
    !workspace.metrics.publishedAssignmentCount &&
    !workspace.todo.length;

  const newAssignmentHref = `/teacher/assignments/new?courseId=${encodeURIComponent(workspace.course.id)}`;
  const courseQuestionsHref = `/teacher/questions?courseId=${encodeURIComponent(workspace.course.id)}`;
  const hasQuestions = workspace.metrics.questionCount > 0;

  const emptyAssignmentCards = [
    {
      title: "近期作业动态",
      heading: "当前暂无作业动态",
      detail: "发布作业后将在此展示提交进度",
      cta: "创建作业",
      href: newAssignmentHref,
      icon: ClipboardList,
      iconClass: "bg-sky-50 text-sky-700",
    },
    {
      title: "作业完成与正确率",
      heading: "当前暂无统计数据",
      detail: "学生提交后自动计算完成率与正确率",
      cta: hasQuestions ? "去布置作业" : "去题库备题",
      href: hasQuestions ? newAssignmentHref : courseQuestionsHref,
      icon: BarChart3,
      iconClass: "bg-violet-50 text-violet-700",
    },
  ].map(({ title, heading, detail, cta, href, icon: Icon, iconClass }) => (
    <section
      key={title}
      aria-label={title}
      className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4`}
    >
      <h2 className={`${styles.heading} font-semibold`}>{title}</h2>
      <div className="mt-3 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
        <span
          aria-hidden="true"
          className={`grid size-9 place-items-center rounded-full ${iconClass}`}
        >
          <Icon className="size-4" />
        </span>
        <p className="mt-2.5 text-sm font-semibold text-slate-900">{heading}</p>
        <p className="mt-1 text-xs text-slate-500">{detail}</p>
        <Link
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-sky-700 shadow-2xs transition hover:border-sky-300 hover:bg-sky-50"
          href={withTeacherReturnOrigin(href, workbenchOrigin)}
        >
          {cta}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    </section>
  ));

  return (
    <div className="space-y-3.5">
      {isEmptyCourse ? (
        <div className="grid gap-3.5 md:grid-cols-2">{emptyAssignmentCards}</div>
      ) : (
        <TeacherWorkbenchBrief
          teacherName={teacherName}
          renderedAt={renderedAt}
          workspace={workspace}
        />
      )}
      {/* 课程待办 | 快捷入口 | 评价闭环入口 */}
      <div className="grid grid-cols-1 items-stretch gap-3.5 md:grid-cols-2 xl:grid-cols-3">
        <section
          aria-labelledby="teacher-next-actions"
          className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2
                id="teacher-next-actions"
                className={`${styles.heading} ${styles.todoHeading} font-semibold`}
              >
                课程待办
              </h2>
              <span
                className={`rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums ${
                  workspace.todo.length > 0
                    ? "bg-rose-50 text-rose-700"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {workspace.todo.length > 0
                  ? `${workspace.todo.length} 项`
                  : "0 项 · 已清空"}
              </span>
            </div>
            <button
              type="button"
              disabled={refreshing}
              onClick={() => refresh(() => router.refresh())}
              className="shrink-0 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-60"
            >
              {refreshing ? "刷新中…" : "刷新待办"}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            待批改 {workspace.metrics.pendingReviewCount} 份 · 待公布{" "}
            {workspace.metrics.publishableCount} 份 · 完成后自动移除
          </p>

          {!workspace.todo.length ? (
            <div className="mt-3 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center">
              <span
                aria-hidden="true"
                className="grid size-9 place-items-center rounded-full bg-emerald-100 text-emerald-700"
              >
                <CheckCircle2 className="size-4.5" />
              </span>
              <p className="mt-2.5 text-sm font-semibold text-slate-900">
                当前没有待处理事项
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {setup
                  ? "完成开课准备后，待批改与待公布任务会自动出现在这里"
                  : "可在下方「近期作业动态」查看提交与批改进度"}
              </p>
              {setup ? (
                <Link
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-sky-700 shadow-2xs transition hover:border-sky-300 hover:bg-sky-50"
                  href={withTeacherReturnOrigin(setup.href, workbenchOrigin)}
                >
                  {setup.title}
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </div>
          ) : (
            <div
              className={`${styles.scrollArea} mt-2.5 max-h-48 min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5`}
              tabIndex={0}
              role="region"
              aria-label="课程待办列表，可在区域内滚动"
            >
              {workspace.todo.map((item) => (
                <Link
                  key={item.key}
                  href={withTeacherReturnOrigin(item.href, workbenchOrigin)}
                  className="group flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 transition hover:border-sky-300 hover:bg-sky-50/50 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                      item.kind === "recover"
                        ? "bg-amber-50 text-amber-800"
                        : item.kind === "publish"
                          ? "bg-emerald-50 text-emerald-800"
                          : "bg-sky-50 text-sky-800"
                    }`}
                  >
                    {item.kind === "recover"
                      ? "待恢复"
                      : item.kind === "publish"
                        ? "待公布"
                        : "待处理"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {item.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-600">
                      {item.scope} · {item.detail}
                    </p>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-700"
                  />
                </Link>
              ))}
            </div>
          )}
        </section>
        <section
          aria-labelledby="quick-actions-title"
          className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="quick-actions-title"
              className={`${styles.heading} font-semibold`}
            >
              快捷入口
            </h2>
          </div>
          <div
            aria-label="快捷入口列表"
            role="region"
            className="mt-3 grid min-w-0 flex-1 grid-cols-2 content-center gap-2"
          >
            {quickLinks.map(
              ({ label, description, href, icon: Icon, accent }) => (
                <Link
                  key={label}
                  href={withTeacherReturnOrigin(href, workbenchOrigin)}
                  className={`${styles.shortcut} group flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/40 px-2.5 py-2.5 transition hover:border-sky-300 hover:bg-sky-50/50 focus-visible:outline-2 focus-visible:outline-sky-600`}
                >
                  <span
                    className={`${styles.shortcutIcon} shrink-0 rounded-lg border p-1.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-110`}
                    style={accent}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-slate-900">
                      {label}
                    </p>
                    <p className="mt-0.5 truncate text-xs leading-4 text-slate-600">
                      {description}
                    </p>
                  </div>
                </Link>
              ),
            )}
          </div>
        </section>

        <section
          aria-labelledby="evaluation-loop-title"
          className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4 md:col-span-2 xl:col-span-1`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="evaluation-loop-title"
              className={`${styles.heading} font-semibold`}
            >
              课程评价入口
            </h2>
          </div>
          <div className="mt-3 grid flex-1 grid-cols-2 gap-2">
            {evaluationItems.map((item) => (
              <Link
                key={item.title}
                href={withTeacherReturnOrigin(item.href, workbenchOrigin)}
                className="group flex flex-col justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 transition hover:border-sky-300 hover:bg-sky-50/50"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-slate-900">
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-600">
                    {item.detail}
                  </p>
                </div>
                <span
                  className={`w-fit rounded-md px-2 py-0.5 text-xs font-semibold ${
                    item.ready
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-50 text-amber-800"
                  }`}
                >
                  {item.ready ? "就绪 →" : "前往 →"}
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* 方案 A（顺序 A1）第 2 排 · 数据与进度层：教学概况 | 近期作业动态 | 作业完成与正确率 */}
      {!isEmptyCourse ? (
        <div className="grid grid-cols-1 items-stretch gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          <section
            aria-labelledby="course-overview-title"
            className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="course-overview-title"
                className={`${styles.heading} font-semibold`}
              >
                教学概况
              </h2>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                全课实时汇总
              </span>
            </div>
            <div className="mt-3 grid flex-1 grid-cols-3 gap-2">
              {stats.map(({ label, value, href }) => (
                <Link
                  key={label}
                  href={withTeacherReturnOrigin(href, workbenchOrigin)}
                  className="flex flex-col justify-center rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 transition hover:border-sky-300 hover:bg-sky-50/50"
                >
                  <span className="truncate text-xs text-slate-600">
                    {label}
                  </span>
                  <strong className="mt-1 text-xl font-bold tracking-tight text-slate-900 tabular-nums">
                    <AnimatedNumber
                      key={`${workspace.course.id}-${label}`}
                      value={value}
                    />
                  </strong>
                </Link>
              ))}
            </div>
          </section>

          {!workspace.metrics.publishedAssignmentCount &&
          !recentAssignments.length ? (
            <div className="grid gap-3.5 md:col-span-2 md:grid-cols-2">
              {emptyAssignmentCards}
            </div>
          ) : (
            <>
              <section
                aria-labelledby="teaching-activity-title"
                className={`${styles.card} flex min-w-0 flex-col rounded-xl border bg-white p-3.5 sm:p-4`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id="teaching-activity-title"
                    className={`${styles.heading} font-semibold`}
                  >
                    近期作业动态
                  </h2>
                  <Link
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200/80 bg-sky-50/70 px-2 py-0.5 text-xs font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-100/80"
                    href={withTeacherReturnOrigin(
                      assignmentsHref,
                      workbenchOrigin,
                    )}
                  >
                    全部作业 →
                  </Link>
                </div>

                {!recentAssignments.length ? (
                  <div className="mt-3 flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 py-6 text-xs text-slate-600">
                    当前课程暂无作业动态。
                  </div>
                ) : (
                  <div className="mt-3 flex-1 space-y-2">
                    {recentAssignments.map((item, idx) => {
                      const expected = Math.max(
                        item.expectedCount,
                        item.submissionCount,
                      );
                      const rate =
                        expected > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (item.submissionCount / expected) * 100,
                              ),
                            )
                          : 0;
                      const statusLabel =
                        item.status === "DRAFT"
                          ? "草稿"
                          : item.status === "CLOSED"
                            ? "已关闭"
                            : item.dueAt && item.dueAt.getTime() <= renderedAt
                              ? "已截止"
                              : "进行中";
                      return (
                        <Link
                          key={item.id}
                          href={withTeacherReturnOrigin(
                            `/teacher/assignments/${item.id}`,
                            workbenchOrigin,
                          )}
                          className="block rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2 transition hover:border-sky-300 hover:bg-sky-50/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {item.title}
                            </p>
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                                statusLabel === "进行中"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 flex items-center justify-between text-xs text-slate-600 tabular-nums">
                            <span>
                              已提交 {item.submissionCount}
                              {expected > 0 ? `/${expected}` : " 人"}
                              {item.dueAt
                                ? ` · ${item.dueAt.toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" })} 截止`
                                : ""}
                            </span>
                            <span className="font-semibold text-slate-600">
                              {rate}%
                            </span>
                          </p>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200/80">
                            <div
                              data-chart-motion="true"
                              className={`h-full rounded-full ${
                                rate >= 90 ? "bg-emerald-500" : "bg-[#0369a1]"
                              }`}
                              style={{
                                width: `${rate}%`,
                                transformOrigin: "left",
                                animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 60}ms both`,
                              }}
                            />
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>

              <TeacherAssignmentProgress
                className="md:col-span-2 xl:col-span-1"
                workspace={workspace}
              />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
