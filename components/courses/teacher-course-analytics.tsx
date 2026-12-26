import Link from "next/link";

import { CourseAttentionConcepts } from "@/components/courses/course-attention-concepts";
import { CourseChapterMastery } from "@/components/courses/course-chapter-mastery";
import { AnalyticsCourse } from "@/components/courses/analytics-data";
import { AnimatedNumber } from "@/components/ui/animated-number";
import type { TeacherResultOverviewItem } from "@/services/assignment-results/types";
import type { TeacherCourseAnalytics } from "@/services/course-analytics/service";
import { withAnalyticsOrigin } from "@/lib/analytics-origin";

function displayRate(value: number | null) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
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
          学生作业与考试均分分布
        </h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 tabular-nums">
          百分制 · {statistics.studentCount} 人
        </span>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500">不含自主练习</p>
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

export function TeacherCourseAnalyticsView({
  data,
  initialFocusCode,
}: {
  data: TeacherCourseAnalytics;
  initialFocusCode?: string;
  recentAssignments: TeacherResultOverviewItem[];
}) {
  const courseBase = "/teacher/courses/" + data.course.id;
  // 学情分析里跳去课程子页面时带上来源，子页面左上角才能返回学情分析而不是课程。
  const withOrigin = (href: string) =>
    withAnalyticsOrigin(href, {
      courseId: data.course.id,
      tab: "task",
      section: data.reportingSection,
    });
  const courseSectionHref = (path: string) => withOrigin(courseBase + path);
  const statistics = data.assignmentStatistics;
  const scoreTrend = data.assignmentScoreTrend;
  const assignmentParams = new URLSearchParams({ courseId: data.course.id });
  if (data.reportingSection !== "ALL")
    assignmentParams.set("section", data.reportingSection);

  const studentAssignmentParams = new URLSearchParams({
    view: "STUDENTS",
    courseId: data.course.id,
  });

  const allAssignmentsHref = `/teacher/assignments?${assignmentParams.toString()}`;

  const secondaryPanel = (
    <div className="space-y-5">
      {/* 顶部 4 项核心指标卡片（对齐方案 1 通透极简学术风） */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <article className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <p className="text-xs font-medium text-slate-500">课程学生总数</p>
          <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-slate-950 tabular-nums">
            <AnimatedNumber suffix=" 人" value={data.overview.studentCount} />
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {statistics.assignmentCount} 项在线任务
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <p className="text-xs font-medium text-slate-500">在线任务提交率</p>
          <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-[#0369a1] tabular-nums">
            {statistics.eligibleSubmissionCount > 0 ? (
              <AnimatedNumber
                decimals={1}
                suffix="%"
                value={statistics.completionRate}
              />
            ) : (
              "—"
            )}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            未交 {statistics.unsubmittedCount} · 逾期 {statistics.overdueCount}
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <p className="text-xs font-medium text-slate-500">作业与考试得分率</p>
          <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-teal-700 tabular-nums">
            {statistics.finalizedSubmissionCount > 0 ? (
              <AnimatedNumber
                decimals={1}
                suffix="%"
                value={statistics.scoreRate}
              />
            ) : (
              "—"
            )}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {statistics.scoredStudentCount} 人已有正式成绩
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <p className="text-xs font-medium text-slate-500">章节平均掌握度</p>
          <p className="mt-1.5 text-[28px] leading-none font-bold tracking-tight text-slate-950 tabular-nums">
            {data.profiles.averageMastery !== null ? (
              <AnimatedNumber suffix="%" value={data.profiles.averageMastery} />
            ) : (
              "待评估"
            )}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            已评估 {data.profiles.conclusiveCount} 人 · 待提升{" "}
            {data.profiles.attentionStudentCount} 人
          </p>
        </article>
      </div>

      {/* 中部双图：左「作业考试成绩趋势」 | 右「学生作业与考试均分分布」 */}
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="score-trend-heading"
          className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                className="text-[15px] font-bold text-slate-900"
                id="score-trend-heading"
              >
                作业考试成绩趋势
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                近 {scoreTrend.length} 次 · 百分制均分
              </p>
            </div>
            <Link
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100/80 hover:text-sky-900"
              href={withOrigin(allAssignmentsHref)}
            >
              查看全部作业 →
            </Link>
          </div>
          {data.overview.studentCount === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
              暂无有效学生。
            </p>
          ) : scoreTrend.length > 0 ? (
            <AssignmentScoreTrendChart points={scoreTrend} />
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
              暂无已评分任务。
            </p>
          )}
        </section>

        <div className="flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <ScoreDistribution statistics={statistics} />
        </div>
      </div>

      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-bold text-slate-900">
                章节掌握度
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={withOrigin(
                  `/teacher/questions/ai?courseId=${encodeURIComponent(data.course.id)}`,
                )}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700"
              >
                自主选择范围出题 →
              </Link>
              <Link
                href={courseSectionHref("/profiles")}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/75 px-3 py-1.5 text-xs font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100/80 hover:text-sky-900"
              >
                查看课程画像 →
              </Link>
            </div>
          </div>

          <CourseChapterMastery
            key={data.course.id}
            chapters={data.chapterMastery}
            studentCount={data.overview.studentCount}
          />
        </section>
        <CourseAttentionConcepts
          scope={{ courseId: data.course.id, section: data.reportingSection }}
          concepts={data.attentionConcepts}
          expanded
        />
      </div>
    </div>
  );

  return (
    <AnalyticsCourse
      key={JSON.stringify([data.course.id, data.reportingSection])}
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
