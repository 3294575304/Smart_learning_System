import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { CourseChapterMastery } from "@/components/courses/course-chapter-mastery";
import { CourseAttentionConcepts } from "@/components/courses/course-attention-concepts";
import { AnalyticsCourse } from "@/components/courses/analytics-data";
import { AnimatedNumber } from "@/components/ui/animated-number";
import type { TeacherResultOverviewItem } from "@/services/assignment-results/types";
import type { TeacherCourseAnalytics } from "@/services/course-analytics/service";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";
import { withClassroomQuery } from "@/lib/course-classroom";
import { REPORTING_SECTION_LABELS } from "@/services/assignments/reporting";
import { examTypeLabel } from "@/services/exams/exam-types";

const assignmentStatusLabel: Record<string, string> = {
  DRAFT: "草稿",
  PUBLISHED: "进行中",
  CLOSED: "已结束",
};
const assignmentStatusColor: Record<string, string> = {
  DRAFT: "bg-amber-50 text-amber-700",
  PUBLISHED: "bg-emerald-50 text-emerald-700",
  CLOSED: "bg-slate-100 text-slate-600",
};

function displayPercent(value: number | null) {
  return value === null ? "证据不足" : value + "%";
}

function displayRate(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function displayDate(value: Date | string | null) {
  if (!value) return "未设置";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function DataCell({
  label,
  value,
  compact = false,
}: {
  label: string;
  value: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`min-w-0 rounded-md border border-sky-100/90 bg-sky-50/55 py-3 ${compact ? "px-3" : "px-4"}`}
    >
      <p
        className={`text-slate-500 ${compact ? "text-center text-[11px] whitespace-nowrap" : "text-xs"}`}
      >
        {label}
      </p>
      <p
        className={`mt-1 text-lg font-semibold text-slate-900 ${compact ? "text-center" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

function trendDateLabel(value: Date | string) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
  }).format(new Date(value));
}

function formatChartScore(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function truncateAssignmentTitle(value: string, maxLength = 6) {
  const characters = Array.from(value);
  if (characters.length <= maxLength) return value;
  return `${characters.slice(0, maxLength).join("")}…`;
}

export function AssignmentScoreTrendChart({
  points,
}: {
  points: TeacherCourseAnalytics["assignmentScoreTrend"];
}) {
  const width = 760;
  const left = 88;
  const right = 88;
  const top = 26;
  const bottom = 230;
  const chartMaximum = 100;
  const plotWidth = width - left - right;
  const plotHeight = bottom - top;
  const height = bottom + 56;
  const chartPoints = points.map((point, index) => ({
    ...point,
    shortTitle: truncateAssignmentTitle(point.title),
    description: `${point.title}：百分制平均分 ${formatChartScore(point.averageScore)} 分，最终评分 ${point.finalizedStudentCount}/${point.eligibleStudentCount} 名有效学生`,
    x:
      points.length === 1
        ? left + plotWidth / 2
        : left + (index / (points.length - 1)) * plotWidth,
    y: top + ((chartMaximum - point.averageScore) / chartMaximum) * plotHeight,
  }));
  const linePath = chartPoints.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = chartPoints[index - 1];
    if (!previous) return path;
    return `${path} L ${point.x} ${point.y}`;
  }, "");
  const yTicks = [0, 25, 50, 75, 100];
  const chartDescription = chartPoints
    .map((point) => point.description)
    .join("；");

  return (
    <div className="mt-4">
      <svg
        aria-label={`近几次作业与考试百分制平均分折线图。${chartDescription}`}
        className="block h-auto w-full"
        role="img"
        viewBox={`0 0 ${width} ${height}`}
      >
        {yTicks.map((tick) => {
          const y = top + ((chartMaximum - tick) / chartMaximum) * plotHeight;
          return (
            <g key={tick}>
              <line
                stroke={tick === 0 ? "#cbd5e1" : "#e2e8f0"}
                strokeDasharray={tick === 0 ? undefined : "4 6"}
                strokeOpacity={tick === 0 ? 0.9 : 0.8}
                x1={left}
                x2={width - right}
                y1={y}
                y2={y}
              />
              <text
                fill="#64748b"
                fontSize="12"
                fontWeight="500"
                textAnchor="end"
                x={left - 12}
                y={y + 4}
              >
                {formatChartScore(tick)}分
              </text>
            </g>
          );
        })}
        {chartPoints.length > 1 ? (
          <path
            data-chart-motion="true"
            d={linePath}
            fill="none"
            pathLength={1}
            stroke="#0284c7"
            strokeDasharray={1}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="3"
            style={{
              animation:
                "chartLineDraw 900ms cubic-bezier(0.22, 1, 0.36, 1) both",
            }}
          />
        ) : null}
        {chartPoints.map((point, index) => (
          <g key={point.assignmentId}>
            <title>{point.description}</title>
            <circle
              data-chart-motion="true"
              cx={point.x}
              cy={point.y}
              fill="white"
              r="4"
              stroke="#0284c7"
              strokeWidth="2"
              style={{
                transformOrigin: "center",
                transformBox: "fill-box",
                animation: `chartDotPop 350ms cubic-bezier(0.22, 1, 0.36, 1) ${180 + index * 90}ms both`,
              }}
            />
            <text
              fill="#64748b"
              fontSize="11"
              fontWeight="500"
              textAnchor="middle"
              x={point.x}
              y={bottom + 22}
            >
              {trendDateLabel(point.date)}
            </text>
            <text
              fill="#475569"
              fontSize="11"
              textAnchor="middle"
              x={point.x}
              y={bottom + 38}
            >
              {point.shortTitle}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function ScoreDistribution({
  statistics,
}: {
  statistics: TeacherCourseAnalytics["assignmentStatistics"];
}) {
  return (
    <section
      aria-labelledby="student-score-distribution-heading"
      className="flex flex-1 flex-col"
    >
      <div className="flex items-center justify-between gap-2">
        <h3
          className="text-base font-semibold text-slate-900"
          id="student-score-distribution-heading"
        >
          学生分数段分布
        </h3>
        <span className="text-xs text-slate-500 tabular-nums">
          {statistics.studentCount} 名有效学生
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        按每名学生已评分作业与考试的平均得分率归档，未评分单列。
      </p>
      {statistics.studentCount === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          当前筛选范围暂无有效学生。
        </p>
      ) : statistics.assignmentCount === 0 &&
        statistics.gradebookExamCount === 0 ? (
        <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          暂无已发布作业，暂时无法统计分数段。
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {statistics.scoreDistribution.map((band, index) => (
            <div
              aria-label={`${band.label}：${band.count} 人，占比 ${displayRate(band.ratio)}`}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem_4.25rem] items-center gap-3 text-sm"
              key={band.key}
              role="img"
            >
              <span className="font-medium text-slate-700">{band.label}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                <span
                  data-chart-motion="true"
                  className="block h-full rounded-full bg-sky-500 transition-[width]"
                  style={{
                    width: `${band.ratio ?? 0}%`,
                    transformOrigin: "left",
                    animation: `chartGrowX 650ms cubic-bezier(0.22, 1, 0.36, 1) ${index * 60}ms both`,
                  }}
                />
              </span>
              <span className="text-right text-slate-700 tabular-nums">
                {band.count} 人
              </span>
              <span className="text-right text-slate-500 tabular-nums">
                {displayRate(band.ratio)}
              </span>
            </div>
          ))}
          {statistics.finalizedSubmissionCount === 0 ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              暂无最终评分；当前有效学生均计入“未评分”。
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

function RecentAssignmentsPanel({
  assignments,
  gradebookExams,
  allAssignmentsHref,
  withOrigin,
}: {
  assignments: TeacherResultOverviewItem[];
  gradebookExams: TeacherCourseAnalytics["recentGradebookExams"];
  allAssignmentsHref: string;
  withOrigin: (href: string) => string;
}) {
  return (
    <section
      aria-labelledby="recent-assignments-heading"
      className="flex min-w-0 flex-col border-t border-slate-100 pt-5 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-6"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2
            className="text-xl font-semibold text-slate-900"
            id="recent-assignments-heading"
          >
            最近作业与考试
          </h2>
        </div>
        <Link
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100/80 hover:text-sky-900"
          href={withOrigin(allAssignmentsHref)}
        >
          全部作业 →
        </Link>
      </div>
      <div className="mt-3 divide-y divide-slate-100">
        {assignments.length > 0 || gradebookExams.length > 0 ? (
          <>
            {assignments.slice(0, 5).map((assignment) => {
              const statusLabel =
                assignmentStatusLabel[assignment.status] ?? assignment.status;
              const statusColor =
                assignmentStatusColor[assignment.status] ??
                "bg-slate-100 text-slate-600";
              const classAndDeadline = `${assignment.classroom.name} · 截止 ${displayDate(assignment.dueAt)}`;
              const summary = `${classAndDeadline} · 提交 ${assignment.submittedCount}/${assignment.studentCount} 人 · 得分率 ${displayRate(assignment.averagePercentage)} · 已评 ${assignment.scoredStudentCount} 人 · 待批 ${assignment.pendingReviewCount}`;

              return (
                <Link
                  aria-label={`查看${assignment.title}成绩详情；${summary}；${statusLabel}`}
                  className="block px-2 py-2 hover:bg-sky-50/50"
                  href={withOrigin(
                    assignment.gradebookId && assignment.courseId
                      ? `/teacher/courses/${assignment.courseId}/gradebook/${assignment.gradebookId}`
                      : `/teacher/assignments/${assignment.id}/results`,
                  )}
                  key={assignment.id}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="min-w-0 flex-1 truncate text-[13px] leading-5 font-medium text-slate-900"
                      title={assignment.title}
                    >
                      {assignment.title}
                    </span>
                    {assignment.examType ? (
                      <span className="text-xs text-violet-700">
                        {examTypeLabel(assignment.examType)}
                        {assignment.gradebookId ? " · 成绩台账" : " · 在线考试"}
                      </span>
                    ) : null}
                    {assignment.specialGradeCount ? (
                      <span className="text-xs text-amber-700">
                        特殊状态 {assignment.specialGradeCount} 人
                      </span>
                    ) : null}
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] leading-4 ${statusColor}`}
                    >
                      {statusLabel}
                    </span>
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-slate-400"
                    />
                  </span>
                  <span
                    className="mt-0.5 block truncate text-xs leading-4 text-slate-500"
                    title={classAndDeadline}
                  >
                    {classAndDeadline}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 text-xs leading-4 text-slate-600">
                    <span>
                      提交{" "}
                      <strong className="font-semibold text-sky-700 tabular-nums">
                        {assignment.submittedCount}/{assignment.studentCount} 人
                      </strong>
                    </span>
                    <span>
                      得分率{" "}
                      <strong className="font-semibold text-violet-700 tabular-nums">
                        {displayRate(assignment.averagePercentage)}
                      </strong>
                    </span>
                    <span>
                      已评{" "}
                      <strong className="font-semibold text-emerald-700 tabular-nums">
                        {assignment.scoredStudentCount} 人
                      </strong>
                    </span>
                    <span>
                      待批{" "}
                      <strong className="font-semibold text-orange-700 tabular-nums">
                        {assignment.pendingReviewCount}
                      </strong>
                    </span>
                  </span>
                </Link>
              );
            })}
            {gradebookExams.map((exam) => (
              <Link
                className="block px-2 py-2.5 hover:bg-sky-50/50"
                href={withOrigin(
                  `/teacher/courses/${exam.courseId}/gradebook/${exam.gradebookId}`,
                )}
                key={exam.id}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-[13px] leading-5 font-medium text-slate-900">
                    {examTypeLabel(exam.type)} · {exam.title}
                  </span>
                  <span className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] leading-4 font-medium text-sky-700">
                    外部导入 · 台账已发布
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-slate-400"
                  />
                </span>
                <span className="mt-0.5 block truncate text-xs leading-4 text-slate-500">
                  已计入课程统计 · 点击核对成绩台账
                </span>
              </Link>
            ))}
          </>
        ) : (
          <p className="px-2 py-4 text-center text-xs text-slate-500">
            暂无已发布作业
          </p>
        )}
      </div>
    </section>
  );
}

export function TeacherCourseAnalyticsView({
  data,
  classroomId,
  initialFocusCode,
  recentAssignments,
}: {
  data: TeacherCourseAnalytics;
  classroomId?: string;
  initialFocusCode?: string;
  recentAssignments: TeacherResultOverviewItem[];
}) {
  const courseBase = "/teacher/courses/" + data.course.id;
  // 学情分析里跳去课程子页面时带上来源，子页面左上角才能返回学情分析而不是课程。
  const withOrigin = (href: string) =>
    withAnalyticsOrigin(href, {
      courseId: data.course.id,
      tab: "task",
      classroomId,
      section: data.reportingSection,
    });
  const courseSectionHref = (path: string) =>
    withOrigin(withClassroomQuery(courseBase + path, classroomId));
  const statistics = data.assignmentStatistics;
  const scoreTrend = data.assignmentScoreTrend;
  const assignmentParams = new URLSearchParams({ courseId: data.course.id });
  if (classroomId) assignmentParams.set("classroomId", classroomId);
  if (data.reportingSection !== "ALL")
    assignmentParams.set("section", data.reportingSection);

  const studentAssignmentParams = new URLSearchParams({
    view: "STUDENTS",
    courseId: data.course.id,
  });
  if (classroomId) studentAssignmentParams.set("classroomId", classroomId);

  const secondaryPanel = (
    <div className="space-y-6">
      {data.evaluationNextStep ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-sm">
          <div className="min-w-0">
            <span className="font-semibold text-slate-900">评价推进提示：</span>
            <span className="text-slate-700">
              {data.evaluationNextStep.detail}（已发布台账{" "}
              {data.overview.publishedGradebookCount}/
              {data.overview.gradebookCount} · 已结束问卷{" "}
              {data.overview.completedSurveyCount} · 问卷答卷{" "}
              {data.overview.surveyResponseCount}）
            </span>
          </div>
          {data.evaluationNextStep.action ? (
            <Link
              className="inline-flex shrink-0 rounded-md bg-violet-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
              href={withOrigin(data.evaluationNextStep.action.href)}
            >
              {data.evaluationNextStep.action.label}
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid items-stretch gap-6 xl:grid-cols-[1.35fr_0.65fr]">
        <section className="flex flex-col rounded-2xl border border-sky-100 bg-white p-5 shadow-sm shadow-slate-100 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-emerald-700">班级学情</p>
              <h2 className="mt-1 text-lg font-semibold text-slate-900">
                章节掌握度
              </h2>
            </div>
            <Link
              href={courseSectionHref("/profiles")}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100/80 hover:text-sky-900"
            >
              查看课程画像 →
            </Link>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <DataCell
              label="课程平均掌握度"
              value={displayPercent(data.profiles.averageMastery)}
            />
            <DataCell
              label="已评估学生"
              value={`${data.profiles.conclusiveCount} 人`}
            />
            <DataCell
              label="掌握度待提升学生"
              value={`${data.profiles.attentionStudentCount} 人`}
            />
            <DataCell
              label="学习数据不足学生"
              value={`${data.profiles.evidencePendingCount} 人`}
            />
          </div>
          <CourseChapterMastery
            key={`${data.course.id}:${classroomId ?? "all"}`}
            chapters={data.chapterMastery}
            studentCount={data.overview.studentCount}
          />
        </section>

        <div className="flex min-w-0 flex-col gap-6">
          <CourseAttentionConcepts concepts={data.attentionConcepts} />
          <div className="flex flex-1 flex-col rounded-2xl border border-sky-100 bg-white p-5 shadow-sm shadow-slate-100 sm:p-6">
            <ScoreDistribution statistics={statistics} />
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm shadow-slate-100 sm:p-6">
        <div className="grid items-stretch gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,1fr)]">
          <section
            aria-labelledby="course-assignment-statistics-heading"
            className="min-w-0"
          >
            <div>
              <h2
                className="text-xl font-semibold text-slate-900"
                id="course-assignment-statistics-heading"
              >
                作业与考试统计
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                统计正式作业、已结束在线考试和已发布台账考试；自主练习不计入。
              </p>
            </div>
            <p className="mt-4 text-sm text-slate-500">
              {statistics.assignmentCount} 项在线任务 ·{" "}
              {statistics.studentCount} 名有效学生 ·{" "}
              {REPORTING_SECTION_LABELS[data.reportingSection]}范围
            </p>
            {statistics.assignmentCount === 0 &&
            statistics.gradebookExamCount === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center">
                <p className="font-medium text-slate-800">
                  暂无已发布或已结束作业
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  发布课程作业并产生最终评分后，这里会显示作业表现和平均得分走势。
                </p>
              </div>
            ) : (
              <>
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <article className="rounded-xl bg-sky-50/70 p-4 sm:p-5">
                    <p className="text-sm text-slate-500">在线任务提交率</p>
                    <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
                      <AnimatedNumber
                        decimals={1}
                        suffix="%"
                        value={statistics.completionRate}
                      />
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      已完成 {statistics.completedSubmissionCount} /{" "}
                      {statistics.eligibleSubmissionCount} 个学生·在线任务组合
                    </p>
                    <p className="mt-2 text-xs text-slate-600">
                      未交 {statistics.unsubmittedCount} · 逾期未交{" "}
                      {statistics.overdueCount} · 待批改{" "}
                      {statistics.pendingReviewCount} · 已移出学生历史提交{" "}
                      {statistics.historicalSubmittedCount}
                    </p>
                  </article>
                  <article className="rounded-xl bg-emerald-50/70 p-4 sm:p-5">
                    <p className="text-sm text-slate-500">作业与考试得分率</p>
                    <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
                      <AnimatedNumber
                        decimals={1}
                        suffix="%"
                        value={statistics.scoreRate}
                      />
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      最终评分 {statistics.finalizedSubmissionCount} 项 ·{" "}
                      {statistics.scoredStudentCount} 名学生已有最终成绩
                    </p>
                  </article>
                </div>
                {statistics.studentCount === 0 ? (
                  <p className="mt-5 rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500">
                    当前筛选范围没有有效学生，暂时无法计算作业完成率和平均得分走势。
                  </p>
                ) : (
                  <section
                    className="mt-6"
                    aria-labelledby="score-trend-heading"
                  >
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h3
                          className="font-semibold text-slate-900"
                          id="score-trend-heading"
                        >
                          近几次作业与考试平均分
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          已统一换算为满分 100
                          分，展示已获最终评分学生的平均分；自主练习不计入。
                        </p>
                      </div>
                      <p className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700">
                        最近 {scoreTrend.length} 次有最终评分的作业或考试
                      </p>
                    </div>
                    {scoreTrend.length > 0 ? (
                      <AssignmentScoreTrendChart points={scoreTrend} />
                    ) : (
                      <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
                        暂无作业最终评分；评分完成后会显示平均得分走势。
                      </p>
                    )}
                    {scoreTrend.length === 1 ? (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        目前只有一次作业有最终评分，暂不足以观察变化趋势。
                      </p>
                    ) : null}
                    {scoreTrend.some(
                      (point) =>
                        point.finalizedStudentCount <
                        point.eligibleStudentCount,
                    ) ? (
                      <p className="mt-2 text-xs leading-5 text-slate-500">
                        每个数据点只统计已获最终评分的学生；悬停数据点可查看评分人数和有效学生数。
                      </p>
                    ) : null}
                  </section>
                )}
              </>
            )}
          </section>
          <RecentAssignmentsPanel
            allAssignmentsHref={`/teacher/assignments?${assignmentParams.toString()}`}
            assignments={recentAssignments}
            gradebookExams={data.recentGradebookExams}
            withOrigin={withOrigin}
          />
        </div>
      </section>
    </div>
  );

  return (
    <AnalyticsCourse
      key={JSON.stringify([data.course.id, classroomId, data.reportingSection])}
      classroomId={classroomId}
      courseId={data.course.id}
      gradebookHref={courseSectionHref("/gradebook")}
      initialFocusCode={initialFocusCode}
      profilesHref={courseSectionHref("/profiles")}
      qualityReportHref={courseSectionHref("/quality-report")}
      reportingSection={data.reportingSection}
      secondaryPanel={secondaryPanel}
      studentAssignmentsHref={`/teacher/assignments?${studentAssignmentParams.toString()}`}
      surveysHref={courseSectionHref("/surveys")}
    />
  );
}
