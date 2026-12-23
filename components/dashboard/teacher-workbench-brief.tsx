"use client";

import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import Link from "next/link";
import { withTeacherReturnOrigin } from "@/lib/teacher-return-origin";
import type { TeacherDashboardData } from "@/services/dashboard/teacher-dashboard";

type Workspace = NonNullable<TeacherDashboardData["workspace"]>;

interface PriorityAction {
  key: string;
  title: string;
  detail: string;
  cta: string;
  href: string;
  tone: "warning" | "success" | "danger";
}

function getBeijingGreeting(renderedAt: number): string {
  const hour = Number(
    new Intl.DateTimeFormat("zh-CN", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Shanghai",
    }).format(new Date(renderedAt)),
  );
  if (hour < 12) return "上午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

export function TeacherWorkbenchBrief({
  teacherName,
  renderedAt,
  workspace,
}: {
  teacherName?: string;
  renderedAt: number;
  workspace: Workspace;
}) {
  const base = `/teacher/courses/${workspace.course.id}`;
  const workbenchOrigin = {
    type: "workbench" as const,
    courseId: workspace.course.id,
  };
  const actions: PriorityAction[] = [];

  if (workspace.metrics.pendingReviewCount > 0) {
    const firstReview = workspace.todo.find((item) => item.kind === "review");
    actions.push({
      key: "pending-review",
      title: `${workspace.metrics.pendingReviewCount} 份作业待批改`,
      detail: firstReview
        ? `${firstReview.scope} · ${firstReview.title}`
        : "按提交顺序集中批改",
      cta: "立即批改",
      href:
        firstReview?.href ??
        `/teacher/assignments?courseId=${encodeURIComponent(workspace.course.id)}&pendingOnly=1`,
      tone: "warning",
    });
  }

  if (workspace.metrics.publishableCount > 0) {
    const firstPublish = workspace.todo.find((item) => item.kind === "publish");
    actions.push({
      key: "publishable",
      title: `${workspace.metrics.publishableCount} 份成绩可公布`,
      detail: firstPublish
        ? `${firstPublish.scope} · ${firstPublish.title}`
        : "批改完成，待向学生公布",
      cta: "去公布",
      href:
        firstPublish?.href ??
        `/teacher/assignments?courseId=${encodeURIComponent(workspace.course.id)}`,
      tone: "success",
    });
  }

  const recoverItem = workspace.todo.find((item) => item.kind === "recover");
  if (recoverItem && actions.length < 3) {
    actions.push({
      key: "recover",
      title: recoverItem.title,
      detail: `${recoverItem.scope} · ${recoverItem.detail}`,
      cta: "立即处理",
      href: recoverItem.href,
      tone: "danger",
    });
  }

  if (actions.length < 3 && workspace.chapters.length > 0) {
    const chapterNameById = new Map(
      workspace.chapters.map((chapter) => [chapter.id, chapter.name]),
    );
    const weakChapters = new Map<string, number>();
    for (const classroom of workspace.mastery) {
      for (const ch of classroom.chapters) {
        if (ch.score !== null && ch.score < 60) {
          const prev = weakChapters.get(ch.chapterId);
          if (prev === undefined || ch.score < prev) {
            weakChapters.set(ch.chapterId, ch.score);
          }
        }
      }
    }
    if (weakChapters.size > 0) {
      const sorted = [...weakChapters.entries()].sort((a, b) => a[1] - b[1]);
      const preview = sorted
        .slice(0, 2)
        .map(
          ([id, score]) =>
            `${chapterNameById.get(id) ?? "章节"}(${Math.round(score)}%)`,
        )
        .join(" · ");
      actions.push({
        key: "weak-chapters",
        title: `${weakChapters.size} 个章节掌握度偏低`,
        detail: preview,
        cta: "看学情",
        href: `${base}/analytics`,
        tone: "danger",
      });
    }
  }

  const greeting = getBeijingGreeting(renderedAt);
  const salutation = teacherName?.trim()
    ? `${teacherName.trim()}，${greeting}`
    : greeting;

  if (actions.length === 0) {
    return (
      <section
        aria-label="今日教学简报"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-900"
      >
        <div className="flex items-center gap-2">
          <CheckCircle2
            aria-hidden="true"
            className="size-4 shrink-0 text-emerald-600"
          />
          <span className="font-semibold">{salutation}</span>
          <span className="text-emerald-800">
            · 当前课程无紧急待办，教学进度平稳。
          </span>
        </div>
        <Link
          href={withTeacherReturnOrigin(
            `/teacher/assignments/new?courseId=${encodeURIComponent(workspace.course.id)}`,
            workbenchOrigin,
          )}
          className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline"
        >
          布置新作业
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      </section>
    );
  }

  const toneStyles: Record<PriorityAction["tone"], string> = {
    warning: "border-amber-200/90 bg-amber-50/70 hover:border-amber-300",
    success: "border-emerald-200/90 bg-emerald-50/70 hover:border-emerald-300",
    danger: "border-rose-200/90 bg-rose-50/70 hover:border-rose-300",
  };

  return (
    <section
      aria-label="今日优先教学事项"
      className="rounded-xl border border-sky-200/80 bg-white p-3.5 shadow-xs sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles aria-hidden="true" className="size-4 text-sky-700" />
          <p className="text-sm font-semibold text-slate-900">
            {salutation} · 当前有{" "}
            <span className="text-sky-700 tabular-nums">{actions.length} 项</span>{" "}
            优先教学事项
          </p>
        </div>
        <span className="text-xs text-slate-500">
          按紧急度排序，处理完成后自动消除
        </span>
      </div>
      <div
        className={`mt-3 grid gap-2.5 ${
          actions.length === 1
            ? "grid-cols-1"
            : actions.length === 2
              ? "grid-cols-1 sm:grid-cols-2"
              : "grid-cols-1 sm:grid-cols-3"
        }`}
      >
        {actions.map((action) => (
          <Link
            key={action.key}
            href={withTeacherReturnOrigin(action.href, workbenchOrigin)}
            className={`group flex min-w-0 items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${toneStyles[action.tone]}`}
          >
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-900">
                {action.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-600">
                {action.detail}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition group-hover:border-sky-300 group-hover:text-sky-700">
              {action.cta}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
