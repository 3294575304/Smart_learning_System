import { ArrowRight, Sparkles } from "lucide-react";

import React from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { StudentPageLink } from "./student-page-link";
import { FOCUS_RING } from "./ui-focus";
import { StudentHomeTrendRecent } from "./student-home-trend-recent";
import { StudentHomeAgenda } from "./student-home-agenda";
import { StudentKnowledgeDrawer } from "./student-knowledge-drawer";
import { StudentKnowledgeSummary } from "./student-knowledge-summary";
import { StudentWrongBookCard } from "./student-wrong-book-card";
import { StudentEnrollmentPicker } from "./student-enrollment-picker";
import type { HomeKnowledgeChapter } from "./home-knowledge-matrix";
import { dueLabel } from "./student-time";
import type { StudentClassAnalysis } from "@/services/dashboard/student-class-analytics";
import type { StudentHomePulse } from "@/services/dashboard/student-home-pulse";
import type { StudentTaskOverview } from "@/services/dashboard/student-task-overview";
import { studentCourseTabHref } from "@/services/courses/student-workspace";

const MASTERED = 80;

function averageScore(concepts: Array<{ masteryScore: number | null }>) {
  const scored = concepts
    .map((concept) => concept.masteryScore)
    .filter((score): score is number => score !== null);
  if (!scored.length) return null;
  return Math.round(
    scored.reduce((sum, score) => sum + score, 0) / scored.length,
  );
}

function hours(minutes: number) {
  return (minutes / 60).toFixed(1);
}

function buildSmartStudyAdvice({
  chapters,
  selected,
  pendingAssignmentsCount,
  overdueCount,
  wrongBookOpen,
}: {
  chapters: HomeKnowledgeChapter[];
  selected?: StudentClassAnalysis;
  pendingAssignmentsCount: number;
  overdueCount: number;
  wrongBookOpen: number;
}): {
  lead: string;
  highlight?: string;
  tail: string;
  ctaLabel: string;
  href: string;
} {
  const rankedChapters = chapters
    .map((chapter) => ({
      chapter,
      score: averageScore(chapter.concepts),
    }))
    .filter(
      (item): item is { chapter: HomeKnowledgeChapter; score: number } =>
        item.score !== null,
    )
    .sort((left, right) => left.score - right.score);
  const weakest = rankedChapters.find((item) => item.score < 75) ?? null;

  if (weakest && selected) {
    const weakestConcept = weakest.chapter.concepts
      .filter((item): item is typeof item & { conceptId: string } =>
        Boolean(item.conceptId),
      )
      .sort(
        (left, right) =>
          (left.masteryScore ?? Infinity) - (right.masteryScore ?? Infinity),
      )[0];
    const params = new URLSearchParams({
      view: "generate",
      mode: "PRACTICE",
      courseId: selected.course.id,
      classroomId: selected.classroom.id,
    });
    if (weakestConcept?.conceptId) {
      params.set("conceptId", weakestConcept.conceptId);
    }
    const taskPart =
      overdueCount > 0
        ? `与 ${overdueCount} 份逾期任务`
        : pendingAssignmentsCount > 0
          ? `与 ${pendingAssignmentsCount} 份待交作业`
          : "";
    return {
      lead: "优先攻克 ",
      highlight: `${weakest.chapter.name}（${weakest.score}%）`,
      tail: taskPart
        ? ` ${taskPart}，先做一组针对性巩固练习，稳步补齐薄弱环节。`
        : "，先做一组针对性巩固练习，稳步补齐薄弱环节。",
      ctaLabel: "一键开始巩固",
      href: `/student/recommendations?${params}`,
    };
  }

  if (overdueCount > 0) {
    return {
      lead: "当前有 ",
      highlight: `${overdueCount} 份已逾期任务`,
      tail: " 需要尽快补交，建议优先处理后再进行拓展练习。",
      ctaLabel: "立即去处理",
      href: "/student/tasks",
    };
  }

  if (pendingAssignmentsCount > 0) {
    return {
      lead: "当前还有 ",
      highlight: `${pendingAssignmentsCount} 份待完成作业`,
      tail: "，建议按截止时间顺序尽早完成提交。",
      ctaLabel: "查看学习任务",
      href: "/student/tasks",
    };
  }

  if (wrongBookOpen > 0) {
    return {
      lead: "错题本中还有 ",
      highlight: `${wrongBookOpen} 道待复习错题`,
      tail: "，趁热回顾巩固能有效避免同类失分。",
      ctaLabel: "去复习错题",
      href: "/student/wrong-questions",
    };
  }

  return {
    lead: "当前暂无逾期或薄弱章节积压，建议开启一组 ",
    highlight: "自主巩固练习",
    tail: " 保持每日学习手感。",
    ctaLabel: "进入自主练习",
    href: "/student/recommendations",
  };
}

export function StudentHomeInsights({
  classes,
  selected,
  chapters,
  knowledgeError = false,
  overview,
  pulse,
  now,
}: {
  classes: StudentClassAnalysis[];
  selected?: StudentClassAnalysis;
  chapters: HomeKnowledgeChapter[];
  knowledgeError?: boolean;
  overview: StudentTaskOverview;
  pulse: StudentHomePulse;
  now: Date;
}) {
  const pendingAssignments = overview.pendingItems.filter(
    (item) => item.kind === "assignment",
  );
  const overdueCount = overview.pendingItems.filter(
    (item) => item.dueAt < now,
  ).length;
  const nextDue = pendingAssignments.reduce<Date | null>(
    (earliest, item) =>
      !earliest || item.dueAt < earliest ? item.dueAt : earliest,
    null,
  );
  const concepts = chapters.flatMap((chapter) => chapter.concepts);
  const overall = averageScore(concepts);
  const masteredChapters = chapters.filter(
    (chapter) => (averageScore(chapter.concepts) ?? 0) >= MASTERED,
  ).length;
  const weeklyDelta = pulse.weekly.minutes - pulse.weekly.previousMinutes;

  const metrics = [
    {
      key: "backlog",
      label: "待完成作业",
      value: pendingAssignments.length,
      unit: "份",
      detail: [
        nextDue ? `最近截止 ${dueLabel(nextDue, now)}` : "没有待交作业",
        overview.counts.exam > 0 ? `另有 ${overview.counts.exam} 场考试` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      href: "/student/tasks",
      alert: pendingAssignments.length > 0,
      glow: "#f43f5e",
      badge:
        pendingAssignments.length > 0
          ? { text: "需优先", cls: "bg-rose-50 text-rose-600" }
          : { text: "已清零", cls: "bg-emerald-50 text-emerald-700" },
    },
    {
      key: "weekly",
      label: "本周学习",
      value: pulse.weekly.minutes > 0 ? hours(pulse.weekly.minutes) : null,
      unit: "小时",
      detail:
        pulse.weekly.minutes === 0
          ? "本周还没有学习记录"
          : pulse.weekly.previousMinutes === 0
            ? "上周没有学习记录"
            : weeklyDelta >= 0
              ? `较上周 +${hours(weeklyDelta)}`
              : `较上周 -${hours(-weeklyDelta)}`,
      href: "/student/analytics",
      alert: false,
      glow: "#0284c7",
      badge:
        pulse.weekly.minutes > 0 && pulse.weekly.previousMinutes > 0
          ? {
              text: `${weeklyDelta >= 0 ? "+" : "-"}${hours(Math.abs(weeklyDelta))}h`,
              cls:
                weeklyDelta >= 0
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600",
            }
          : null,
    },
    {
      key: "mastery",
      label: "知识掌握",
      value: overall,
      unit: "%",
      detail:
        chapters.length > 0
          ? `已掌握 ${masteredChapters} 章 · 共 ${chapters.length} 章`
          : "还没有可评估的知识点",
      href: selected
        ? studentCourseTabHref(
            selected.course.id,
            selected.classroom.id,
            "growth",
            "profile",
          )
        : "/student/analytics",
      alert: false,
      glow: "#0d9488",
      badge:
        chapters.length > 0
          ? {
              text: `${masteredChapters} / ${chapters.length} 章`,
              cls: "bg-teal-50 text-teal-700",
            }
          : null,
    },
    {
      key: "streak",
      label: "连续学习",
      value: pulse.streak.days,
      unit: "天",
      detail:
        pulse.streak.longest > 0
          ? `最长记录 ${pulse.streak.longest} 天`
          : "今天开始记录",
      href: "/student/analytics",
      alert: false,
      glow: "#f59e0b",
      badge:
        pulse.streak.days > 0
          ? { text: "打卡中", cls: "bg-amber-50 text-amber-700" }
          : null,
    },
  ];

  const profileHref = selected
    ? studentCourseTabHref(
        selected.course.id,
        selected.classroom.id,
        "growth",
        "profile",
      )
    : "/student/courses";

  const advice = buildSmartStudyAdvice({
    chapters,
    selected,
    pendingAssignmentsCount: pendingAssignments.length,
    overdueCount,
    wrongBookOpen: pulse.wrongBook.open,
  });

  return (
    <section
      aria-label="学习中心数据看板"
      className="workspace-insights space-y-4"
    >
      {/* 4 张微光 Bento 数据胶囊卡 */}
      <ul
        aria-label="学习概览"
        className="workspace-metrics grid grid-cols-2 gap-3 @min-[48rem]:grid-cols-4"
      >
        {metrics.map((metric, idx) => (
          <li
            className="min-w-0"
            data-chart-motion="true"
            key={metric.key}
            style={{
              animation: `slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 55}ms both`,
            }}
          >
            <StudentPageLink
              className={`st-metric ${metric.alert ? "is-alert" : ""} ${FOCUS_RING}`}
              href={metric.href}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-5 -right-5 size-16 rounded-full opacity-[0.16]"
                style={{ backgroundColor: metric.glow }}
              />
              <div className="relative flex items-center justify-between gap-2">
                <p className="st-metric-label">{metric.label}</p>
                {metric.badge ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${metric.badge.cls}`}
                  >
                    {metric.badge.text}
                  </span>
                ) : null}
              </div>
              <p className="st-metric-value relative">
                {metric.value === null ? (
                  <span className="st-metric-empty">—</span>
                ) : (
                  <>
                    <AnimatedNumber
                      decimals={metric.key === "weekly" ? 1 : 0}
                      value={Number(metric.value)}
                    />
                    {metric.unit ? (
                      <span className="st-metric-unit">{metric.unit}</span>
                    ) : null}
                  </>
                )}
              </p>
              <p className="st-metric-detail relative">{metric.detail}</p>
            </StudentPageLink>
          </li>
        ))}
      </ul>

      {/* ✦ 智能学习建议毛玻璃通栏胶囊条（真实数据驱动） */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/20 px-4 py-3 shadow-[0_2px_6px_rgba(15,23,42,0.03),0_10px_26px_-14px_rgba(79,70,229,0.24)] transition hover:border-indigo-500/35"
        data-chart-motion="true"
        style={{
          background:
            "linear-gradient(95deg, rgba(255,255,255,0.96) 0%, rgba(246,249,255,0.94) 55%, rgba(243,244,255,0.94) 100%)",
          animation:
            "slFadeSlide 420ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both",
        }}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold text-white shadow-[0_4px_12px_-4px_rgba(79,70,229,0.55)]"
            style={{
              background: "linear-gradient(135deg, #0284c7 0%, #5b5ef0 100%)",
            }}
          >
            <Sparkles aria-hidden="true" className="size-3" />
            智能学习建议
          </span>
          <p className="min-w-0 flex-1 text-[13px] leading-5 text-slate-600">
            {advice.lead}
            {advice.highlight ? (
              <strong className="font-bold text-slate-900">
                {advice.highlight}
              </strong>
            ) : null}
            {advice.tail}
          </p>
        </div>
        <StudentPageLink
          className={`inline-flex shrink-0 items-center gap-1 rounded-[10px] border border-indigo-500/20 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 hover:text-indigo-800 ${FOCUS_RING}`}
          href={advice.href}
        >
          {advice.ctaLabel}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </StudentPageLink>
      </div>

      {/* 样式 2（2+2 紧致一屏版）：第一行「今日任务 + 错题本」，第二行「课程知识掌握（含环形图+抽屉明细） + 成绩走势与最近学习」 */}
      <div className="space-y-4">
        <div className="workspace-home-columns grid items-stretch gap-4 @min-[48rem]:grid-cols-[minmax(0,1.4fr)_minmax(260px,1fr)]">
          <StudentHomeAgenda now={now} overview={overview} pulse={pulse} />
          <StudentWrongBookCard
            lastReviewedAt={pulse.wrongBook.lastReviewedAt}
            newInWeek={pulse.wrongBook.newInWeek}
            now={now}
            open={pulse.wrongBook.open}
          />
        </div>

        <div className="workspace-home-columns grid items-stretch gap-4 @min-[48rem]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <section
            aria-label="课程知识掌握"
            className="workspace-panel st-home-panel st-knowledge-card flex h-full min-w-0 flex-col"
          >
            {knowledgeError ? (
              <p className="bg-muted/65 rounded-md px-3 py-2 text-xs leading-5 text-neutral-600">
                知识掌握暂时无法加载，其他内容可以继续查看。
              </p>
            ) : (
              <StudentKnowledgeSummary
                chapters={chapters}
                courseName={selected?.course.name}
                courseSelector={
                  classes.length > 1 && selected ? (
                    <StudentEnrollmentPicker
                      action="/student"
                      contexts={classes.map((item) => ({
                        course: item.course,
                        classroom: item.classroom,
                      }))}
                      selectedId={selected.classroom.id}
                    />
                  ) : null
                }
                footerLeft={
                  chapters.length > 0 ? (
                    <StudentKnowledgeDrawer
                      chapters={chapters}
                      courseName={selected?.course.name}
                      profileHref={profileHref}
                    />
                  ) : undefined
                }
                practiceContext={
                  selected
                    ? {
                        courseId: selected.course.id,
                        classroomId: selected.classroom.id,
                      }
                    : undefined
                }
              />
            )}
          </section>

          <StudentHomeTrendRecent
            scope={
              selected
                ? {
                    courseId: selected.course.id,
                    classroomId: selected.classroom.id,
                  }
                : undefined
            }
            finished={pulse.finished}
            practiceHistory={selected?.practiceHistory ?? []}
            scoreHistory={selected?.scoreHistory ?? []}
          />
        </div>
      </div>
    </section>
  );
}
