import { formatStudentTerm } from "@/services/courses/active-enrollment";
import { studentAnalysisActionClass as panelAction } from "./student-analysis-return-link";
import {
  studentAnalysisHref,
  withStudentAnalysisReturn,
} from "@/services/student-experience/analysis-navigation";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { StudentBackLink } from "./student-back-link";
import { StudentPageHeader } from "./student-page-header";
import { StudentAnalysisCoursePicker } from "./student-analysis-course-picker";
import {
  StudentAnalyticsOverview,
  type CourseMasteryBrief,
} from "./student-analytics-overview";
import {
  StudentCourseGradeTrigger,
  type StudentPublishedGradePayload,
  type StudentSchemeComponentWeight,
} from "@/components/grades/student-course-grade-modal";
import { AnimatedNumber } from "@/components/ui/animated-number";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarCheck2,
  ChartNoAxesCombined,
  CheckCheck,
  ClipboardList,
  Clock3,
  Info,
  Lightbulb,
  ListChecks,
  Network,
  Scale,
} from "lucide-react";
import type { ReactNode } from "react";
import { StudentAnalyticsLink as Link } from "./student-analytics-link";
import { ScoreTrendChart } from "./score-trend-chart";
import { recordLabel, shortKindLabel } from "./record-label";
import { StudentRecordLinks } from "./student-record-links";
import type {
  StudentClassAnalysis,
  getStudentClassAnalytics,
} from "@/services/dashboard/student-class-analytics";

type Contexts = Awaited<
  ReturnType<typeof getStudentClassAnalytics>
>["contexts"];

const panel =
  "workspace-panel min-w-0 rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_16px_rgba(15,23,42,0.03)]";

const specialGradeLabels: Record<string, string> = {
  ABSENT: "缺考",
  DEFERRED: "缓考",
  LEAVE: "请假",
  EXEMPT: "免修",
  CHEATING: "作弊",
  OTHER: "特殊状态",
  NOT_ENTERED: "未录入",
};

const attendanceStatusMeta: Record<string, { label: string; tone: string }> = {
  PRESENT: { label: "正常", tone: "bg-sky-500" },
  LATE: { label: "迟到", tone: "bg-amber-400" },
  EARLY_LEAVE: { label: "早退", tone: "bg-orange-400" },
  LEAVE: { label: "请假", tone: "bg-indigo-400" },
  ABSENT: { label: "缺勤", tone: "bg-rose-400" },
  PENDING: { label: "待确认", tone: "bg-slate-300" },
};

function calcAverage(values: number[]): number | null {
  if (!values.length) return null;
  return Number(
    (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1),
  );
}

export function ScoreChart({
  points,
  compactSmallSample = false,
}: {
  points: StudentClassAnalysis["scoreHistory"];
  compactSmallSample?: boolean;
}) {
  if (compactSmallSample && points.length <= 2) {
    return points.length ? (
      <ul className="divide-line divide-y text-sm">
        {points.map((point, index) => (
          <li
            key={`${point.href}-${index}`}
            className="flex items-baseline justify-between gap-3 py-2"
          >
            <Link
              className="text-brand-strong min-w-0 font-medium [overflow-wrap:anywhere] underline-offset-4 hover:underline"
              href={point.href}
            >
              {point.title}
            </Link>
            <span className="text-ink shrink-0 font-semibold tabular-nums">
              {point.percentage} 分
            </span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-ink-soft py-2 text-sm">这段时间暂无已公布成绩。</p>
    );
  }
  if (!points.length)
    return (
      <div className="mt-4 flex min-h-44 flex-1 flex-col items-center justify-center rounded-xl bg-slate-50/80 px-5 text-center">
        <ChartNoAxesCombined
          aria-hidden="true"
          className="size-7 text-slate-300"
        />
        <p className="mt-3 text-sm font-medium text-slate-600">
          等待第一份已公布成绩
        </p>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          成绩公布后，我可以在这里查看每次作业与考试的得分。
        </p>
      </div>
    );
  if (points.length === 1) {
    const only = points[0];
    return (
      <div className="mt-4 flex flex-1 flex-col rounded-xl border border-slate-200 bg-slate-50/60 p-5">
        <p className="text-xs font-medium text-slate-600">最近一次已公布成绩</p>
        <p className="mt-2 text-sm font-medium [overflow-wrap:anywhere] break-words text-slate-900">
          {recordLabel(only.kind, only.href)} · {only.title}
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-1.5">
          <p className="text-3xl font-semibold tracking-tight text-slate-900 tabular-nums">
            {only.percentage}
            <span className="ml-1 text-sm font-medium text-slate-600">分</span>
          </p>
          {only.submittedAt ? (
            <p className="text-xs text-slate-600 tabular-nums">
              {only.submittedAt.toLocaleDateString("zh-CN")} 提交
            </p>
          ) : null}
        </div>
        <p className="mt-auto pt-3 text-xs leading-5 text-slate-600">
          只有 1 项已公布成绩，暂时不展示趋势；累积到 2 项后会自动显示变化曲线。
        </p>
        <Link
          className="mt-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-sky-50 px-3 text-sm font-medium text-sky-900 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
          href={only.href}
        >
          查看成绩与教师反馈
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
    );
  }
  const left = 44;
  const right = 16;
  const width = Math.max(560, left + points.length * 100 + right);
  const plotWidth = width - left - right;
  const xs = points.map(
    (_, i) => left + ((i + 0.5) * plotWidth) / points.length,
  );
  const y = (value: number) => 160 - value * 1.28;
  const path = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${xs[i]},${y(p.percentage)}`)
    .join(" ");
  return (
    <figure className="mt-4 flex min-w-0 flex-1 flex-col">
      <div
        role="region"
        aria-label="作业与考试成绩图，可横向滚动"
        tabIndex={0}
        className="flex flex-1 items-center overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-sky-700"
      >
        <div
          className="w-full"
          style={{ minWidth: Math.max(340, left + points.length * 82 + right) }}
        >
          <svg
            viewBox={`0 0 ${width} 176`}
            className="block w-full"
            role="img"
            aria-label={`我的作业与考试成绩，最近 ${points.length} 项已公布成绩，按百分制展示`}
          >
            <title>我的作业与考试成绩变化</title>
            <desc>
              {points.map((p) => `${p.title}：${p.percentage}分`).join("；")}
            </desc>
            {[0, 50, 100].map((value) => (
              <g key={value}>
                <line
                  x1={left}
                  y1={y(value)}
                  x2={width - right}
                  y2={y(value)}
                  stroke="#e2e8f0"
                  strokeDasharray="4 5"
                />
                <text
                  x={left - 8}
                  y={y(value) + 4}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="11"
                >
                  {value}
                </text>
              </g>
            ))}
            {points.length > 1 ? (
              <>
                <path
                  d={`${path} L${xs[xs.length - 1]},160 L${xs[0]},160 Z`}
                  fill="#e0f2fe"
                  fillOpacity="0.65"
                />
                <path
                  d={path}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            ) : null}
            {points.map((point, i) => (
              <g key={point.id}>
                <circle
                  cx={xs[i]}
                  cy={y(point.percentage)}
                  r="4"
                  fill="white"
                  stroke="#0284c7"
                  strokeWidth="2.5"
                >
                  <title>{`${point.title}：${point.percentage}分`}</title>
                </circle>
                <text
                  x={xs[i]}
                  y={y(point.percentage) - 12}
                  textAnchor="middle"
                  fill="#0369a1"
                  fontSize="12"
                  fontWeight="600"
                >
                  {point.percentage}
                </text>
              </g>
            ))}
          </svg>
          <ol
            aria-label="横轴作业名称"
            className="grid pb-3 text-center text-xs leading-5 text-slate-700"
            style={{
              gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))`,
              paddingInline: `${(left / width) * 100}% ${(right / width) * 100}%`,
            }}
          >
            {points.map((point) => (
              <li key={point.id} className="min-w-0 px-1" title={point.title}>
                <span className="line-clamp-2 [overflow-wrap:anywhere]">
                  {recordLabel(point.kind, point.href)} · {point.title}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <details className="mt-2 text-sm text-slate-700">
        <summary className="w-fit cursor-pointer rounded py-2 font-medium text-sky-800 focus-visible:outline-2 focus-visible:outline-sky-700">
          查看完整任务名和得分
        </summary>
        <ol className="divide-y divide-slate-100">
          {points.map((point) => (
            <li
              key={point.id}
              className="flex items-baseline justify-between gap-3 py-2.5"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {recordLabel(point.kind, point.href)} · {point.title}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {point.percentage} 分
              </span>
            </li>
          ))}
        </ol>
      </details>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-sky-600" />
          百分制得分
        </span>
        <span>
          {points.length === 1
            ? "仅有 1 项已公布成绩"
            : "按时间排列，在线任务取最新有效提交；台账成绩取已发布快照"}
        </span>
      </figcaption>
    </figure>
  );
}

function ViewModeSwitch({
  activeView,
  selectedCourseId,
  selectedClassroomId,
}: {
  activeView: "overview" | "single";
  selectedCourseId: string;
  selectedClassroomId: string;
}) {
  const singleHref = `/student/analytics?${new URLSearchParams({
    courseId: selectedCourseId,
    classroomId: selectedClassroomId,
    view: "single",
  }).toString()}`;
  const overviewHref = "/student/analytics?view=overview";

  return (
    <nav
      aria-label="学习分析视角切换"
      className="inline-flex rounded-xl bg-slate-200/75 p-1"
    >
      <Link
        href={overviewHref}
        aria-current={activeView === "overview" ? "page" : undefined}
        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-[13px] ${
          activeView === "overview"
            ? "bg-white text-sky-800 shadow-xs"
            : "text-slate-600 hover:text-slate-900"
        }`}
      >
        全部课程总览
      </Link>
      <Link
        href={singleHref}
        aria-current={activeView === "single" ? "page" : undefined}
        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-[13px] ${
          activeView === "single"
            ? "bg-white text-sky-800 shadow-xs"
            : "text-slate-600 hover:text-slate-900"
        }`}
      >
        单课深度分析
      </Link>
    </nav>
  );
}

export function StudentAnalysisWorkspace({
  selected: s,
  contexts,
  updatedAt,
  homeReturn,
  initialChart = "all",
  fromCourseCenter = false,
  allClasses,
  viewMode = "single",
  gradesByClassroom = {},
  schemesByCourse = {},
  masteryByCourse = {},
}: {
  selected: StudentClassAnalysis;
  contexts: Contexts;
  updatedAt: Date;
  homeReturn?: unknown;
  initialChart?: "all" | "assignment" | "exam" | "practice";
  fromCourseCenter?: boolean;
  allClasses?: StudentClassAnalysis[];
  viewMode?: "overview" | "single";
  gradesByClassroom?: Record<string, StudentPublishedGradePayload>;
  schemesByCourse?: Record<string, StudentSchemeComponentWeight[]>;
  masteryByCourse?: Record<string, CourseMasteryBrief>;
}) {
  const hasMultipleCourses = (allClasses?.length ?? contexts.length) >= 2;
  const activeView: "overview" | "single" =
    hasMultipleCourses && allClasses && viewMode === "overview"
      ? "overview"
      : "single";

  const scope = new URLSearchParams({
    courseId: s.course.id,
    classroomId: s.classroom.id,
  });
  const analysisHref = studentAnalysisHref(
    { courseId: s.course.id, classroomId: s.classroom.id },
    { fromCourseCenter, chart: initialChart },
  );
  const outgoing = (href: string) =>
    withStudentAnalysisReturn(href, analysisHref);
  const chartLinks = (points: StudentClassAnalysis["scoreHistory"]) =>
    points.map((point) => ({ ...point, href: outgoing(point.href) }));

  const assignmentsHref = `/student/assignments?${scope}`;
  const examsHref = `/student/exams?${scope}`;
  const attendanceHref = `/student/attendance?${scope}`;
  const practiceHref = `/student/recommendations?${scope}`;
  const wrongHref = `/student/wrong-questions?${scope}`;
  const tasksHref = `/student/tasks?${scope}`;
  const resultsHref = `/student/results?view=course&courseId=${s.course.id}&classroomId=${s.classroom.id}`;
  const centerHref = `/student/courses/${s.course.id}/learning-center?classroomId=${s.classroom.id}`;

  const averagesByClassroom: Record<string, number | null> = {};
  if (allClasses) {
    for (const cls of allClasses) {
      averagesByClassroom[cls.classroom.id] = cls.average;
    }
  }

  const publishedGrade = gradesByClassroom[s.classroom.id] ?? null;
  const schemeComponents = schemesByCourse[s.course.id] ?? [];
  const mastery = masteryByCourse[s.course.id] ?? null;

  const hwAvg = calcAverage(
    s.scoreHistoryByKind.assignment.map((p) => p.percentage),
  );
  const examAvg = calcAverage(
    s.scoreHistoryByKind.exam.map((p) => p.percentage),
  );
  const hwExamGap =
    hwAvg !== null && examAvg !== null
      ? Number((examAvg - hwAvg).toFixed(1))
      : null;

  const unsubmittedAssignments =
    s.assignmentProgress.total - s.assignmentProgress.submitted;
  const assignmentCompletion = s.assignmentProgress.total
    ? Math.round(
        (s.assignmentProgress.submitted / s.assignmentProgress.total) * 100,
      )
    : null;
  const attRate =
    s.attendance.total > 0
      ? Number(((s.attendance.present / s.attendance.total) * 100).toFixed(1))
      : null;

  const attendanceSegments = [
    { label: "正常", value: s.attendance.present, color: "bg-sky-500" },
    { label: "迟到", value: s.attendance.late, color: "bg-amber-400" },
    { label: "早退", value: s.attendance.earlyLeave, color: "bg-orange-400" },
    { label: "请假", value: s.attendance.leave, color: "bg-indigo-400" },
    { label: "缺勤", value: s.attendance.absent, color: "bg-rose-400" },
    { label: "待确认", value: s.attendance.pending, color: "bg-slate-300" },
  ];
  const activeWeekDays = s.attendanceWeek.filter((day) => day.status).length;

  const primaryTip = unsubmittedAssignments
    ? {
        title: `我还有 ${unsubmittedAssignments} 项作业未提交`,
        href: assignmentsHref,
        label: "查看作业",
      }
    : s.assignmentProgress.total
      ? {
          title: "我已提交全部作业",
          href: assignmentsHref,
          label: "回顾作业",
        }
      : {
          title: "从课程学习开始",
          href: centerHref,
          label: "进入课程",
        };

  const verdictSegments: string[] = [];
  if (hwAvg !== null) verdictSegments.push(`平时 ${hwAvg}`);
  if (examAvg !== null) verdictSegments.push(`考试 ${examAvg}`);
  if (mastery && mastery.weakCount > 0) {
    verdictSegments.push(`${mastery.weakCount} 个薄弱点待巩固`);
  }

  const headerActions: ReactNode = (
    <div className="flex flex-wrap items-center justify-end gap-2.5">
      {hasMultipleCourses && allClasses ? (
        <ViewModeSwitch
          activeView={activeView}
          selectedCourseId={s.course.id}
          selectedClassroomId={s.classroom.id}
        />
      ) : null}
      {fromCourseCenter ? (
        <StudentBackLink href={centerHref}>返回课程学习中心</StudentBackLink>
      ) : (
        <StudentHomeBack returnTo={homeReturn} />
      )}
    </div>
  );

  return (
    <section
      className="mx-auto max-w-7xl min-w-0 space-y-5 pb-4"
      aria-label="个人学情分析看板"
    >
      <StudentPageHeader
        actions={headerActions}
        description=""
        title="学习分析"
      />

      {activeView === "overview" && allClasses ? (
        <StudentAnalyticsOverview
          classes={allClasses}
          gradesByClassroom={gradesByClassroom}
          schemesByCourse={schemesByCourse}
          masteryByCourse={masteryByCourse}
        />
      ) : (
        <div className="space-y-5">
          {/* 00 · 极简单行课程上下文栏（无左右复读、无多余翻页器） */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-5">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              {hasMultipleCourses && allClasses ? (
                <>
                  <Link
                    href="/student/analytics?view=overview"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                  >
                    <ArrowLeft aria-hidden="true" className="size-3.5" />
                    总览
                  </Link>
                  <StudentAnalysisCoursePicker
                    compact
                    contexts={contexts.map((item) => ({
                      course: {
                        id: item.course.id,
                        name: item.course.name,
                        term: item.course.term,
                        status: item.course.status,
                        courseNo: item.course.courseNo,
                      },
                      classroom: item.classroom,
                    }))}
                    selectedId={s.classroom.id}
                    averagesByClassroom={averagesByClassroom}
                  />
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <strong className="text-[15px] font-bold text-slate-900">
                    {s.course.name}
                  </strong>
                  <span className="rounded-md bg-sky-50 px-2 py-0.5 font-semibold text-sky-700">
                    {s.classroom.name}
                  </span>
                  <span>{formatStudentTerm(s.course.term)}</span>
                  <span className="sr-only">当前教学班</span>
                </div>
              )}
            </div>

            {!fromCourseCenter && (
              <div className="flex items-center gap-2">
                {!hasMultipleCourses && (
                  <span className="hidden text-xs text-slate-400 sm:inline">
                    当前教学班
                  </span>
                )}
                <Link href={outgoing(centerHref)} className={panelAction}>
                  课程学习中心
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          {/* 01 · 单行学情小结条（精简替代原 4 层大杂烩） */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/70 bg-gradient-to-r from-sky-50/80 to-indigo-50/70 px-5 py-3.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100/80 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                <Lightbulb aria-hidden="true" className="size-3.5" />
                接下来可以做
              </span>
              <span className="sr-only">1 项</span>
              <strong className="text-sm font-semibold text-slate-900">
                {primaryTip.title}
                {verdictSegments.length > 0
                  ? ` · ${verdictSegments.join(" · ")}`
                  : ""}
              </strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={outgoing(wrongHref)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
              >
                <ListChecks aria-hidden="true" className="size-3.5 text-sky-700" />
                错题复习
              </Link>
              <Link
                href={outgoing(primaryTip.href)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white transition hover:bg-sky-800"
              >
                {primaryTip.label}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </div>
          </div>

          {/* 02 · 4 张精简 3 要素可下钻 KPI 卡（彻底移除重复的「未提交作业 0」） */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {publishedGrade || schemeComponents.length > 0 ? (
              <StudentCourseGradeTrigger
                variant="kpi-card"
                courseName={s.course.name}
                classroomName={s.classroom.name}
                publishedGrade={publishedGrade}
                schemeComponents={schemeComponents}
                analyticsHref={outgoing(resultsHref)}
              />
            ) : (
              <Link
                href={outgoing(resultsHref)}
                className="flex min-w-0 flex-col justify-between rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white to-indigo-50/70 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md sm:p-5"
              >
                <span className="flex items-center justify-between text-xs font-semibold text-indigo-800">
                  <span>课程总评</span>
                  <Scale aria-hidden="true" className="size-4 text-indigo-500" />
                </span>
                <div className="my-2 text-2xl font-extrabold text-indigo-900">
                  待发布
                </div>
                <span className="text-xs text-indigo-700">
                  查看总评与考核构成 →
                </span>
              </Link>
            )}

            <Link
              href={outgoing(assignmentsHref)}
              className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md sm:p-5"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>作业提交率</span>
                <CheckCheck
                  aria-hidden="true"
                  className="size-4 text-blue-600"
                />
              </span>
              <div className="my-2 text-2xl font-extrabold text-blue-700 tabular-nums sm:text-3xl">
                {assignmentCompletion === null ? (
                  "—"
                ) : (
                  <AnimatedNumber suffix="%" value={assignmentCompletion} />
                )}
              </div>
              <span className="text-xs text-slate-500">
                已提交 {s.assignmentProgress.submitted} /{" "}
                {s.assignmentProgress.total} 项作业
              </span>
            </Link>

            <Link
              href={outgoing(tasksHref)}
              className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md sm:p-5"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>综合均分</span>
                <ChartNoAxesCombined
                  aria-hidden="true"
                  className="size-4 text-sky-600"
                />
              </span>
              <div className="my-2 text-2xl font-extrabold text-sky-700 tabular-nums sm:text-3xl">
                {s.average === null ? (
                  "—"
                ) : (
                  <AnimatedNumber
                    decimals={Number.isInteger(s.average) ? 0 : 1}
                    value={s.average}
                  />
                )}
              </div>
              <span className="text-xs text-slate-500">
                {s.gradedCount
                  ? `来自 ${s.gradedCount} 项百分制成绩`
                  : "暂无已公布成绩"}
              </span>
            </Link>

            <Link
              href={outgoing(centerHref)}
              className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md sm:p-5"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>知识掌握度</span>
                <Network
                  aria-hidden="true"
                  className="size-4 text-emerald-600"
                />
              </span>
              <div className="my-2 text-2xl font-extrabold text-emerald-700 tabular-nums sm:text-3xl">
                {mastery?.ratio !== null && mastery?.ratio !== undefined
                  ? `${mastery.ratio}%`
                  : "—"}
              </div>
              <span className="truncate text-xs text-slate-500">
                {mastery && mastery.weakCount > 0
                  ? `${mastery.weakCount} 个薄弱点待巩固`
                  : "画像汇总我在这门课的评分记录"}
              </span>
            </Link>
          </div>

          {/* 03 · 黄金双栏：左「自适应成绩走势 / 少样本横条」 × 右「平时 vs 考试 + 出勤结构占比条」 */}
          <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <section className={`${panel} flex flex-col p-5 sm:p-6`}>
              <ScoreTrendChart
                initialTab={initialChart}
                courseAverage={s.average}
                practice={s.practiceHistory}
                practiceHref={outgoing(practiceHref)}
                actionHrefs={{
                  all: outgoing(tasksHref),
                  assignment: outgoing(assignmentsHref),
                  exam: outgoing(examsHref),
                  practice: outgoing(practiceHref),
                }}
                series={{
                  all: chartLinks(s.scoreHistory),
                  assignment: chartLinks(s.scoreHistoryByKind.assignment),
                  exam: chartLinks(s.scoreHistoryByKind.exam),
                }}
                status={{
                  total: s.total,
                  published: s.publishedCount,
                  awaiting: s.awaitingRelease,
                  unsubmitted: s.unsubmitted,
                  examEnded: s.total - s.assignmentProgress.total,
                  examSubmitted: s.submitted - s.assignmentProgress.submitted,
                }}
              />
            </section>

            <div className="flex min-w-0 flex-col gap-4">
              {/* 右上：平时 vs 考试对比拆解 */}
              <section
                className={`${panel} flex flex-1 flex-col justify-between p-5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-bold text-slate-900">
                    平时 vs 考试
                  </h2>
                  {hwExamGap !== null ? (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                        hwExamGap >= -5
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {hwExamGap > 0 ? `+${hwExamGap}` : hwExamGap} 分
                    </span>
                  ) : null}
                </div>

                {hwAvg !== null || examAvg !== null ? (
                  <div className="mt-4 space-y-3.5">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="text-slate-600">平时作业均分</span>
                        <strong className="font-bold text-blue-700 tabular-nums">
                          {hwAvg !== null ? `${hwAvg} 分` : "暂无"}
                        </strong>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200/80">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${hwAvg ?? 0}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="text-slate-600">正式考试均分</span>
                        <strong className="font-bold text-violet-700 tabular-nums">
                          {examAvg !== null ? `${examAvg} 分` : "暂无"}
                        </strong>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200/80">
                        <div
                          className="h-full rounded-full bg-violet-600"
                          style={{ width: `${examAvg ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="my-4 text-xs text-slate-500">
                    作业与考试出分后，这里会自动对比平时与大考的成绩差距。
                  </p>
                )}

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                  <Link
                    href={outgoing(practiceHref)}
                    className="font-semibold text-sky-700 hover:text-sky-900"
                  >
                    发起自主练习 →
                  </Link>
                  <Link
                    href={outgoing(resultsHref)}
                    className="font-medium text-slate-500 hover:text-slate-800"
                  >
                    成绩总评 ↗
                  </Link>
                </div>
              </section>

              {/* 右下：课堂出勤结构占比条（有课周才显示 7 天小条，无课周绝不画 7 个空灰格） */}
              <section
                className={`${panel} flex flex-1 flex-col justify-between p-5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-slate-900">
                    <CalendarCheck2
                      aria-hidden="true"
                      className="size-4 text-teal-600"
                    />
                    课堂出勤
                  </h2>
                  <Link href={outgoing(attendanceHref)} className={panelAction}>
                    明细
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>

                {s.attendance.total > 0 ? (
                  <div className="mt-3 space-y-3">
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-3xl leading-none font-extrabold text-teal-700 tabular-nums">
                        {attRate}%
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        正常 {s.attendance.present} / {s.attendance.total} 次
                      </span>
                    </div>

                    {/* 彩色结构占比条 */}
                    <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-200/80">
                      {attendanceSegments
                        .filter((seg) => seg.value > 0)
                        .map((seg) => (
                          <div
                            key={seg.label}
                            title={`${seg.label} ${seg.value} 次`}
                            className={`h-full ${seg.color}`}
                            style={{
                              width: `${(seg.value / s.attendance.total) * 100}%`,
                            }}
                          />
                        ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      {attendanceSegments
                        .filter((item) => item.value > 0)
                        .map((item) => (
                          <span
                            key={item.label}
                            className="inline-flex items-center gap-1.5"
                          >
                            <span
                              className={`size-1.5 rounded-full ${item.color}`}
                            />
                            {item.label}
                            <strong className="font-semibold text-slate-900 tabular-nums">
                              {item.value}
                            </strong>
                          </span>
                        ))}
                    </div>

                    {/* 仅本周有课时才展示 7 天周历条，避免无课周出现 7 个空灰格 */}
                    {activeWeekDays > 0 && (
                      <div className="border-t border-slate-100 pt-2.5">
                        <div
                          className="grid grid-cols-7 gap-1"
                          role="img"
                          aria-label={`最近 7 天出勤：${s.attendanceWeek
                            .map(
                              (day) =>
                                `周${day.weekday} ${
                                  day.status
                                    ? (attendanceStatusMeta[day.status]
                                        ?.label ?? "未知")
                                    : "无课"
                                }`,
                            )
                            .join("，")}`}
                        >
                          {s.attendanceWeek.map((day) => (
                            <div key={day.key} className="text-center">
                              <p className="text-[10px] leading-3 text-slate-400">
                                {day.weekday}
                              </p>
                              <span
                                className={`mt-1 block h-4 rounded-sm ${
                                  day.status
                                    ? (attendanceStatusMeta[day.status]?.tone ??
                                      "bg-slate-200")
                                    : "bg-slate-100"
                                }`}
                              />
                            </div>
                          ))}
                        </div>
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          本周 {activeWeekDays} 次课；灰格为无课日，不按缺勤计。
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="flex flex-1 items-center justify-center py-6 text-center text-sm text-slate-500">
                    我还没有出勤记录
                  </p>
                )}
              </section>
            </div>
          </div>

          {/* 04 · 成绩明细账单（含相对均分偏差与点击图表联动高亮） */}
          <section className={`${panel} flex min-h-0 flex-col overflow-hidden`}>
            <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
                <ClipboardList
                  aria-hidden="true"
                  className="size-4 text-sky-600"
                />
                成绩明细
              </h2>
              <StudentRecordLinks
                assignmentsHref={outgoing(assignmentsHref)}
                examsHref={outgoing(examsHref)}
                triggerClassName={panelAction}
              />
            </div>

            {s.recent.length ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3 border-y border-slate-100 bg-slate-50/90 px-5 py-2.5 text-xs font-semibold text-slate-500 sm:grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_5.5rem_5.5rem] sm:px-6">
                  <span>任务名称</span>
                  <span className="hidden sm:block">类型</span>
                  <span className="hidden sm:block">日期</span>
                  <span className="hidden sm:block">相对均分</span>
                  <span className="text-right">得分</span>
                </div>
                <ul className="max-h-[20rem] min-h-0 flex-1 [scrollbar-gutter:stable] divide-y divide-slate-100 overflow-y-auto overscroll-contain">
                  {s.recent.map((row) => {
                    const delta =
                      row.status === "PUBLISHED" &&
                      row.percentage !== null &&
                      s.average !== null
                        ? Number((row.percentage - s.average).toFixed(1))
                        : null;
                    return (
                      <li
                        key={row.id}
                        id={`analytics-row-${row.id}`}
                        className="transition-colors"
                      >
                        <Link
                          href={outgoing(row.href)}
                          className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 px-5 py-3 transition hover:bg-sky-50/50 sm:grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_5.5rem_5.5rem] sm:px-6"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold text-slate-800">
                              {row.title}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500 sm:hidden">
                              {shortKindLabel(row.kind)} ·{" "}
                              {row.submittedAt?.toLocaleDateString("zh-CN") ??
                                "—"}
                            </span>
                          </span>
                          <span className="hidden sm:block">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                row.kind === "ASSIGNMENT"
                                  ? "bg-sky-50 text-sky-700"
                                  : "bg-violet-50 text-violet-700"
                              }`}
                            >
                              {shortKindLabel(row.kind)}
                            </span>
                          </span>
                          <span className="hidden text-xs text-slate-500 tabular-nums sm:block">
                            {row.submittedAt?.toLocaleDateString("zh-CN", {
                              month: "numeric",
                              day: "numeric",
                            }) ?? "—"}
                          </span>
                          <span className="hidden text-xs font-bold tabular-nums sm:block">
                            {delta !== null ? (
                              <span
                                className={
                                  delta >= 0
                                    ? "text-emerald-700"
                                    : "text-amber-700"
                                }
                              >
                                {delta >= 0 ? `+${delta}` : delta}
                              </span>
                            ) : (
                              <span className="font-normal text-slate-400">
                                —
                              </span>
                            )}
                          </span>
                          <span className="text-right">
                            {row.status !== "PUBLISHED" ? (
                              <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
                                待公布
                              </span>
                            ) : row.gradeStatus &&
                              row.gradeStatus !== "SCORED" ? (
                              <span className="text-xs text-slate-600">
                                {specialGradeLabels[row.gradeStatus] ??
                                  "特殊状态"}
                              </span>
                            ) : row.percentage === null ? (
                              <span className="text-xs text-slate-500">
                                不完整
                              </span>
                            ) : (
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums ${
                                  row.percentage >= 90
                                    ? "bg-emerald-50 text-emerald-700"
                                    : row.percentage >= 80
                                      ? "bg-sky-50 text-sky-700"
                                      : "bg-amber-50 text-amber-700"
                                }`}
                              >
                                {row.percentage} 分
                              </span>
                            )}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center px-6 py-8 text-center text-sm text-slate-500">
                暂无作业与考试记录
              </div>
            )}
          </section>
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] leading-5 text-slate-400">
        <p className="inline-flex max-w-3xl items-center gap-1.5">
          <Info className="size-3 shrink-0" aria-hidden="true" />
          均分取当前教学班已公布的作业与考试百分制成绩；自主练习与未评分项不计入均分。
        </p>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Clock3 className="size-3" aria-hidden="true" />
          更新于{" "}
          {updatedAt.toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </footer>
    </section>
  );
}
