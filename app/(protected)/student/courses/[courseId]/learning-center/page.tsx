import { CourseOriginProvider } from "@/components/dashboard/student-page-link";
import { courseOriginParams } from "@/services/student-experience/home-navigation";
import { getTaskRecordCounts } from "@/services/student-experience/activity-service";
import { readStudentRadarMetrics } from "@/services/learner-profiles/radar";
import { TaskEntryCard } from "@/components/dashboard/task-entry-card";
import { formatStudentTerm } from "@/services/courses/active-enrollment";
import { StudentHomeBack } from "@/components/dashboard/student-home-back";
import { readHomeReturn } from "@/services/student-experience/home-navigation";
import { StudentAnalysisReturnLink } from "@/components/dashboard/student-analysis-return-link";
import { studentAnalysisHref } from "@/services/student-experience/analysis-navigation";
import { Role } from "@prisma/client";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import {
  ArrowUpRight,
  GitBranch,
  GraduationCap,
  NotebookPen,
  Target,
} from "lucide-react";
import { StudentBackLink } from "@/components/dashboard/student-back-link";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import { StatFunnel } from "@/components/ui/stat-funnel";
import { StatusChip } from "@/components/ui/status-chip";
import { StudentHomeTasks } from "@/components/dashboard/student-home-tasks";
import { ChapterMasteryPanel } from "@/components/learner-profiles/chapter-mastery-panel";
import { KnowledgeDistribution } from "@/components/learner-profiles/knowledge-distribution";
import { ScoreChart } from "@/components/dashboard/student-analysis-workspace";
import { SurveyAvailabilityRefresh } from "@/components/course-surveys/survey-availability-refresh";
import { CourseWorkspaceTabs } from "@/components/learner-profiles/course-workspace-tabs";
import {
  GrowthKnowledgeSections,
  GrowthSectionNavigation,
} from "@/components/learner-profiles/growth-section-navigation";
import { LearnerProfileDetail } from "@/components/learner-profiles/profile-detail";
import { GrowthSummaryStrip } from "@/components/learner-profiles/growth-summary-strip";
import { GrowthRangeTabs } from "@/components/learner-profiles/growth-range-tabs";
import { ProfileEvidenceFocus } from "@/components/learner-profiles/profile-evidence-focus";
import { WeeklyPlan } from "@/components/learner-profiles/weekly-plan";
import { StudentCourseLearningCenterView } from "@/components/learner-profiles/student-course-learning-center";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { courseIdSchema } from "@/services/courses/schemas";
import { studentEnrollmentStatus } from "@/services/courses/student-enrollment";
import {
  growthRangeSince,
  parseGrowthRange,
  parseStudentCourseLocation,
  studentCourseTabHref,
  type StudentCourseLocation,
  type StudentGrowthRange,
} from "@/services/courses/student-workspace";
import { getStudentTaskOverview } from "@/services/dashboard/student-task-service";
import { getStudentClassAnalytics } from "@/services/dashboard/student-class-analytics";
import {
  getStudentPublishedCourseGrades,
  listStudentCourseEvaluationContexts,
} from "@/services/gradebook/service";
import { listCoursePublicSchemeWeights } from "@/services/gradebook/student-scheme-weights";
import {
  StudentCourseGradeTrigger,
  type StudentPublishedGradePayload,
} from "@/components/grades/student-course-grade-modal";
import { getStudentCourseLearningCenter } from "@/services/learner-profiles/learning-center";
import { getStudentGrowthSummary } from "@/services/learner-profiles/growth-summary";
import { filterActivitySince } from "@/services/learner-profiles/learning-center-format";
import { getStudentLearnerProfileView } from "@/services/learner-profiles/service";

const action =
  "inline-flex min-h-10 items-center gap-2 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-ink-body hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";
const primary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-sky-700 bg-brand px-3 py-2 text-sm font-medium text-white hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";
const panel = "min-w-0 rounded-xl border border-line bg-card p-4 sm:p-5";

export default async function StudentCourseLearningCenterPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const student = await requirePageRole(Role.STUDENT);
  const courseId = courseIdSchema.safeParse((await params).courseId);
  if (!courseId.success) notFound();
  const query = await searchParams;
  const origin = courseOriginParams(query).toString();
  const location = parseStudentCourseLocation(query.tab, query.section);
  if (!location) notFound();
  const contexts = (
    await listStudentCourseEvaluationContexts(student.id)
  ).filter((item) => item.course.id === courseId.data);
  if (!contexts.length) notFound();
  const context =
    query.classroomId === undefined
      ? contexts.length === 1
        ? contexts[0]
        : undefined
      : contexts.find((item) => item.classroom.id === query.classroomId);
  if (!context) {
    if (query.classroomId !== undefined) notFound();
    redirect("/student/courses");
  }
  const { course, classroom } = context;
  const scope = { courseId: course.id, classroomId: classroom.id };
  const section = location.tab === "growth" ? location.section : undefined;
  const range: StudentGrowthRange = parseGrowthRange(query.range);
  if (
    (query.tab !== undefined && query.tab !== location.tab) ||
    (location.tab === "growth" && query.section !== section) ||
    (query.range !== undefined && query.range !== range)
  ) {
    const href =
      studentCourseTabHref(course.id, classroom.id, location.tab, section) +
      (origin ? "&" + origin : "");
    redirect(
      location.tab === "growth" && section === "trends"
        ? `${href}&range=${range}`
        : href,
    );
  }
  const { label, readOnly } = studentEnrollmentStatus(
    course.status,
    classroom.status,
  );
  return (
    <CourseOriginProvider suffix={origin}>
      <section className="mx-auto max-w-7xl min-w-0 space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-ink text-[22px] font-semibold [overflow-wrap:anywhere] sm:text-[26px]">
              {course.name}
            </h1>
            <p className="text-ink-body mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="bg-muted text-ink-soft rounded-md px-2 py-1 font-medium [overflow-wrap:anywhere]">
                {classroom.name}
              </span>
              <span>{formatStudentTerm(course.term)}</span>
              {course.courseNo && (
                <details>
                  <summary className="cursor-pointer">课程信息</summary>
                  <span>课程编号：{course.courseNo}</span>
                </details>
              )}
              {readOnly && (
                <span className="bg-muted text-ink-soft rounded-md px-2 py-1 text-xs">
                  {label} · 仅查看记录
                </span>
              )}
            </p>
          </div>
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            {query.analysisReturn && (
              <StudentAnalysisReturnLink href={query.analysisReturn} />
            )}
            {readHomeReturn(query.returnTo) ? (
              <StudentHomeBack returnTo={query.returnTo} />
            ) : (
              <StudentBackLink href="/student/courses">
                返回我的课程
              </StudentBackLink>
            )}
          </div>
        </header>
        <CourseWorkspaceTabs
          courseId={course.id}
          classroomId={classroom.id}
          tab={location.tab}
        />
        {/*
        说明行只在「学习概况 / 课程任务」保留：growth 的文案曾逐字重复下面四个标签
        （章节掌握、学习路径、我的画像、趋势与记录），等于让人先读目录再看目录。
      */}
        {location.tab === "overview" ? (
          <p className="text-ink-soft -mt-2 text-xs">
            本课程概览、下一步建议与知识掌握汇总
          </p>
        ) : null}
        {location.tab === "tasks" ? (
          <p className="text-ink-soft -mt-2 text-xs">
            本课程待办与课程记录入口
          </p>
        ) : null}
        {location.tab === "growth" && (
          <>
            <GrowthSectionNavigation
              courseId={course.id}
              classroomId={classroom.id}
              initialSection={location.section}
            />
            {location.section !== "profile" && (
              <Suspense fallback={null}>
                <GrowthSummary
                  studentId={student.id}
                  courseId={course.id}
                  section={location.section}
                />
              </Suspense>
            )}
          </>
        )}
        {location.tab === "growth" && readOnly && (
          <p className="border-line bg-muted/50 text-ink-body rounded-lg border px-3 py-2 text-xs">
            当前教学班{label}，知识与成长仅可查看记录；「去练」类入口已隐藏。
          </p>
        )}
        <div className="mt-2 min-w-0 space-y-4">
          <Suspense
            key={`${classroom.id}:${location.tab}:${section ?? ""}`}
            fallback={
              <p role="status" className={`${panel} text-ink-soft text-sm`}>
                正在加载课程内容…
              </p>
            }
          >
            <CourseContent
              studentId={student.id}
              scope={scope}
              location={location}
              focusConceptId={
                typeof query.conceptId === "string"
                  ? query.conceptId
                  : undefined
              }
              readOnly={readOnly}
            />
          </Suspense>
        </div>
      </section>
    </CourseOriginProvider>
  );
}

async function GrowthSummary({
  studentId,
  courseId,
  section,
}: {
  studentId: string;
  courseId: string;
  section: "knowledge" | "path" | "profile" | "trends";
}) {
  const summary = await getStudentGrowthSummary(studentId, courseId);
  return summary ? (
    <GrowthSummaryStrip summary={summary} section={section} />
  ) : null;
}

async function CourseContent({
  studentId,
  scope,
  location,
  focusConceptId,
  readOnly,
}: {
  studentId: string;
  scope: { courseId: string; classroomId: string };
  location: StudentCourseLocation;
  focusConceptId?: string;
  readOnly: boolean;
}) {
  const { courseId, classroomId } = scope;
  const scoped = new URLSearchParams(scope);
  const now = new Date();
  try {
    if (location.tab === "tasks") {
      const overview = readOnly
        ? null
        : await getStudentTaskOverview(studentId, now, scope);
      const completed = overview
        ? await getTaskRecordCounts(studentId, scope, overview.counts, now)
        : undefined;
      return (
        <div className="st-task-layout">
          <section
            className="st-task-entries min-w-0"
            aria-label="课程任务分类"
          >
            {readOnly && (
              <p className="text-ink-body mt-1 text-sm">
                当前教学班已停止作答，可查看已有记录。
              </p>
            )}
            <nav aria-label="课程记录入口" className="st-entry-grid">
              {[
                {
                  href: `/student/attendance?${scoped}`,
                  label: "签到与出勤",
                  kind: "attendance" as const,
                },
                {
                  href: `/student/assignments?${scoped}`,
                  label: "我的作业",
                  kind: "assignment" as const,
                },
                {
                  href: `/student/exams?${scoped}`,
                  label: "我的考试",
                  kind: "exam" as const,
                },
                {
                  href: `/student/surveys?${scoped}`,
                  label: "课程问卷",
                  kind: "survey" as const,
                },
              ].map(({ href, label, kind }) => (
                <TaskEntryCard
                  key={href}
                  href={href}
                  label={label}
                  completed={completed?.[kind]}
                  count={overview?.counts[kind]}
                  kind={kind}
                />
              ))}
            </nav>
          </section>
          <div className="st-task-rail">
            {overview && (
              <>
                <SurveyAvailabilityRefresh
                  at={overview.nextChangeAt?.toISOString()}
                />
                <StudentHomeTasks overview={overview} scope={scope} />
              </>
            )}
            <StudentPageLink
              href={`/student/results?view=course&${scoped}`}
              className="st-grade"
            >
              <GraduationCap
                aria-hidden="true"
                className="size-10 rounded-xl bg-indigo-50 p-2 text-indigo-600"
              />
              <span>
                <b>课程总评</b>
                <small className="block text-xs text-slate-500">
                  查看成绩构成与公布状态
                </small>
              </span>
              <span className="ml-auto text-xs text-sky-700">查看总评 →</span>
            </StudentPageLink>
          </div>
        </div>
      );
    }
    if (location.tab === "overview") {
      const [data, analytics, publishedCourseGrades, schemeWeightsMap] =
        await Promise.all([
          getStudentCourseLearningCenter(studentId, courseId, classroomId),
          getStudentClassAnalytics(studentId, scope, now),
          getStudentPublishedCourseGrades(studentId, courseId).catch(() => []),
          listCoursePublicSchemeWeights([courseId]),
        ]);
      const analysis = analytics.classes[0];
      if (!analysis) notFound();
      const { exams } = analytics;
      const masteryStep = data.progressSteps.find(
        (step) => step.key === "mastered-concepts",
      );
      const matchedGrade = publishedCourseGrades.find(
        (item) => item.classroom.id === classroomId,
      );
      const publishedGrade: StudentPublishedGradePayload | null = matchedGrade
        ? {
            score: matchedGrade.result.effectiveScore?.toFixed(2) ?? null,
            status: matchedGrade.result.effectiveStatus,
            publishedAt: matchedGrade.publication.publishedAt.toISOString(),
            version: matchedGrade.publication.versionNumber,
            components: matchedGrade.result.componentResultsJson,
            snapshot: matchedGrade.result.inputSnapshotJson,
          }
        : null;
      const schemeComponents = schemeWeightsMap.get(courseId) ?? [];
      const assignmentRate = analysis.assignmentProgress.total
        ? Math.round(
            (analysis.assignmentProgress.submitted /
              analysis.assignmentProgress.total) *
              100,
          )
        : null;
      const masteryRate =
        masteryStep && masteryStep.denominator > 0
          ? Math.round((masteryStep.numerator / masteryStep.denominator) * 100)
          : null;
      const pendingCount =
        analysis.assignmentProgress.overdue + analysis.attendance.pending;
      const examSummary =
        exams.missed > 0
          ? `缺考 ${exams.missed} 次`
          : exams.scoredCount > 0
            ? `已出分 ${exams.scoredCount} 次`
            : "暂无安排";
      const pendingRows = [
        {
          label: "正式作业",
          value: analysis.assignmentProgress.total
            ? `已交 ${analysis.assignmentProgress.submitted}/${analysis.assignmentProgress.total}`
            : "暂无作业",
          note:
            analysis.assignmentProgress.overdue > 0
              ? `逾期 ${analysis.assignmentProgress.overdue} 项`
              : null,
          muted: analysis.assignmentProgress.total === 0,
        },
        {
          label: "签到与出勤",
          value: analysis.attendance.total
            ? `${analysis.attendance.total} 条记录`
            : "暂无记录",
          note: analysis.attendance.pending
            ? `待确认 ${analysis.attendance.pending} 条`
            : null,
          muted: analysis.attendance.total === 0,
        },
        {
          label: "考试",
          value: examSummary,
          note: null,
          muted: examSummary === "暂无安排",
        },
        {
          label: "成绩公布",
          value: analysis.awaitingRelease
            ? `${analysis.awaitingRelease} 项待公布`
            : "无待公布",
          note: null,
          muted: analysis.awaitingRelease === 0,
        },
      ];
      return (
        <>
          {/* 4 格学习概况 KPI（含生命周期自适应的课程总评 / 考核构成弹窗） */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <span className="text-xs font-semibold text-slate-500">
                作业完成率
              </span>
              <div className="my-2 text-2xl font-extrabold text-blue-700 tabular-nums">
                {assignmentRate !== null ? `${assignmentRate}%` : "—"}
              </div>
              <span className="text-xs text-slate-500">
                {analysis.assignmentProgress.total
                  ? `已提交 ${analysis.assignmentProgress.submitted} / ${analysis.assignmentProgress.total} 份`
                  : "暂无正式作业"}
              </span>
            </div>

            <div className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <span className="text-xs font-semibold text-slate-500">
                课程考试
              </span>
              <div className="my-2 text-2xl font-extrabold text-violet-700 tabular-nums">
                {exams.scoredCount > 0 ? `${exams.scoredCount} 场` : "—"}
              </div>
              <span className="text-xs text-slate-500">{examSummary}</span>
            </div>

            <div className="flex min-w-0 flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <span className="text-xs font-semibold text-slate-500">
                知识掌握度
              </span>
              <div className="my-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {masteryRate !== null ? `${masteryRate}%` : "—"}
              </div>
              <span className="text-xs text-slate-500">
                {masteryStep && masteryStep.denominator > 0
                  ? `已掌握 ${masteryStep.numerator} / ${masteryStep.denominator} 个知识点`
                  : "持续学习中"}
              </span>
            </div>

            <StudentCourseGradeTrigger
              variant="kpi-card"
              courseName={analysis.course.name}
              classroomName={analysis.classroom.name}
              publishedGrade={publishedGrade}
              schemeComponents={schemeComponents}
              analyticsHref={`/student/analytics?${scoped}`}
            />
          </div>

          <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <section
              className={`${panel} flex flex-col`}
              aria-labelledby="course-next-action"
            >
              <h2
                className="text-ink text-[15px] font-semibold"
                id="course-next-action"
              >
                下一步
              </h2>
              <p className="text-ink-body mt-2 max-w-[52ch] text-sm leading-6">
                {data.nextAction}
              </p>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {[
                  masteryStep
                    ? `待巩固 ${Math.max(
                        0,
                        masteryStep.denominator - masteryStep.numerator,
                      )} 个`
                    : null,
                  `逾期 ${analysis.assignmentProgress.overdue} 项`,
                  `待公布 ${analysis.awaitingRelease} 项`,
                ]
                  .filter((chip): chip is string => Boolean(chip))
                  .map((chip) => (
                    <li
                      className="border-line text-ink-soft rounded-md border px-2 py-0.5 text-xs"
                      key={chip}
                    >
                      {chip}
                    </li>
                  ))}
              </ul>
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {!readOnly && (
                  <StudentPageLink
                    className={primary}
                    href={`/student/recommendations?view=generate&${scoped}`}
                  >
                    <Target aria-hidden="true" className="size-4" />
                    自主练习
                  </StudentPageLink>
                )}
                <StudentPageLink
                  className={action}
                  href={`/student/wrong-questions?${new URLSearchParams({ courseId, backCourseId: courseId, backClassroomId: classroomId })}`}
                >
                  <NotebookPen aria-hidden="true" className="size-4" />
                  本课程错题
                </StudentPageLink>
              </div>
            </section>

            <section className={panel} aria-labelledby="course-pending">
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  className="text-ink text-[15px] font-semibold"
                  id="course-pending"
                >
                  本课程待办
                </h2>
                <StatusChip tone={pendingCount > 0 ? "warn" : "ok"}>
                  {pendingCount > 0 ? `${pendingCount} 项待处理` : "无待办"}
                </StatusChip>
              </header>
              <p className="text-ink-soft mt-1 text-xs">仅统计当前教学班</p>
              <dl className="mt-3 space-y-2.5">
                {pendingRows.map((row) => (
                  <div
                    className="flex min-w-0 items-baseline justify-between gap-3"
                    key={row.label}
                  >
                    <dt className="text-ink-soft shrink-0 text-xs">
                      {row.label}
                    </dt>
                    <dd className="min-w-0 text-right">
                      <span
                        className={
                          row.muted
                            ? "text-ink-muted text-sm font-medium"
                            : "text-ink text-sm font-medium"
                        }
                      >
                        {row.value}
                      </span>
                      {row.note ? (
                        <span className="text-ink-soft ml-2 text-xs">
                          {row.note}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>

          <section className={panel} aria-labelledby="course-mastery">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2
                className="text-ink text-[15px] font-semibold"
                id="course-mastery"
              >
                我的知识掌握
              </h2>
              <StudentPageLink
                className={action}
                href={studentAnalysisHref(scope, { fromCourseCenter: true })}
              >
                我的学习分析
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </StudentPageLink>
            </header>
            <p className="text-ink-soft mt-1 max-w-[52ch] text-xs leading-5">
              根据已公布的作业、考试成绩和练习结果，看看这门课掌握得怎么样。
            </p>
            <StatFunnel
              className="mt-3"
              dots={
                masteryStep && masteryStep.denominator > 0
                  ? {
                      total: masteryStep.denominator,
                      filled: masteryStep.numerator,
                      caption:
                        masteryStep.numerator === masteryStep.denominator
                          ? `${masteryStep.denominator} 个记录较充分的知识点都已掌握。`
                          : `${masteryStep.denominator} 个记录较充分的知识点中，${masteryStep.numerator} 个已掌握，${Math.max(
                              0,
                              masteryStep.denominator - masteryStep.numerator,
                            )} 个还需巩固。`,
                    }
                  : undefined
              }
              steps={data.progressSteps.map((step) => ({
                key: step.key,
                label: step.label,
                numerator: step.numerator,
                denominator: step.denominator,
                value: step.value,
                detail: step.detail,
              }))}
            />
          </section>
        </>
      );
    }
    if (location.tab !== "growth") return null;
    const section = location.section;
    if (section === "profile") {
      const [profile, radar] = await Promise.all([
        getStudentLearnerProfileView(studentId, courseId, {
          includeEvidence: false,
        }),
        readStudentRadarMetrics(studentId, courseId, classroomId),
      ]);
      /*
       * 旧 /profile 页已收敛为跳转层，带 conceptId 的深链由这里承接：
       * 展开对应知识点的证据明细，并在挂载后滚动聚焦。
       * conceptId 只参与 DOM 定位与比较，不进数据库查询。
       */
      const focus = focusConceptId || undefined;
      const evidenceHref = studentCourseTabHref(
        courseId,
        classroomId,
        "growth",
        "profile",
      );
      return (
        <>
          <LearnerProfileDetail
            radar={radar}
            evidenceHref={evidenceHref}
            focusConceptId={focus}
            links={{
              knowledge: studentCourseTabHref(
                courseId,
                classroomId,
                "growth",
                "knowledge",
              ),
              practice: `/student/recommendations?${new URLSearchParams({
                view: "generate",
                courseId,
                classroomId,
              }).toString()}`,
              attendance: `/student/attendance?${new URLSearchParams({
                courseId,
                classroomId,
              }).toString()}`,
            }}
            profile={profile}
            reflectionHref={`/student/recommendations?${new URLSearchParams({
              view: "assistant",
              courseId,
              classroomId,
            }).toString()}`}
            studentView
          />
          <ProfileEvidenceFocus conceptId={focus} />
        </>
      );
    }
    const [data, analysis] = await Promise.all([
      getStudentCourseLearningCenter(
        studentId,
        courseId,
        classroomId,
        section === "trends" ? "activity" : "knowledge",
      ),
      section === "trends"
        ? getStudentClassAnalytics(studentId, scope, now)
        : null,
    ]);
    function renderTrend(range: StudentGrowthRange) {
      const since = growthRangeSince(range, now);
      const scorePoints =
        section === "trends"
          ? (analysis?.classes[0]?.scoreHistory ?? []).filter(
              (point) =>
                !since || !point.submittedAt || point.submittedAt >= since,
            )
          : [];
      const scoreDelta =
        scorePoints.length >= 2 &&
        typeof scorePoints.at(-1)?.percentage === "number" &&
        typeof scorePoints.at(-2)?.percentage === "number"
          ? Number(
              (
                (scorePoints.at(-1)!.percentage as number) -
                (scorePoints.at(-2)!.percentage as number)
              ).toFixed(1),
            )
          : null;
      return (
        <>
          {analysis?.classes[0] && (
            <section className={panel}>
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-ink text-[15px] font-semibold">
                  我的作业成绩
                </h2>
                {scoreDelta !== null ? (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs tabular-nums ${
                      scoreDelta >= 0
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-amber-200 bg-amber-50 text-amber-800"
                    }`}
                  >
                    较上一组 {scoreDelta >= 0 ? "+" : ""}
                    {scoreDelta} 分
                  </span>
                ) : null}
              </header>
              <div className="mt-3">
                <ScoreChart compactSmallSample points={scorePoints} />
              </div>
              <p className="text-ink-soft mt-3 border-t pt-3 text-xs leading-5">
                这里画的是每次作答的得分率；下方「稳定掌握度」按知识点聚合，
                两者取样不同，不能直接比较高低。
              </p>
            </section>
          )}
          <StudentCourseLearningCenterView
            data={{
              ...data,
              masteryTrend: data.masteryTrend.filter(
                (point) => !since || Date.parse(point.at) >= since.getTime(),
              ),
              /*
               * 区间必须同时作用于时间线：只过滤图表会出现「切到近 30 天，
               * 图上只剩 30 天，下面学习记录一条没少」，看起来像筛选失效。
               */
              recentActivity: filterActivitySince(data.recentActivity, since),
            }}
            scoreTrend={false}
            tab="activity"
          />
        </>
      );
    }
    return (
      <>
        {(section === "knowledge" || section === "path") && (
          <GrowthKnowledgeSections
            knowledge={
              <section
                className={panel}
                aria-labelledby="course-chapter-matrix"
              >
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2
                      id="course-chapter-matrix"
                      className="text-ink text-[15px] font-semibold"
                    >
                      我的知识掌握
                    </h2>
                    <p className="text-ink-soft mt-1 text-xs">
                      未评估不等于零分；评分记录较少时只给状态，不给结论。
                    </p>
                  </div>
                  <StudentPageLink
                    className={action}
                    href={`/student/courses/${courseId}/knowledge-graph?${new URLSearchParams({ classroomId })}`}
                  >
                    <GitBranch aria-hidden="true" className="size-4" />
                    打开知识图谱
                  </StudentPageLink>
                </header>
                <div className="mt-4">
                  <KnowledgeDistribution chapters={data.heatmap} />
                  <ChapterMasteryPanel
                    chapters={data.heatmap.map((chapter) => ({
                      key: chapter.key,
                      name: chapter.name,
                      concepts: chapter.concepts.map((c) => ({
                        key: c.key,
                        conceptId: c.conceptId,
                        name: c.name,
                        status: c.status,
                        evidenceCount: c.evidenceCount,
                        masteryScore: c.masteryScore,
                      })),
                    }))}
                    practiceBase={
                      readOnly
                        ? null
                        : `/student/recommendations?${new URLSearchParams({
                            view: "generate",
                            courseId,
                            classroomId,
                          }).toString()}`
                    }
                    profileHref={studentCourseTabHref(
                      courseId,
                      classroomId,
                      "growth",
                      "profile",
                    )}
                    readOnly={readOnly}
                    generatedAt={data.generatedAt.toISOString()}
                    profileRevision={data.profileRevision}
                  />
                </div>
              </section>
            }
            path={
              /*
               * 「本周计划」和「优先巩固」原先取的是同一份数据（learningPath.current
               * 前 6 项），同页出现两组同样的知识点、两套「练习」按钮。
               * 现在由本周计划承担主导航（有序、可勾选、带进度），右侧只留
               * 已掌握与尚无评分记录两类参考信息。
               *
               * 高度按视口收敛而不是写死：窗口矮时自动变矮，最高 420px。
               * 两卡共用同一行高，超出部分在各自列表区内滚动，底边始终对齐。
               */
              <div className="grid gap-4 lg:h-[clamp(340px,46vh,420px)] lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:items-stretch">
                <WeeklyPlan
                  classroomId={classroomId}
                  courseId={courseId}
                  items={data.learningPath.current.slice(0, 6)}
                  readOnly={readOnly}
                />
                <StudentCourseLearningCenterView
                  data={data}
                  readOnly={readOnly}
                  tab="path"
                />
              </div>
            }
          />
        )}
        {section === "trends" && (
          <GrowthRangeTabs
            classroomId={classroomId}
            courseId={courseId}
            panels={{
              "30d": renderTrend("30d"),
              "90d": renderTrend("90d"),
              all: renderTrend("all"),
            }}
          />
        )}
      </>
    );
  } catch (error) {
    if (error instanceof ResourceNotFoundError) notFound();
    throw error;
  }
}
