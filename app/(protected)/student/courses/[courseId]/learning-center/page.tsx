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
  ArrowRight,
  ArrowUpRight,
  Award,
  BellRing,
  ClipboardList,
  Compass,
  GitBranch,
  Sparkles,
} from "lucide-react";
import { StudentBackLink } from "@/components/dashboard/student-back-link";
import { StudentPageLink } from "@/components/dashboard/student-page-link";
import { StatusChip } from "@/components/ui/status-chip";
import { StudentHomeTasks } from "@/components/dashboard/student-home-tasks";
import { ChapterMasteryPanel } from "@/components/learner-profiles/chapter-mastery-panel";
import { CourseMasteryOverviewCard } from "@/components/learner-profiles/course-mastery-overview-card";
import { KnowledgeDistribution } from "@/components/learner-profiles/knowledge-distribution";
import { ScoreChart } from "@/components/dashboard/student-analysis-workspace";
import { SurveyAvailabilityRefresh } from "@/components/course-surveys/survey-availability-refresh";
import {
  CourseCabinRail,
  CourseCabinSubTabs,
} from "@/components/learner-profiles/course-cabin-rail";
import { CourseWorkspaceDeck } from "@/components/learner-profiles/course-workspace-deck";
import {
  GrowthKnowledgeSections,
  KnowledgeTabOnly,
} from "@/components/learner-profiles/growth-section-navigation";
import { LearnerProfileDetail } from "@/components/learner-profiles/profile-detail";
import { GrowthSummaryStrip } from "@/components/learner-profiles/growth-summary-strip";
import { GrowthRangeTabs } from "@/components/learner-profiles/growth-range-tabs";
import { CourseScoreTrendsPanel } from "@/components/learner-profiles/course-score-trends-panel";
import { ProfileEvidenceFocus } from "@/components/learner-profiles/profile-evidence-focus";
import { KnowledgeGraphPublishedView } from "@/components/courses/knowledge-graph-published-view";
import { StudentCourseLearningCenterView } from "@/components/learner-profiles/student-course-learning-center";
import { requirePageRole } from "@/services/auth/page-authorization";
import { ResourceNotFoundError } from "@/services/auth/policy";
import { courseIdSchema } from "@/services/courses/schemas";
import { studentEnrollmentStatus } from "@/services/courses/student-enrollment";
import {
  growthRangeSince,
  panelKeyFromLocation,
  parseGrowthRange,
  parseStudentCourseLocation,
  studentCourseTabHref,
  type StudentCourseLocation,
  type StudentGrowthRange,
} from "@/services/courses/student-workspace";
import { getStudentTaskOverview } from "@/services/dashboard/student-task-service";
import { studentTaskDate } from "@/services/dashboard/student-task-overview";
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

const actionBtn =
  "inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";
const softBrandBtn =
  "inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-[13px] font-semibold text-sky-800 transition hover:bg-sky-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";
const softCard =
  "min-w-0 rounded-2xl border border-slate-200/80 bg-slate-50/75 p-5";

function WorkspaceCanvasSkeleton() {
  return (
    <div role="status" className="space-y-5 animate-pulse">
      <span className="sr-only">正在加载课程工作区…</span>
      <div className="flex items-center justify-between border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3.5">
          <div className="size-11 rounded-xl bg-slate-100" />
          <div className="space-y-2">
            <div className="h-5 w-28 rounded-md bg-slate-100" />
            <div className="h-3.5 w-56 rounded-md bg-slate-100" />
          </div>
        </div>
        <div className="h-9 w-28 rounded-xl bg-slate-100" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="h-28 rounded-2xl bg-slate-100/80" />
        <div className="h-28 rounded-2xl bg-slate-100/80" />
        <div className="h-28 rounded-2xl bg-slate-100/80" />
      </div>
      <div className="h-44 rounded-2xl bg-slate-100/60" />
    </div>
  );
}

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
  const contexts = await listStudentCourseEvaluationContexts(
    student.id,
    false,
    courseId.data,
  );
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
  const isResultsGroup =
    location.tab === "growth" &&
    (location.section === "profile" || location.section === "trends");
  const isKnowledgeGroup =
    location.tab === "growth" &&
    (location.section === "knowledge" || location.section === "path");

  return (
    <CourseOriginProvider suffix={origin}>
      <section className="mx-auto max-w-7xl min-w-0 space-y-6">
        {/* 极简课程顶栏：去冗余，保留课程身份与返回入口 */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] font-bold tracking-tight text-slate-900 [overflow-wrap:anywhere] sm:text-[26px]">
              {course.name}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-slate-500">
              <span className="inline-flex items-center rounded-full border border-sky-200/80 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800 [overflow-wrap:anywhere]">
                {classroom.name}
              </span>
              <span>{formatStudentTerm(course.term)}</span>
              {readOnly && (
                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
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

        {/* 版本 2 核心骨架：左侧常驻工作区导航（248px） + 右侧带缓存秒切画布 */}
        <CourseWorkspaceDeck
          scopeKey={`${course.id}:${classroom.id}`}
          serverPanelKey={panelKeyFromLocation(location)}
          rail={
            <CourseCabinRail
              courseId={course.id}
              classroomId={classroom.id}
              location={location}
              readOnly={readOnly}
            />
          }
          serverPanel={
            <>
              {location.tab === "growth" && (
                <div className="mb-6 space-y-4">
                  {/* 专属工作区身份头（章节与图谱 / 成绩与画像） */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span
                        className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl ${
                          isResultsGroup
                            ? "bg-indigo-50 text-indigo-700"
                            : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {isResultsGroup ? (
                          <Award aria-hidden="true" className="size-5" />
                        ) : (
                          <Compass aria-hidden="true" className="size-5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <h2 className="text-[18px] font-bold tracking-tight text-slate-900">
                          {isResultsGroup ? "成绩与画像" : "章节与图谱"}
                        </h2>
                        <p className="mt-0.5 text-[13px] text-slate-500">
                          {isResultsGroup
                            ? "一处查看课程总评构成、多维能力雷达与历次得分趋势"
                            : "按章节核对知识点掌握度，或切换到知识图谱直观查看前置关联与薄弱分布"}
                        </p>
                      </div>
                    </div>
                    {!isKnowledgeGroup && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Suspense fallback={null}>
                          <ResultsGradePill
                            studentId={student.id}
                            courseId={course.id}
                            classroomId={classroom.id}
                            courseName={course.name}
                            classroomName={classroom.name}
                          />
                        </Suspense>
                        <StudentPageLink
                          className={actionBtn}
                          href={studentAnalysisHref(scope, {
                            fromCourseCenter: true,
                          })}
                        >
                          全局学习分析
                          <ArrowUpRight aria-hidden="true" className="size-4" />
                        </StudentPageLink>
                      </div>
                    )}
                  </div>

                  {/* 画布内轻盈 2 选 1 分段胶囊 */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <CourseCabinSubTabs
                      courseId={course.id}
                      classroomId={classroom.id}
                      group={isResultsGroup ? "results" : "knowledge"}
                      initialSection={location.section}
                    />
                    {readOnly && (
                      <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
                        当前教学班{label}，仅可查看记录
                      </span>
                    )}
                  </div>

                  {location.section !== "profile" && (
                    <Suspense fallback={null}>
                      {isKnowledgeGroup ? (
                        <KnowledgeTabOnly>
                          <GrowthSummary
                            studentId={student.id}
                            courseId={course.id}
                            section="knowledge"
                          />
                        </KnowledgeTabOnly>
                      ) : (
                        <GrowthSummary
                          studentId={student.id}
                          courseId={course.id}
                          section={location.section}
                        />
                      )}
                    </Suspense>
                  )}
                </div>
              )}

              <div className="min-w-0 space-y-6">
                <Suspense
                  key={`${classroom.id}:${location.tab}:${section ?? ""}`}
                  fallback={<WorkspaceCanvasSkeleton />}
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
            </>
          }
        />
      </section>
    </CourseOriginProvider>
  );
}

async function ResultsGradePill({
  studentId,
  courseId,
  classroomId,
  courseName,
  classroomName,
}: {
  studentId: string;
  courseId: string;
  classroomId: string;
  courseName: string;
  classroomName: string;
}) {
  const [publishedCourseGrades, schemeWeightsMap] = await Promise.all([
    getStudentPublishedCourseGrades(studentId, courseId).catch(() => []),
    listCoursePublicSchemeWeights([courseId]),
  ]);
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
  const scoped = new URLSearchParams({ courseId, classroomId }).toString();
  return (
    <StudentCourseGradeTrigger
      variant="pill"
      courseName={courseName}
      classroomName={classroomName}
      publishedGrade={publishedGrade}
      schemeComponents={schemeComponents}
      analyticsHref={`/student/analytics?${scoped}`}
    />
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
      const totalTodo = overview
        ? overview.counts.attendance +
          overview.counts.assignment +
          overview.counts.exam +
          overview.counts.survey
        : 0;
      return (
        <div className="space-y-6">
          {/* 工作区身份头：任务与记录 */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <ClipboardList aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[18px] font-bold tracking-tight text-slate-900">
                  任务与记录
                </h2>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  专注本教学班的签到、作业、考试、问卷记录与待办安排
                </p>
              </div>
            </div>
            {!readOnly && (
              <StatusChip tone={totalTodo > 0 ? "warn" : "ok"}>
                {totalTodo > 0 ? `当前 ${totalTodo} 项待办` : "当前无待办"}
              </StatusChip>
            )}
          </div>

          {/* 上层：4 张清透紧凑业务入口卡 */}
          <section className="min-w-0 space-y-3" aria-label="课程任务分类">
            {readOnly && (
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600">
                当前教学班已停止作答，可点击下方卡片查看历史记录。
              </p>
            )}
            <nav
              aria-label="课程记录入口"
              className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
            >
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
                  variant="compact"
                />
              ))}
            </nav>
          </section>

          {/* 下层：待办日程区（去除外层重复套框与多余课程总评入口） */}
          {overview && (
            <div>
              <SurveyAvailabilityRefresh
                at={overview.nextChangeAt?.toISOString()}
              />
              <StudentHomeTasks overview={overview} scope={scope} />
            </div>
          )}
        </div>
      );
    }

    if (location.tab === "overview") {
      const [
        data,
        analytics,
        publishedCourseGrades,
        schemeWeightsMap,
        taskOverview,
      ] = await Promise.all([
        getStudentCourseLearningCenter(
          studentId,
          courseId,
          classroomId,
          "overview",
        ),
        getStudentClassAnalytics(studentId, scope, now),
        getStudentPublishedCourseGrades(studentId, courseId).catch(() => []),
        listCoursePublicSchemeWeights([courseId]),
        readOnly
          ? Promise.resolve(null)
          : getStudentTaskOverview(studentId, now, scope),
      ]);
      const analysis = analytics.classes[0];
      if (!analysis) notFound();
      const { exams } = analytics;
      const evidenceStep = data.progressSteps.find(
        (step) => step.key === "evidence-coverage",
      );
      const stableStep = data.progressSteps.find(
        (step) => step.key === "stable-conclusions",
      );
      const masteryStep = data.progressSteps.find(
        (step) => step.key === "mastered-concepts",
      );
      const totalConcepts = evidenceStep?.denominator ?? 0;
      const testedConcepts = evidenceStep?.numerator ?? 0;
      const evaluatedConcepts = stableStep?.numerator ?? 0;
      const masteredCount = masteryStep?.numerator ?? 0;
      const needsConsolidateCount = Math.max(
        0,
        evaluatedConcepts - masteredCount,
      );
      const insufficientCount = Math.max(0, testedConcepts - evaluatedConcepts);
      const notEvaluatedCount = Math.max(0, totalConcepts - testedConcepts);
      const weakConcepts = data.heatmap
        .flatMap((chapter) => chapter.concepts)
        .filter(
          (concept) =>
            concept.status === "NEEDS_SUPPORT" ||
            concept.status === "DEVELOPING",
        )
        .sort(
          (left, right) =>
            (left.masteryScore ?? 101) - (right.masteryScore ?? 101),
        )
        .map((concept) => ({
          key: concept.key,
          conceptId: concept.conceptId,
          name: concept.name,
          masteryScore: concept.masteryScore,
        }));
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
      const topTodo = taskOverview?.pendingItems[0] ?? null;
      const pendingTodoCount = taskOverview?.total ?? 0;
      const examSummary =
        exams.missed > 0
          ? `缺考 ${exams.missed} 次`
          : exams.scoredCount > 0
            ? `已出分 ${exams.scoredCount} 次`
            : "暂无安排";

      return (
        <div className="space-y-6">
          {/* 工作区身份头：课程总览 */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-5">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                <Sparkles aria-hidden="true" className="size-5" />
              </span>
              <div className="min-w-0">
                <h2 className="text-[18px] font-bold tracking-tight text-slate-900">
                  课程总览
                </h2>
                <p className="mt-0.5 text-[13px] text-slate-500">
                  只保留此刻最需要关注的核心状态与下一步行动
                </p>
              </div>
            </div>
            <StudentPageLink
              className={softBrandBtn}
              href={`/student/courses/${courseId}/knowledge-graph?${new URLSearchParams({ classroomId })}`}
            >
              <GitBranch aria-hidden="true" className="size-4" />
              知识图谱
            </StudentPageLink>
          </div>

          {/* 第一层：4 张大呼吸感核心指标卡（含课程总评/考核构成弹窗） */}
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <StudentPageLink
              href={studentCourseTabHref(courseId, classroomId, "tasks")}
              className="group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 transition hover:-translate-y-0.5 hover:border-blue-200 hover:bg-white hover:shadow-xs"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>作业完成率</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-600"
                />
              </span>
              <div className="my-2.5 text-[26px] leading-none font-extrabold text-blue-700 tabular-nums">
                {assignmentRate !== null ? `${assignmentRate}%` : "—"}
              </div>
              <span className="text-xs text-slate-500">
                {analysis.assignmentProgress.total
                  ? `已提交 ${analysis.assignmentProgress.submitted} / ${analysis.assignmentProgress.total} 份`
                  : "暂无正式作业"}
              </span>
            </StudentPageLink>

            <StudentPageLink
              href={studentCourseTabHref(courseId, classroomId, "tasks")}
              className="group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 transition hover:-translate-y-0.5 hover:border-violet-200 hover:bg-white hover:shadow-xs"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>课程考试</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-violet-600"
                />
              </span>
              <div className="my-2.5 text-[26px] leading-none font-extrabold text-violet-700 tabular-nums">
                {exams.scoredCount > 0 ? `${exams.scoredCount} 场` : "—"}
              </div>
              <span className="text-xs text-slate-500">{examSummary}</span>
            </StudentPageLink>

            <StudentPageLink
              href={studentCourseTabHref(
                courseId,
                classroomId,
                "growth",
                "knowledge",
              )}
              className="group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/75 p-4 transition hover:-translate-y-0.5 hover:border-emerald-200 hover:bg-white hover:shadow-xs"
            >
              <span className="flex items-center justify-between text-xs font-semibold text-slate-500">
                <span>核心知识掌握</span>
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-600"
                />
              </span>
              <div className="my-2.5 text-[26px] leading-none font-extrabold text-emerald-700 tabular-nums">
                {masteryRate !== null ? `${masteryRate}%` : "—"}
              </div>
              <span className="text-xs text-slate-500">
                {masteryStep && masteryStep.denominator > 0
                  ? `已掌握 ${masteryStep.numerator} / ${masteryStep.denominator} 个知识点`
                  : "持续学习中"}
              </span>
            </StudentPageLink>

            <StudentCourseGradeTrigger
              variant="kpi-card"
              courseName={analysis.course.name}
              classroomName={analysis.classroom.name}
              publishedGrade={publishedGrade}
              schemeComponents={schemeComponents}
              analyticsHref={`/student/analytics?${scoped}`}
            />
          </div>

          {/* 按需单行提醒：仅在存在真实未处理待办时亮显，无待办时不占位，避免与「任务与记录」功能重叠 */}
          {topTodo && (
            <div
              role="region"
              aria-label="课程待办提醒"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-sky-50/60 px-4 py-3"
            >
              <SurveyAvailabilityRefresh
                at={taskOverview?.nextChangeAt?.toISOString()}
              />
              <div className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px] text-slate-700">
                <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-700">
                  <BellRing aria-hidden="true" className="size-3.5" />
                </span>
                <p className="min-w-0 truncate">
                  <span className="font-semibold text-sky-900">
                    {pendingTodoCount > 1
                      ? `你有 ${pendingTodoCount} 项待办：`
                      : "你有 1 项待办："}
                  </span>
                  <span className="font-medium text-slate-900">
                    {topTodo.title}
                  </span>
                  <span className="ml-2 text-xs text-slate-500 tabular-nums">
                    · 截止 {studentTaskDate(topTodo.dueAt)}
                  </span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {pendingTodoCount > 1 && (
                  <StudentPageLink
                    href={studentCourseTabHref(courseId, classroomId, "tasks")}
                    className="text-xs font-semibold text-sky-700 transition hover:text-sky-900"
                  >
                    全部待办
                  </StudentPageLink>
                )}
                <StudentPageLink
                  href={topTodo.href}
                  className="inline-flex min-h-8 items-center gap-1 rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
                >
                  {topTodo.action}
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </StudentPageLink>
              </div>
            </div>
          )}

          {/* 第三层：方案 A 通俗化「我的知识掌握」四状态 + 统一占比条 + 薄弱点直练 */}
          <CourseMasteryOverviewCard
            totalConcepts={totalConcepts}
            masteredCount={masteredCount}
            needsConsolidateCount={needsConsolidateCount}
            insufficientCount={insufficientCount}
            notEvaluatedCount={notEvaluatedCount}
            weakConcepts={weakConcepts}
            chaptersHref={studentCourseTabHref(
              courseId,
              classroomId,
              "growth",
              "knowledge",
            )}
            analyticsHref={studentAnalysisHref(scope, {
              fromCourseCenter: true,
            })}
            practiceBase={
              readOnly
                ? null
                : `/student/recommendations?${new URLSearchParams({
                    view: "generate",
                    courseId,
                    classroomId,
                  }).toString()}`
            }
            readOnly={readOnly}
          />
        </div>
      );
    }

    if (location.tab !== "growth") return null;
    const section = location.section;
    if (section === "profile") {
      const focus = focusConceptId || undefined;
      const [profile, radar] = await Promise.all([
        getStudentLearnerProfileView(studentId, courseId, {
          includeEvidence: Boolean(focus),
        }),
        readStudentRadarMetrics(studentId, courseId, classroomId),
      ]);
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
      const trendPoints = scorePoints
        .filter((p) => typeof p.percentage === "number")
        .map((p) => ({
          id: p.id,
          title: p.title,
          kind: p.kind,
          href: p.href ?? null,
          percentage: p.percentage as number,
        }));
      return (
        <div className="space-y-4">
          {analysis?.classes[0] && (
            <CourseScoreTrendsPanel points={trendPoints} />
          )}
          <StudentCourseLearningCenterView
            data={{
              ...data,
              masteryTrend: data.masteryTrend.filter(
                (point) => !since || Date.parse(point.at) >= since.getTime(),
              ),
              recentActivity: filterActivitySince(data.recentActivity, since),
            }}
            scoreTrend={false}
            tab="activity"
          />
        </div>
      );
    }

    return (
      <>
        {(section === "knowledge" || section === "path") && (
          <GrowthKnowledgeSections
            knowledge={
              <section
                className="min-w-0 space-y-4"
                aria-labelledby="course-chapter-matrix"
              >
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3
                      id="course-chapter-matrix"
                      className="text-[15px] font-bold text-slate-900"
                    >
                      我的知识掌握
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      未评估不等于零分；评分记录较少时只给状态，不给结论。
                    </p>
                  </div>
                </header>
                <div className="space-y-4">
                  {!readOnly && data.learningPath.current.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3.5 py-2.5">
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-slate-800">
                        <span
                          aria-hidden="true"
                          className="size-2 rounded-full bg-amber-500"
                        />
                        优先巩固
                      </span>
                      <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                        {data.learningPath.current.slice(0, 4).map((item) => {
                          const href = item.conceptId
                            ? `/student/recommendations?${new URLSearchParams({
                                view: "generate",
                                courseId,
                                classroomId,
                                conceptId: item.conceptId,
                              }).toString()}`
                            : null;
                          if (!href) return null;
                          const isWeak = item.status === "NEEDS_SUPPORT";
                          return (
                            <StudentPageLink
                              key={item.key}
                              href={href}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800"
                            >
                              <span className="max-w-[16ch] truncate font-medium">
                                {item.name}
                              </span>
                              {item.masteryScore !== null ? (
                                <span
                                  className={`font-bold tabular-nums ${
                                    isWeak ? "text-rose-600" : "text-amber-600"
                                  }`}
                                >
                                  {item.masteryScore}%
                                </span>
                              ) : null}
                              <span className="font-semibold text-sky-700">
                                去练 ↗
                              </span>
                            </StudentPageLink>
                          );
                        })}
                      </div>
                    </div>
                  )}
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
                    graphBase={
                      data.publishedGraph
                        ? studentCourseTabHref(
                            courseId,
                            classroomId,
                            "growth",
                            "path",
                          )
                        : null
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
              data.publishedGraph ? (
                <KnowledgeGraphPublishedView
                  embedded
                  classroomId={classroomId}
                  courseId={courseId}
                  graph={data.publishedGraph.structure}
                  mastery={data.publishedGraph.mastery}
                  versionNumber={data.publishedGraph.versionNumber}
                  fullscreenHref={`/student/courses/${courseId}/knowledge-graph?${new URLSearchParams({ classroomId }).toString()}`}
                />
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-6 py-12 text-center text-sm text-slate-500">
                  当前课程还没有已发布的知识图谱，教师发布后即可在此交互式查看。
                </div>
              )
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
